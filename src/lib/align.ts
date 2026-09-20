/**
 * Word-sequence alignment — the core of the "no missing / no drifting captions" fix.
 *
 * The problem this solves
 * ───────────────────────
 * OpenAI gives us two transcription models with opposite strengths:
 *
 *   • whisper-1            → returns WORD-LEVEL TIMESTAMPS (what the editor needs)
 *                            but under-transcribes Hindi / accented / fast /
 *                            music-backed speech. It silently returns fewer words
 *                            than were actually spoken.
 *
 *   • gpt-4o-transcribe    → hears the words whisper drops, but returns TEXT ONLY.
 *
 * So: take the ACCURATE word sequence and give it REAL timings by aligning it
 * against whisper's timed words. Matched words are "anchored" to whisper's exact
 * timestamp. Words gpt-4o heard but whisper missed are interpolated between the
 * surrounding anchors — and, critically, interpolated ONLY across time where the
 * voice-activity detector actually found a voice. Without that, a run of
 * recovered words gets smeared across music and silence too, which is what makes
 * captions slide out of sync with the speaker.
 *
 * Nothing is ever thrown away: every word either model heard gets a timestamp.
 *
 * Pure TypeScript (no Node / no DOM) so the API routes and the browser share it.
 */

export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

export interface AlignedWord {
  text: string;
  start: number;
  end: number;
  /** true when this word was matched to a real whisper timestamp */
  anchored: boolean;
}

export interface AlignResult {
  words: AlignedWord[];
  /** Timed words whisper heard that the accurate text has no counterpart for. */
  orphans: TimedWord[];
  /** 0..1 — how much of the accurate text got a real timestamp. */
  anchoredRatio: number;
}

export type Span = [number, number];

/* ── Tokenisation / normalisation ────────────────────────────────────────── */

const PUNCT_RE = /[.!?,;:।॥"'`~(){}\[\]<>+\-*/\\|@#%^&=…“”‘’—–«»¿¡]/g;

/** Normalise a word for comparison: lowercase, strip punctuation, strip
 *  zero-width joiners (very common in Devanagari/Gurmukhi text from LLMs). */
export function normToken(w: string): string {
  return (w || '')
    .toLowerCase()
    .replace(PUNCT_RE, '')
    .replace(/[​‌‍﻿]/g, '')
    .trim();
}

/** Split a transcript string into display words (punctuation kept on the word). */
export function tokenize(text: string): string[] {
  return (text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
}

/**
 * The dominant writing system of a transcript. Used to catch the language
 * mis-detection that turns English into Devanagari: if the words that came back
 * are mostly Latin letters, the audio is English no matter what whisper's
 * language field claims.
 */
export function dominantScript(text: string): 'latin' | 'devanagari' | 'han' | 'other' {
  const t = text || '';
  const latin = (t.match(/[A-Za-z]/g) || []).length;
  const dev = (t.match(/[ऀ-ॿ]/g) || []).length;
  const han = (t.match(/[一-鿿]/g) || []).length;
  const max = Math.max(latin, dev, han);
  if (max === 0) return 'other';
  if (max === han) return 'han';
  if (max === dev) return 'devanagari';
  return 'latin';
}

/* ── Fuzzy word similarity ───────────────────────────────────────────────── */

/** Levenshtein distance with an early bail-out once it exceeds `max`. */
function lev(a: string, b: string, max: number): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prev = new Array<number>(lb + 1);
  let cur = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    const t = prev;
    prev = cur;
    cur = t;
  }
  return prev[lb];
}

const SCORE_EXACT = 4;
const SCORE_FUZZY = 1;
const SCORE_MISMATCH = -3;
const SCORE_GAP = -1;

/** Alignment score for one pair of normalised tokens. */
function pairScore(a: string, b: string): number {
  if (!a || !b) return SCORE_MISMATCH;
  if (a === b) return SCORE_EXACT;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 2) return SCORE_MISMATCH;
  const maxLen = Math.max(la, lb);
  if (maxLen < 3) return SCORE_MISMATCH;
  const budget = maxLen >= 7 ? 2 : 1;
  const d = lev(a, b, budget);
  if (d > budget) return SCORE_MISMATCH;
  return 1 - d / maxLen >= 0.7 ? SCORE_FUZZY : SCORE_MISMATCH;
}

