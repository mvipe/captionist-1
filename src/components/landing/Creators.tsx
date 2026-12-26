'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Volume2, VolumeX } from 'lucide-react';
import type { Creator } from '@/types';
import { DEMO_LANGUAGES, type DemoLanguage } from '@/lib/landingDefaults';
import { LANGUAGES } from '@/lib/languages';
import { useInView, useReducedMotion } from './useInView';

/* ── Favourite creators ────────────────────────────────────────────────────
   One straight line with a fixed gap, so faces and names can never touch. The
   creator nearest the middle is brought forward and their name turns into a
   caption. One full set is always at least as wide as the row, so nobody is
   on screen twice. Hover, touch or keyboard focus stops it. */
const SPEED = 34; // px per second

function Badge({ c }: { c: Creator }) {
  return (
    <>
      <span data-face className="block h-[108px] w-[108px] overflow-hidden rounded-full will-change-transform sm:h-[156px] sm:w-[156px]" style={{ background: 'var(--card)', boxShadow: '0 0 0 1px var(--lp-line)' }}>
        {c.avatarUrl
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={c.avatarUrl} alt="" draggable={false} className="h-full w-full object-cover" />
          : <span className="grid h-full w-full place-items-center text-4xl font-bold">{c.name.charAt(0)}</span>}
      </span>
      <span data-name className="mt-7 block max-w-full truncate rounded-lg px-3 pb-0.5 pt-1.5 text-[17px] font-semibold leading-tight transition-colors duration-300 sm:text-xl">{c.name}</span>
      <span className="mt-1 block h-6 max-w-full truncate px-2 text-[15px]" style={{ color: 'var(--text-muted)' }}>{c.subtitle}</span>
    </>
  );
}

export function Creators({ creators }: { creators: Creator[] }) {
  const row = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null);
  const hold = useRef(false);
  const inView = useInView(row, '100px'), still = useReducedMotion();
  const n = creators.length;
  const moves = n > 2 && !still;

  useEffect(() => {
    const r = row.current, t = track.current;
    if (!r || !t || !moves) return;
    const items = Array.from(t.children) as HTMLElement[];
    const faces = items.map((el) => el.querySelector<HTMLElement>('[data-face]')!), names = items.map((el) => el.querySelector<HTMLElement>('[data-name]')!);
    let step = 0, W = 0, x = 0, last = 0, raf = 0, front = -1;
    const size = () => {
      W = r.clientWidth; step = Math.max(W < 640 ? 188 : 232, Math.ceil(W / (n - 0.5)));
      items.forEach((el) => { el.style.width = `${step}px`; });
      t.style.width = `${step * items.length}px`;
    };
    const paint = () => {
      const set = step * n; x = ((x % set) + set) % set;
      t.style.transform = `translate3d(${-x}px,0,0)`;
      let best = -1, near = Infinity;
      items.forEach((_, i) => {
        const d = Math.abs(i * step + step / 2 - x - W / 2);
        const k = Math.max(0, 1 - d / step);            // 1 in the middle, 0 one place away
        faces[i].style.transform = `scale(${1 + 0.17 * k * k * (3 - 2 * k)})`;
        if (d < near) { near = d; best = i; }
      });
      if (best !== front) { names[front]?.removeAttribute('data-front'); names[best].setAttribute('data-front', ''); front = best; }
    };
    size(); x = step * n + step / 2 - W / 2; paint();
    const loop = (now: number) => { if (last && !hold.current) x += (SPEED * Math.min(64, now - last)) / 1000; last = now; paint(); raf = requestAnimationFrame(loop); };
    if (inView) raf = requestAnimationFrame(loop);
    const ro = new ResizeObserver(() => { size(); paint(); }); ro.observe(r);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [moves, n, inView]);

  if (!n) return null;
  const stop = (v: boolean) => () => { hold.current = v; };
  return (
    <section className="overflow-hidden pb-8 pt-[clamp(4.5rem,9vw,8rem)]">
      <div className="lp-wrap"><h2 className="lp-h2 mx-auto max-w-[18ch] text-center">Powering teams of your favourite creators</h2></div>
      <div ref={row} onPointerEnter={stop(true)} onPointerLeave={stop(false)} className={`mx-auto mt-10 w-full max-w-[1240px] overflow-hidden pt-5 ${moves ? 'fade-x' : ''}`}>
        <div ref={track} className={moves ? 'flex' : 'flex flex-wrap justify-center gap-x-10 gap-y-10'}>
          {(moves ? [0, 1, 2] : [0]).flatMap((rep) => creators.map((c) => (
            <div key={`${c.id}-${rep}`} aria-hidden={rep > 0} className="creator flex min-w-0 shrink-0 flex-col items-center px-1 text-center"><Badge c={c} /></div>
          )))}
        </div>
      </div>
    </section>
  );
}

