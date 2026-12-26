'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { FAQ_ITEMS, SOCIAL_LINKS, SUPPORT_EMAIL, SUPPORT_WHATSAPP } from '@/lib/landingDefaults';
import Logo from '@/components/Logo';
import { useAuth } from '@/context/AuthContext';

export function FAQ() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="lp-section !pt-0">
      <div className="lp-wrap grid gap-10 lg:grid-cols-[5fr_7fr] lg:gap-16">
        <div>
          <h2 className="lp-h2">Questions, answered</h2>
          <p className="lp-lead mt-4">Something else? Write to <a href={`mailto:${SUPPORT_EMAIL}`} className="underline underline-offset-4" style={{ color: 'var(--text)' }}>{SUPPORT_EMAIL}</a></p>
        </div>
        <div className="border-t" style={{ borderColor: 'var(--lp-line)' }}>
          {FAQ_ITEMS.map((it, i) => {
            const on = open === i;
            return (
              <div key={it.q} className="border-b" style={{ borderColor: 'var(--lp-line)' }}>
                <h3>
                  <button type="button" id={`q${i}`} aria-expanded={on} aria-controls={`a${i}`} onClick={() => setOpen(on ? null : i)} className="flex w-full items-center justify-between gap-6 py-5 text-left text-lg font-semibold">
                    {it.q}<ChevronDown size={20} className="shrink-0 transition-transform duration-200" style={{ transform: on ? 'rotate(180deg)' : 'none', color: 'var(--text-muted)' }} />
                  </button>
                </h3>
                <div id={`a${i}`} role="region" aria-labelledby={`q${i}`} className="grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none" style={{ gridTemplateRows: on ? '1fr' : '0fr' }}>
                  <div className="overflow-hidden" style={{ visibility: on ? 'visible' : 'hidden' }}><p className="max-w-[62ch] pb-6 text-lg leading-relaxed" style={{ color: 'var(--text-muted)' }}>{it.a}</p></div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  const { user } = useAuth();
  const cols: Array<[string, Array<[string, string]>]> = [
    ['Product', [['#languages', 'Languages'], ['#templates', 'Templates'], ['#features', 'Features'], ['#pricing', 'Pricing']]],
    ['Contact', [[`mailto:${SUPPORT_EMAIL}`, 'Email'], ...(SUPPORT_WHATSAPP ? [[`https://wa.me/${SUPPORT_WHATSAPP}`, 'WhatsApp'] as [string, string]] : []), ...SOCIAL_LINKS.map((s) => [s.href, s.label] as [string, string])]],
  ];
  return (
    <footer style={{ background: 'var(--lp-stage)' }}>
      <div className="lp-wrap py-[clamp(4rem,8vw,6.5rem)] text-center">
        <h2 className="lp-h2 mx-auto max-w-[20ch]">Your next video, captioned before the chai gets cold</h2>
        <Link href={user ? '/dashboard' : '/sign-in'} className="btn-primary mt-8 !px-7 !py-3.5 text-lg">Caption a video free</Link>
      </div>
      <div className="border-t" style={{ borderColor: 'var(--lp-line)' }}>
        <div className="lp-wrap flex flex-wrap justify-between gap-10 py-12">
          <div className="max-w-[20rem]"><Logo /><p className="mt-3 leading-relaxed" style={{ color: 'var(--text-muted)' }}>Made by desi creators, for desi creators.</p></div>
          <div className="flex gap-16 sm:gap-24">
            {cols.map(([title, links]) => (
              <nav key={title} aria-label={title}>
                <p className="font-semibold">{title}</p>
                <ul className="mt-3 space-y-2">
                  {links.map(([href, label]) => <li key={label}><a href={href} className="nav-link" {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{label}</a></li>)}
                </ul>
              </nav>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