/* ── Speech-constrained time spreading ───────────────────────────────────── */

/** The parts of `speech` that fall inside [a, b]. */
function speechInside(speech: Span[] | undefined, a: number, b: number): Span[] {
  if (!speech || !speech.length) return [];
  const out: Span[] = [];
  for (const [s, e] of speech) {
    const x = Math.max(a, s);
    const y = Math.min(b, e);
    if (y - x > 0.02) out.push([x, y]);
  }
  return out;
}

/** Map a position on the concatenated speech timeline back to real time. */
function mapVirtual(spans: Span[], v: number): number {
  let acc = 0;
  for (const [s, e] of spans) {
    const d = e - s;
    if (v <= acc + d) return s + (v - acc);
    acc += d;
  }
  return spans[spans.length - 1][1];
}

/** Roughly how long a run of words takes to say (used only when unbounded). */
function estimateSpan(words: string[]): number {
  const chars = words.reduce((s, w) => s + w.length, 0);
  return Math.max(0.3, words.length * 0.28 + chars * 0.012);
}

/**
 * Lay a run of words across [a, b], weighted by character length.
 *
 * When `speech` is supplied the words are laid across ONLY the parts of [a, b]
 * that actually contain a voice. That is what stops a recovered run from being
 * smeared over a music break and dragging every later caption out of sync.
 *
 * EVERY word is emitted — if the window is too small the words are simply short.
 * (The old pipeline's `while (t < end)` loops silently discarded the tail.)
 */
function spreadRun(
  words: string[],
  a: number,
  b: number,
  speech?: Span[]
): Array<{ text: string; start: number; end: number }> {
  const out: Array<{ text: string; start: number; end: number }> = [];
  if (!words.length) return out;

  const spans = speechInside(speech, a, b);
  const speechTotal = spans.reduce((s, [x, y]) => s + (y - x), 0);
  const totalChars = words.reduce((s, w) => s + Math.max(1, w.length), 0);

  if (spans.length && speechTotal >= 0.15) {
    let acc = 0;
    for (const w of words) {
      const share = (Math.max(1, w.length) / totalChars) * speechTotal;
      // Place the word by its CENTRE, then keep it wholly inside the speech span
      // that centre falls in. Mapping start and end independently would let a
      // word straddle a pause, putting its midpoint — and therefore its caption
      // — in the middle of the silence.
      const centre = mapVirtual(spans, Math.min(speechTotal, acc + share / 2));
      const host =
        spans.find(([s, e]) => centre >= s - 1e-6 && centre <= e + 1e-6) || spans[spans.length - 1];
      const half = share / 2;
      let start = Math.max(host[0], centre - half);
      let end = Math.min(host[1], centre + half);
      if (end <= start) end = Math.min(host[1], start + 0.05);
      if (end <= start) { start = Math.max(host[0], host[1] - 0.05); end = host[1]; }
      out.push({ text: w, start, end: Math.max(end, start + 0.001) });
      acc += share;
    }
    return out;
  }

  // No voice detected in this window (or no VAD data) — fall back to uniform.
  const span = Math.max(0.001, b - a);
  let t = a;
  for (const w of words) {
    const share = (Math.max(1, w.length) / totalChars) * span;
    const e = Math.min(b, t + share);
    out.push({ text: w, start: t, end: Math.max(e, t + 0.001) });
    t = e;
  }
  out[out.length - 1].end = Math.max(out[out.length - 1].start + 0.001, b);
  return out;
}

/**
 * Public wrapper around the speech-constrained spreader, for callers that need
 * to place a run of words inside a known window (e.g. words present in whisper's
 * segment text but missing from its word list).
 */
export function spreadWordsOverSpan(
  words: string[],
  a: number,
  b: number,
  speech?: Span[]
): Array<{ text: string; start: number; end: number }> {
  return spreadRun(words, a, b, speech);
}

/* ── Alignment ───────────────────────────────────────────────────────────── */

const DIAG = 1;
const UP = 2; // consume an accurate word, no timed counterpart
const LEFT = 3; // consume a timed word, no accurate counterpart

