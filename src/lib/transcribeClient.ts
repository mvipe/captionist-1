'use client';

/**
 * Browser side of transcription. Used by the uploader and by Re-caption.
 *
 *   1. extract the audio and cut it at pauses           (free, on the device)
 *   2. send each piece ONCE, several at a time          (1 request per piece)
 *   3. re-check only places where a voice was heard but no words came back
 *
 * Before: every piece went to two models, then up to 80 "gap" requests and 25
 * "re-sync" requests went to two models each, in sequence, through Firebase
 * Storage (leaving the audio files there for ever).
 */
import { auth } from '@/lib/firebaseClient';
import { clipPcm, extractAudio, planWindows, spansInWindow, wavBlob, type AudioWindow, type ExtractedAudio } from '@/lib/audioExtract';
import { normToken, type Span } from '@/lib/align';
import { parseLanguageTag, languageTag } from '@/lib/languages';
import { wordsToSegs, type Seg, type SplitRule } from '@/lib/segments';

export interface TimedText { text: string; start: number; end: number; measured: boolean }

export interface TranscribeResult {
  segments: Seg[];
  /** stored tag, e.g. "hi-latn" */
  language: string;
  duration: number;
  engine: string;
  /** seconds of audio sent to a paid engine */
  billedSeconds: number;
  requests: number;
  /** 0..1 share of words whose time was measured, not estimated */
  measured: number;
  /** Roman script was asked for but some captions stayed in the native script */
  notRoman: boolean;
  /** speech we heard but could not caption */
  missed: Span[];
}

interface ClipReply { words: TimedText[]; language: string; engine: string; notRoman: boolean }

