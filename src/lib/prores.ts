/**
 * ProRes 4444 encoder with transparency, in plain TypeScript.
 *
 * Browsers cannot encode ProRes, and a caption overlay is what editors want to
 * drop over footage in Premiere Pro, After Effects, Resolve or Final Cut. Caption
 * frames are almost entirely empty, so slices with nothing in them are written
 * from a pre-built block and only the area around the text is really encoded.
 *
 * 10-bit 4:4:4 video-range BT.709, 16-bit straight alpha, intra-only.
 */

/* ── bits ──────────────────────────────────────────────────────────────────── */

class Bits {
  buf = new Uint8Array(1 << 16); len = 0; private acc = 0; private n = 0;
  reset() { this.len = 0; this.acc = 0; this.n = 0; }
  put(count: number, value: number) {
    while (count > 16) { count -= 16; this.put(16, Math.floor(value / 2 ** count) & 0xffff); }
    this.acc = (this.acc << count) | (value & ((1 << count) - 1)); this.n += count;
    if (this.len + 4 > this.buf.length) { const b = new Uint8Array(this.buf.length * 2); b.set(this.buf); this.buf = b; }
    while (this.n >= 8) { this.n -= 8; this.buf[this.len++] = (this.acc >> this.n) & 255; }
    this.acc &= (1 << this.n) - 1;
  }
  flush() { if (this.n) this.put(8 - this.n, 0); }
}

/** ProRes' adaptive Rice / exp-Golomb codeword. */
function code(b: Bits, book: number, v: number) {
  const rice = book >> 5, exp = (book >> 2) & 7, sw = (book & 3) + 1;
  if (v >= sw << rice) {
    v -= (sw << rice) - (1 << exp);
    const e = 31 - Math.clz32(v);
    b.put(e - exp + sw, 0); b.put(e + 1, v);
  } else {
    const q = v >> rice;
    if (q) b.put(q, 0);
    b.put(1, 1);
    if (rice) b.put(rice, v);
  }
}

