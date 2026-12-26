'use client';

import { useEffect, useRef } from 'react';
import { drawCaption } from '@/lib/captionRenderer';
import { DEFAULT_STYLE, type CapStyle } from '@/lib/captionStyle';
import type { Seg } from '@/lib/segments';
import type { CustomAnimation } from '@/lib/capAnim';
import { sampleHold, sampleIn, type Motion } from '@/lib/transitions';

const SAMPLE: Seg = { id: 1, start: 0, end: 2, text: 'Make it pop', wt: [[0, 0.35], [0.35, 0.6], [0.6, 1.1]] };

/** A template drawn by the real caption renderer; plays while pointed at. */
export function TemplatePreview({ patch, customs, fontsReady }: { patch: Partial<CapStyle>; customs: CustomAnimation[]; fontsReady: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const play = useRef<(on: boolean) => void>(() => {});
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = 320, H = 180;
    c.width = W * dpr; c.height = H * dpr;
    const x = c.getContext('2d')!;
    const style = { ...DEFAULT_STYLE, ...patch, posX: 50, posY: 50, boxWidth: 92, align: 'center' as const, sideGap: patch.sideGap ? 14 : 0, fontSize: (patch.fontSize || 32) * 1.75 };
    const draw = (t: number) => { x.clearRect(0, 0, c.width, c.height); drawCaption(x, SAMPLE, style, { '1:2': { emphasized: true } }, c.width, c.height, t, { customs }); };
    draw(1.3);
    let raf = 0;
    play.current = (on) => {
      cancelAnimationFrame(raf);
      if (!on) { draw(1.3); return; }
      const t0 = performance.now();
      const loop = () => { const t = ((performance.now() - t0) / 1000) % 2.2; draw(Math.min(t, 1.999)); raf = requestAnimationFrame(loop); };
      loop();
    };
    return () => cancelAnimationFrame(raf);
  }, [patch, customs, fontsReady]);
  return <canvas ref={ref} onPointerEnter={() => play.current(true)} onPointerLeave={() => play.current(false)} className="block aspect-video w-full" />;
}

const css = (m: Motion | null): React.CSSProperties => !m ? {} : {
  opacity: m.opacity, transform: `translate(${m.txEm + m.txPct + m.tx / 40}em, ${m.tyEm + m.tyPct + m.ty / 40}em) rotate(${m.rot}deg) scale(${m.sx}, ${m.sy})`,
  filter: m.blurEm || m.blur ? `blur(${m.blurEm + m.blur / 40}em)` : 'none', letterSpacing: `${m.track}em`,
  color: Number.isNaN(m.hue) ? '' : `hsl(${m.hue} 95% 62%)`, clipPath: m.reveal < 1 ? `inset(0 ${(1 - m.reveal) * 100}% 0 0)` : 'none',
  textShadow: m.split ? `${-m.split}em 0 #ff0044, ${m.split}em 0 #00e5ff` : 'none',
};

/** One transition in the grid. Plays on hover and focus, and while selected. */
export function TransitionTile({ id, name, stage, on, customs, onClick, children }: { id: string; name: string; stage: 'in' | 'hold' | 'out'; on: boolean; customs: CustomAnimation[]; onClick: () => void; children?: React.ReactNode }) {
  const span = useRef<HTMLSpanElement>(null), raf = useRef(0);
  const run = (go: boolean) => {
    cancelAnimationFrame(raf.current);
    const el = span.current; if (!el) return;
    const set = (m: Motion | null) => Object.assign(el.style, { opacity: '', transform: '', filter: '', letterSpacing: '', color: '', clipPath: '', textShadow: '', ...css(m) });
    if (!go || id === 'none') { set(null); return; }
    const t0 = performance.now();
    const loop = () => {
      const t = ((performance.now() - t0) / 1000) % 1.5;
      set(stage === 'hold' ? sampleHold(id, (performance.now() - t0) / 1000, 0) : sampleIn(id, stage === 'in' ? t / 0.6 : 1 - (t - 0.5) / 0.6, customs));
      raf.current = requestAnimationFrame(loop);
    };
    loop();
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return (
    <div className="relative">
      <button type="button" aria-pressed={on} onClick={onClick} onPointerEnter={() => run(true)} onPointerLeave={() => run(false)} onFocus={() => run(true)} onBlur={() => run(false)}
        className="flex h-[68px] w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border px-1 transition"
        style={{ background: on ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'var(--editor-panel)', borderColor: on ? 'var(--accent)' : 'var(--editor-border)' }}>
        <span ref={span} className="inline-block text-lg font-extrabold leading-none">Aa</span>
        <span className="line-clamp-1 max-w-full text-[11px] font-medium" style={{ color: on ? 'var(--accent)' : 'var(--text-muted)' }}>{name}</span>
      </button>
      {children}
    </div>
  );
}
