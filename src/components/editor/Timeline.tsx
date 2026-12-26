'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { moveSeg, retime, segWords, type Seg } from '@/lib/segments';
import { withScript, type WordStyle } from '@/lib/captionStyle';

export interface TimelineHandle { setTime: (t: number, playing: boolean) => void }
interface Props {
  segs: Seg[]; words: Record<string, WordStyle>; duration: number; mode: 'word' | 'line'; pxPerSec: number; setPxPerSec: (f: (z: number) => number) => void;
  peaks: Float32Array | null; selLines: Set<number>; selWords: Set<string>;
  onSeek: (t: number) => void; onSelectLine: (i: number, e: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }) => void; onSelectWord: (key: string, additive: boolean) => void;
  onChange: (i: number, seg: Seg, merge: string) => void;
}
const label = (t: number, tenth: boolean) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}${tenth ? `.${Math.round((t % 1) * 10)}` : ''}`;
const FONT = withScript("'Inter',sans-serif");

const Timeline = forwardRef<TimelineHandle, Props>(function Timeline(p, ref) {
  const { segs, duration, mode, pxPerSec: px, setPxPerSec, peaks, selLines, selWords, words } = p;
  const box = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), wave = useRef<HTMLCanvasElement>(null);
  const now = useRef(0), pxRef = useRef(px); pxRef.current = px;
  const [view, setView] = useState({ from: 0, to: 60 });
  const width = Math.max(duration * px, 300);

  /* Only what is scrolled into view (plus one screen either side) exists. */
  const sync = useCallback(() => {
    const el = box.current; if (!el) return;
    const from = el.scrollLeft / pxRef.current, span = el.clientWidth / pxRef.current;
    setView((v) => (from >= v.from + 0.01 && from + span <= v.to - 0.01 && v.to - v.from < span * 5 ? v : { from: Math.max(0, from - span), to: from + span * 2 }));
  }, []);

  /* Real waveform, drawn for the visible part only. One canvas for the whole
     timeline is wider than browsers allow once zoomed in, and went blank. */
  const drawWave = useCallback(() => {
    const el = box.current, c = wave.current; if (!el || !c) return;
    const w = el.clientWidth, h = 44, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(w * dpr) || c.height !== h * dpr) { c.width = Math.round(w * dpr); c.height = h * dpr; }
    const x = c.getContext('2d')!; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
    if (!peaks) return;
    x.fillStyle = getComputedStyle(el).getPropertyValue('--accent') || '#4f8cff'; x.globalAlpha = 0.65;
    for (let i = 0; i < w; i += 3) {
      const a = Math.floor(((el.scrollLeft + i) / pxRef.current) * 50), b = Math.max(a + 1, Math.floor(((el.scrollLeft + i + 3) / pxRef.current) * 50));
      let m = 0; for (let k = a; k < b && k < peaks.length; k++) if (peaks[k] > m) m = peaks[k];
      if (a < peaks.length) { const bh = Math.max(1.5, m * (h - 4)); x.fillRect(i, (h - bh) / 2, 2, bh); }
    }
  }, [peaks]);

  useEffect(() => { sync(); drawWave(); if (head.current) head.current.style.transform = `translateX(${now.current * px}px)`; }, [px, width, sync, drawWave]);
  useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(() => { sync(); drawWave(); }); ro.observe(el); return () => ro.disconnect(); }, [sync, drawWave]);

  useImperativeHandle(ref, () => ({
    setTime(t, playing) {
      now.current = t;
      const el = box.current; if (!el || !head.current) return;
      const x = t * pxRef.current;
      head.current.style.transform = `translateX(${x}px)`;
      if (playing && (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - 60)) el.scrollLeft = Math.max(0, x - 80);
    },
  }), []);

  /* Ctrl + wheel / pinch zooms around the pointer. */
  useEffect(() => {
    const el = box.current; if (!el) return;
    const zoom = (k: number, clientX: number) => {
      const r = el.getBoundingClientRect(), at = (el.scrollLeft + clientX - r.left) / pxRef.current;
      setPxPerSec((z) => { const n = Math.min(240, Math.max(4, z * k)); requestAnimationFrame(() => { el.scrollLeft = at * n - (clientX - r.left); }); return n; });
    };
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.004), e.clientX); } };
    let d0 = 0;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const ts = (e: TouchEvent) => { if (e.touches.length === 2) d0 = dist(e.touches); };
    const tm = (e: TouchEvent) => { if (e.touches.length === 2 && d0) { e.preventDefault(); const d = dist(e.touches); zoom(d / d0, (e.touches[0].clientX + e.touches[1].clientX) / 2); d0 = d; } };
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('touchstart', ts, { passive: true }); el.addEventListener('touchmove', tm, { passive: false });
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('touchstart', ts); el.removeEventListener('touchmove', tm); };
  }, [setPxPerSec]);

  const drag = (e: React.PointerEvent, i: number, kind: 'start' | 'end' | 'move') => {
    if (e.button) return;
    e.stopPropagation(); e.preventDefault();
    const s0 = segs[i], x0 = e.clientX, prev = segs[i - 1]?.end ?? 0, next = segs[i + 1]?.start ?? duration, len = s0.end - s0.start;
    const snap = 6 / px; let moved = false;
    const pull = (v: number, to: number[]) => to.find((t) => Math.abs(v - t) < snap) ?? v;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      const dt = (ev.clientX - x0) / px;
      if (kind === 'move') {
        let a = s0.start + dt; const b = pull(a + len, [next, now.current]); a = b !== a + len ? b - len : pull(a, [prev, now.current]);
        // Captions may touch but not overlap; overlapping ones cannot both be shown.
        a = Math.max(prev, Math.min(Math.max(prev, next - len), a));
        p.onChange(i, moveSeg(s0, a - s0.start), `move${s0.id}`);
      } else if (kind === 'start') p.onChange(i, retime(s0, Math.max(prev, Math.min(s0.end - 0.1, pull(s0.start + dt, [prev, now.current]))), s0.end), `edge${s0.id}`);
      else p.onChange(i, retime(s0, s0.start, Math.min(next, Math.max(s0.start + 0.1, pull(s0.end + dt, [next, now.current])))), `edge${s0.id}`);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (!moved) { p.onSelectLine(i, ev); if (!ev.shiftKey && !ev.ctrlKey && !ev.metaKey) p.onSeek(s0.start); }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };

  const every = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => s * px >= 58) || 600;
  const ticks = useMemo(() => { const out: number[] = []; for (let t = Math.floor(view.from / every) * every; t <= Math.min(duration, view.to); t += every) if (!t || t * px < width - 34) out.push(t); return out; }, [view, every, duration, px, width]);
  const inView = useMemo(() => segs.map((s, i) => ({ s, i })).filter(({ s }) => s.end >= view.from && s.start <= view.to), [segs, view]);

  const scrub = (e: React.PointerEvent) => {
    if (e.button) return;
    const el = box.current!; const go = (cx: number) => p.onSeek(Math.max(0, Math.min(duration, (cx - el.getBoundingClientRect().left + el.scrollLeft) / px)));
    go(e.clientX);
    if (e.pointerType === 'touch') return;
    const m = (ev: PointerEvent) => go(ev.clientX), u = () => { window.removeEventListener('pointermove', m); window.removeEventListener('pointerup', u); };
    window.addEventListener('pointermove', m); window.addEventListener('pointerup', u);
  };

  return (
    <div className="relative mt-2 overflow-hidden rounded-xl border" style={{ borderColor: 'var(--editor-border)', background: 'var(--editor-panel)' }}>
      <div ref={box} className="editor-scroll relative overflow-x-auto" onScroll={() => { sync(); drawWave(); }} onPointerDown={scrub}>
        <div className="relative select-none" style={{ width, height: 128 }}>
          <div className="relative h-6 border-b" style={{ borderColor: 'var(--editor-border)' }}>
            {ticks.map((t) => (
              <span key={t} className="absolute bottom-0 top-0 border-l pl-1 pt-0.5 text-[10px] tabular-nums" style={{ left: t * px, borderColor: 'var(--editor-border)', color: 'var(--text-muted)' }}>{label(t, every < 1)}</span>
            ))}
          </div>
          <div className="relative h-[54px]">
            {mode === 'line'
              ? inView.map(({ s, i }) => {
                  const w = Math.max(3, (s.end - s.start) * px - 1), sel = selLines.has(s.id), grip = w > 26;
                  return (
                    <div key={s.id} data-tl-seg={i} title={s.text} className="tl-seg absolute top-1.5 flex h-[42px] items-stretch overflow-hidden text-[11px] font-semibold" style={{ left: s.start * px, width: w, fontFamily: FONT, ...(sel ? { outline: '2px solid var(--accent)', outlineOffset: -1 } : {}) }}>
                      {grip && <span onPointerDown={(e) => drag(e, i, 'start')} className="w-1.5 shrink-0 cursor-ew-resize" style={{ background: 'rgba(127,160,255,.45)' }} />}
                      <span onPointerDown={(e) => drag(e, i, 'move')} className="flex min-w-0 flex-1 cursor-grab items-center px-1 active:cursor-grabbing">{w > 18 && <span className="truncate">{s.text}</span>}</span>
                      {grip && <span onPointerDown={(e) => drag(e, i, 'end')} className="w-1.5 shrink-0 cursor-ew-resize" style={{ background: 'rgba(127,160,255,.45)' }} />}
                    </div>
                  );
                })
              : inView.flatMap(({ s, i }) => segWords(s, i).map((w) => {
                  const wpx = Math.max(3, (w.end - w.start) * px - 1);
                  return (
                    <button key={w.key} type="button" title={w.text} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { p.onSelectWord(w.key, e.metaKey || e.ctrlKey || e.shiftKey); p.onSeek(w.start); }}
                      className="tl-word absolute top-1.5 flex h-[42px] items-center justify-center overflow-hidden rounded-md px-0.5 text-[11px] font-semibold"
                      style={{ left: w.start * px, width: wpx, background: words[w.key]?.emphasized ? 'var(--accent)' : 'var(--editor-block)', color: words[w.key]?.emphasized ? '#fff' : 'var(--text)', fontFamily: FONT, ...(selWords.has(w.key) ? { outline: '2px solid var(--accent)', outlineOffset: 1 } : {}) }}>
                      {wpx > 16 && <span className="truncate">{w.text}</span>}
                    </button>
                  );
                }))}
          </div>
          <div className="sticky left-0" style={{ width: box.current?.clientWidth || '100%', height: 44 }}><canvas ref={wave} className="block h-[44px] w-full" aria-hidden /></div>
          <div ref={head} className="pointer-events-none absolute inset-y-0 left-0 z-10" style={{ willChange: 'transform' }}>
            <div className="h-full w-0.5" style={{ background: 'var(--accent)' }} />
            <div className="absolute -left-[5px] top-0 h-2.5 w-3" style={{ background: 'var(--accent)', clipPath: 'polygon(0 0,100% 0,50% 100%)' }} />
          </div>
        </div>
      </div>
    </div>
  );
});
export default Timeline;