const DC_BOOK = [0x04, 0x28, 0x28, 0x4d, 0x4d, 0x70, 0x70];
const RUN_BOOK = [0x06, 0x06, 0x05, 0x05, 0x04, 0x29, 0x29, 0x29, 0x29, 0x28, 0x28, 0x28, 0x28, 0x28, 0x28, 0x4c];
const LEV_BOOK = [0x04, 0x0a, 0x05, 0x06, 0x04, 0x28, 0x28, 0x28, 0x28, 0x4c];
const SCAN = [
  0, 1, 8, 9, 2, 3, 10, 11, 16, 17, 24, 25, 18, 19, 26, 27, 4, 5, 12, 20, 13, 6, 7, 14, 21, 28, 29, 22, 15, 23, 30, 31,
  32, 33, 40, 48, 41, 34, 35, 42, 49, 56, 57, 50, 43, 36, 37, 44, 51, 58, 59, 52, 45, 38, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

const QUANT = 3;          // slice quantiser; the matrix is flat 4
const STEP = 4 * QUANT;

function writePlane(b: Bits, blocks: Int32Array, count: number) {
  // DC: first value, then zig-zag deltas whose sign is relative to the last one.
  let prev = blocks[0];
  code(b, 0xb8, prev < 0 ? -prev * 2 - 1 : prev * 2);
  let last = 5, sign = 0;
  for (let i = 1; i < count; i++) {
    const d = blocks[i * 64] - prev; prev = blocks[i * 64];
    let c = 0;
    if (d) { const s = d < 0 ? 1 : 0; c = 2 * Math.abs(d) - (s !== sign ? 1 : 0); sign = s; } else sign = 0;
    code(b, DC_BOOK[Math.min(last, 6)], c); last = c;
  }
  // AC: coefficient by coefficient across all blocks of the slice.
  let run = 0, pr = 4, pl = 2;
  for (let k = 1; k < 64; k++) {
    const at = SCAN[k];
    for (let i = 0; i < count; i++) {
      const v = blocks[i * 64 + at];
      if (!v) { run++; continue; }
      const lev = Math.abs(v);
      code(b, RUN_BOOK[Math.min(pr, 15)], run);
      code(b, LEV_BOOK[Math.min(pl, 9)], lev - 1);
      b.put(1, v < 0 ? 1 : 0);
      pr = run; pl = lev; run = 0;
    }
  }
  b.flush();
}

function writeAlpha(b: Bits, a: Uint16Array, n: number) {
  let prev = 0xffff, run = 0;
  const diff = (cur: number) => {
    let d = (cur - prev) & 0xffff;
    if (d >= 65536 - 64) d -= 65536;
    if (d === 0 || d > 64 || d < -64) { b.put(1, 1); b.put(16, d & 0xffff); }
    else { b.put(1, 0); b.put(6, Math.abs(d) - 1); b.put(1, d < 0 ? 1 : 0); }
    prev = cur;
  };
  const runs = () => { if (!run) b.put(1, 1); else { b.put(1, 0); if (run < 16) b.put(4, run); else b.put(15, run); } run = 0; };
  diff(a[0]);
  for (let i = 1; i < n; i++) { if (a[i] !== prev) { runs(); diff(a[i]); } else run++; }
  runs(); b.flush();
}

/* ── transform ─────────────────────────────────────────────────────────────── */

const C = new Float32Array(64);
for (let u = 0; u < 8; u++) for (let x = 0; x < 8; x++) C[u * 8 + x] = (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
const tmp = new Float32Array(64);

/** 8×8 DCT of `src` at (ox, oy), quantised into `out`. Coefficients carry the
 *  ×4 scale ProRes uses on top of an orthonormal transform. */
function dct(src: Float32Array, stride: number, ox: number, oy: number, out: Int32Array, o: number) {
  const base = oy * stride + ox;
  const first = src[base];
  let flat = true;
  for (let y = 0; y < 8 && flat; y++) for (let x = 0; x < 8; x++) if (src[base + y * stride + x] !== first) { flat = false; break; }
  if (flat) { out.fill(0, o, o + 64); out[o] = Math.round((first * 32) / STEP); return; }
  for (let y = 0; y < 8; y++) for (let u = 0; u < 8; u++) {
    let s = 0; const r = base + y * stride, c = u * 8;
    for (let x = 0; x < 8; x++) s += src[r + x] * C[c + x];
    tmp[y * 8 + u] = s;
  }
  for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) {
    let s = 0; const c = v * 8;
    for (let y = 0; y < 8; y++) s += tmp[y * 8 + u] * C[c + y];
    out[o + v * 8 + u] = Math.round((s * 4) / STEP);
  }
}

/* ── frame ─────────────────────────────────────────────────────────────────── */

export class ProResEncoder {
  private mbW: number; private mbH: number;
  private slices: Array<{ x: number; w: number }> = [];
  private y = new Float32Array(128 * 16); private u = new Float32Array(128 * 16); private v = new Float32Array(128 * 16);
  private a = new Uint16Array(128 * 16);
  private blocks = new Int32Array(32 * 64);
  private bits = new Bits();
  private empty = new Map<number, Uint8Array>();

  constructor(readonly width: number, readonly height: number) {
    this.mbW = Math.ceil(width / 16); this.mbH = Math.ceil(height / 16);
    let x = 0, n = 8;
    while (x < this.mbW) { while (this.mbW - x < n) n >>= 1; this.slices.push({ x, w: n }); x += n; }
  }

  private slice(mbs: number): Uint8Array {
    const n = mbs * 4, stride = mbs * 16, b = this.bits;
    const parts: Uint8Array[] = [];
    [this.y, this.u, this.v].forEach((plane, p) => {
      for (let m = 0; m < mbs; m++) {
        const o = m * 256, x = m * 16;
        // Luma goes left→right then down; chroma goes top→bottom then right.
        const order = p === 0 ? [[0, 0], [8, 0], [0, 8], [8, 8]] : [[0, 0], [0, 8], [8, 0], [8, 8]];
        order.forEach(([dx, dy], k) => dct(plane, stride, x + dx, dy, this.blocks, o + k * 64));
      }
      b.reset(); writePlane(b, this.blocks, n); parts.push(b.buf.slice(0, b.len));
    });
    b.reset(); writeAlpha(b, this.a, stride * 16); parts.push(b.buf.slice(0, b.len));
    const out = new Uint8Array(8 + parts.reduce((s, x) => s + x.length, 0));
    out[0] = 8 << 3; out[1] = QUANT;
    for (let i = 0; i < 3; i++) { out[2 + i * 2] = parts[i].length >> 8; out[3 + i * 2] = parts[i].length & 255; }
    let o = 8; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  private emptySlice(mbs: number): Uint8Array {
    let s = this.empty.get(mbs);
    if (!s) {
      this.y.fill(64 - 512); this.u.fill(0); this.v.fill(0); this.a.fill(0);
      s = this.slice(mbs); this.empty.set(mbs, s);
    }
    return s;
  }

  /** `rgba`: straight (not premultiplied) 8-bit pixels, as getImageData gives. */
  encode(rgba: Uint8ClampedArray): Uint8Array {
    const { width: W, height: H } = this;
    const px = new Uint32Array(rgba.buffer, rgba.byteOffset, W * H);
    const out: Uint8Array[] = [];
    for (let my = 0; my < this.mbH; my++) {
      for (const { x: mx, w } of this.slices) {
        const x0 = mx * 16, y0 = my * 16, sw = w * 16;
        let any = false;
        for (let y = y0, ye = Math.min(H, y0 + 16); y < ye && !any; y++) for (let i = y * W + x0, e = y * W + Math.min(W, x0 + sw); i < e; i++) if (px[i] >>> 24) { any = true; break; }
        if (!any) { out.push(this.emptySlice(w)); continue; }

        // Transparent pixels next to text take the text's average colour, so the
        // soft edge does not pick up a dark fringe when composited.
        let r = 0, g = 0, bl = 0, wt = 0;
        for (let y = 0; y < 16; y++) for (let x = 0; x < sw; x++) {
          const i = (Math.min(H - 1, y0 + y) * W + Math.min(W - 1, x0 + x)) * 4, al = rgba[i + 3];
          if (al) { r += rgba[i] * al; g += rgba[i + 1] * al; bl += rgba[i + 2] * al; wt += al; }
        }
        r /= wt; g /= wt; bl /= wt;
        for (let y = 0; y < 16; y++) for (let x = 0; x < sw; x++) {
          const i = (Math.min(H - 1, y0 + y) * W + Math.min(W - 1, x0 + x)) * 4, o = y * sw + x, al = rgba[i + 3];
          const R = al ? rgba[i] : r, G = al ? rgba[i + 1] : g, B = al ? rgba[i + 2] : bl;
          const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
          this.y[o] = 64 + (Y * 876) / 255 - 512;
          this.u[o] = (((B - Y) / 1.8556) * 896) / 255;
          this.v[o] = (((R - Y) / 1.5748) * 896) / 255;
          this.a[o] = al * 257;
        }
        out.push(this.slice(w));
      }
    }

    const total = out.reduce((s, x) => s + x.length, 0);
    const HDR = 20, PIC = 8, picSize = PIC + out.length * 2 + total;
    const f = new Uint8Array(8 + HDR + picSize), d = new DataView(f.buffer);
    d.setUint32(0, f.length); f.set([0x69, 0x63, 0x70, 0x66], 4);           // size, 'icpf'
    d.setUint16(8, HDR); d.setUint16(10, 1); f.set([0x79, 0x65, 0x64, 0x74], 12); // header, version, creator
    d.setUint16(16, W); d.setUint16(18, H);
    f[20] = 3 << 6;                                                          // 4:4:4, progressive
    f[22] = 1; f[23] = 1; f[24] = 1;                                         // BT.709
    f[25] = 2;                                                               // 16-bit alpha
    let o = 8 + HDR;
    f[o] = PIC << 3; d.setUint32(o + 1, picSize); d.setUint16(o + 5, out.length); f[o + 7] = 3 << 4;
    o += PIC;
    for (const s of out) { d.setUint16(o, s.length); o += 2; }
    for (const s of out) { f.set(s, o); o += s.length; }
    return f;
  }
}
