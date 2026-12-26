'use client';

import { Search, ChevronDown, LogOut, Settings, Menu } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';

export default function Topbar({
  onToggleSidebar,
  onSearch,
}: {
  onToggleSidebar?: () => void;
  /** Optional live search — the dashboard filters its grid with this. */
  onSearch?: (q: string) => void;
}) {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  // Search filters the project grids; elsewhere it would do nothing.
  const canSearch = pathname === '/dashboard' || pathname === '/dashboard/projects';
  const [open, setOpen] = useState(false);
  const [keys, setKeys] = useState('Ctrl K');
  useEffect(() => { if (/Mac|iPhone|iPad/.test(navigator.platform)) setKeys('⌘K'); }, []);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Close the account menu on outside click / Escape.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
      // ⌘K / Ctrl+K focuses search — the shortcut the UI already advertises.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <div className="flex items-center gap-3 px-3 pt-3">
      {onToggleSidebar && (
        <button onClick={onToggleSidebar} className="btn-ghost !px-3 !py-2.5 lg:hidden" aria-label="Toggle sidebar">
          <Menu size={18} />
        </button>
      )}

      {canSearch ? <div
        className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-4 py-3 transition focus-within:border-[var(--accent)]"
        style={{ background: 'var(--bg-soft)', border: '1px solid var(--border)' }}
      >
        <Search size={17} style={{ color: 'var(--text-muted)' }} />
        <input
          ref={searchRef}
          aria-label="Search by title"
          className="w-full min-w-0 flex-1 bg-transparent text-sm outline-none"
          placeholder="Search by title…"
          style={{ color: 'var(--text)' }}
          onChange={(e) => {
            const q = e.target.value;
            onSearch?.(q);
            // Broadcast so any dashboard page can filter its grid.
            window.dispatchEvent(new CustomEvent('dashboard-search', { detail: q }));
          }}
        />
        <kbd
          className="hidden rounded-md px-1.5 py-0.5 text-xs font-medium sm:block"
          style={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}
        >
          {keys}
        </kbd>
      </div> : <div className="flex-1" />}

      <div className="relative" ref={menuRef}>
        <button
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-2 rounded-2xl px-2.5 py-2 transition hover:border-[var(--accent)]"
          style={{ background: 'var(--bg-soft)', border: '1px solid var(--border)' }}
        >
          <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full" style={{ background: 'var(--accent)' }}>
            {user?.photoURL ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={user.photoURL} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="grid h-full w-full place-items-center text-sm font-bold text-white">
                {user?.name?.charAt(0)?.toUpperCase() || 'U'}
              </div>
            )}
          </div>
          <span className="hidden max-w-[120px] truncate text-sm font-medium sm:block">{user?.name || 'User'}</span>
          <ChevronDown size={15} style={{ color: 'var(--text-muted)' }} />
        </button>

        {open && (
          <div className="surface absolute right-0 top-[52px] z-50 w-52 overflow-hidden p-1.5" style={{ background: 'var(--card)' }}>
            <div className="border-b px-3 py-2" style={{ borderColor: 'var(--border)' }}>
              <p className="truncate text-sm font-semibold">{user?.name || 'User'}</p>
              <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>{user?.email || ''}</p>
            </div>
            <button
              onClick={() => { router.push('/dashboard/settings'); setOpen(false); }}
              className="mt-1 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition hover:bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]"
            >
              <Settings size={15} /> Account settings
            </button>
            <button
              onClick={async () => { await signOut(); router.push('/'); }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition hover:bg-[rgba(239,68,68,0.1)]"
              style={{ color: '#ef4444' }}
            >
              <LogOut size={15} /> Sign out
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
