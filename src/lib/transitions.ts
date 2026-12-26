/**
 * Every built-in transition, as motion data.
 *
 *   IN    how a caption or word arrives
 *   HOLD  what it does while on screen
 *   OUT   how it leaves — any IN, played backwards
 *
 * The preview and the exporter both read these, so they cannot disagree.
 */
import {
  NEUTRAL, sampleTrack, extractKeyframeBlocks, parseKeyframeBody, isCustomAnim, customAnimDocId,
  type AnimSample, type AnimStop, type AnimTrack, type CustomAnimation,
} from './capAnim';

export interface Motion extends AnimSample {
  /** 0..1 share of the letters that are showing (typing effects) */
  reveal: number;
  /** extra letter spacing, em */
  track: number;
  /** colour rotation in degrees; NaN = leave the colour alone */
  hue: number;
  /** red/cyan split, em */
  split: number;
  /** pick a different font (Font Shuffle), -1 = no */
  font: number;
}
export const STILL: Motion = { ...NEUTRAL, reveal: 1, track: 0, hue: NaN, split: 0, font: -1 };

export interface TransitionDef { id: string; name: string; group: string }

type InDef = TransitionDef & { dur: number; track?: AnimTrack; fn?: (p: number) => Partial<Motion> };
const tr = (ease: AnimTrack['ease'], ...stops: AnimStop[]): AnimTrack => ({ ease, stops });
const S = (p: number, x: Omit<AnimStop, 'p'>): AnimStop => ({ p, ...x });
const step = (p: number, at: number[]) => at.reduce((k, x, i) => (p >= x ? i : k), 0);

