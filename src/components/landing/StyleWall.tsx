'use client';

import { useEffect, useRef } from 'react';
import { drawCaption, loadCaptionFonts } from '@/lib/captionRenderer';
import { DEFAULT_STYLE, FONT_SHEETS, TEMPLATES, type CapStyle } from '@/lib/captionStyle';
import type { Seg } from '@/lib/segments';
import { useInView, useReducedMotion } from './useInView';

/** Templates drawn live by the same code that draws and exports captions in the
 *  editor, so what is shown here is exactly what people get. */
const PICK: Array<[string, string]> = [
  ['Signature', 'Aaj kuch naya'], ['Tabahi', 'Ekdum tabahi'], ['Neon Pop', 'Raat ka scene'], ['White Card', 'Seedhi si baat'],
  ['Rangoli', 'रंग दे इसे'], ['3D Block', 'Bada socho'], ['Speaker', 'Suno zara dhyan'], ['Golden Hour', 'Shaam ki chai'],
  ['Comic', 'Arre bhai wah'], ['Sunset', 'Chalo phir chalein'], ['Glitch', 'System hila do'], ['Tiles', 'Bas ek click'],
];
const LEN = 2.6;

export default function StyleWall() {
  const root = useRef<HTMLDivElement>(null);
  const inView = useInView(root, '80px'), still = useReducedMotion();

  useEffect(() => {
    if (!inView || !root.current) return;
    FONT_SHEETS.forEach((href) => { if (!document.querySelector(`link[href="${href}"]`)) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l); } });
    const cells = Array.from(root.current.querySelectorAll('canvas')).map((c, i) => {
      const [name, text] = PICK[i], tpl = TEMPLATES.find((t) => t.name === name)!;
      const style = { ...DEFAULT_STYLE, ...tpl.patch, posX: 50, posY: 50, boxWidth: 92, align: 'center' as const, fontSize: (tpl.patch.fontSize || 32) * 2.15 } as CapStyle;
      const words = text.split(' '), each = 1.1 / words.length;
      const seg: Seg = { id: 1, start: 0, end: LEN, text, wt: words.map((_, k) => [k * each, (k + 1) * each] as [number, number]) };
      return { c, x: c.getContext('2d')!, seg, style, em: { [`1:${words.length - 1}`]: { emphasized: true } }, shift: (i % 4) * 0.42 + Math.floor(i / 4) * 0.8 };
    });
    const draw = (t: number, settled = false) => cells.forEach(({ c, x, seg, style, em, shift }) => {
      const r = c.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1), W = Math.round(r.width * d), H = Math.round(r.height * d);
      if (!W) return; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      x.clearRect(0, 0, W, H);
      const p = (t + LEN * 2 - shift) % LEN;
      drawCaption(x, seg, style, em, W, H, Math.min(p, LEN - 0.001), { settled });
    });
    let raf = 0, last = 0, off = false;
    const loop = (now: number) => { if (now - last > 31) { last = now; draw(now / 1000); } raf = requestAnimationFrame(loop); };
    draw(1.5, true);
    Promise.all(cells.map((x) => loadCaptionFonts([x.seg], x.style, {}))).then(() => { if (off) return; draw(1.5, true); if (!still) raf = requestAnimationFrame(loop); });
    return () => { off = true; cancelAnimationFrame(raf); };
  }, [inView, still]);

  return (
    <div ref={root}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {PICK.map(([name, text]) => (
          <figure key={name} className="relative overflow-hidden rounded-xl" style={{ background: '#17191f' }}>
            <canvas role="img" aria-label={`${name}: ${text}`} className="block aspect-[16/8] w-full" />
            <figcaption className="px-3 pb-2.5 text-[15px] font-medium text-[#aab2c2]">{name}</figcaption>
          </figure>
        ))}
      </div>
      <p className="mt-6 text-center" style={{ color: 'var(--text-muted)' }}>12 of the {TEMPLATES.length} templates in the editor. You can also bring in your own animation from Premiere Pro.</p>
    </div>
  );
}
