'use client';

import { useEffect, useState, type RefObject } from 'react';

/** True while the element is on (or near) screen. Videos and canvases stop
 *  when it is false, so the page never decodes what nobody is looking at. */
export function useInView(ref: RefObject<Element>, margin = '0px'): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, margin]);
  return seen;
}

export function useReducedMotion(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)');
    const f = () => setOn(m.matches); f(); m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return on;
}