const INS: InDef[] = [
  { id: 'fade', name: 'Fade', group: 'Basic', dur: 0.3, track: tr('ease', S(0, { opacity: 0 }), S(1, { opacity: 1 })) },
  { id: 'pop', name: 'Pop', group: 'Basic', dur: 0.36, track: tr('ease', S(0, { opacity: 0, sx: 0.4, sy: 0.4 }), S(0.6, { opacity: 1, sx: 1.14, sy: 1.14 }), S(1, { opacity: 1 })) },
  { id: 'zoom', name: 'Zoom', group: 'Basic', dur: 0.35, track: tr('ease', S(0, { opacity: 0, sx: 1.7, sy: 1.7 }), S(1, { opacity: 1 })) },
  { id: 'scale', name: 'Scale', group: 'Basic', dur: 0.35, track: tr('ease', S(0, { opacity: 0, sx: 0.55, sy: 0.55 }), S(1, { opacity: 1 })) },
  { id: 'slideup', name: 'Slide Up', group: 'Slide', dur: 0.4, track: tr('ease', S(0, { opacity: 0, tyEm: 1 }), S(1, { opacity: 1, tyEm: 0 })) },
  { id: 'slidedown', name: 'Slide Down', group: 'Slide', dur: 0.4, track: tr('ease', S(0, { opacity: 0, tyEm: -1 }), S(1, { opacity: 1, tyEm: 0 })) },
  { id: 'slideleft', name: 'Slide Left', group: 'Slide', dur: 0.4, track: tr('ease', S(0, { opacity: 0, txEm: 1.4 }), S(1, { opacity: 1, txEm: 0 })) },
  { id: 'slideright', name: 'Slide Right', group: 'Slide', dur: 0.4, track: tr('ease', S(0, { opacity: 0, txEm: -1.4 }), S(1, { opacity: 1, txEm: 0 })) },
  { id: 'riseup', name: 'Rise Up', group: 'Slide', dur: 0.45, track: tr('ease', S(0, { opacity: 0, tyEm: 0.45 }), S(1, { opacity: 1, tyEm: 0 })) },
  { id: 'risedown', name: 'Rise Down', group: 'Slide', dur: 0.45, track: tr('ease', S(0, { opacity: 0, tyEm: -0.45 }), S(1, { opacity: 1, tyEm: 0 })) },
  { id: 'blurrise', name: 'Blur Rise', group: 'Slide', dur: 0.5, track: tr('ease', S(0, { opacity: 0, tyEm: 0.5, blurEm: 0.3 }), S(1, { opacity: 1, tyEm: 0, blurEm: 0 })) },
  { id: 'hookleft', name: 'Hook Left', group: 'Bouncy', dur: 0.5, track: tr('ease', S(0, { opacity: 0, txEm: 1.6, rot: 12 }), S(0.6, { opacity: 1, txEm: -0.18, rot: -4 }), S(1, { opacity: 1, txEm: 0, rot: 0 })) },
  { id: 'hookright', name: 'Hook Right', group: 'Bouncy', dur: 0.5, track: tr('ease', S(0, { opacity: 0, txEm: -1.6, rot: -12 }), S(0.6, { opacity: 1, txEm: 0.18, rot: 4 }), S(1, { opacity: 1, txEm: 0, rot: 0 })) },
  { id: 'punch', name: 'Punch', group: 'Bouncy', dur: 0.32, track: tr('ease', S(0, { opacity: 0, sx: 0.2, sy: 0.2 }), S(0.45, { opacity: 1, sx: 1.32, sy: 1.32 }), S(0.75, { opacity: 1, sx: 0.94, sy: 0.94 }), S(1, { opacity: 1 })) },
  { id: 'slam', name: 'Slam', group: 'Bouncy', dur: 0.34, track: tr('ease', S(0, { opacity: 0, sx: 2.6, sy: 2.6, rot: -6 }), S(0.6, { opacity: 1, sx: 0.92, sy: 0.92, rot: 1 }), S(1, { opacity: 1, rot: 0 })) },
  { id: 'wobble', name: 'Wobble', group: 'Bouncy', dur: 0.6, track: tr('ease', S(0, { opacity: 0, sx: 0.7, sy: 0.7, rot: -10 }), S(0.3, { opacity: 1, sx: 1.06, sy: 1.06, rot: 8 }), S(0.55, { opacity: 1, rot: -5 }), S(0.78, { opacity: 1, rot: 3 }), S(1, { opacity: 1, rot: 0 })) },
  { id: 'drop', name: 'Drop', group: 'Bouncy', dur: 0.45, track: tr('ease', S(0, { opacity: 0, tyEm: -1.3 }), S(0.6, { opacity: 1, tyEm: 0.14, sy: 0.92 }), S(1, { opacity: 1, tyEm: 0, sy: 1 })) },
  { id: 'bounce', name: 'Bounce', group: 'Bouncy', dur: 0.55, track: tr('ease', S(0, { opacity: 0, tyEm: 0.9 }), S(0.4, { opacity: 1, tyEm: -0.3 }), S(0.7, { opacity: 1, tyEm: 0.1 }), S(1, { opacity: 1, tyEm: 0 })) },
  { id: 'swing', name: 'Swing', group: 'Bouncy', dur: 0.55, track: tr('ease', S(0, { opacity: 0, rot: -16 }), S(0.5, { opacity: 1, rot: 8 }), S(0.78, { opacity: 1, rot: -3 }), S(1, { opacity: 1, rot: 0 })) },
  { id: 'spinin', name: 'Spin In', group: 'Bouncy', dur: 0.5, track: tr('ease', S(0, { opacity: 0, rot: -200, sx: 0.2, sy: 0.2 }), S(0.75, { opacity: 1, rot: 10, sx: 1.06, sy: 1.06 }), S(1, { opacity: 1, rot: 0 })) },
  { id: 'typewriter', name: 'Typewriter', group: 'Typing', dur: 0.7, fn: (p) => ({ reveal: p }) },
  { id: 'typeon', name: 'Type On', group: 'Typing', dur: 0.6, fn: (p) => ({ reveal: p, opacity: Math.min(1, 0.4 + p), blurEm: 0.12 * (1 - p) }) },
  { id: 'expand', name: 'Expand', group: 'Typing', dur: 0.5, fn: (p) => { const k = 1 - Math.pow(1 - p, 3); return { opacity: Math.min(1, p * 2), track: -0.35 * (1 - k) }; } },
  { id: 'flicker', name: 'Flicker', group: 'Effects', dur: 0.5, fn: (p) => ({ opacity: p >= 1 ? 1 : [0, 0.9, 0.15, 1, 0.3, 1, 0.6, 1][step(p, [0, 0.1, 0.22, 0.34, 0.46, 0.58, 0.72, 0.84])] }) },
  { id: 'glitch', name: 'Glitch', group: 'Effects', dur: 0.42, fn: (p) => { if (p >= 1) return {}; const k = step(p, [0, 0.14, 0.28, 0.42, 0.56, 0.7, 0.84]); return { txEm: [-0.18, 0.14, -0.08, 0.1, 0, -0.05, 0][k], split: [0.12, 0.08, 0.14, 0.05, 0.1, 0.04, 0.02][k], opacity: [0.7, 1, 0.8, 1, 0.9, 1, 1][k], sx: [1.06, 1, 0.97, 1.03, 1, 1, 1][k] }; } },
  { id: 'softfocus', name: 'Soft Focus', group: 'Effects', dur: 0.5, track: tr('ease', S(0, { opacity: 0, blurEm: 0.4, sx: 1.08, sy: 1.08 }), S(1, { opacity: 1, blurEm: 0 })) },
];
/** ids used by older projects */
const OLD: Record<string, string> = { slide: 'slideright', blur: 'softfocus', stretch: 'pop' };
const IN_BY_ID = new Map(INS.map((d) => [d.id, d]));

export const IN_LIST: TransitionDef[] = INS.map(({ id, name, group }) => ({ id, name, group }));

