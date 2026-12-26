'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Check } from 'lucide-react';
import { PLANS } from '@/types';
import { useAuth } from '@/context/AuthContext';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const SAVE = Math.max(...PLANS.filter((p) => p.priceMonthly).map((p) => Math.floor((1 - p.priceYearly / p.priceMonthly) * 100)));

export default function Pricing() {
  const [yearly, setYearly] = useState(false);
  const { user } = useAuth();
  return (
    <section id="pricing" className="lp-section">
      <div className="lp-wrap">
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div>
            <h2 className="lp-h2">Pick a plan</h2>
            <p className="lp-lead mt-4 max-w-[30rem]">Start free. Upgrade when you caption more or need higher quality exports.</p>
          </div>
          <div role="group" aria-label="Billing" className="flex rounded-full border p-1" style={{ borderColor: 'var(--lp-line)' }}>
            {[false, true].map((y) => (
              <button key={String(y)} type="button" aria-pressed={yearly === y} onClick={() => setYearly(y)} className="rounded-full px-5 py-2.5 text-[15px] font-semibold transition-colors"
                style={yearly === y ? { background: 'var(--text)', color: 'var(--bg)' } : { color: 'var(--text-muted)' }}>{y ? `Yearly, save ${SAVE}%` : 'Monthly'}</button>
            ))}
          </div>
        </div>

        <div className="mt-12 grid overflow-hidden rounded-[20px] border md:grid-cols-2 lg:grid-cols-4" style={{ borderColor: 'var(--lp-line)', background: 'var(--lp-line)', gap: 1 }}>
          {PLANS.map((p) => {
            const price = yearly ? p.priceYearly : p.priceMonthly, free = p.priceMonthly === 0;
            const href = free ? (user ? '/dashboard' : '/sign-in') : `/checkout?plan=${p.id}&billing=${yearly ? 'yearly' : 'monthly'}`;
            return (
              <div key={p.id} className="flex flex-col p-7" style={{ background: p.popular ? 'color-mix(in srgb, var(--accent) 12%, var(--bg))' : 'var(--bg)' }}>
                <div className="flex min-h-[30px] items-center justify-between gap-2">
                  <h3 className="text-xl font-semibold">{p.name.replace(/ Plan$/, '')}</h3>
                  {p.popular && <span className="rounded-md px-2.5 pb-0.5 pt-1 text-sm font-semibold text-white" style={{ background: 'var(--accent)' }}>Most popular</span>}
                </div>
                <p className="mt-5 text-[2.6rem] font-bold leading-none tracking-tight">{inr(price)}</p>
                <p className="mt-2 min-h-[48px] text-[15px] leading-snug" style={{ color: 'var(--text-muted)' }}>{free ? 'No card needed' : yearly ? `a month plus GST, ${inr(price * 12)} billed yearly` : 'a month plus GST'}</p>
                <Link href={href} className={`mt-5 text-center ${p.popular ? 'btn-primary' : 'btn-ghost'} !py-3`}>{free ? 'Start free' : `Choose ${p.name.replace(/ Plan$/, '')}`}</Link>
                <p className="mt-7 font-semibold">{p.id === 'free' ? 'Includes' : p.tagline}</p>
                <ul className="mt-3 space-y-2.5">
                  {[`Videos up to ${p.uploadDurationMinutes} min each`, ...p.features].map((f) => (
                    <li key={f} className="flex items-start gap-2.5 leading-snug" style={{ color: 'var(--text-muted)' }}><Check size={17} className="mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} />{f}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