/** Upper bound on DP cells before we fall back to unique-anchor alignment. */
const MAX_CELLS = 9_000_000;

/**
 * Align `accurate` (display words, authoritative TEXT) onto `timed`
 * (whisper words, authoritative TIMING).
 *
 * `speech` (optional) are voice-activity spans in the same time base; unmatched
 * words are only ever placed inside them.
 */
export function alignWords(
  accurate: string[],
  timed: TimedWord[],
  mediaStart = 0,
  mediaEnd?: number,
  speech?: Span[]
): AlignResult {
  const acc = accurate.filter((w) => w && w.trim());
  const tim = sanitizeTimed(timed);

  if (!acc.length) {
    return {
      words: tim.map((w) => ({ text: w.text, start: w.start, end: w.end, anchored: true })),
      orphans: [],
      anchoredRatio: tim.length ? 1 : 0,
    };
  }

  const end =
    typeof mediaEnd === 'number' && isFinite(mediaEnd)
      ? mediaEnd
      : tim.length
        ? tim[tim.length - 1].end
        : mediaStart + acc.length * 0.4;

  if (!tim.length) {
    // No timings at all — lay the accurate text over the detected speech.
    return {
      words: spreadRun(acc, mediaStart, end, speech).map((w) => ({ ...w, anchored: false })),
      orphans: [],
      anchoredRatio: 0,
    };
  }

  const n = acc.length;
  const m = tim.length;
  const normAcc = acc.map(normToken);
  const normTim = tim.map((w) => normToken(w.text));

  let match: Int32Array;
  if ((n + 1) * (m + 1) > MAX_CELLS) match = anchorFallback(normAcc, normTim);
  else match = needlemanWunsch(normAcc, normTim);

  /* Build anchors (accurate index -> real timing), enforcing monotonic time. */
  const anchorIdx: number[] = [];
  let lastTime = -Infinity;
  for (let i = 0; i < n; i++) {
    const j = match[i];
    if (j < 0) continue;
    const w = tim[j];
    if (w.start < lastTime - 0.001) { match[i] = -1; continue; }
    lastTime = w.start;
    anchorIdx.push(i);
  }

  const out: AlignedWord[] = new Array(n);

  if (!anchorIdx.length) {
    const spread = spreadRun(acc, tim[0].start, tim[tim.length - 1].end, speech);
    for (let i = 0; i < n; i++) out[i] = { ...spread[i], anchored: false };
    return { words: out, orphans: [...tim], anchoredRatio: 0 };
  }

  for (const i of anchorIdx) {
    const w = tim[match[i]];
    out[i] = { text: acc[i], start: w.start, end: Math.max(w.end, w.start + 0.05), anchored: true };
  }

  /* Leading run (before the first anchor). */
  const first = anchorIdx[0];
  if (first > 0) {
    const run = acc.slice(0, first);
    const a = Math.max(mediaStart, out[first].start - estimateSpan(run));
    const spread = spreadRun(run, a, out[first].start, speech);
    for (let i = 0; i < first; i++) out[i] = { ...spread[i], anchored: false };
  }

  /* Interior runs (between two anchors). */
  for (let k = 0; k < anchorIdx.length - 1; k++) {
    const i0 = anchorIdx[k];
    const i1 = anchorIdx[k + 1];
    if (i1 - i0 <= 1) continue;
    const run = acc.slice(i0 + 1, i1);
    const a = out[i0].end;
    const b = Math.max(a + 0.001, out[i1].start);
    const spread = spreadRun(run, a, b, speech);
    for (let i = 0; i < run.length; i++) out[i0 + 1 + i] = { ...spread[i], anchored: false };
  }

  /* Trailing run (after the last anchor). */
  const last = anchorIdx[anchorIdx.length - 1];
  if (last < n - 1) {
    const run = acc.slice(last + 1);
    const a = out[last].end;
    const b = Math.max(a + 0.001, Math.min(end, a + estimateSpan(run)));
    const spread = spreadRun(run, a, b, speech);
    for (let i = 0; i < run.length; i++) out[last + 1 + i] = { ...spread[i], anchored: false };
  }

  /* Orphans: timed words whisper produced that never matched AND that no aligned
   * word covers. Recall wins — if either model heard it, it gets a caption. */
  const used = new Set<number>();
  for (let i = 0; i < n; i++) if (match[i] >= 0) used.add(match[i]);
  const orphans: TimedWord[] = [];
  for (let j = 0; j < m; j++) {
    if (used.has(j)) continue;
    const w = tim[j];
    const mid = (w.start + w.end) / 2;
    const covered = out.some((o) => o && mid >= o.start - 0.08 && mid <= o.end + 0.08);
    if (!covered) orphans.push(w);
  }

  return {
    words: out.map((w, i) => w || { text: acc[i], start: mediaStart, end: mediaStart + 0.3, anchored: false }),
    orphans,
    anchoredRatio: anchorIdx.length / n,
  };
}

