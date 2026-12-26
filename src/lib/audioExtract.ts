/**
 * Getting speech out of a video, in the browser.
 *
 *   decode → 16 kHz mono → level → find the voice → cut at PAUSES
 *
 * The old version cut every 45 seconds regardless of what was being said, then
 * sent 6 extra seconds of overlap per piece and tried to reconcile the two
 * copies. Cutting where nobody is speaking means no word is ever split, nothing
 * is sent (or paid for) twice, and long silences are not sent at all.
 */
import type { Span } from './align';

export const AUDIO_SAMPLE_RATE = 16000;
const RATE = AUDIO_SAMPLE_RATE;
const FRAME = RATE / 50; // 20 ms

/** WAV: lossless and instant to produce. The old MP3 step cost both quality and time. */
export function wavBlob(pcm: Int16Array, sampleRate = RATE): Blob {
  const head = new DataView(new ArrayBuffer(44));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) head.setUint8(o + i, s.charCodeAt(i)); };
  const bytes = pcm.length * 2;
  str(0, 'RIFF'); head.setUint32(4, 36 + bytes, true); str(8, 'WAVEfmt ');
  head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
  head.setUint32(24, sampleRate, true); head.setUint32(28, sampleRate * 2, true);
  head.setUint16(32, 2, true); head.setUint16(34, 16, true);
  str(36, 'data'); head.setUint32(40, bytes, true);
  return new Blob([head, pcm.slice()], { type: 'audio/wav' });
}

export function clipPcm(pcm: Int16Array, from: number, to: number): Int16Array {
  const a = Math.max(0, Math.floor(from * RATE));
  return pcm.subarray(a, Math.min(pcm.length, Math.max(a + 1, Math.ceil(to * RATE))));
}

/* ── Level ─────────────────────────────────────────────────────────────────── */

/** Bring quiet phone recordings up to a normal level. Uses the 99.5th
 *  percentile rather than the peak, so one clap cannot stop the boost. */
export function levelGain(x: Float32Array): number {
  if (!x.length) return 1;
  const hist = new Uint32Array(1000);
  const step = Math.max(1, Math.floor(x.length / 400_000));
  let n = 0;
  for (let i = 0; i < x.length; i += step) { hist[Math.min(999, Math.floor(Math.abs(x[i]) * 1000))]++; n++; }
  let acc = 0, p = 0;
  for (let b = 999; b >= 0; b--) { acc += hist[b]; if (acc >= n * 0.005) { p = (b + 1) / 1000; break; } }
  if (p < 0.003) return 1; // silence: do not amplify hiss
  return Math.min(12, Math.max(1, 0.5 / p));
}

/* ── Where is the voice? ───────────────────────────────────────────────────── */

export function frameEnergy(pcm: Int16Array): Float32Array {
  const n = Math.floor(pcm.length / FRAME);
  const e = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let sum = 0;
    for (let i = f * FRAME, end = i + FRAME; i < end; i++) sum += pcm[i] * pcm[i];
    e[f] = Math.sqrt(sum / FRAME);
  }
  return e;
}

/**
 * Stretches that plausibly contain a voice. The noise floor is measured per
 * 10 s, so quiet speech in a video that also has loud music is still found.
 * Deliberately generous: a false positive costs a fraction of a second of
 * audio, a false negative costs a caption.
 */
export function speechRegions(pcm: Int16Array, energy = frameEnergy(pcm)): Span[] {
  const n = energy.length;
  if (n < 2) return pcm.length ? [[0, pcm.length / RATE]] : [];
  const BLOCK = 500, FLOOR = 90;
  const enter: number[] = [];
  for (let b = 0; b * BLOCK < n; b++) {
    const s = Float32Array.from(energy.subarray(b * BLOCK, Math.min(n, (b + 1) * BLOCK))).sort();
    const at = (p: number) => s[Math.min(s.length - 1, Math.floor(s.length * p))];
    enter.push(Math.min(Math.max(at(0.2) * 2.2, FLOOR), Math.max(at(0.6), FLOOR)));
  }
  const raw: Span[] = [];
  let on = -1;
  for (let f = 0; f <= n; f++) {
    const th = enter[Math.min(enter.length - 1, Math.floor(f / BLOCK))];
    const e = f < n ? energy[f] : 0;
    if (on < 0 && e >= th) on = f;
    else if (on >= 0 && (f === n || e < Math.max(th * 0.6, FLOOR * 0.6))) { raw.push([on * 0.02, f * 0.02]); on = -1; }
  }
  const total = pcm.length / RATE;
  const out: Span[] = [];
  for (const [a, b] of raw) {
    const s = Math.max(0, a - 0.2), e = Math.min(total, b + 0.2);
    const last = out[out.length - 1];
    if (last && s <= last[1] + 0.3) last[1] = Math.max(last[1], e); else out.push([s, e]);
  }
  return out.filter(([a, b]) => b - a >= 0.45);
}

