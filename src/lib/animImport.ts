/**
 * Bring your own animation.
 *
 *   .prfpset            Premiere Pro effect preset (Motion, Opacity, Transform, Blur)
 *   .prproj             Premiere Pro project
 *   .mogrt              Motion Graphics template made in Premiere Pro
 *   .json / .lottie     After Effects via Bodymovin / Lottie
 *   .txt or a paste     After Effects keyframes (select keyframes → Copy → paste)
 *   .css                @keyframes
 *
 * Everything is reduced to position, scale, rotation, opacity and blur over
 * time and turned into the same @keyframes the built-in transitions use, so an
 * imported animation previews, applies per line or per word, and exports like
 * any other. Runs on the device: no upload of the project file, no AI cost.
 */
import { gunzipSync, unzipSync, strFromU8 } from 'fflate';
import { cubicBezier, sanitizeAnimationCss, extractKeyframeBlocks, type Bezier } from './capAnim';

export interface ImportedAnimation { name: string; css: string; keyframe: string; duration: number; source: string }

interface Key { t: number; v: number[]; hold?: boolean; bez?: Bezier }
type Channel = 'position' | 'scale' | 'rotation' | 'opacity' | 'blur';
/** One animated object. Position in pixels, scale & opacity 0–100, time in seconds. */
interface Clip { name: string; height: number; ch: Partial<Record<Channel, Key[]>> }

/** Caption text is ~72 px tall on a 1080p canvas: converts pixels to em. */
const EM_AT_1080 = 72;
const EASE: Bezier = [0.33, 0, 0.67, 1];

/* ── curves ────────────────────────────────────────────────────────────────── */

function at(keys: Key[], t: number): number[] {
  if (t <= keys[0].t) return keys[0].v;
  const last = keys[keys.length - 1];
  if (t >= last.t) return last.v;
  let i = 0;
  while (i < keys.length - 2 && t >= keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1];
  if (a.hold) return a.v;
  const p = cubicBezier(a.bez || [0, 0, 1, 1], (t - a.t) / Math.max(1e-6, b.t - a.t));
  return a.v.map((x, k) => x + ((b.v[k] ?? b.v[0]) - x) * p);
}

const moves = (keys?: Key[]) => !!keys && keys.length > 1 && keys.some((k) => k.v.some((x, i) => Math.abs(x - keys[0].v[i]) > 1e-3));

