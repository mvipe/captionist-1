/**
 * Client-side audio extraction + voice-activity detection.
 *
 * OpenAI accepts max 25 MB per file, but a 500 MB video's AUDIO is tiny once
 * re-encoded: 16 kHz mono @ 64 kbps ≈ 28 MB per HOUR. So we decode the video's
 * audio track in the browser, resample to 16 kHz mono (what the models use
 * internally anyway), encode to MP3, and split it up.
 *
 * Why the pieces are now SHORT (40–60 s, not 5–8 minutes)
 * ───────────────────────────────────────────────────────
 * Transcription is billed per second of audio, so 15 × 40 s costs exactly the
 * same as 2 × 5 min. But short pieces are dramatically more accurate:
 *
 *  • whisper-1's word timestamps drift the further it gets into a file. Inside a
 *    40-second window the drift is negligible, and because every window's
 *    timings are re-anchored to its own absolute start, an error can never
 *    propagate past the window boundary. Long chunks let drift accumulate for
 *    minutes — that is why captions went out of sync after a gap.
 *
 *  • both models skip far less on short audio, so whole stretches stop going
 *    missing in the first place.
 *
 *  • each request finishes in a few seconds, so the windows can run several at a
 *    time (net faster than long sequential chunks) and every request stays well
 *    inside the serverless timeout — including Vercel Hobby's 60 s.
 *
 * `speechRegions()` is the other half of the fix: an energy VAD with a LOCAL
 * adaptive noise floor. It tells the orchestrator where a voice exists, so
 * "every voice-over gets a caption" is verified rather than hoped for, and so
 * recovered words are only ever placed on top of actual speech.
 */
import { Mp3Encoder } from '@breezystack/lamejs';

export interface AudioChunk {
  blob: Blob;         // MP3 data
  offsetSec: number;  // where this window's AUDIO starts in the original video
  durationSec: number;// length of this window's audio (includes the overlap)
  /** Nominal (non-overlapping) window this piece OWNS, in original-video time.
   *  Pieces overlap by OVERLAP_SECONDS so a word spoken across a cut is never
   *  lost; the merge step assigns each caption to exactly one owner. */
  windowStartSec: number;
  windowEndSec: number;
  /** Absolute time where this window's audio ends. */
  audioEndSec: number;
  isFirst: boolean;
  isLast: boolean;
}

const TARGET_RATE = 16000;
const BITRATE_KBPS = 96; // 32 then 64 were both lossy enough to cost words; 96 is ~2 MB/min

/** Window length for a normal video. Short enough that whisper's word
 *  timestamps stay tight, long enough that the models still get context. */
const WINDOW_SECONDS = 45;
/** Long videos use a bigger window purely to bound the number of requests. */
const LONG_WINDOW_SECONDS = 60;
const LONG_VIDEO_SECONDS = 20 * 60;
/** Context audio added to BOTH sides of every window.
 *
 *  This used to be backwards-only, which quietly lost a word at every single
 *  boundary: a window's audio ended exactly where its owned range ended, so a
 *  word straddling that instant was cut in half and often dropped — yet the
 *  word's midpoint still fell inside THAT window's range, so the next window's
 *  copy of it was discarded as not-its-own. Overlapping both sides means every
 *  window hears its whole range plus run-up and run-out. */
const OVERLAP_SECONDS = 3;

export const AUDIO_SAMPLE_RATE = TARGET_RATE;

export type Span = [number, number];

export interface ExtractResult {
  chunks: AudioChunk[];
  /** Full 16 kHz mono PCM of the whole media — kept so the caller can re-encode
   *  arbitrary time ranges for the recovery and re-sync passes. */
  pcm: Int16Array;
  sampleRate: number;
  durationSec: number;
  windowSeconds: number;
}

