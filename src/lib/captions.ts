/**
 * Shared caption utilities — used identically by the API routes (server) and by
 * the browser orchestration, so the two can never drift apart.
 *
 * Design rule for this whole file: **nothing here is allowed to delete a word.**
 * Every function either re-times a caption or leaves it alone. Text is only ever
 * dropped when it is a verbatim duplicate of a neighbouring caption.
 */

import { AlignedWord, normToken } from './align';

export interface Caption {
  start: number;
  end: number;
  text: string;
  /** true when at least one word in this caption sat on a REAL whisper
   *  timestamp. A caption with no anchored word has interpolated timing, which
   *  is the thing to be suspicious of when captions look out of sync. */
  anchored?: boolean;
}

/** Shortest a caption may be on screen (anything briefer reads as "missing"). */
export const MIN_CAPTION = 0.35;
/** Absolute ceiling for a single caption. Generous on purpose — a caption that
 *  is too long is cosmetic; a caption cut short is a missing caption. */
export const MAX_CAPTION = 7.0;

export type Span = [number, number];

/* ── Grouping ────────────────────────────────────────────────────────────── */

const SENTENCE_END = /[.!?।॥]$/;
const CLAUSE_END = /[,;:—–]$/;

/**
 * Group timed words into Kalakar-style 1–3 word captions, breaking at
 * punctuation and natural pauses. Every word given in goes out.
 */
export function groupIntoCaptions(words: AlignedWord[], maxWords = 3): Caption[] {
  const out: Caption[] = [];
  let cur: AlignedWord[] = [];

  const flush = () => {
    if (!cur.length) return;
    out.push({
      start: cur[0].start,
      end: Math.max(cur[cur.length - 1].end, cur[0].start + 0.08),
      text: cur.map((w) => w.text).join(' ').trim(),
      anchored: cur.some((w) => w.anchored),
    });
    cur = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w || !w.text) continue;
    cur.push(w);
    const next = words[i + 1];
    const gap = next ? next.start - w.end : Infinity;
    const hardBreak = SENTENCE_END.test(w.text) || CLAUSE_END.test(w.text);
    if (!next || cur.length >= maxWords || hardBreak || gap > 0.55) flush();
  }
  flush();
  return out;
}

/* ── Normalisation ───────────────────────────────────────────────────────── */

/**
 * Put a caption list into a state the player can render: sorted,
 * non-overlapping, each on screen long enough to read, none absurdly long.
 * It never removes a caption for being "too long" or "overlapped" — only moves
 * boundaries.
 */
export function sanitizeCaptions(caps: Caption[]): Caption[] {
  const list = (caps || [])
    .map((c) => ({
      start: Math.max(0, Number(c.start) || 0),
      end: Number(c.end) || 0,
      text: (c.text || '').replace(/\s+/g, ' ').trim(),
      anchored: !!c.anchored,
    }))
    .filter((c) => c.text && isFinite(c.start) && isFinite(c.end))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  if (!list.length) return [];

  // 1) Positive length, capped at something the word count can justify.
  for (const c of list) {
    if (c.end <= c.start) c.end = c.start + MIN_CAPTION;
    const wc = c.text.split(/\s+/).filter(Boolean).length || 1;
    // Generous: a slow, drawn-out word is normal speech, so the floor is 4 s
    // regardless of word count. Only a span no speech could justify is trimmed.
    const limit = Math.min(MAX_CAPTION, Math.max(4.0, wc * 1.5 + 1.0));
    if (c.end - c.start > limit) c.end = c.start + limit;
  }

  // 2) Drop verbatim duplicates sitting on top of each other (seam / recovery
  //    overlap). Text equality is required — never time alone.
  const deduped: Caption[] = [];
  for (const c of list) {
    const key = normToken(c.text);
    const dup = deduped.some((p) => {
      const overlaps = Math.min(p.end, c.end) - Math.max(p.start, c.start) > 0;
      if (Math.abs(p.start - c.start) > 1.4 && !overlaps) return false;
      return normToken(p.text) === key;
    });
    if (!dup) deduped.push(c);
  }

  // 3) Resolve overlaps by trimming the earlier caption, never by deleting it.
  for (let i = 0; i < deduped.length - 1; i++) {
    const a = deduped[i];
    const b = deduped[i + 1];
    if (a.end > b.start) a.end = Math.max(a.start + 0.08, b.start);
  }

  // 4) Give every caption enough screen time to be readable.
  for (let i = 0; i < deduped.length; i++) {
    const c = deduped[i];
    const nextStart = i + 1 < deduped.length ? deduped[i + 1].start : Infinity;
    if (c.end - c.start < MIN_CAPTION) {
      c.end = Math.min(c.start + MIN_CAPTION, nextStart === Infinity ? c.start + MIN_CAPTION : nextStart);
      if (c.end <= c.start) c.end = c.start + 0.08;
    }
  }

  return deduped;
}

/* ── Merging / replacing ─────────────────────────────────────────────────── */

/**
 * Merge freshly recovered captions into an existing track. A candidate is
 * rejected ONLY when the same words already appear nearby in time. Time overlap
 * alone is not enough (that was the old bug: different words at the same second
 * got deleted).
 */