function toAnimation(clip: Clip, source: string): ImportedAnimation | null {
  const ch: Partial<Record<Channel, Key[]>> = {};
  for (const c of Object.keys(clip.ch) as Channel[]) {
    const keys = (clip.ch[c] || []).filter((k) => isFinite(k.t) && k.v.every(isFinite)).sort((a, b) => a.t - b.t);
    if (moves(keys)) ch[c] = keys;
  }
  const lists = Object.values(ch) as Key[][];
  if (!lists.length) return null;

  const times = Array.from(new Set(lists.flatMap((k) => k.map((x) => x.t)))).sort((a, b) => a - b);
  const t0 = times[0];
  let t1 = times[times.length - 1];

  const seen = (t: number) => (ch.opacity ? at(ch.opacity, t)[0] / 100 : 1) * (ch.scale ? Math.min(...at(ch.scale, t).slice(0, 2).map(Math.abs)) / 100 : 1);
  // A preset that animates in AND out ends invisible. Captions need the way in,
  // so stop at the moment it has settled, before the exit begins.
  if (seen(t1) < 0.05) {
    let end = -1, longest = 0;
    for (let i = 0; i < times.length - 1; i++) {
      const still = lists.every((k) => at(k, times[i]).every((x, j) => Math.abs(x - at(k, times[i + 1])[j]) < 1e-3));
      if (still && seen(times[i]) > 0.05 && times[i + 1] - times[i] > longest) { longest = times[i + 1] - times[i]; end = times[i]; }
    }
    if (end < 0) end = times.reduce((m, t) => (seen(t) > seen(m) ? t : m), times[0]);
    if (end > t0) t1 = end;
  }
  const dur = t1 - t0;
  if (dur <= 0.001) return null;

  // Sample each curve finely, then drop samples a straight line already covers.
  const N = 60;
  const px = (1080 / Math.max(1, clip.height)) / EM_AT_1080;
  const rest = {
    pos: ch.position ? at(ch.position, t1) : [0, 0], sc: ch.scale ? at(ch.scale, t1) : [100, 100],
    rot: ch.rotation ? at(ch.rotation, t1)[0] : 0, op: ch.opacity ? at(ch.opacity, t1)[0] : 100, bl: ch.blur ? at(ch.blur, t1)[0] : 0,
  };
  const row = (t: number) => {
    const pos = ch.position ? at(ch.position, t) : rest.pos;
    const sc = ch.scale ? at(ch.scale, t) : rest.sc;
    const sy = sc[1] ?? sc[0], ry = rest.sc[1] ?? rest.sc[0];
    return [
      (pos[0] - rest.pos[0]) * px, ((pos[1] ?? 0) - (rest.pos[1] ?? 0)) * px,
      sc[0] / (rest.sc[0] || 100), sy / (ry || 100),
      (ch.rotation ? at(ch.rotation, t)[0] : rest.rot) - rest.rot,
      Math.max(0, Math.min(1, (ch.opacity ? at(ch.opacity, t)[0] : rest.op) / (rest.op || 100))),
      Math.max(0, (ch.blur ? at(ch.blur, t)[0] : rest.bl) - rest.bl) * px,
    ];
  };
  const ps = Array.from(new Set([...Array.from({ length: N + 1 }, (_, i) => i / N), ...times.filter((t) => t >= t0 && t <= t1).map((t) => (t - t0) / dur)])).sort((a, b) => a - b);
  const pts = ps.map((p) => ({ p, v: row(t0 + p * dur) }));
  const TOL = [0.012, 0.012, 0.006, 0.006, 0.3, 0.012, 0.01];
  const keep = new Set<number>([0, pts.length - 1]);
  const simplify = (a: number, b: number) => {
    let worst = 1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const k = (pts[i].p - pts[a].p) / (pts[b].p - pts[a].p || 1);
      const err = Math.max(...pts[i].v.map((x, j) => Math.abs(x - (pts[a].v[j] + (pts[b].v[j] - pts[a].v[j]) * k)) / TOL[j]));
      if (err > worst) { worst = err; idx = i; }
    }
    if (idx > 0) { keep.add(idx); simplify(a, idx); simplify(idx, b); }
  };
  simplify(0, pts.length - 1);

  const f = (x: number, d = 3) => String(Number(x.toFixed(d)) || 0);
  const css = pts.filter((_, i) => keep.has(i)).map(({ p, v }) => {
    const tf = `translate(${f(v[0])}em, ${f(v[1])}em) rotate(${f(v[4], 2)}deg) scale(${f(v[2])}, ${f(v[3])})`;
    const bl = ch.blur ? `; filter: blur(${f(v[6])}em)` : '';
    return `  ${f(p * 100, 2)}% { transform: ${tf}; opacity: ${f(v[5])}${bl}; animation-timing-function: linear }`;
  }).join('\n');
  return { name: clip.name.slice(0, 40), keyframe: 'imported', css: `@keyframes imported {\n${css}\n}`, duration: Math.min(5, Math.max(0.1, dur)), source };
}

/* ── Premiere Pro XML (.prfpset, .prproj, .prgraphic) ──────────────────────── */

const TICKS = 254016000000;