type HoldFn = (t: number, i: number) => Partial<Motion>;
const TAU = Math.PI * 2;
/** Repeatable "random", so a frame looks the same every time it is drawn. */
const rnd = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
const HOLDS: Array<TransitionDef & { fn: HoldFn }> = [
  { id: 'float', name: 'Float', group: 'Gentle', fn: (t, i) => ({ tyEm: Math.sin(t * TAU * 0.5 + i * 0.6) * 0.07 }) },
  { id: 'pulse', name: 'Pulse', group: 'Gentle', fn: (t) => { const s = 1 + 0.05 * Math.sin(t * TAU * 1.2); return { sx: s, sy: s }; } },
  { id: 'sway', name: 'Sway', group: 'Gentle', fn: (t, i) => ({ rot: Math.sin(t * TAU * 0.55 + i * 0.4) * 2.2 }) },
  { id: 'drift', name: 'Drift', group: 'Gentle', fn: (t) => { const s = 1 + Math.min(0.12, t * 0.04); return { sx: s, sy: s }; } },
  { id: 'wave', name: 'Wave', group: 'Gentle', fn: (t, i) => ({ tyEm: Math.sin(t * TAU * 0.9 - i * 1.1) * 0.12 }) },
  { id: 'jitter', name: 'Jitter', group: 'Lively', fn: (t, i) => { const k = Math.floor(t * 14); return { txEm: rnd(k + i * 7) * 0.03, tyEm: rnd(k * 3 + i * 13) * 0.03 }; } },
  { id: 'shake', name: 'Shake', group: 'Lively', fn: (t) => ({ txEm: Math.sin(t * TAU * 7) * 0.045 }) },
  { id: 'jiggle', name: 'Jiggle', group: 'Lively', fn: (t, i) => ({ rot: Math.sin(t * TAU * 3.2 + i) * 3, sy: 1 + Math.sin(t * TAU * 3.2 + i) * 0.03 }) },
  { id: 'rainbow', name: 'Rainbow', group: 'Style', fn: (t, i) => ({ hue: (t * 140 + i * 28) % 360 }) },
  { id: 'fontshuffle', name: 'Font Shuffle', group: 'Style', fn: (t, i) => ({ font: Math.floor(t * 6 + i) }) },
];
const HOLD_BY_ID = new Map(HOLDS.map((d) => [d.id, d]));
export const HOLD_LIST: TransitionDef[] = HOLDS.map(({ id, name, group }) => ({ id, name, group }));

const parsed = new WeakMap<CustomAnimation, AnimTrack | null>();
function customTrack(id: string, customs: CustomAnimation[]): { track: AnimTrack; dur: number } | null {
  const doc = customs.find((c) => c.id === customAnimDocId(id));
  if (!doc) return null;
  if (!parsed.has(doc)) {
    const blocks = extractKeyframeBlocks(doc.css);
    const b = blocks.find((x) => x.name === doc.keyframe) || blocks[0];
    parsed.set(doc, b ? parseKeyframeBody(b.body, 'ease') : null);
  }
  const track = parsed.get(doc);
  return track ? { track, dur: doc.duration || 0.5 } : null;
}

const known = (id?: string) => (id && id !== 'none' ? OLD[id] || id : '');

/** Natural length of a transition in seconds. */
export function naturalDuration(id: string | undefined, customs: CustomAnimation[]): number {
  const k = known(id);
  if (!k) return 0;
  return isCustomAnim(k) ? customTrack(k, customs)?.dur || 0 : IN_BY_ID.get(k)?.dur || 0;
}

/** `p` 0 → 1 = arriving. Pass 1 − p for leaving. Null when there is nothing to do. */
export function sampleIn(id: string | undefined, p: number, customs: CustomAnimation[]): Motion | null {
  const k = known(id);
  if (!k) return null;
  const x = Math.max(0, Math.min(1, p));
  if (isCustomAnim(k)) { const c = customTrack(k, customs); return c ? { ...STILL, ...sampleTrack(c.track, x) } : null; }
  const d = IN_BY_ID.get(k);
  if (!d) return null;
  return d.track ? { ...STILL, ...sampleTrack(d.track, x) } : { ...STILL, ...d.fn!(x) };
}

export function sampleHold(id: string | undefined, t: number, index: number): Motion | null {
  const d = id ? HOLD_BY_ID.get(id) : undefined;
  return d ? { ...STILL, ...d.fn(Math.max(0, t), index) } : null;
}

export function combine(a: Motion, b: Motion | null): Motion {
  if (!b) return a;
  return {
    opacity: a.opacity * b.opacity, tx: a.tx + b.tx, ty: a.ty + b.ty, txEm: a.txEm + b.txEm, tyEm: a.tyEm + b.tyEm, txPct: a.txPct + b.txPct, tyPct: a.tyPct + b.tyPct,
    sx: a.sx * b.sx, sy: a.sy * b.sy, rot: a.rot + b.rot, blur: a.blur + b.blur, blurEm: a.blurEm + b.blurEm,
    reveal: Math.min(a.reveal, b.reveal), track: a.track + b.track, hue: Number.isNaN(b.hue) ? a.hue : b.hue, split: Math.max(a.split, b.split), font: b.font >= 0 ? b.font : a.font,
  };
}
