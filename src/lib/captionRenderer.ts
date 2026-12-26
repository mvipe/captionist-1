/**
 * Draws a caption at a moment in time onto a canvas.
 *
 * The editor preview and the exporter call exactly this code, so the file that
 * downloads is the thing that was on screen. (They used to be two separate
 * implementations — CSS for one, canvas for the other — and drifted apart in
 * letter spacing, shadows, wrapping, easing and word transitions.)
 */
import { segWords, type Seg } from './segments';
import { withScript, type CapStyle, type WordStyle } from './captionStyle';
import { STILL, combine, naturalDuration, sampleHold, sampleIn, type Motion } from './transitions';
import type { CustomAnimation } from './capAnim';

export interface WordBox { key: string; x: number; y: number; w: number; h: number }
export interface Layout {
  words: PlacedWord[];
  /** caption block, for the selection frame */
  box: { x: number; y: number; w: number; h: number };
  boxes: WordBox[];
  lineH: number; fs: number; cx: number; cy: number;
}
interface PlacedWord {
  key: string; text: string; st: CapStyle; ws: WordStyle; em: boolean;
  font: string; fam: string; weight: number; italic: boolean; fs: number; w: number;
  /** centre of the word before animation */
  x: number; y: number; rot: number;
  start: number; end: number; index: number; row: number; space: number;
}
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Letter spacing works everywhere except old Safari, where it is ignored. */
const setTracking = (c: Ctx, px: number) => { try { (c as any).letterSpacing = `${px}px`; } catch { /* unsupported */ } };
const fontOf = (italic: boolean, weight: number, fs: number, fam: string) => `${italic ? 'italic ' : ''}${weight} ${fs}px ${withScript(fam)}`;

export const styleFor = (seg: Seg, style: CapStyle): CapStyle => (seg.style ? { ...style, ...stripUndefined(seg.style) } : style);
function stripUndefined<T extends object>(o: T): T { const r: any = {}; for (const k in o) if ((o as any)[k] !== undefined) r[k] = (o as any)[k]; return r; }

/** One caption pixel at 720p. Follows the SHORT side, so vertical video gets a
 *  readable size instead of text almost twice as wide as the frame. */
export const unitFor = (W: number, H: number) => (H <= W ? H / 720 : (W / 720) * 1.35);

/** Poster fonts come in one weight that is already heavy, but only for Latin
 *  letters. Hindi, Tamil, … fall back to Noto, which then looked thin. */
const HEAVY = /Anton|Archivo Black|Bebas|Luckiest|Bangers|Permanent Marker/;
const NON_LATIN = /[^\u0000-\u024F\u2000-\u2BFF\p{Emoji}\uFE0F\u200D]/u;