export function spansInWindow(speech: Span[], from: number, to: number): Span[] {
  return speech
    .filter(([a, b]) => b > from && a < to)
    .map(([a, b]) => [Number((Math.max(a, from) - from).toFixed(2)), Number((Math.min(b, to) - from).toFixed(2))] as Span)
    .filter(([a, b]) => b - a > 0.02);
}

/* ── Cutting ───────────────────────────────────────────────────────────────── */

export interface AudioWindow {
  /** What this window is responsible for, in video time. */
  from: number;
  to: number;
  /** Audio actually sent (a touch wider so no consonant is clipped). */
  audioFrom: number;
  audioTo: number;
}

/**
 * Split into windows no longer than `maxSec`, cutting in the longest pause
 * available. If somebody talks (or music plays) without a pause, cut at the
 * quietest moment and overlap slightly; the merge step removes the repeat.
 */
export function planWindows(totalSec: number, speech: Span[], energy: Float32Array, maxSec: number): AudioWindow[] {
  if (!speech.length || totalSec <= 0) return [];
  const PAD = 0.25, HARD_PAD = 0.7;
  const maxOwn = maxSec - HARD_PAD * 2;
  const out: AudioWindow[] = [];
  let cursor = Math.max(0, speech[0][0] - PAD);
  const end = Math.min(totalSec, speech[speech.length - 1][1] + PAD);
  let hardStart = false;

  while (cursor < end - 0.05) {
    // Skip any silence sitting in front of us.
    const nextSpeech = speech.find(([, b]) => b > cursor);
    if (!nextSpeech) break;
    if (nextSpeech[0] - PAD > cursor) { cursor = nextSpeech[0] - PAD; hardStart = false; }

    // Pauses we could cut in, up to the size limit.
    const limit = cursor + maxOwn;
    let cut = Math.min(end, limit), hardEnd = cut < end;
    let best = -1;
    const inside = speech.filter(([a, b]) => b > cursor && a < limit);
    for (let i = 0; i < inside.length; i++) {
      const gapA = inside[i][1];
      const gapB = speech.find(([a]) => a >= gapA)?.[0] ?? end;
      if (gapA > limit) continue;
      const gap = gapB - gapA;
      const isLong = gap > 2.5;                       // always worth cutting: the silence is free
      const filled = (gapA - cursor) / maxOwn;
      if (!isLong && filled < 0.45) continue;          // too early, would waste context
      const score = gap + filled * 0.8 + (isLong ? 5 - filled : 0);
      if (score > best) { best = score; cut = Math.min(limit, gapA + Math.min(PAD, gap / 2)); hardEnd = false; }
      if (isLong) break;
    }
    if (end <= limit && best < 5) { cut = end; hardEnd = false; }
    if (hardEnd) {
      // No pause: quietest 0.2 s in the last 40 % of the window.
      const a = Math.floor((cursor + maxOwn * 0.6) * 50), b = Math.min(energy.length - 10, Math.floor(limit * 50));
      let min = Infinity;
      for (let f = a; f < b; f++) {
        let s = 0; for (let k = 0; k < 10; k++) s += energy[f + k];
        if (s < min) { min = s; cut = (f + 5) / 50; }
      }
    }
    if (cut <= cursor + 0.05) cut = Math.min(end, limit);
    out.push({
      from: cursor, to: cut,
      audioFrom: Math.max(0, cursor - (hardStart ? HARD_PAD : 0.1)),
      audioTo: Math.min(totalSec, cut + (hardEnd ? HARD_PAD : 0.1)),
    });
    cursor = cut; hardStart = hardEnd;
  }
  return out;
}

/* ── Decode ────────────────────────────────────────────────────────────────── */

export interface ExtractedAudio { pcm: Int16Array; durationSec: number; speech: Span[]; energy: Float32Array }

export async function extractAudio(file: Blob, onProgress?: (label: string) => void): Promise<ExtractedAudio> {
  onProgress?.('Reading audio…');
  const AC = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext;
  let ctx: AudioContext;
  // Decoding straight to 16 kHz lets the browser resample properly and uses a
  // third of the memory. Old Safari refuses the option, hence the fallback.
  try { ctx = new AC({ sampleRate: RATE }); } catch { ctx = new AC(); }
  let buf: AudioBuffer;
  try { buf = await ctx.decodeAudioData(await file.arrayBuffer()); } finally { ctx.close().catch(() => {}); }

  if (buf.sampleRate !== RATE) {
    const off = new OfflineAudioContext(1, Math.ceil(buf.duration * RATE), RATE);
    const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
    buf = await off.startRendering();
  }
  const mono = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) mono[i] += d[i] / buf.numberOfChannels;
  }
  const g = levelGain(mono);
  const pcm = new Int16Array(mono.length);
  for (let i = 0; i < mono.length; i++) pcm[i] = Math.max(-1, Math.min(1, mono[i] * g)) * 0x7fff;
  const energy = frameEnergy(pcm);
  return { pcm, durationSec: pcm.length / RATE, speech: speechRegions(pcm, energy), energy };
}