function parsePremiereXml(xml: string): Clip[] {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('That Premiere file could not be read. Export the preset again and retry.');
  const byId = new Map<string, Element>();
  doc.querySelectorAll('[ObjectID]').forEach((e) => byId.set(e.getAttribute('ObjectID')!, e));
  const child = (e: Element, tag: string) => Array.from(e.children).find((c) => c.tagName === tag);
  const text = (e: Element | undefined | null, tag: string) => (e && e.getElementsByTagName(tag)[0]?.textContent?.trim()) || '';

  /** "ticks,value,interp,…;ticks,…;" — value is a number or "x:y". */
  const keysOf = (param: Element): Key[] => {
    const raw = text(param, 'Keyframes');
    const rows = raw.split(';').map((r) => r.split(',').map((x) => x.trim())).filter((r) => r.length >= 2 && r[0] !== '');
    const nums = rows.map((r) => r.map(Number));
    return rows.map((r, i) => {
      const interp = nums[i][2] || 0; // 0 linear · 4 hold · 5+ bezier
      const next = nums[i + 1];
      let bez: Bezier | undefined;
      if (interp >= 5 || (next && (next[2] || 0) >= 5)) {
        const inf = (x: number | undefined) => (x !== undefined && isFinite(x) && x > 0.01 && x <= 1 ? x : 0.33);
        // Scalar rows end in …,inSpeed,inInfluence,outSpeed,outInfluence.
        bez = r.length === 8 && next ? [inf(nums[i][7]), 0, 1 - inf(next[5]), 1] : EASE;
      }
      return { t: nums[i][0] / TICKS, v: r[1].split(':').map(Number), hold: interp === 4, bez };
    });
  };

  const clips: Clip[] = [];
  const groups = Array.from(doc.querySelectorAll('Params'));
  for (const params of groups) {
    const owner = params.closest('[ObjectID]') || params.parentElement!;
    const effect = `${text(owner, 'MatchName')} ${text(owner, 'DisplayName')}`;
    const ch: Clip['ch'] = {};
    let w: Key[] | undefined;
    for (const ref of Array.from(params.children)) {
      const param = byId.get(ref.getAttribute('ObjectRef') || '');
      if (!param) continue;
      const name = (child(param, 'Name')?.textContent || text(param, 'Name')).toLowerCase();
      const keys = keysOf(param);
      if (keys.length < 2) continue;
      if (/^position/.test(name)) {
        // Premiere stores position as a fraction of the frame (0.5:0.5 = centre).
        const frac = keys.every((k) => k.v.every((x) => Math.abs(x) <= 4));
        ch.position = frac ? keys.map((k) => ({ ...k, v: [k.v[0] * 1920, (k.v[1] ?? 0) * 1080] })) : keys;
      } else if (/scale width/.test(name)) w = keys;
      else if (/^scale/.test(name)) ch.scale = keys.map((k) => ({ ...k, v: [k.v[0], k.v[0]] }));
      else if (/^rotation/.test(name)) ch.rotation = keys;
      else if (/^opacity/.test(name)) ch.opacity = keys;
      else if (/blurriness|blur amount/.test(name)) ch.blur = keys;
    }
    if (w) {
      const h = ch.scale;
      const ts = Array.from(new Set([...(h || []), ...w].map((k) => k.t))).sort((a, b) => a - b);
      ch.scale = ts.map((t) => ({ t, v: [at(w!, t)[0], h ? at(h, t)[0] : at(w!, t)[0]], bez: w!.find((k) => k.t === t)?.bez || h?.find((k) => k.t === t)?.bez }));
    }
    if (Object.values(ch).some(moves)) clips.push({ name: effect.trim(), height: 1080, ch });
  }

  // Motion and Opacity are separate effects on one clip in Premiere. When they
  // do not fight over the same property, they are one animation.
  const merged: Clip[] = [];
  for (const c of clips) {
    const host = merged[merged.length - 1];
    if (host && !Object.keys(c.ch).some((k) => (host.ch as any)[k])) Object.assign(host.ch, c.ch); else merged.push({ ...c, ch: { ...c.ch } });
  }
  const title = Array.from(doc.querySelectorAll('TreeItem > TreeItemBase > Name, FilterPreset Name, TreeItemBase Name')).map((e) => e.textContent?.trim() || '').filter((n) => n && !/^(root|presets?|bin)$/i.test(n)).pop();
  return merged.map((c, i) => ({ ...c, name: title ? (merged.length > 1 ? `${title} ${i + 1}` : title) : c.name }));
}

const isGzip = (b: Uint8Array) => b[0] === 0x1f && b[1] === 0x8b;
const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b;

function premiereBytes(b: Uint8Array): string {
  if (isGzip(b)) return strFromU8(gunzipSync(b));
  if (isZip(b)) {
    const files = unzipSync(b);
    const inner = Object.keys(files).find((n) => /\.(prproj|prgraphic|xml)$/i.test(n)) || Object.keys(files).find((n) => isGzip(files[n]) || strFromU8(files[n].subarray(0, 200)).includes('PremiereData'));
    if (inner) return premiereBytes(files[inner]);
    throw new Error('No Premiere animation was found inside that file.');
  }
  return strFromU8(b);
}

