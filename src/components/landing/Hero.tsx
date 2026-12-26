'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { SOCIAL_PROOF } from '@/lib/landingDefaults';
import { useAuth } from '@/context/AuthContext';
import { useReducedMotion } from './useInView';

/** Each language written the way its own speakers write it. */
const NAMES: Array<{ t: string; lang: string; rtl?: boolean }> = [
  { t: 'हिन्दी', lang: 'hi' }, { t: 'English', lang: 'en' }, { t: 'ગુજરાતી', lang: 'gu' }, { t: 'मराठी', lang: 'mr' }, { t: 'தமிழ்', lang: 'ta' },
  { t: 'বাংলা', lang: 'bn' }, { t: 'ਪੰਜਾਬੀ', lang: 'pa' }, { t: 'తెలుగు', lang: 'te' }, { t: 'اردو', lang: 'ur', rtl: true }, { t: 'Hinglish', lang: 'hi-Latn' },
];
const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function CaptionBox() {
  const [i, setI] = useState(0);
  const [w, setW] = useState<number>();
  const box = useRef<HTMLSpanElement>(null), word = useRef<HTMLSpanElement>(null);
  const still = useReducedMotion();
  useEffect(() => {
    if (still) return;
    const id = setInterval(() => { if (!document.hidden) setI((x) => (x + 1) % NAMES.length); }, 2200);
    return () => clearInterval(id);
  }, [still]);
  useIso(() => {
    const fit = () => {
      if (!box.current || !word.current) return;
      const cs = getComputedStyle(box.current);
      setW(Math.ceil(word.current.getBoundingClientRect().width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)));
    };
    fit(); document.fonts?.ready.then(fit); window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [i]);
  const n = NAMES[i];
  return (
    <span ref={box} aria-hidden className="cap-box box-border text-left" style={{ width: w }}>
      <span ref={word} key={i} lang={n.lang} dir={n.rtl ? 'rtl' : undefined} className="cap-fill">{n.t}</span>
    </span>
  );
}

export default function Hero() {
  const { user } = useAuth();
  const p = SOCIAL_PROOF;
  return (
    <section className="relative overflow-hidden pt-[clamp(3.5rem,8vw,6.5rem)]">
      <div className="lp-wrap text-center">
        <h1 className="lp-h1">
          Captions that speak
          <span className="sr-only"> Hindi, English, Gujarati, Marathi and every major desi language</span>
          <span className="mt-[0.14em] block"><CaptionBox /></span>
        </h1>
        <p className="lp-lead mx-auto mt-8 max-w-[38rem]">
          Upload a video and get styled, editable captions in native script or Roman. Made by desi creators, for desi creators.
        </p>
        <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
          <Link href={user ? '/dashboard' : '/sign-in'} className="btn-primary !px-7 !py-3.5 text-lg">Caption a video free</Link>
          <a href="#languages" className="btn-ghost !px-7 !py-3.5 text-lg">Watch the demo</a>
        </div>
        {p && (p.users || p.rating) && (
          <p className="mt-6 flex items-center justify-center gap-2 text-[15px]" style={{ color: 'var(--text-muted)' }}>
            {p.rating && <><Star size={16} className="fill-amber-400 text-amber-400" /> {p.rating} on {p.source || 'Google'}</>}
            {p.rating && p.users && <span aria-hidden>|</span>}
            {p.users && <>{p.users} creators use YesEditor</>}
          </p>
        )}
      </div>

      <div className="relative mt-[clamp(3rem,6vw,5rem)]" style={{ background: 'linear-gradient(180deg, transparent 0 34%, var(--lp-stage) 34%)' }}>
        <div className="mx-auto w-full max-w-[1320px] px-3 pb-[clamp(3rem,6vw,5.5rem)] sm:px-8">
          <Shot name="editor" alt="The YesEditor editor: captions on the left, the video with a styled Hindi caption in the middle, templates on the right and the timeline below" w={1440} h={900} eager />
        </div>
      </div>
    </section>
  );
}

/** A real screenshot of the app, in the version that matches the theme. */
export function Shot({ name, alt, w, h, eager }: { name: string; alt: string; w: number; h: number; eager?: boolean }) {
  return (
    <div className="lp-frame">
      {(['dark', 'light'] as const).map((t) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={t} src={`/landing/${name}-${t}.webp`} alt={alt} width={w} height={h} loading={eager && t === 'dark' ? 'eager' : 'lazy'} decoding="async"
          className={`h-auto w-full ${t === 'dark' ? 'hidden dark:block' : 'block dark:hidden'}`} />
      ))}
    </div>
  );
}