export function layoutCaption(ctx: Ctx, seg: Seg, style: CapStyle, wordStyles: Record<string, WordStyle>, W: number, H: number): Layout {
  const st = styleFor(seg, style);
  const u = unitFor(W, H);
  const base = st.fontSize * u * 1.5;
  const toks = segWords(seg, 0);

  let words: PlacedWord[] = toks.map((tk) => {
    const ws = stripUndefined(wordStyles[tk.key] || {}) as WordStyle;
    const s = { ...st, ...ws } as CapStyle;
    const em = !!ws.emphasized;
    const upper = s.uppercase || (em && s.emUppercase);
    const italic = s.italic || (em && s.emItalic);
    let weight = em ? Math.max(s.emBold ? Math.max(s.emWeight, 700) : s.emWeight, s.bold ? 700 : 0) : s.bold ? Math.max(s.fontWeight, 700) : s.fontWeight;
    const fam = em ? s.emFont : s.fontFamily;
    if (HEAVY.test(fam) && NON_LATIN.test(tk.text)) weight = Math.max(weight, 800);
    const fs = s.fontSize * u * 1.5 * (em ? s.emSize / 8 : 1) * (ws.scale || 1);
    const font = fontOf(italic, weight, fs, fam);
    const text = upper ? tk.text.toLocaleUpperCase() : tk.text;
    ctx.font = font;
    setTracking(ctx, s.letterSpacing * u * 1.5);
    const w = ctx.measureText(text).width;
    const space = (ctx.measureText(' ').width || fs * 0.25) * 1.15;
    return { key: tk.key, text, st: s, ws, em, font, fam, weight, italic, fs, w, x: 0, y: 0, rot: 0, start: tk.start, end: tk.end, index: tk.wi, row: 0, space };
  });
  setTracking(ctx, 0);

  // A single word wider than the frame is shrunk, never cut off.
  const maxW = (W * st.boxWidth) / 100;
  words = words.map((w) => (w.w > maxW ? { ...w, fs: (w.fs * maxW) / w.w, font: fontOf(w.italic, w.weight, (w.fs * maxW) / w.w, w.fam), space: (w.space * maxW) / w.w, w: maxW } : w));

  const rows: PlacedWord[][] = [];
  const nRows = Math.max(1, seg.lines || 1);
  const per = Math.ceil(words.length / nRows) || 1;
  const usable = st.sideGap ? maxW - (W * st.sideGap) / 100 : maxW;
  for (let i = 0; i < words.length; i += per) {
    let row: PlacedWord[] = [], rw = 0;
    for (const w of words.slice(i, i + per)) {
      const add = (row.length ? w.space : 0) + w.w;
      if (row.length && rw + add > usable) { rows.push(row); row = [w]; rw = w.w; } else { row.push(w); rw += add; }
    }
    if (row.length) rows.push(row);
  }

  const rtl = /[\u0590-\u08FF]/.test(seg.text);
  const rowH = rows.map((r) => Math.max(base, ...r.map((w) => w.fs)) * Math.max(1, st.lineSpacing));
  const blockH = rowH.reduce((a, b) => a + b, 0);
  const widths = rows.map((r) => r.reduce((a, w, i) => a + w.w + (i ? w.space : 0), 0));
  const full = st.spread || st.sideGap > 0;
  const blockW = full ? maxW : Math.max(1, ...widths);
  const pad = st.background ? base * (st.bgPad / 100) : 0;

  // Keep the block inside the frame whatever X/Y says.
  const margin = 6 * u + pad;
  const clamp = (v: number, half: number, size: number) => (half * 2 + margin * 2 >= size ? size / 2 : Math.max(half + margin, Math.min(size - half - margin, v)));
  const left0 = (W * st.posX) / 100 - maxW / 2;
  const wantCx = full || st.align === 'center' ? (W * st.posX) / 100 : st.align === 'left' ? left0 + blockW / 2 : left0 + maxW - blockW / 2;
  const cx = clamp(wantCx, blockW / 2, W), cy = clamp((H * st.posY) / 100, blockH / 2, H);

  let y = cy - blockH / 2;
  rows.forEach((r, ri) => {
    const mid = y + rowH[ri] / 2; y += rowH[ri];
    const seq = rtl ? [...r].reverse() : r;
    const free = blockW - widths[ri];
    const half = Math.ceil(seq.length / 2);
    let x = full ? cx - blockW / 2 : st.align === 'left' ? cx - blockW / 2 : st.align === 'right' ? cx + blockW / 2 - widths[ri] : cx - widths[ri] / 2;
    const extra = !full || seq.length < 2 ? 0 : st.sideGap > 0 ? 0 : free / (seq.length - 1);
    if (full && seq.length === 1) x = cx - widths[ri] / 2;
    seq.forEach((w, i) => {
      if (i) x += w.space + extra;
      if (st.sideGap > 0 && seq.length > 1 && i === half) x = cx + blockW / 2 - seq.slice(half).reduce((a, q, k) => a + q.w + (k ? q.space : 0), 0);
      w.x = x + w.w / 2 + ((w.ws.dx || 0) * W) / 100; w.y = mid + ((w.ws.dy || 0) * H) / 100; w.row = ri;
      x += w.w;
    });
  });

  // Curve: bend each row around a circle, words and letters alike.
  if (st.arc) {
    const theta = (Math.abs(st.arc) / 100) * Math.PI * 0.9;
    const R = Math.max(blockW, base * 2) / Math.max(0.05, theta), dir = st.arc > 0 ? 1 : -1;
    words.forEach((w) => { const a = (w.x - cx) / R; w.y += dir * R * (1 - Math.cos(a)) - dir * R * (1 - Math.cos(theta / 2)) * 0.5; w.x = cx + R * Math.sin(a); w.rot = dir * a; });
  }

  return {
    words, lineH: rowH[0] || base, fs: base, cx, cy,
    box: { x: cx - blockW / 2 - pad, y: cy - blockH / 2 - pad * 0.7, w: blockW + pad * 2, h: blockH + pad * 1.4 },
    boxes: words.map((w) => ({ key: w.key, x: w.x - w.w / 2, y: w.y - w.fs * 0.6, w: w.w, h: w.fs * 1.2 })),
  };
}