/* ── After Effects: Lottie / Bodymovin ─────────────────────────────────────── */

function parseLottie(json: any): Clip[] {
  if (!json || !Array.isArray(json.layers)) throw new Error('That JSON is not a Lottie / Bodymovin animation.');
  const fr = Number(json.fr) || 30;
  const num = (x: any): number => (Array.isArray(x) ? Number(x[0]) : Number(x));
  const keys = (prop: any): Key[] | undefined => {
    const k = prop?.k;
    if (!Array.isArray(k) || typeof k[0] !== 'object' || k[0] === null || !('t' in k[0])) return undefined;
    const out: Key[] = [];
    k.forEach((x: any, i: number) => {
      const v = x.s ?? k[i - 1]?.e; // older exports leave the last value on the previous key
      if (v === undefined) return;
      const o = x.o, inn = x.i;
      out.push({
        t: Number(x.t) / fr, v: (Array.isArray(v) ? v : [v]).map(Number), hold: x.h === 1,
        bez: o && inn ? [clamp01(num(o.x)), num(o.y), clamp01(num(inn.x)), num(inn.y)] : undefined,
      });
    });
    return out;
  };
  const joinXY = (x: any, y: any): Key[] | undefined => {
    const kx = keys(x), ky = keys(y);
    if (!kx && !ky) return undefined;
    const fx = kx || [{ t: 0, v: [num(x?.k) || 0] }], fy = ky || [{ t: 0, v: [num(y?.k) || 0] }];
    const ts = Array.from(new Set([...fx, ...fy].map((k) => k.t))).sort((a, b) => a - b);
    return ts.map((t) => ({ t, v: [at(fx, t)[0], at(fy, t)[0]], bez: (kx?.find((k) => k.t === t) || ky?.find((k) => k.t === t))?.bez }));
  };
  const clips: Clip[] = [];
  const read = (ks: any, name: string, h: number) => {
    if (!ks) return;
    const c: Clip = { name, height: h, ch: {} };
    c.ch.position = ks.p?.s === true ? joinXY(ks.p.x, ks.p.y) : keys(ks.p);
    c.ch.scale = keys(ks.s); c.ch.rotation = keys(ks.r || ks.rz); c.ch.opacity = keys(ks.o);
    if (Object.values(c.ch).some((k) => moves(k as Key[]))) clips.push(c);
  };
  const shapes = (items: any[], name: string, h: number) => (items || []).forEach((it) => { if (it.ty === 'tr') read(it, name, h); if (it.it) shapes(it.it, it.nm || name, h); });
  const walk = (layers: any[], h: number) => layers.forEach((l) => {
    read(l.ks, l.nm || 'Layer', h);
    if (l.shapes) shapes(l.shapes, l.nm || 'Shape', h);
  });
  walk(json.layers, Number(json.h) || 1080);
  (json.assets || []).forEach((a: any) => { if (Array.isArray(a.layers)) walk(a.layers, Number(a.h) || Number(json.h) || 1080); });
  return clips;
}
const clamp01 = (x: number) => Math.max(0, Math.min(1, isFinite(x) ? x : 0));

/* ── After Effects: copied keyframes ───────────────────────────────────────── */

function parseAeClipboard(raw: string): Clip[] {
  const lines = raw.replace(/\r/g, '').split('\n');
  const head = (label: string) => Number(lines.find((l) => l.trim().startsWith(label))?.split('\t').filter(Boolean).pop());
  const fps = head('Units Per Second') || 30;
  const clip: Clip = { name: 'After Effects animation', height: 1080, ch: {} };
  let cur: Channel | null = null;
  for (const line of lines) {
    if (/^\S/.test(line)) {
      const n = line.toLowerCase();
      cur = /anchor/.test(n) ? null : /position/.test(n) ? 'position' : /scale/.test(n) ? 'scale' : /rotat/.test(n) ? 'rotation' : /opacity/.test(n) ? 'opacity' : /blurriness|blur/.test(n) ? 'blur' : null;
      continue;
    }
    if (!cur) continue;
    const cells = line.split('\t').filter((c) => c.trim() !== '').map(Number);
    if (cells.length < 2 || cells.some((c) => !isFinite(c))) continue;
    (clip.ch[cur] = clip.ch[cur] || []).push({ t: cells[0] / fps, v: cells.slice(1) });
  }
  // AE does not copy easing. A few keys = hand-made, so ease them; many = baked, leave linear.
  for (const k of Object.values(clip.ch) as Key[][]) if (k.length <= 6) k.forEach((x) => { x.bez = EASE; });
  return Object.keys(clip.ch).length ? [clip] : [];
}