/* ── Select your language ──────────────────────────────────────────────────
   Starts when it scrolls into view, with sound if the browser allows it, and
   stops when it leaves. */
export function LanguageSelect({ languages }: { languages?: DemoLanguage[] }) {
  const langs = languages && languages.length ? languages : DEMO_LANGUAGES;
  const [name, setName] = useState(langs[0]?.name ?? '');
  const [variant, setVariant] = useState<'native' | 'roman'>('native');
  const [errored, setErrored] = useState(false);
  const [muted, setMuted] = useState(false);
  const video = useRef<HTMLVideoElement>(null), frame = useRef<HTMLDivElement>(null);
  const inView = useInView(frame, '-25% 0px'), still = useReducedMotion();

  const sel = langs.find((l) => l.name === name) ?? langs[0];
  const both = !!sel && !sel.single && !!sel.native && !!sel.roman;
  const src = !sel ? '' : sel.single || (variant === 'roman' ? sel.roman || sel.native : sel.native || sel.roman) || '';
  const sample = LANGUAGES.find((l) => l.name.toLowerCase() === sel?.name.toLowerCase());

  useEffect(() => {
    const v = video.current; if (!v || !src || errored) return;
    if (!inView) { v.pause(); return; }
    if (still) return;
    v.muted = muted;
    v.play().catch(() => { if (!v.muted) { v.muted = true; setMuted(true); v.play().catch(() => {}); } });
    // `muted` is applied by the button itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, inView, errored, still]);

  const toggle = () => { const v = video.current; if (!v) return; v.muted = !v.muted; setMuted(v.muted); if (!v.muted) v.play().catch(() => {}); };

  return (
    <section id="languages" className="lp-section">
      <div className="lp-wrap grid items-center gap-10 lg:grid-cols-[5fr_7fr] lg:gap-16">
        <div>
          <h2 className="lp-h2">Select your language</h2>
          <p className="lp-lead mt-4 max-w-[30rem]">Pick one and play the clip to see how its captions look, in its own script or in Roman.</p>
          <div className="mt-7 flex flex-wrap gap-2.5">
            {langs.map((l) => {
              const on = l.name === sel?.name;
              return <button key={l.name} type="button" aria-pressed={on} onClick={() => { setName(l.name); setVariant('native'); setErrored(false); }} className="lp-chip">{on && <CheckCircle2 size={16} />}{l.name}</button>;
            })}
          </div>
          <div className="mt-7 min-h-[84px]">
            {both ? (
              <div className="grid max-w-[26rem] grid-cols-2 overflow-hidden rounded-xl border" style={{ borderColor: 'var(--lp-line)' }} role="group" aria-label="Script">
                {(['native', 'roman'] as const).map((m) => (
                  <button key={m} type="button" aria-pressed={variant === m} onClick={() => { setVariant(m); setErrored(false); }} className="px-4 py-3 text-left transition-colors"
                    style={variant === m ? { background: 'color-mix(in srgb, var(--accent) 14%, transparent)', boxShadow: 'inset 0 0 0 2px var(--accent)', borderRadius: 11 } : { color: 'var(--text-muted)' }}>
                    <span className="block text-[15px] font-semibold">{m === 'native' ? 'Native script' : 'Roman script'}</span>
                    <span className="mt-0.5 block truncate text-[15px]">{(m === 'native' ? sample?.native : sample?.roman) || ' '}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div ref={frame} className="lp-frame relative aspect-video">
          {errored || !src ? (
            <div className="grid h-full w-full place-items-center px-6 text-center" style={{ color: 'var(--text-muted)' }}>This clip could not be loaded. Pick another language.</div>
          ) : (
            <>
              <video ref={video} key={src} src={src} poster={undefined} controls={still} loop playsInline muted={muted} preload={inView ? 'auto' : 'metadata'} className="h-full w-full object-cover" onError={() => setErrored(true)} />
              <button type="button" onClick={toggle} aria-label={muted ? 'Turn sound on' : 'Turn sound off'} className="absolute right-3 top-3 inline-flex items-center gap-2 rounded-full px-3 py-2.5 text-[15px] sm:right-4 sm:top-4 sm:px-4 font-semibold text-white backdrop-blur-md transition-opacity hover:opacity-85" style={{ background: 'rgba(0,0,0,.62)' }}>
                {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}<span className="hidden sm:inline">{muted ? 'Turn sound on' : 'Sound on'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
