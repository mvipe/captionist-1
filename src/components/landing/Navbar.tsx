'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import Logo from '@/components/Logo';
import ThemeToggle from '@/components/ThemeToggle';
import { useAuth } from '@/context/AuthContext';

export default function Navbar({ reviews }: { reviews: boolean }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const links = [
    ['#languages', 'Languages'], ['#templates', 'Templates'], ['#features', 'Features'],
    ...(reviews ? [['#testimonials', 'Reviews']] : []), ['#pricing', 'Pricing'],
  ];
  return (
    <header className="sticky top-0 z-50 border-b backdrop-blur-xl" style={{ background: 'var(--navbar-bg)', borderColor: 'var(--lp-line)' }}>
      <nav aria-label="Main" className="lp-wrap flex h-[68px] items-center justify-between gap-4">
        <Link href="/" aria-label="YesEditor home"><Logo /></Link>
        <div className="hidden items-center gap-8 text-[15px] font-medium lg:flex">
          {links.map(([href, label]) => <a key={href} href={href} className="nav-link py-2">{label}</a>)}
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <ThemeToggle className="!hidden sm:!grid" />
          <Link href={user ? '/dashboard' : '/sign-in'} className="btn-primary !px-4 !py-2.5 text-[15px] sm:!px-5">{user ? 'Dashboard' : 'Sign in'}</Link>
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="site-menu" aria-label={open ? 'Close menu' : 'Open menu'}
            className="grid h-10 w-10 place-items-center rounded-lg border lg:hidden" style={{ borderColor: 'var(--lp-line)' }}>
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </nav>
      {open && (
        <div id="site-menu" className="lp-wrap flex flex-col border-t pb-5 pt-2 lg:hidden" style={{ borderColor: 'var(--lp-line)' }}>
          {links.map(([href, label]) => <a key={href} href={href} onClick={() => setOpen(false)} className="py-3 text-lg font-medium">{label}</a>)}
          <div className="mt-2 flex items-center justify-between sm:hidden"><span style={{ color: 'var(--text-muted)' }}>Light or dark</span><ThemeToggle /></div>
        </div>
      )}
    </header>
  );
}