/** Encode a slice of 16 kHz mono Int16 PCM to an MP3 Blob. */
async function encodePcm(slice: Int16Array, yieldEvery = 40): Promise<Blob> {
  const enc = new Mp3Encoder(1, TARGET_RATE, BITRATE_KBPS);
  const parts: Uint8Array[] = [];
  const BLOCK = 1152 * 20;
  let b = 0;
  for (let i = 0; i < slice.length; i += BLOCK, b++) {
    const out = enc.encodeBuffer(slice.subarray(i, i + BLOCK));
    if (out.length) parts.push(new Uint8Array(out));
    if (yieldEvery && b % yieldEvery === 0) await new Promise((r) => setTimeout(r, 0)); // keep UI responsive
  }
  const end = enc.flush();
  if (end.length) parts.push(new Uint8Array(end));
  return new Blob(parts as BlobPart[], { type: 'audio/mpeg' });
}

/** Encode an arbitrary [fromSec, toSec] window of full PCM to MP3. */
export function encodePcmRange(pcm: Int16Array, fromSec: number, toSec: number): Promise<Blob> {
  const a = Math.max(0, Math.floor(fromSec * TARGET_RATE));
  const b = Math.min(pcm.length, Math.ceil(toSec * TARGET_RATE));
  return encodePcm(pcm.subarray(a, Math.max(a + 1, b)));
}

/** Rough RMS energy of a PCM window (0..~32767). */
export function rangeRms(pcm: Int16Array, fromSec: number, toSec: number): number {
  const a = Math.max(0, Math.floor(fromSec * TARGET_RATE));
  const b = Math.min(pcm.length, Math.ceil(toSec * TARGET_RATE));
  if (b <= a) return 0;
  const step = Math.max(1, Math.floor((b - a) / 4000));
  let sum = 0, n = 0;
  for (let i = a; i < b; i += step) { const v = pcm[i]; sum += v * v; n++; }
  return n ? Math.sqrt(sum / n) : 0;
}

/* ── Voice-activity detection ────────────────────────────────────────────── */

const FRAME_MS = 20;
/** The noise floor is estimated over blocks this long, not over the whole file. */
const VAD_BLOCK_SECONDS = 10;

export interface VadOptions {
  /** Enter-speech threshold as a multiple of the local noise floor. */
  enterRatio?: number;
  /** Stay-in-speech threshold (hysteresis), as a fraction of the enter level. */
  exitFraction?: number;
  /** Absolute floor so digital silence and room tone never register. */
  absoluteFloor?: number;
  /** Pad added to each side of a detected region, in seconds. */
  padSec?: number;
  /** Regions closer than this are merged. */
  joinSec?: number;
  /** Regions shorter than this are discarded. */
  minSec?: number;
}

function percentile(sorted: Float32Array, p: number): number {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)));
  return sorted[i];
}

/**
 * Detect every stretch that plausibly contains a voice.
 *
 * The noise floor is estimated PER 10-SECOND BLOCK rather than once for the
 * whole file. A single global threshold is what let quiet voice-over go
 * undetected in a video that also contains loud music: the loud sections drag
 * the global floor up until the quiet speech sits below it, so that stretch was
 * never even checked for a caption.
 *
 * Two guards keep the local floor honest:
 *   • it can never fall below `absoluteFloor` (a block of pure silence must not
 *     look like speech), and
 *   • the enter threshold is capped at the block's own 60th percentile (a block
 *     that is ENTIRELY speech must not raise the bar above its own level).
 *
 * Tuned to be SENSITIVE rather than precise: a false positive costs one cheap
 * re-transcription; a false negative is the bug being fixed.
 */
