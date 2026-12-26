/**
 * Render in the browser, frame by frame.
 *
 * The old exporter played the video in real time and recorded the screen: a
 * 5-minute clip took 5 minutes, switching tabs froze it, and slow computers
 * dropped frames. This decodes, draws and encodes each frame exactly once, as
 * fast as the machine allows, and copies the original audio without re-encoding.
 */
import {
  ALL_FORMATS, AudioBufferSink, AudioBufferSource, BlobSource, BufferTarget, CanvasSource, EncodedAudioPacketSource, EncodedPacket, EncodedPacketSink,
  EncodedVideoPacketSource, Input, MovOutputFormat, Mp4OutputFormat, Output, StreamTarget, VideoSampleSink,
  getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, type AudioCodec,
} from 'mediabunny';
import { activeIndex, drawCaption, layoutCaption, loadCaptionFonts, styleFor, type Layout } from './captionRenderer';
import type { CapStyle, WordStyle } from './captionStyle';
import type { CustomAnimation } from './capAnim';
import type { Seg } from './segments';
import { ProResEncoder } from './prores';
import type { SubjectMask } from './subjectMask';

export type ExportKind = 'video' | 'alpha' | 'green' | 'blue';
export interface ExportJob {
  file: Blob;
  kind: ExportKind;
  /** short side in pixels: 720, 1080 or 2160 */
  size: number;
  fps: number;
  segs: Seg[]; style: CapStyle; wordStyles: Record<string, WordStyle>; customs: CustomAnimation[];
  /** replaces the original sound when present */
  cleaned?: AudioBuffer | null;
  mask?: SubjectMask | null;
  watermark?: string | null;
  /** where to stream a very large file; otherwise it is built in memory */
  writable?: WritableStream | null;
  onProgress?: (p: number) => void;
  signal?: AbortSignal;
}

const SCREEN = { green: '#00B140', blue: '#0047BB' } as const;
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** What the browser can tell us about a file. */
export async function probe(file: Blob): Promise<{ width: number; height: number; duration: number; fps: number }> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const v = await input.getPrimaryVideoTrack();
    const duration = await input.computeDuration();
    if (!v) return { width: 0, height: 0, duration, fps: 0 };
    const stats = await v.computePacketStats(90).catch(() => null);
    return { width: v.displayWidth, height: v.displayHeight, duration, fps: stats ? Math.round(stats.averagePacketRate * 100) / 100 : 30 };
  } finally { (input as any).dispose?.(); }
}

export function outputSize(w: number, h: number, size: number): { W: number; H: number } {
  const k = size / Math.min(w, h);
  return { W: even(w * k), H: even(h * k) };
}

