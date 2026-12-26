'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { DEMO_LANGUAGES, previewOf, type DemoLanguage } from '@/lib/landingDefaults';
import { useInView, useReducedMotion } from './useInView';

const StyleWall = dynamic(() => import('./StyleWall'), { ssr: false });

/* ── All your favourite templates ──────────────────────────────────────────
   Plays the same clips as "Select your language", one after another. The next
   and previous clip wait at the sides; only the middle one is decoded. */
export default function Templates({ languages }: { languages?: DemoLanguage[] }) {
  const items = (languages && languages.length ? languages : DEMO_LANGUAGES)
    .map((l) => ({ name: l.name, ...previewOf((l.native ?? l.single ?? l.roman)!) }));
  const n = items.length;
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(true);
  const stage = useRef<HTMLDivElement>(null), wall = useRef<HTMLDivElement>(null), tabs = useRef<HTMLDivElement>(null);
  const videos = useRef<Array<HTMLVideoElement | null>>([]), bar = useRef<HTMLSpanElement>(null);
  const near = useInView(stage, '600px'), inView = useInView(stage, '-15% 0px'), wallNear = useInView(wall, '500px'), still = useReducedMotion();
  const [wallOn, setWallOn] = useState(false);
  useEffect(() => { if (wallNear) setWallOn(true); }, [wallNear]);
  useEffect(() => { if (still) setPlaying(false); }, [still]);

  const go = useCallback((i: number) => setAt(((i % n) + n) % n), [n]);

  useEffect(() => {
    videos.current.forEach((v, i) => {
      if (!v) return;
      if (i === at && inView && playing) { if (v.ended) v.currentTime = 0; v.play().catch(() => {}); }
      else { v.pause(); if (i !== at && v.currentTime) v.currentTime = 0; }
    });
    // Keep the chosen language's button in sight on narrow screens.
    const t = tabs.current, b = t?.children[at] as HTMLElement | undefined;
    if (t && b) t.scrollTo({ left: b.offsetLeft - (t.clientWidth - b.clientWidth) / 2, behavior: still ? 'auto' : 'smooth' });
  }, [at, inView, playing, still, near]);

  const swipe = useRef<number | null>(null);
  if (!n) return null;

  return (
    <section id="templates" className="lp-section overflow-hidden" style={{ background: 'var(--lp-stage)' }}>
      <div className="lp-wrap text-center">
        <h2 className="lp-h2">All your favourite templates</h2>
        <p className="lp-lead mx-auto mt-4 max-w-[36rem]">Every style works in every language. Change the font, colour, motion and position, or save your own.</p>
      </div>

      <div ref={stage} role="group" aria-roledescription="carousel" aria-label="Template videos" className="relative mx-auto mt-12 aspect-video w-[min(780px,86vw)] touch-pan-y select-none"
        onPointerDown={(e) => { swipe.current = e.clientX; }} onPointerCancel={() => { swipe.current = null; }}
        onPointerUp={(e) => { const d = swipe.current === null ? 0 : e.clientX - swipe.current; swipe.current = null; if (Math.abs(d) > 40) go(at + (d < 0 ? 1 : -1)); }}>
        {items.map((it, i) => {
          let o = i - at; if (o > n / 2) o -= n; if (o < -n / 2) o += n;
          const a = Math.abs(o), shown = a <= 2;
          return (
            <div key={`${it.name}-${i}`} aria-hidden={o !== 0} onClick={() => { if (o !== 0 && a <= 2) go(i); }}
              className={`absolute inset-0 overflow-hidden rounded-[18px] bg-black transition-[transform,opacity] duration-500 ease-out motion-reduce:transition-none ${o ? 'cursor-pointer' : ''}`}
              style={{ transform: `translateX(${Math.sign(o) * (a === 0 ? 0 : a === 1 ? 62 : 108)}%) scale(${a === 0 ? 1 : a === 1 ? 0.78 : 0.6})`, zIndex: 10 - a, opacity: shown ? 1 : 0, pointerEvents: shown ? 'auto' : 'none', boxShadow: a === 0 ? '0 40px 80px -45px rgba(0,0,0,.75)' : 'none' }}>
              {near && a <= 2 && (
                <video ref={(v) => { videos.current[i] = v; }} src={it.src} poster={it.poster} muted playsInline preload={a === 0 ? 'auto' : it.poster ? 'none' : 'metadata'} className="h-full w-full object-cover"
                  onEnded={() => { if (i === at) go(at + 1); }}
                  onTimeUpdate={(e) => { const v = e.currentTarget; if (i === at && bar.current && v.duration) bar.current.style.transform = `scaleX(${v.currentTime / v.duration})`; }} />
              )}
              <span className="pointer-events-none absolute inset-0 bg-black transition-opacity duration-500" style={{ opacity: a === 0 ? 0 : a === 1 ? 0.45 : 0.7 }} />
            </div>
          );
        })}
      </div>

      <div className="lp-wrap mt-8 flex items-center justify-center gap-2 sm:gap-3">
        <Round label="Previous" onClick={() => go(at - 1)}><ChevronLeft size={20} /></Round>
        <div ref={tabs} role="group" aria-label="Language" className="no-bar relative flex min-w-0 gap-1 overflow-x-auto rounded-full border p-1" style={{ borderColor: 'var(--lp-line)', background: 'var(--bg)' }}>
          {items.map((it, i) => (
            <button key={`${it.name}-${i}`} type="button" aria-pressed={i === at} onClick={() => go(i)} className="relative shrink-0 overflow-hidden rounded-full px-4 py-2 text-[15px] font-medium transition-colors"
              style={i === at ? { background: 'color-mix(in srgb, var(--accent) 22%, var(--bg))', color: 'var(--text)' } : { color: 'var(--text-muted)' }}>
              {i === at && <span ref={bar} key={at} aria-hidden className="absolute inset-0 origin-left" style={{ background: 'color-mix(in srgb, var(--accent) 38%, var(--bg))', transform: 'scaleX(0)', transition: 'transform .26s linear' }} />}
              <span className="relative">{it.name}</span>
            </button>
          ))}
        </div>
        <Round label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying((x) => !x)}>{playing ? <Pause size={18} /> : <Play size={18} />}</Round>
        <Round label="Next" onClick={() => go(at + 1)}><ChevronRight size={20} /></Round>
      </div>

      <div ref={wall} className="lp-wrap mt-[clamp(3.5rem,6vw,5.5rem)] min-h-[320px]">{wallOn && <StyleWall />}</div>
    </section>
  );
}

function Round({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border transition-colors hover:border-[var(--text-muted)]" style={{ borderColor: 'var(--lp-line)', background: 'var(--bg)' }}>{children}</button>;
}