export function speechRegions(
  pcm: Int16Array,
  sampleRate = TARGET_RATE,
  opts: VadOptions = {}
): Span[] {
  const {
    enterRatio = 2.2,
    exitFraction = 0.6,
    absoluteFloor = 90,
    padSec = 0.25,
    joinSec = 0.4,
    minSec = 0.25,
  } = opts;

  const frame = Math.max(1, Math.round((sampleRate * FRAME_MS) / 1000));
  const nFrames = Math.floor(pcm.length / frame);
  if (nFrames < 2) return pcm.length ? [[0, pcm.length / sampleRate]] : [];

  const energy = new Float32Array(nFrames);
  for (let f = 0; f < nFrames; f++) {
    const a = f * frame;
    let sum = 0;
    for (let i = a; i < a + frame; i++) { const v = pcm[i]; sum += v * v; }
    energy[f] = Math.sqrt(sum / frame);
  }

  // Per-block enter/exit thresholds.
  const blockFrames = Math.max(1, Math.round((VAD_BLOCK_SECONDS * 1000) / FRAME_MS));
  const nBlocks = Math.max(1, Math.ceil(nFrames / blockFrames));
  const enterOf = new Float32Array(nBlocks);
  const exitOf = new Float32Array(nBlocks);
  for (let b = 0; b < nBlocks; b++) {
    const a0 = b * blockFrames;
    const a1 = Math.min(nFrames, a0 + blockFrames);
    const block = Float32Array.from(energy.subarray(a0, a1)).sort();
    const p20 = percentile(block, 0.2);
    const p60 = percentile(block, 0.6);
    const raw = Math.max(p20 * enterRatio, absoluteFloor);
    const ceiling = Math.max(p60, absoluteFloor);
    const enter = Math.min(raw, ceiling);
    enterOf[b] = enter;
    exitOf[b] = Math.max(enter * exitFraction, absoluteFloor * 0.6);
  }

  const raw: Span[] = [];
  let inSpeech = false;
  let startF = 0;
  for (let f = 0; f < nFrames; f++) {
    const b = Math.min(nBlocks - 1, Math.floor(f / blockFrames));
    const e = energy[f];
    if (!inSpeech && e >= enterOf[b]) { inSpeech = true; startF = f; }
    else if (inSpeech && e < exitOf[b]) {
      inSpeech = false;
      raw.push([(startF * frame) / sampleRate, ((f + 1) * frame) / sampleRate]);
    }
  }
  if (inSpeech) raw.push([(startF * frame) / sampleRate, (nFrames * frame) / sampleRate]);

  const totalSec = pcm.length / sampleRate;
  const padded: Span[] = raw.map(
    ([a, b]) => [Math.max(0, a - padSec), Math.min(totalSec, b + padSec)] as Span
  );

  const merged: Span[] = [];
  for (const s of padded.sort((x, y) => x[0] - y[0])) {
    const last = merged[merged.length - 1];
    if (last && s[0] <= last[1] + joinSec) last[1] = Math.max(last[1], s[1]);
    else merged.push([s[0], s[1]]);
  }
  return merged.filter(([a, b]) => b - a >= minSec);
}

/**
 * The speech spans that fall inside [from, to], expressed in the window's OWN
 * time base (0 = window start) — the form the transcription route expects.
 */
export function spansInWindow(speech: Span[], from: number, to: number): Span[] {
  const out: Span[] = [];
  for (const [s, e] of speech) {
    if (e <= from) continue;
    if (s >= to) break;
    const a = Math.max(from, s) - from;
    const b = Math.min(to, e) - from;
    if (b - a > 0.02) out.push([Number(a.toFixed(2)), Number(b.toFixed(2))]);
  }
  return out;
}

/* ── Extraction ──────────────────────────────────────────────────────────── */

const isLastWindow = (c: number, total: number) => c === total - 1;

export interface WindowPlan {
  index: number;
  /** sample range of the audio actually sent to the models */
  fromSample: number;
  toSample: number;
  offsetSec: number;
  durationSec: number;
  windowStartSec: number;
  windowEndSec: number;
  audioEndSec: number;
  isFirst: boolean;
  isLast: boolean;
}

/**
 * Pure windowing maths, exported so it can be unit-tested without a browser.
 *
 * The invariant that matters: every window's AUDIO must extend past BOTH ends of
 * the range that window owns (except at the very start and end of the media).
 * When it did not, a word straddling a boundary was clipped mid-syllable in the
 * window that owned it and discarded as "not mine" by the next one.
 */
export function planWindows(
  totalSamples: number,
  sampleRate: number,
  windowSeconds: number,
  overlapSeconds = OVERLAP_SECONDS
): WindowPlan[] {
  const windowFrames = windowSeconds * sampleRate;
  const overlapFrames = overlapSeconds * sampleRate;
  const totalSec = totalSamples / sampleRate;
  const total = Math.max(1, Math.ceil(totalSamples / windowFrames));
  const plans: WindowPlan[] = [];
  for (let c = 0; c < total; c++) {
    const isLast = isLastWindow(c, total);
    const fromSample = Math.max(0, c * windowFrames - (c > 0 ? overlapFrames : 0));
    const toSample = Math.min((c + 1) * windowFrames + (isLast ? 0 : overlapFrames), totalSamples);
    plans.push({
      index: c,
      fromSample,
      toSample,
      offsetSec: fromSample / sampleRate,
      durationSec: (toSample - fromSample) / sampleRate,
      windowStartSec: c === 0 ? 0 : c * windowSeconds,
      windowEndSec: isLast ? Math.max(totalSec, (c + 1) * windowSeconds) : (c + 1) * windowSeconds,
      audioEndSec: toSample / sampleRate,
      isFirst: c === 0,
      isLast,
    });
  }
  return plans;
}