export async function exportCaptions(job: ExportJob): Promise<Blob | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') {
    throw new Error('This browser cannot render video. Please use an up-to-date Chrome or Edge.');
  }
  const stop = () => { if (job.signal?.aborted) throw new DOMException('Export cancelled', 'AbortError'); };
  await loadCaptionFonts(job.segs, job.style, job.wordStyles);

  const input = new Input({ source: new BlobSource(job.file), formats: ALL_FORMATS });
  const vTrack = await input.getPrimaryVideoTrack();
  const aTrack = await input.getPrimaryAudioTrack();
  const duration = await input.computeDuration();
  // Audio-only projects still export captions over a plain vertical canvas.
  const srcW = vTrack?.displayWidth || 1080, srcH = vTrack?.displayHeight || 1920;
  const { W, H } = outputSize(srcW, srcH, job.size);
  const fps = job.fps;
  const frames = Math.max(1, Math.round(duration * fps));

  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const alpha = job.kind === 'alpha';
  const ctx = canvas.getContext('2d', { alpha, willReadFrequently: alpha, desynchronized: false })!;
  ctx.imageSmoothingQuality = 'high';

  const segs = [...job.segs].sort((a, b) => a.start - b.start);
  let cachedFor = -1, layout: Layout | undefined;
  const behindAt = (i: number) => i >= 0 && (styleFor(segs[i], job.style).behind || Object.keys(job.wordStyles).some((k) => k.startsWith(`${segs[i].id}:`) && job.wordStyles[k].behind));
  const caption = (t: number, layer?: 'behind' | 'front') => {
    const i = activeIndex(segs, t);
    if (i < 0) return -1;
    if (i !== cachedFor) { layout = layoutCaption(ctx, segs[i], job.style, job.wordStyles, W, H); cachedFor = i; }
    drawCaption(ctx, segs[i], job.style, job.wordStyles, W, H, t, { customs: job.customs, layer }, layout);
    return i;
  };
  const mark = () => {
    if (!job.watermark) return;
    ctx.save(); const s = Math.min(W, H) * 0.032;
    ctx.font = `800 ${s}px Inter, sans-serif`; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.globalAlpha = 0.72;
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = s * 0.4; ctx.fillStyle = '#fff'; ctx.fillText(job.watermark, W - s, H - s); ctx.restore();
  };

  const target = job.writable ? new StreamTarget(job.writable as any, { chunked: true }) : new BufferTarget();
  const output = new Output({ format: alpha ? new MovOutputFormat({ fastStart: false }) : new Mp4OutputFormat({ fastStart: job.writable ? false : 'in-memory' }), target });
  let tick = performance.now();
  const breathe = async (i: number) => {
    job.onProgress?.(Math.min(0.99, i / frames));
    if (performance.now() - tick > 60) { await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(null); }; c.port2.postMessage(0); }); tick = performance.now(); }
    stop();
  };

  try {
    if (alpha) {
      const enc = new ProResEncoder(W, H);
      const src = new EncodedVideoPacketSource('prores');
      output.addVideoTrack(src, { frameRate: fps });
      await output.start();
      const meta: any = { decoderConfig: { codec: 'ap4h', codedWidth: W, codedHeight: H, colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } } };
      let blank: Uint8Array | null = null;
      for (let f = 0; f < frames; f++) {
        const t = f / fps;
        let bytes: Uint8Array;
        if (activeIndex(segs, t) < 0) bytes = blank = blank || enc.encode(new Uint8ClampedArray(W * H * 4));
        else { ctx.clearRect(0, 0, W, H); caption(t); bytes = enc.encode(ctx.getImageData(0, 0, W, H).data); }
        await src.add(new EncodedPacket(bytes, 'key', t, 1 / fps), meta);
        await breathe(f);
      }
    } else {
      const px = W * H, bitrate = Math.round(px * fps * (job.kind === 'video' ? 0.14 : 0.07));
      const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: W, height: H, bitrate });
      if (!codec) throw new Error(`This device cannot encode ${job.size === 2160 ? '4K' : `${job.size}p`} video. Try a smaller size.`);
      const src = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 });
      output.addVideoTrack(src, { frameRate: fps });

      const wantAudio = job.kind === 'video' && (job.cleaned || aTrack);
      let audio: (() => Promise<void>) | null = null;
      if (wantAudio) {
        const native = aTrack?.codec as AudioCodec | null;
        if (!job.cleaned && aTrack && (native === 'aac' || native === 'mp3' || native === 'opus')) {
          const a = new EncodedAudioPacketSource(native); output.addAudioTrack(a);
          audio = async () => {
            const cfg = await aTrack.getDecoderConfig();
            for await (const p of new EncodedPacketSink(aTrack).packets()) { if (p.timestamp >= 0) await a.add(p, { decoderConfig: cfg! }); stop(); }
            a.close();
          };
        } else {
          const enc = await getFirstEncodableAudioCodec(['aac', 'opus']);
          if (!enc) throw new Error('This browser cannot encode audio. Please use Chrome or Edge.');
          const a = new AudioBufferSource({ codec: enc, bitrate: 192_000 }); output.addAudioTrack(a);
          audio = async () => {
            if (job.cleaned) await a.add(job.cleaned);
            else for await (const b of new AudioBufferSink(aTrack!).buffers()) { await a.add(b.buffer); stop(); }
            a.close();
          };
        }
      }
      await output.start();

      const video = async () => {
        const paint = async (f: number, drawPicture: (() => void) | null) => {
          const t = f / fps;
          if (job.kind === 'video') {
            if (drawPicture) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); drawPicture(); } else { ctx.fillStyle = '#0b0b11'; ctx.fillRect(0, 0, W, H); }
            const i = activeIndex(segs, t);
            if (job.mask && drawPicture && behindAt(i)) {
              const person = await job.mask.cutout(canvas, W, H);
              caption(t, 'behind'); ctx.drawImage(person, 0, 0, W, H); caption(t, 'front');
            } else caption(t);
            mark();
          } else { ctx.fillStyle = SCREEN[job.kind as 'green' | 'blue']; ctx.fillRect(0, 0, W, H); caption(t); }
          await src.add(t, 1 / fps);
          await breathe(f);
        };
        if (vTrack && job.kind === 'video') {
          if (!(await vTrack.canDecode())) throw new Error('This browser cannot read this video format. Convert it to MP4 (H.264) and try again.');
          const first = await vTrack.getFirstTimestamp();
          const times = (function* () { for (let f = 0; f < frames; f++) yield Math.max(first, f / fps); })();
          let f = 0;
          for await (const s of new VideoSampleSink(vTrack).samplesAtTimestamps(times)) {
            try { await paint(f++, s ? () => s.draw(ctx, 0, 0, W, H) : () => {}); } finally { s?.close(); }
          }
        } else for (let f = 0; f < frames; f++) await paint(f, null);
        src.close();
      };
      await Promise.all([video(), audio?.()]);
    }
    await output.finalize();
    job.onProgress?.(1);
    return target instanceof BufferTarget ? new Blob([target.buffer!], { type: alpha ? 'video/quicktime' : 'video/mp4' }) : null;
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  } finally { (input as any).dispose?.(); }
}