/* ── colour helpers ────────────────────────────────────────────────────────── */

const hexA = (hex: string, a: number) => {
  let h = (hex || '#000000').replace('#', '');
  if (/^rgba?\(/i.test(hex)) return hex;
  if (h.length === 3) h = h.split('').map((x) => x + x).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
};
const luma = (hex: string) => { const n = parseInt((hex || '#fff').replace('#', '').slice(0, 6), 16) || 0; return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };

/** Split into what a reader sees as letters, so Devanagari vowel signs and
 *  conjuncts are never torn apart by typing or letter boxes. */
const letters = (() => {
  const seg = typeof Intl !== 'undefined' && (Intl as any).Segmenter ? new (Intl as any).Segmenter(undefined, { granularity: 'grapheme' }) : null;
  return (s: string): string[] => (seg ? Array.from(seg.segment(s), (x: any) => x.segment) : Array.from(s));
})();

const SHUFFLE = ["'Anton', sans-serif", "'Playfair Display', serif", "'Bebas Neue', sans-serif", "'Permanent Marker', cursive", "'Poppins', sans-serif", "'Luckiest Guy', cursive"];

function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath(); c.moveTo(x + k, y); c.arcTo(x + w, y, x + w, y + h, k); c.arcTo(x + w, y + h, x, y + h, k); c.arcTo(x, y + h, x, y, k); c.arcTo(x, y, x + w, y, k); c.closePath();
}

/* ── timing ────────────────────────────────────────────────────────────────── */

/** Length of an entrance: its natural pace, never longer than the caption. */
function pace(st: CapStyle, id: string | undefined, available: number, customs: CustomAnimation[]): number {
  const n = naturalDuration(id, customs);
  if (!n) return 0;
  const want = st.speedMode === 'manual' ? n * Math.pow(2.2, (70 - st.speed) / 40) : n;
  return Math.min(want, Math.max(0.08, available * 0.6));
}

function phase(st: CapStyle, ids: { in?: string; hold?: string; out?: string }, start: number, end: number, t: number, index: number, customs: CustomAnimation[]): Motion | null {
  let m: Motion | null = null;
  const add = (x: Motion | null) => { if (x) m = m ? combine(m, x) : x; };
  const dIn = pace(st, ids.in, end - start, customs), dOut = pace(st, ids.out, end - start, customs);
  if (dIn && t < start + dIn) add(sampleIn(ids.in, (t - start) / dIn, customs));
  if (dOut && t > end - dOut) add(sampleIn(ids.out, (end - t) / dOut, customs));
  if (ids.hold && ids.hold !== 'none') add(sampleHold(ids.hold, t - start, index));
  return m;
}

/* ── drawing ───────────────────────────────────────────────────────────────── */