async function postClip(ex: ExtractedAudio, w: { audioFrom: number; audioTo: number }, language: string, keyterms: string[], recheck: boolean): Promise<ClipReply> {
  const form = new FormData();
  form.append('audio', wavBlob(clipPcm(ex.pcm, w.audioFrom, w.audioTo)), 'clip.wav');
  form.append('language', language);
  form.append('keyterms', JSON.stringify(keyterms));
  form.append('speech', JSON.stringify(spansInWindow(ex.speech, w.audioFrom, w.audioTo)));
  if (recheck) form.append('recheck', '1');

  for (let attempt = 0; ; attempt++) {
    let res: Response | null = null;
    try {
      res = await fetch('/api/transcribe-chunk', {
        method: 'POST', headers: { Authorization: `Bearer ${await auth.currentUser!.getIdToken()}` }, body: form,
      });
    } catch (e) { if (attempt >= 2) throw e; }
    if (res) {
      const data = await res.json().catch(() => ({} as any));
      if (res.ok) {
        return {
          language: data.language || 'unknown', engine: data.engine || '', notRoman: !!data.notRoman,
          words: (data.words || []).map((x: any) => ({ text: String(x[0]), start: x[1] + w.audioFrom, end: x[2] + w.audioFrom, measured: x[3] === 1 })),
        };
      }
      const retry = res.status === 429 || res.status >= 500;
      if (!retry || attempt >= 2) throw Object.assign(new Error(data.error || `Transcription failed (${res.status})`), { status: res.status });
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
}

async function pool<T>(items: T[], limit: number, fn: (x: T, i: number) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** Join the pieces in time order. A word cut by a no-pause boundary can come
 *  back from both sides; keep one copy. */
export function joinWords(pieces: Array<{ from: number; to: number; words: TimedText[] }>): TimedText[] {
  const EDGE = 0.15;
  const out: TimedText[] = [];
  for (const p of [...pieces].sort((a, b) => a.from - b.from)) {
    for (const w of [...p.words].sort((a, b) => a.start - b.start)) {
      const mid = (w.start + w.end) / 2;
      if (mid < p.from - EDGE || mid > p.to + EDGE) continue;
      const near = out.slice(-3);
      if (Math.abs(mid - p.from) < 0.8 && near.some((o) => normToken(o.text) === normToken(w.text) && Math.abs(o.start - w.start) < 0.35)) continue;
      out.push({ ...w });
    }
  }
  out.sort((a, b) => a.start - b.start);
  for (let i = 0; i < out.length; i++) {
    const w = out[i], next = out[i + 1];
    if (next && w.end > next.start) w.end = Math.max(w.start + 0.03, next.start);
    if (w.end <= w.start) w.end = w.start + 0.08;
    // A word cannot last 3 seconds; engines sometimes stretch one over a pause.
    if (w.end - w.start > 2.2) w.end = w.start + 2.2;
  }
  return out;
}

/** Stretches with a voice but no words, long enough to be a real miss. */
export function missedSpeech(speech: Span[], words: Array<{ start: number; end: number }>, min = 1.6): Span[] {
  const out: Span[] = [];
  for (const [a, b] of speech) {
    let cursor = a + 0.2;
    for (const w of words) {
      if (w.end + 0.25 <= cursor) continue;
      if (w.start - 0.25 >= b) break;
      if (w.start - 0.25 - cursor >= min) out.push([cursor, w.start - 0.25]);
      cursor = Math.max(cursor, w.end + 0.25);
    }
    if (b - 0.2 - cursor >= min) out.push([cursor, b - 0.2]);
  }
  return out;
}

export async function transcribeVideo(
  file: Blob,
  language: string,
  opts: { keyterms?: string[]; split?: SplitRule; onProgress?: (label: string) => void; maxSeconds?: number } = {},
): Promise<TranscribeResult> {
  const { keyterms = [], split = { words: 3 }, onProgress } = opts;
  const choice = parseLanguageTag(language);

  let ex: ExtractedAudio;
  try { ex = await extractAudio(file, onProgress); }
  catch (e) { throw Object.assign(new Error('This browser could not read the audio in that file.'), { code: 'DECODE', cause: e }); }
  if (opts.maxSeconds && ex.durationSec > opts.maxSeconds + 1) {
    throw new Error(`This file is ${Math.ceil(ex.durationSec / 60)} min long. Your plan allows up to ${Math.round(opts.maxSeconds / 60)} min per video.`);
  }
  if (!ex.speech.length) throw new Error('No speech was found in this file.');

  const planRes = await fetch(`/api/transcribe-chunk?language=${encodeURIComponent(choice.code)}`, {
    headers: { Authorization: `Bearer ${await auth.currentUser!.getIdToken()}` },
  });
  const plan = await planRes.json().catch(() => ({} as any));
  if (!planRes.ok) throw new Error(plan.error || 'Transcription is not available right now.');

  const windows = planWindows(ex.durationSec, ex.speech, ex.energy, plan.windowSeconds);
  const pieces: Array<{ from: number; to: number; words: TimedText[] }> = [];
  let code = choice.code, engine = '', requests = 0, billed = 0, done = 0;
  let firstError: any = null, notRoman = false;
  const label = () => onProgress?.(windows.length > 1 ? `Transcribing ${Math.round((done / windows.length) * 100)}%…` : 'Transcribing…');
  label();

  const run = async (w: AudioWindow) => {
    requests++; billed += w.audioTo - w.audioFrom;
    try {
      const r = await postClip(ex, w, languageTag(code, choice.script), keyterms, false);
      engine = engine || r.engine; notRoman = notRoman || r.notRoman;
      if (code === 'auto' && r.language !== 'unknown' && r.words.length >= 4) code = r.language;
      pieces.push({ from: w.from, to: w.to, words: r.words });
    } catch (e: any) {
      if (e?.status === 401 || e?.status === 402 || e?.status === 503) throw e;
      firstError = firstError || e;
      console.warn('[transcribe] piece failed', w, e?.message);
    }
    done++; label();
  };

  // Auto-detect: settle the language on the opening, then hold every other
  // piece to it so one noisy clip cannot flip script half-way through.
  let i = 0;
  while (code === 'auto' && i < windows.length && i < 3) await run(windows[i++]);
  await pool(windows.slice(i), plan.concurrency, run);
  if (!pieces.length) throw firstError || new Error('Transcription failed.');

  let words = joinWords(pieces);
  let missed = missedSpeech(ex.speech, words);
  if (missed.length) {
    // One second look, capped so background music can never run up a bill.
    let budget = Math.max(12, ex.durationSec * 0.12);
    const again = missed.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).filter(([a, b]) => {
      const cost = Math.min(15, b - a + 1);
      if (budget < cost) return false; budget -= cost; return true;
    }).slice(0, 12);
    onProgress?.('Double-checking quiet parts…');
    const found: typeof pieces = [];
    await pool(again, plan.concurrency, async ([a, b]) => {
      const to = Math.min(b, a + 14);
      const w = { audioFrom: Math.max(0, a - 0.5), audioTo: Math.min(ex.durationSec, to + 0.5) };
      requests++; billed += w.audioTo - w.audioFrom;
      try { found.push({ from: a, to, words: (await postClip(ex, w, languageTag(code, choice.script), keyterms, true)).words }); } catch {}
    });
    const extra = joinWords(found).filter((w) => !words.some((o) => Math.min(o.end, w.end) - Math.max(o.start, w.start) > 0.05));
    words = joinWords([{ from: 0, to: ex.durationSec, words: [...words, ...extra] }]);
    missed = missedSpeech(ex.speech, words);
  }
  if (!words.length) throw new Error('No words were recognised. Check the language you picked, then try again.');

  return {
    segments: wordsToSegs(words, split),
    language: languageTag(code, choice.script),
    duration: ex.durationSec, engine, billedSeconds: billed, requests,
    measured: words.filter((w) => w.measured).length / words.length, missed, notRoman,
  };
}