/* ── Entry point ───────────────────────────────────────────────────────────── */

export const ANIMATION_ACCEPT = '.prfpset,.prproj,.mogrt,.json,.lottie,.css,.txt';

function finish(clips: Clip[], source: string, emptyMessage: string): ImportedAnimation[] {
  const out = clips.map((c) => toAnimation(c, source)).filter(Boolean) as ImportedAnimation[];
  if (!out.length) throw new Error(emptyMessage);
  const seen = new Set<string>();
  return out.filter((a) => { const k = a.css + a.duration.toFixed(2); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 24);
}

export function importAnimationText(raw: string, fileName = ''): ImportedAnimation[] {
  const t = raw.trim();
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
  if (/^Adobe After Effects/i.test(t)) {
    return finish(parseAeClipboard(raw).map((c) => ({ ...c, name: base || c.name })), 'After Effects', 'Those keyframes do not move, scale, rotate or fade anything.');
  }
  if (t.startsWith('{')) {
    let json: any; try { json = JSON.parse(t); } catch { throw new Error('That JSON file is damaged.'); }
    return finish(parseLottie(json), 'Lottie', 'No layer in that file moves, scales, rotates or fades.');
  }
  if (t.includes('<PremiereData')) {
    return finish(parsePremiereXml(raw), 'Premiere Pro', 'That preset has no keyframes on Position, Scale, Rotation, Opacity or Blur. Add keyframes in Effect Controls, then save the preset again.');
  }
  if (/@(-webkit-)?keyframes/.test(t)) {
    const clean = sanitizeAnimationCss(raw);
    const secs = raw.match(/animation(?:-duration)?\s*:[^;}]*?([\d.]+)(ms|s)\b/i);
    const duration = secs ? Math.min(5, Math.max(0.1, parseFloat(secs[1]) / (secs[2].toLowerCase() === 'ms' ? 1000 : 1))) : 0.5;
    return extractKeyframeBlocks(clean.css).map((b) => ({ name: b.name, css: `@keyframes ${b.name} {${b.body}}`, keyframe: b.name, duration, source: 'CSS' }));
  }
  throw new Error('That does not look like a Premiere preset, After Effects keyframes, a Lottie file or CSS @keyframes.');
}

export async function importAnimationFile(file: File): Promise<ImportedAnimation[]> {
  if (file.size > 60 * 1024 * 1024) throw new Error('Animation files must be under 60 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = (file.name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();

  if (ext === 'ffx' || ext === 'aep') {
    throw new Error('After Effects saves this type in a private format. In After Effects, select your keyframes, press Ctrl+C, then use “Paste keyframes” here (or export with the Bodymovin/Lottie extension).');
  }
  if (ext === 'mogrt') {
    const files = unzipSync(bytes);
    const names = Object.keys(files);
    const pr = names.find((n) => /\.prgraphic$/i.test(n));
    if (pr) return finish(parsePremiereXml(premiereBytes(files[pr])), 'Premiere Pro', 'That template has no keyframes on Position, Scale, Rotation, Opacity or Blur.');
    if (names.some((n) => /\.aegraphic$/i.test(n))) {
      throw new Error('This .mogrt was made in After Effects, which locks its keyframes. Open the project in After Effects, select the keyframes, press Ctrl+C, then use “Paste keyframes” here.');
    }
    throw new Error('No animation was found inside that .mogrt file.');
  }
  if (ext === 'lottie') {
    const files = unzipSync(bytes);
    const j = Object.keys(files).find((n) => /^(animations|a)\/.*\.json$/i.test(n));
    if (!j) throw new Error('No animation was found inside that .lottie file.');
    return importAnimationText(strFromU8(files[j]), file.name);
  }
  if (ext === 'prfpset' || ext === 'prproj') return importAnimationText(premiereBytes(bytes), file.name);
  return importAnimationText(strFromU8(bytes), file.name);
}