export interface DrawOptions {
  customs?: CustomAnimation[];
  /** which layer to draw when captions can sit behind the person */
  layer?: 'all' | 'behind' | 'front';
  /** show the caption complete and at rest (editor, while paused) */
  settled?: boolean;
}

/** Is this caption on screen at t? End is exclusive so two captions that touch
 *  can never both match (that flashed the previous one for a frame). */
export function activeIndex(segs: Seg[], t: number): number {
  let lo = 0, hi = segs.length - 1, at = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (segs[mid].start <= t) { at = mid; lo = mid + 1; } else hi = mid - 1; }
  return at >= 0 && t < segs[at].end ? at : -1;
}

function drawWord(ctx: Ctx, w: PlacedWord, m: Motion, u: number, t: number) {
  const st = w.st;
  const alpha = Math.max(0, Math.min(1, m.opacity));
  if (alpha <= 0.003 || m.reveal <= 0) return;
  ctx.save();
  ctx.translate(w.x + m.tx * u + m.txEm * w.fs + m.txPct * w.w, w.y + m.ty * u + m.tyEm * w.fs + m.tyPct * w.fs * 1.2);
  const rot = w.rot + (m.rot * Math.PI) / 180;
  if (rot) ctx.rotate(rot);
  if (m.sx !== 1 || m.sy !== 1) ctx.scale(m.sx || 0.001, m.sy || 0.001);
  ctx.globalAlpha *= alpha;
  const blur = m.blur * u + m.blurEm * w.fs;
  if (blur > 0.3) { try { ctx.filter = `blur(${blur.toFixed(2)}px)`; } catch { /* old Safari */ } }

  const fam = m.font >= 0 ? SHUFFLE[m.font % SHUFFLE.length] : '';
  let fs = w.fs;
  if (fam) { ctx.font = fontOf(false, 700, fs, fam); const fw = ctx.measureText(w.text).width; if (fw > w.w * 1.15) fs *= (w.w * 1.15) / fw; }
  ctx.font = fam ? fontOf(false, 700, fs, fam) : w.font;
  const tracking = st.letterSpacing * u * 1.5 + m.track * fs;
  setTracking(ctx, tracking);
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';

  let text = w.text;
  const width = m.track || fam ? ctx.measureText(text).width : w.w;
  const x = -width / 2;
  if (m.reveal < 1) { const ls = letters(text); text = ls.slice(0, Math.ceil(ls.length * m.reveal)).join(''); }

  const speaking = t >= w.start && t < w.end;
  let c1 = w.em ? st.emColor : st.color, c2 = w.em ? st.emColor2 : st.color2;
  let grad = w.em ? st.emColorMode === 'gradient' : st.colorMode === 'gradient';
  const boxed = (w.em && st.emphasisMode === 'spotlight') || (st.karaoke === 'box' && speaking);
  if (st.karaoke === 'fade' && t < w.start) ctx.globalAlpha *= 0.35;
  if (boxed) {
    const bg = st.karaoke === 'box' && speaking ? st.karaokeColor : c1;
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = bg; rr(ctx, x - fs * 0.14, -fs * 0.6, width + fs * 0.28, fs * 1.2, fs * 0.18); ctx.fill();
    c1 = luma(bg) > 0.55 ? '#000000' : '#FFFFFF'; grad = false;
  } else if (st.karaoke === 'color' && speaking) { c1 = st.karaokeColor; grad = false; }

  let fill: string | CanvasGradient = c1;
  if (grad) { const g = ctx.createLinearGradient(x, 0, x + width, 0); g.addColorStop(0, c1); g.addColorStop(1, c2); fill = g; }
  if (!Number.isNaN(m.hue)) fill = `hsl(${m.hue} 95% 62%)`;

  if (st.letterBoxes) {
    let lx = x;
    ctx.save(); ctx.shadowColor = 'transparent'; ctx.fillStyle = w.em ? st.emColor === st.letterBoxColor ? st.emColor2 : (luma(st.emColor) > 0.35 ? st.emColor : st.letterBoxColor) : st.letterBoxColor;
    for (const ch of letters(text)) { const cw = ctx.measureText(ch).width; rr(ctx, lx + tracking * 0.1, -fs * 0.58, Math.max(1, cw - tracking * 0.2), fs * 1.16, fs * 0.1); ctx.fill(); lx += cw; }
    ctx.restore();
  }

  const glow = !boxed && (st.glow || (w.em && st.emGlow));
  const outline = st.textStroke && !boxed ? (st.strokeWidth / 100) * fs : 0;

  // 3D depth: stacked copies behind the face.
  if (st.depth && !boxed) {
    const n = Math.max(1, Math.round((st.depthSize / 100) * fs));
    ctx.fillStyle = st.depthColor; ctx.strokeStyle = st.depthColor; ctx.lineWidth = outline * 2;
    const stepPx = Math.max(1, n / 14);
    for (let d = n; d > 0; d -= stepPx) { if (outline) ctx.strokeText(text, x + d * 0.6, d); ctx.fillText(text, x + d * 0.6, d); }
  }
  if (glow) {
    const gc = (w.em && st.emGlow && st.emGlowColor) || st.glowColor || (typeof fill === 'string' ? fill : c1);
    ctx.save(); ctx.shadowColor = gc; ctx.fillStyle = fill;
    for (const k of [1, 0.45]) { ctx.shadowBlur = st.glowSize * u * k; ctx.fillText(text, x, 0); }
    ctx.restore();
  } else if (st.dropShadow && !boxed) {
    ctx.shadowColor = hexA(st.shadowColor, st.shadowOpacity / 100);
    ctx.shadowBlur = st.shadowBlur * u; ctx.shadowOffsetX = st.shadowX * u; ctx.shadowOffsetY = st.shadowY * u;
  }
  if (outline) { ctx.strokeStyle = st.strokeColor; ctx.lineWidth = outline * 2; ctx.strokeText(text, x, 0); ctx.shadowColor = 'transparent'; }
  if (m.split) {
    const d = m.split * fs; ctx.save(); ctx.globalAlpha *= 0.75; ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#ff0044'; ctx.fillText(text, x - d, 0); ctx.fillStyle = '#00e5ff'; ctx.fillText(text, x + d, 0); ctx.restore();
  }
  ctx.fillStyle = fill; ctx.fillText(text, x, 0);
  if (st.underline || (w.em && st.emUnderline)) {
    ctx.shadowColor = 'transparent'; ctx.fillStyle = fill; rr(ctx, x, fs * 0.48, width * Math.min(1, m.reveal), Math.max(1.5, fs * 0.07), fs * 0.04); ctx.fill();
  }
  setTracking(ctx, 0);
  ctx.restore();
}