export async function extractAudioChunks(
  file: File,
  onProgress?: (label: string) => void
): Promise<ExtractResult> {
  onProgress?.('Reading file…');
  const arrayBuf = await file.arrayBuffer();

  onProgress?.('Decoding audio…');
  const AC = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext;
  // Decode directly AT 16 kHz: decodeAudioData resamples to the context's rate,
  // so we never hold full-rate PCM in memory.
  let ctx: AudioContext;
  try { ctx = new AC({ sampleRate: TARGET_RATE }); } catch { ctx = new AC(); }
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(arrayBuf);
  } finally {
    ctx.close().catch(() => {});
  }

  onProgress?.('Preparing audio…');
  const ch0 = decoded.getChannelData(0);
  let mono: Float32Array;
  if (decoded.numberOfChannels === 1) {
    mono = ch0;
  } else {
    const ch1 = decoded.getChannelData(1);
    mono = new Float32Array(ch0.length);
    for (let i = 0; i < ch0.length; i++) mono[i] = (ch0[i] + ch1[i]) / 2;
  }
  if (decoded.sampleRate !== TARGET_RATE) {
    // Anti-aliased downsample. Point-sampling (`mono[Math.floor(i * ratio)]`)
    // folds everything above 8 kHz back into the speech band as noise, which
    // makes the models mis-hear words. Averaging over each source span is a
    // crude but effective low-pass and costs nothing.
    const ratio = decoded.sampleRate / TARGET_RATE;
    const outLen = Math.floor(mono.length / ratio);
    const out = new Float32Array(outLen);
    if (ratio > 1) {
      for (let i = 0; i < outLen; i++) {
        const a = Math.floor(i * ratio);
        const b = Math.min(mono.length, Math.floor((i + 1) * ratio));
        let sum = 0;
        for (let j = a; j < b; j++) sum += mono[j];
        out[i] = b > a ? sum / (b - a) : mono[Math.min(a, mono.length - 1)];
      }
    } else {
      for (let i = 0; i < outLen; i++) out[i] = mono[Math.min(mono.length - 1, Math.floor(i * ratio))];
    }
    mono = out;
  }

  // Float32 [-1,1] → Int16 PCM
  const pcm = new Int16Array(mono.length);
  for (let i = 0; i < mono.length; i++) {
    const s = Math.max(-1, Math.min(1, mono[i]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }

  const totalSec = pcm.length / TARGET_RATE;
  const windowSeconds = totalSec > LONG_VIDEO_SECONDS ? LONG_WINDOW_SECONDS : WINDOW_SECONDS;
  const plans = planWindows(pcm.length, TARGET_RATE, windowSeconds);
  const chunks: AudioChunk[] = [];

  for (const p of plans) {
    if (p.index === 0 || p.index % 5 === 0) {
      onProgress?.(plans.length > 1 ? `Encoding audio ${p.index + 1}/${plans.length}…` : 'Encoding audio…');
    }
    chunks.push({
      blob: await encodePcm(pcm.subarray(p.fromSample, p.toSample), 0),
      offsetSec: p.offsetSec,
      durationSec: p.durationSec,
      windowStartSec: p.windowStartSec,
      windowEndSec: p.windowEndSec,
      audioEndSec: p.audioEndSec,
      isFirst: p.isFirst,
      isLast: p.isLast,
    });
    if (p.index % 8 === 7) await new Promise((r) => setTimeout(r, 0)); // keep the UI alive
  }
  return { chunks, pcm, sampleRate: TARGET_RATE, durationSec: totalSec, windowSeconds };
}
