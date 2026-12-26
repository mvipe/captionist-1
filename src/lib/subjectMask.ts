/**
 * Cuts the person out of a frame so captions can sit behind them.
 * MediaPipe Selfie Segmentation, served from /public/mediapipe: runs on the
 * user's device, no upload and no per-video cost.
 */
type Source = HTMLVideoElement | HTMLCanvasElement;

export class SubjectMask {
  private constructor(private seg: any) {}
  private mask = document.createElement('canvas');
  private out = document.createElement('canvas');
  private pending: ((m: CanvasImageSource) => void) | null = null;
  private fresh = true;

  static async load(): Promise<SubjectMask> {
    const w = window as any;
    if (!w.SelfieSegmentation) {
      await new Promise<void>((ok, bad) => {
        const s = document.createElement('script'); s.src = '/mediapipe/selfie_segmentation.js'; s.crossOrigin = 'anonymous';
        s.onload = () => ok(); s.onerror = () => bad(new Error('Could not load the masking model.')); document.head.appendChild(s);
      });
    }
    const seg = new w.SelfieSegmentation({ locateFile: (f: string) => `/mediapipe/${f}` });
    seg.setOptions({ modelSelection: 1, selfieMode: false });
    const m = new SubjectMask(seg);
    seg.onResults((r: any) => { const p = m.pending; m.pending = null; p?.(r.segmentationMask); });
    await seg.initialize();
    return m;
  }

  /** Returns a W×H canvas holding only the person from `source`. */
  async cutout(source: Source, W: number, H: number): Promise<HTMLCanvasElement> {
    const got = new Promise<CanvasImageSource>((r) => { this.pending = r; });
    await this.seg.send({ image: source });
    const raw = await got;
    // Work at reduced size: the mask is only 256 px wide and blurring the edge is wanted anyway.
    const mw = Math.min(480, W), mh = Math.round((mw * H) / W);
    if (this.mask.width !== mw || this.mask.height !== mh) { this.mask.width = mw; this.mask.height = mh; this.fresh = true; }
    const mc = this.mask.getContext('2d')!;
    // Blend with the previous frame so the edge does not shimmer.
    if (!this.fresh) { mc.globalCompositeOperation = 'destination-in'; mc.fillStyle = 'rgba(0,0,0,.35)'; mc.fillRect(0, 0, mw, mh); mc.globalCompositeOperation = 'lighter'; mc.globalAlpha = 0.65; }
    mc.drawImage(raw, 0, 0, mw, mh);
    mc.globalAlpha = 1; mc.globalCompositeOperation = 'source-over'; this.fresh = false;

    if (this.out.width !== W || this.out.height !== H) { this.out.width = W; this.out.height = H; }
    const oc = this.out.getContext('2d')!;
    oc.globalCompositeOperation = 'source-over'; oc.clearRect(0, 0, W, H);
    try { oc.filter = `blur(${Math.max(1, W / 700)}px)`; } catch { /* old Safari */ }
    oc.drawImage(this.mask, 0, 0, W, H);
    oc.filter = 'none';
    oc.globalCompositeOperation = 'source-in'; oc.drawImage(source, 0, 0, W, H);
    oc.globalCompositeOperation = 'source-over';
    return this.out;
  }
  reset() { this.fresh = true; }
  close() { this.seg.close?.().catch?.(() => {}); }
}