export function mergeCaptions(base: Caption[], incoming: Caption[], nearSeconds = 1.6): Caption[] {
  if (!incoming.length) return base;
  const out = [...base];
  for (const c of incoming) {
    const key = normToken(c.text);
    if (!key) continue;
    const mid = (c.start + c.end) / 2;
    const dup = out.some((p) => {
      const pm = (p.start + p.end) / 2;
      if (Math.abs(pm - mid) > nearSeconds) return false;
      // EXACT text match only. Substring matching used to be allowed here and it
      // silently deleted real captions: a recovered line "videos ko agar" was
      // thrown away merely because a neighbouring caption said "videos". Since
      // captions are only 1-3 words long, substring overlap between DIFFERENT
      // lines is the norm, not a duplicate — that was the "captions missing in
      // the middle" bug.
      return normToken(p.text) === key;
    });
    if (!dup) out.push(c);
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * REPLACE every caption whose midpoint falls in [a, b] with `incoming`.
 *
 * Used by the re-sync pass. Merging is wrong there: the captions being replaced
 * are not missing, they are WRONGLY TIMED, so keeping them would leave the
 * out-of-sync text on screen next to the corrected text.
 */
export function replaceSpan(caps: Caption[], a: number, b: number, incoming: Caption[]): Caption[] {
  const kept = caps.filter((c) => {
    const mid = (c.start + c.end) / 2;
    return mid < a || mid > b;
  });
  return kept.concat(incoming).sort((x, y) => x.start - y.start);
}

/* ── Coverage ────────────────────────────────────────────────────────────── */

/** Total seconds inside `spans` (assumed sorted & non-overlapping). */
export function spanSeconds(spans: Span[]): number {
  return spans.reduce((s, [a, b]) => s + Math.max(0, b - a), 0);
}

/** Merge touching/overlapping spans. */
export function mergeSpans(spans: Span[], joinGap = 0): Span[] {
  const sorted = [...spans].filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Span[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s[0] <= last[1] + joinGap) last[1] = Math.max(last[1], s[1]);
    else out.push([s[0], s[1]]);
  }
  return out;
}

/**
 * The parts of `regions` (detected speech) that no caption covers — i.e. exactly
 * the places the user sees a voice with no subtitle.
 */
export function uncoveredSpans(regions: Span[], caps: Caption[], minHole = 0.45, pad = 0.12): Span[] {
  const covered = mergeSpans(caps.map((c) => [Math.max(0, c.start - pad), c.end + pad] as Span));
  const holes: Span[] = [];
  for (const [a, b] of regions) {
    let cursor = a;
    for (const [ca, cb] of covered) {
      if (cb <= cursor) continue;
      if (ca >= b) break;
      if (ca > cursor) holes.push([cursor, Math.min(ca, b)]);
      cursor = Math.max(cursor, cb);
      if (cursor >= b) break;
    }
    if (cursor < b) holes.push([cursor, b]);
  }
  return mergeSpans(holes).filter(([a, b]) => b - a >= minHole);
}

export interface CoverageReport {
  speechSeconds: number;
  coveredSeconds: number;
  /** 0..1 */
  ratio: number;
  holes: Span[];
}

export function coverageReport(regions: Span[], caps: Caption[]): CoverageReport {
  const speech = mergeSpans(regions);
  const speechSeconds = spanSeconds(speech);
  const holes = uncoveredSpans(speech, caps, 0.3);
  const coveredSeconds = Math.max(0, speechSeconds - spanSeconds(holes));
  return {
    speechSeconds,
    coveredSeconds,
    ratio: speechSeconds > 0 ? coveredSeconds / speechSeconds : 1,
    holes,
  };
}

/* ── Sync confidence ─────────────────────────────────────────────────────── */

/**
 * Find stretches whose TIMING cannot be trusted.
 *
 * Coverage checking only finds captions that are MISSING. It cannot see captions
 * that are present but out of sync — which is what the viewer notices as "the
 * words don't match the voice". A caption is suspect when:
 *
 *   • no word in it had a real timestamp (it was interpolated), or
 *   • it is implausibly short, meaning a run of words got crammed between two
 *     anchors that were too close together.
 *
 * Contiguous suspect captions are merged into spans; only spans long enough to
 * be visible to a viewer are returned, so a single interpolated word in the
 * middle of well-anchored speech is ignored.
 */
export function suspectSpans(
  caps: Caption[],
  { joinSec = 1.5, minSpan = 2.5, minDuration = 0.22 }: { joinSec?: number; minSpan?: number; minDuration?: number } = {}
): Span[] {
  const bad = caps.filter((c) => !c.anchored || c.end - c.start < minDuration);
  if (!bad.length) return [];
  return mergeSpans(bad.map((c) => [c.start, c.end] as Span), joinSec)
    .filter(([a, b]) => b - a >= minSpan);
}

/** Clip a caption list to [a, b], keeping any caption whose midpoint is inside. */
export function clipToWindow(caps: Caption[], a: number, b: number): Caption[] {
  const out: Caption[] = [];
  for (const c of caps) {
    const mid = (c.start + c.end) / 2;
    if (mid < a - 0.001 || mid >= b) continue;
    out.push({
      start: Math.max(a, c.start),
      end: Math.min(Math.max(b, c.start + 0.08), c.end),
      text: c.text,
      anchored: c.anchored,
    });
  }
  return out;
}
