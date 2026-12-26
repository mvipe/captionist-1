/**
 * Caption lines: timing, splitting, text edits and subtitle files.
 *
 * Pure functions with no React and no DOM, shared by the editor, the exporter
 * and the tests. The rule throughout: a word that was given a real timestamp by
 * the speech engine keeps it through every split, merge, shift and spelling fix.
 */

export interface Seg {
  id: number;
  start: number;
  end: number;
  text: string;
  /** [start, end] of each word, in video time. Present when the engine measured
   *  them; dropped only when an edit changes how many words there are. */
  wt?: Array<[number, number]>;
  style?: Record<string, any>;
  /** Rows this caption is laid out on (Caption Tools → Lines). */
  lines?: number;
}

export interface WordTok { text: string; start: number; end: number; wi: number; segIdx: number; key: string }

const splitWords = (t: string) => (t || '').split(/\s+/).filter(Boolean);
const validWt = (s: Seg, n: number) => Array.isArray(s.wt) && s.wt.length === n;

/** Share a time span between words by length — only used when nothing was measured. */
function estimate(words: string[], start: number, end: number): Array<[number, number]> {
  const total = words.reduce((a, w) => a + w.length, 0) || 1;
  const dur = Math.max(0.12, end - start);
  let t = start;
  return words.map((w) => { const d = (w.length / total) * dur; const r: [number, number] = [t, t + d]; t += d; return r; });
}

export const wordTimes = (s: Seg): Array<[number, number]> => {
  const words = splitWords(s.text);
  return validWt(s, words.length) ? s.wt! : estimate(words, s.start, s.end);
};

export function segWords(seg: Seg, segIdx: number): WordTok[] {
  const words = splitWords(seg.text);
  const times = wordTimes(seg);
  return words.map((text, wi) => ({ text, start: times[wi][0], end: times[wi][1], wi, segIdx, key: `${seg.id}:${wi}` }));
}

/** Highest id in use + 1, so new captions never collide with a style key. */
export const nextId = (segs: Seg[]) => segs.reduce((m, s) => Math.max(m, Number(s.id) || 0), 0) + 1;

/* ── Styles follow their words ─────────────────────────────────────────────
 * Per-word styles are stored under "<caption id>:<word index>". Splitting or
 * deleting changes both, and the old code left the styles behind: emphasis
 * vanished or jumped to the wrong word after every re-split. */
export type WordStyles = Record<string, Record<string, any>>;
export interface Track { segs: Seg[]; styles: WordStyles }

interface FlatWord { text: string; start: number; end: number; measured: boolean; style?: Record<string, any>; src: Seg }

function flatten(seg: Seg, styles: WordStyles): FlatWord[] {
  const measured = validWt(seg, splitWords(seg.text).length);
  return segWords(seg, 0).map((w) => ({ text: w.text, start: w.start, end: w.end, measured, style: styles[w.key], src: seg }));
}

function rebuild(groups: FlatWord[][], from: number, lines: number, styles: WordStyles, outerEnd: (i: number) => number | undefined): Seg[] {
  return groups.map((g, i) => {
    const id = from + i;
    g.forEach((w, wi) => { if (w.style) styles[`${id}:${wi}`] = w.style; });
    const start = g[0].start;
    const end = outerEnd(i) ?? g[g.length - 1].end;
    const seg: Seg = { id, start, end: Math.max(end, start + 0.05), text: g.map((w) => w.text).join(' '), lines };
    if (g[0].src.style) seg.style = g[0].src.style;
    if (g.every((w) => w.measured)) seg.wt = g.map((w) => [w.start, w.end]);
    return seg;
  });
}

export type SplitRule = { words: number } | { chars: number };