/** Draw one caption at time `t`. Returns its layout for hit-testing. */
export function drawCaption(ctx: Ctx, seg: Seg, style: CapStyle, wordStyles: Record<string, WordStyle>, W: number, H: number, t: number, opts: DrawOptions = {}, layout = layoutCaption(ctx, seg, style, wordStyles, W, H)): Layout {
  const customs = opts.customs || [], layer = opts.layer || 'all', settled = !!opts.settled;
  const st = styleFor(seg, style);
  const u = unitFor(W, H);
  const line = settled ? null : phase(st, { in: st.transition, hold: st.holdTransition, out: st.outTransition }, seg.start, seg.end, t, 0, customs);
  const lm = line || STILL;
  const typing = lm.reveal < 1;
  const total = layout.words.reduce((a, w) => a + letters(w.text).length, 0) || 1;

  ctx.save();
  if (line) {
    ctx.translate(layout.cx + lm.tx * u + lm.txEm * layout.fs + lm.txPct * layout.box.w, layout.cy + lm.ty * u + lm.tyEm * layout.fs + lm.tyPct * layout.box.h);
    if (lm.rot) ctx.rotate((lm.rot * Math.PI) / 180);
    ctx.scale(lm.sx || 0.001, lm.sy || 0.001);
    ctx.translate(-layout.cx, -layout.cy);
  }
  ctx.globalAlpha = Math.max(0, Math.min(1, lm.opacity));
  const lineBlur = lm.blur * u + lm.blurEm * layout.fs;

  if (st.background && layer !== (st.behind ? 'front' : 'behind')) {
    ctx.save();
    if (lineBlur > 0.3) { try { ctx.filter = `blur(${lineBlur}px)`; } catch { /* */ } }
    ctx.fillStyle = st.bgColor; const b = layout.box;
    rr(ctx, b.x, b.y, b.w, b.h, (st.bgRadius / 100) * layout.fs * 1.6); ctx.fill(); ctx.restore();
  }

  let seen = 0;
  for (const w of layout.words) {
    const behind = !!w.st.behind;
    const n = letters(w.text).length;
    const before = seen; seen += n;
    if (layer !== 'all' && (layer === 'behind') !== behind) continue;

    const appear = st.layout === 'splash' ? w.start : seg.start;
    if (!settled && st.layout === 'splash' && t < w.start - 0.001) continue;      // not spoken yet
    const pick = (em: string, all: string) => (w.em && em ? em : all);
    const own = settled ? null : phase(w.st, { in: pick(w.st.emTransition, w.st.wordTransition), hold: pick(w.st.emHold, w.st.wordHold), out: pick(w.st.emOut, w.st.wordOut) }, st.layout === 'splash' ? w.start : Math.max(appear, w.st.wordTransition !== 'none' || w.em && w.st.emTransition ? w.start : appear), seg.end, t, w.index, customs);
    // A word with its own entrance waits for its moment even in "all together".
    if (!settled && st.layout !== 'splash' && t < w.start && pick(w.st.emTransition, w.st.wordTransition) && pick(w.st.emTransition, w.st.wordTransition) !== 'none') continue;
    let m = own || STILL;
    if (typing) m = { ...m, reveal: Math.min(m.reveal, Math.max(0, Math.min(1, (lm.reveal * total - before) / n))) };
    if (lineBlur || lm.track || lm.split || !Number.isNaN(lm.hue) || lm.font >= 0) m = { ...m, blurEm: m.blurEm + lineBlur / w.fs, track: m.track + lm.track, split: Math.max(m.split, lm.split), hue: Number.isNaN(m.hue) ? lm.hue : m.hue, font: m.font >= 0 ? m.font : lm.font };
    drawWord(ctx, w, m, u, t);
  }
  ctx.restore();
  return layout;
}

/** Make sure every font used is really loaded before the first exported frame. */
export async function loadCaptionFonts(segs: Seg[], style: CapStyle, wordStyles: Record<string, WordStyle>): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const want = new Set<string>();
  const sample = segs.map((s) => s.text).join(' ').slice(0, 4000) + 'ABCabc123';
  const note = (s: Partial<CapStyle>) => {
    const m = { ...style, ...s };
    want.add(fontOf(m.italic, m.bold ? Math.max(700, m.fontWeight) : m.fontWeight, 40, m.fontFamily));
    want.add(fontOf(m.emItalic || m.italic, m.emBold ? Math.max(700, m.emWeight) : m.emWeight, 40, m.emFont));
  };
  if (NON_LATIN.test(sample)) want.add(fontOf(false, 800, 40, style.fontFamily));
  note({}); segs.forEach((s) => s.style && note(s.style as any)); Object.values(wordStyles).forEach((w) => (w.fontFamily || w.emFont) && note(w));
  await Promise.race([Promise.all(Array.from(want, (x) => document.fonts.load(x, sample).catch(() => []))), new Promise((r) => setTimeout(r, 8000))]);
}