/* ── Internals ───────────────────────────────────────────────────────────── */

function sanitizeTimed(words: TimedWord[]): TimedWord[] {
  return (words || [])
    .map((w) => ({ text: (w.text || '').trim(), start: Number(w.start), end: Number(w.end) }))
    .filter((w) => w.text && isFinite(w.start) && isFinite(w.end) && w.end >= w.start)
    .sort((a, b) => a.start - b.start);
}

/** Banded global alignment. Returns accIndex -> timedIndex (-1 = unmatched). */
function needlemanWunsch(a: string[], b: string[]): Int32Array {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const band = Math.max(80, Math.ceil(Math.max(n, m) * 0.25) + Math.abs(n - m));

  const NEG = -1e9;
  let prev = new Float64Array(width).fill(NEG);
  let cur = new Float64Array(width).fill(NEG);
  const tb = new Uint8Array((n + 1) * width);

  prev[0] = 0;
  for (let j = 1; j <= Math.min(m, band); j++) {
    prev[j] = j * SCORE_GAP;
    tb[j] = LEFT;
  }

  for (let i = 1; i <= n; i++) {
    cur.fill(NEG);
    const jlo = Math.max(0, i - band);
    const jhi = Math.min(m, i + band);
    const rowOff = i * width;

    if (jlo === 0) { cur[0] = i * SCORE_GAP; tb[rowOff] = UP; }
    const ai = a[i - 1];
    for (let j = Math.max(1, jlo); j <= jhi; j++) {
      const diag = prev[j - 1] + pairScore(ai, b[j - 1]);
      const up = prev[j] + SCORE_GAP;
      const left = cur[j - 1] + SCORE_GAP;
      let best = diag;
      let dir = DIAG;
      if (up > best) { best = up; dir = UP; }
      if (left > best) { best = left; dir = LEFT; }
      cur[j] = best;
      tb[rowOff + j] = dir;
    }
    const t = prev;
    prev = cur;
    cur = t;
  }

  const match = new Int32Array(n).fill(-1);
  let i = n;
  let j = m;
  let guard = (n + m) * 2 + 16;
  while (i > 0 && j > 0 && guard-- > 0) {
    const dir = tb[i * width + j];
    if (dir === DIAG || dir === 0) {
      if (pairScore(a[i - 1], b[j - 1]) > 0) match[i - 1] = j - 1;
      i--; j--;
    } else if (dir === UP) i--;
    else j--;
  }
  return match;
}

/** Fallback for pathologically long sequences: anchor on tokens occurring exactly
 *  once in both sequences, in increasing order. */
function anchorFallback(a: string[], b: string[]): Int32Array {
  const match = new Int32Array(a.length).fill(-1);
  const countA = new Map<string, number>();
  const idxB = new Map<string, number[]>();
  for (const t of a) if (t) countA.set(t, (countA.get(t) || 0) + 1);
  for (let j = 0; j < b.length; j++) {
    const t = b[j];
    if (!t) continue;
    const arr = idxB.get(t);
    if (arr) arr.push(j);
    else idxB.set(t, [j]);
  }
  let lastJ = -1;
  for (let i = 0; i < a.length; i++) {
    const t = a[i];
    if (!t || t.length < 3) continue;
    if ((countA.get(t) || 0) !== 1) continue;
    const arr = idxB.get(t);
    if (!arr || arr.length !== 1) continue;
    const j = arr[0];
    if (j <= lastJ) continue;
    match[i] = j;
    lastJ = j;
  }
  return match;
}