const SENTENCE_END = /[.!?।॥؟۔]["'”’)]*$/;

/** Group words into captions: a size limit, plus natural breaks at sentence
 *  ends and pauses so a caption never straddles two thoughts. */
export function groupWords<T extends { text: string; start: number; end: number }>(words: T[], rule: SplitRule, lines = 1, pause = 0.6): T[][] {
  const out: T[][] = [];
  let cur: T[] = []; let chars = 0;
  const max = 'words' in rule ? Math.max(1, rule.words) * lines : Infinity;
  const maxChars = 'chars' in rule ? Math.max(6, rule.chars) * lines : Infinity;
  for (const w of words) {
    const prev = cur[cur.length - 1];
    if (prev && (cur.length >= max || chars + 1 + w.text.length > maxChars || SENTENCE_END.test(prev.text) || w.start - prev.end > pause)) {
      out.push(cur); cur = []; chars = 0;
    }
    chars += (cur.length ? 1 : 0) + w.text.length;
    cur.push(w);
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Caption Tools → Apply split. Works across existing captions in BOTH
 *  directions: 3 → 1 word, and 1 → 3 words (which the old version could not do). */
export function resplit(track: Track, rule: SplitRule, lines = 1): Track {
  const styles: WordStyles = {};
  const segs: Seg[] = [];
  let id = nextId(track.segs);
  // A caption with its own style is a boundary, so its look never bleeds into neighbours.
  let run: Seg[] = [];
  const flush = () => {
    if (!run.length) return;
    const words = run.flatMap((s) => flatten(s, track.styles));
    if (words.length) {
      const built = rebuild(groupWords(words, rule, lines), id, lines, styles, () => undefined);
      id += built.length; segs.push(...built);
    }
    run = [];
  };
  for (const s of [...track.segs].sort((a, b) => a.start - b.start)) {
    const key = s.style ? JSON.stringify(s.style) : '';
    const prevKey = run[0]?.style ? JSON.stringify(run[0].style) : '';
    if (run.length && key !== prevKey) flush();
    run.push(s);
  }
  flush();
  return { segs: holdOver(segs), styles };
}

/** Keep a caption on screen through tiny pauses instead of blinking. */
export function holdOver(segs: Seg[], maxGap = 0.35, minDur = 0.3): Seg[] {
  return segs.map((s, i) => {
    const next = segs[i + 1]?.start ?? Infinity;
    let end = s.end;
    if (next - end > 0 && next - end <= maxGap) end = next;
    if (end - s.start < minDur) end = Math.min(next, s.start + minDur);
    if (end > next) end = Math.max(s.start + 0.05, next);
    return end === s.end ? s : { ...s, end };
  });
}

/** Cut one caption in two before word `at`. */
export function splitAt(track: Track, index: number, at: number): Track {
  const seg = track.segs[index];
  const words = seg ? flatten(seg, track.styles) : [];
  if (at <= 0 || at >= words.length) return track;
  const styles = { ...track.styles };
  words.forEach((_, i) => delete styles[`${seg.id}:${i}`]);
  const parts = rebuild([words.slice(0, at), words.slice(at)], nextId(track.segs), seg.lines || 1, styles, (i) => (i === 1 ? seg.end : undefined));
  return { segs: [...track.segs.slice(0, index), ...parts, ...track.segs.slice(index + 1)], styles };
}

/** Join captions [a..b] into one. */
export function mergeRange(track: Track, a: number, b: number): Track {
  if (b <= a || !track.segs[a] || !track.segs[b]) return track;
  const run = track.segs.slice(a, b + 1);
  const words = run.flatMap((s) => flatten(s, track.styles));
  const styles = { ...track.styles };
  run.forEach((s) => splitWords(s.text).forEach((_, i) => delete styles[`${s.id}:${i}`]));
  const [seg] = rebuild([words], nextId(track.segs), run[0].lines || 1, styles, () => run[run.length - 1].end);
  return { segs: [...track.segs.slice(0, a), seg, ...track.segs.slice(b + 1)], styles };
}

/** Change a caption's text. Fixing a spelling keeps every word's timing; adding
 *  or removing words keeps the timing of the words that did not change. */
export function editText(s: Seg, text: string): Seg {
  const words = splitWords(text);
  const old = splitWords(s.text);
  if (!validWt(s, old.length)) return { ...s, text };
  if (words.length === old.length) return { ...s, text };
  if (!words.length) { const { wt: _drop, ...rest } = s; return { ...rest, text }; }
  let head = 0;
  while (head < words.length && head < old.length && words[head] === old[head]) head++;
  let tail = 0;
  while (tail < words.length - head && tail < old.length - head && words[words.length - 1 - tail] === old[old.length - 1 - tail]) tail++;
  const wt = s.wt!.map(([a, b]) => [a, b] as [number, number]);
  const middle = words.slice(head, words.length - tail);
  let from = head ? wt[head - 1][1] : s.start;
  let to = tail ? wt[old.length - tail][0] : s.end;
  // No gap for the new words: share the time of the word next to them.
  if (middle.length && to - from < 0.08 * middle.length) {
    if (head) { const w = wt[head - 1]; w[1] = from = w[0] + (w[1] - w[0]) / (middle.length + 1); }
    else if (tail) { const w = wt[old.length - tail]; w[0] = to = w[1] - (w[1] - w[0]) / (middle.length + 1); }
  }
  return { ...s, text, wt: [...wt.slice(0, head), ...(middle.length ? estimate(middle, from, to) : []), ...(tail ? wt.slice(old.length - tail) : [])] };
}

/** Remove the characters matched by `re`, dropping words that become empty. */
export function stripChars(track: Track, re: RegExp): Track {
  const styles: WordStyles = {};
  const segs: Seg[] = [];
  for (const s of track.segs) {
    const kept = flatten(s, track.styles).map((w) => ({ ...w, text: w.text.replace(re, '') })).filter((w) => w.text.trim());
    if (!kept.length) continue;
    kept.forEach((w, i) => { if (w.style) styles[`${s.id}:${i}`] = w.style; });
    const { wt: _drop, ...rest } = s;
    segs.push({ ...rest, text: kept.map((w) => w.text).join(' '), ...(kept.every((w) => w.measured) ? { wt: kept.map((w) => [w.start, w.end] as [number, number]) } : {}) });
  }
  return { segs, styles };
}

export function moveSeg(s: Seg, dt: number): Seg {
  return { ...s, start: s.start + dt, end: s.end + dt, ...(s.wt ? { wt: s.wt.map(([a, b]) => [a + dt, b + dt] as [number, number]) } : {}) };
}

/** Drag a caption's edge: words are stretched to fit so highlights stay inside. */
export function retime(s: Seg, start: number, end: number): Seg {
  if (!s.wt || !s.wt.length) return { ...s, start, end };
  const a0 = s.start, d0 = Math.max(0.001, s.end - s.start), k = (end - start) / d0;
  return { ...s, start, end, wt: s.wt.map(([a, b]) => [start + (a - a0) * k, start + (b - a0) * k] as [number, number]) };
}

/** Shift everything. Works from the untouched originals, so sliding to −5 s and
 *  back to 0 returns every caption to where it was. */
export function delayAll(segs: Seg[], dt: number): Seg[] {
  return segs.map((s) => {
    const m = moveSeg(s, dt);
    if (m.start >= 0) return m;
    return { ...m, start: 0, end: Math.max(0.05, m.end), ...(m.wt ? { wt: m.wt.map(([a, b]) => [Math.max(0, a), Math.max(0, b)] as [number, number]) } : {}) };
  });
}

/** Extend each caption to the next one's start (does not move any start time,
 *  which the old version did — that made captions appear before the word). */
export function closeGaps(segs: Seg[]): Seg[] {
  const s = [...segs].sort((a, b) => a.start - b.start);
  return s.map((x, i) => (s[i + 1] && s[i + 1].start > x.end ? { ...x, end: s[i + 1].start } : x));
}

export function findReplace(segs: Seg[], find: string, replace: string, opts: { matchCase?: boolean; wholeWord?: boolean } = {}): { segs: Seg[]; count: number } {
  if (!find) return { segs, count: 0 };
  const esc = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // \b only understands Latin letters; look-arounds work for every script.
  const re = new RegExp(opts.wholeWord ? `(?<![\\p{L}\\p{M}\\p{N}])${esc}(?![\\p{L}\\p{M}\\p{N}])` : esc, opts.matchCase ? 'gu' : 'giu');
  let count = 0;
  const out = segs.map((s) => {
    let hits = 0;
    const text = s.text.replace(re, () => { hits++; return replace; });
    if (!hits) return s;
    count += hits;
    return editText(s, text.replace(/\s+/g, ' ').trim());
  }).filter((s) => s.text);
  return { segs: out, count };
}

/* ── Sentences (for translation) ───────────────────────────────────────────── */

export interface Sentence { from: number; to: number; text: string; start: number; end: number }

/** Rejoin 1–3 word captions into sentences: fragments translate badly. */
export function toSentences(segs: Seg[], maxWords = 24, pause = 0.9): Sentence[] {
  const out: Sentence[] = [];
  let cur: Sentence | null = null;
  segs.forEach((s, i) => {
    if (cur && (SENTENCE_END.test(cur.text) || s.start - cur.end > pause || splitWords(cur.text).length >= maxWords)) { out.push(cur); cur = null; }
    if (!cur) cur = { from: i, to: i, text: s.text, start: s.start, end: s.end };
    else { cur.to = i; cur.text += ` ${s.text}`; cur.end = s.end; }
  });
  if (cur) out.push(cur);
  return out;
}

/** Lay translated sentences back over the time their originals occupied. */
export function fromSentences(sentences: Sentence[], translated: string[], rule: SplitRule, lines = 1): Seg[] {
  const segs: Seg[] = [];
  sentences.forEach((sn, i) => {
    let words = splitWords(translated[i] || sn.text);
    // Chinese/Japanese/Thai have no spaces: cut into short readable pieces.
    if (words.length === 1 && words[0].length > 12 && /[\u0E00-\u0E7F\u3040-\u30FF\u3400-\u9FFF\u1780-\u17FF\u0E80-\u0EFF\u1000-\u109F]/.test(words[0])) {
      words = Array.from(words[0]).reduce<string[]>((a, ch) => { if (!a.length || a[a.length - 1].length >= 8) a.push(ch); else a[a.length - 1] += ch; return a; }, []);
    }
    const times = estimate(words, sn.start, sn.end);
    const toks = words.map((text, k) => ({ text, start: times[k][0], end: times[k][1] }));
    for (const g of groupWords(toks, rule, lines)) {
      segs.push({ id: segs.length + 1, start: g[0].start, end: g[g.length - 1].end, text: g.map((w) => w.text).join(' '), lines });
    }
  });
  return holdOver(segs);
}

/* ── Building captions from engine words ───────────────────────────────────── */

export function wordsToSegs(words: Array<{ text: string; start: number; end: number; measured?: boolean }>, rule: SplitRule = { words: 3 }): Seg[] {
  const segs = groupWords(words, rule).map((g, i): Seg => ({
    id: i + 1, start: g[0].start, end: Math.max(g[g.length - 1].end, g[0].start + 0.05), text: g.map((w) => w.text).join(' '),
    ...(g.every((w) => w.measured !== false) ? { wt: g.map((w) => [w.start, w.end] as [number, number]) } : {}),
  }));
  return holdOver(segs);
}

/* ── Files ─────────────────────────────────────────────────────────────────── */

/** Rounds to whole milliseconds FIRST. Rounding each part separately turned
 *  1.9996 s into 00:00:01,999 in one place and 00:00:01,1000 in another. */
function stamp(t: number, sep: ',' | '.'): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`;
}
export const buildSrt = (s: Seg[]) => s.map((x, i) => `${i + 1}\r\n${stamp(x.start, ',')} --> ${stamp(x.end, ',')}\r\n${x.text}\r\n`).join('\r\n');
export const buildVtt = (s: Seg[]) => `WEBVTT\n\n${s.map((x) => `${stamp(x.start, '.')} --> ${stamp(x.end, '.')}\n${x.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}\n`).join('\n')}`;

/** Transcript as paragraphs: a new one after a long pause. */
export function paragraphs(segs: Seg[]): Array<{ start: number; text: string }> {
  const out: Array<{ start: number; text: string; end: number }> = [];
  for (const sn of toSentences(segs, 40, 1.2)) {
    const last = out[out.length - 1];
    if (last && sn.start - last.end < 1.2 && last.text.length < 420) { last.text += ` ${sn.text}`; last.end = sn.end; }
    else out.push({ start: sn.start, text: sn.text, end: sn.end });
  }
  return out;
}

/** Read an .srt or .vtt file (used by "import subtitles"). */
export function parseSubtitles(raw: string): Seg[] {
  const toSec = (h: string | undefined, m: string, s: string, ms: string) => Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
  const T = '(?:(\\d+):)?(\\d{1,2}):(\\d{2})[,.](\\d{1,3})';
  const re = new RegExp(`${T}\\s*-->\\s*${T}`);
  const segs: Seg[] = [];
  for (const block of raw.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const i = lines.findIndex((l) => re.test(l));
    if (i < 0) continue;
    const m = lines[i].match(re)!;
    const text = lines.slice(i + 1).join(' ').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    const start = toSec(m[1], m[2], m[3], m[4]), end = toSec(m[5], m[6], m[7], m[8]);
    if (text && end > start) segs.push({ id: segs.length + 1, start, end, text });
  }
  return segs.sort((a, b) => a.start - b.start);
}
