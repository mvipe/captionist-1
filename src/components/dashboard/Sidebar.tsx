'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Home, Clock, GraduationCap, CreditCard, Puzzle, LifeBuoy, ShieldAlert, Sparkles,
} from 'lucide-react';
import Logo from '@/components/Logo';
import { useAuth } from '@/context/AuthContext';
import { PLANS } from '@/types';

const NAV = [
  { href: '/dashboard', label: 'Home', icon: Home },
  { href: '/dashboard/projects', label: 'Recent Projects', icon: Clock },
  { href: '/dashboard/tutorials', label: 'Tutorials', icon: GraduationCap },
  { href: '/dashboard/subscription', label: 'Manage Subscription', icon: CreditCard },
  { href: '/dashboard/plugins', label: 'Manage Plugins', icon: Puzzle },
  { href: '/dashboard/help', label: 'Help & Support', icon: LifeBuoy },
];

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const plan = PLANS.find((p) => p.id === (user?.plan || 'free'))!;

  const storageUsedGB = (user?.usage.storageBytes || 0) / 1e9;
  const transcriptionUsedMin = (user?.usage.transcriptionSecondsUsed || 0) / 60;
  const transcriptionLeft = Math.max(0, plan.limits.transcriptionMinutes - transcriptionUsedMin);
  const cleansUsed = user?.usage.audioCleansUsed || 0;

  return (
    <aside
      className="surface m-3 flex w-[260px] shrink-0 flex-col overflow-hidden p-0"
      style={{ height: 'calc(100vh - 24px)', position: 'sticky', top: 12 }}
    >
      {/* Brand */}
      <div className="px-5 pb-2 pt-5">
        <Logo className="!text-2xl" />
      </div>

      {/* Nav */}
      <nav className="editor-scroll mt-3 flex-1 overflow-y-auto px-3 pb-2">
        <p className="px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          Workspace
        </p>
        <div className="space-y-0.5">
          {NAV.map((item) => (
            <NavItem key={item.href} {...item} active={pathname === item.href} />
          ))}
          {user?.role === 'admin' && (
            <NavItem href="/admin" label="Admin" icon={ShieldAlert} active={pathname === '/admin'} />
          )}
        </div>
      </nav>

      {/* Plan + usage */}
      <div className="border-t p-3" style={{ borderColor: 'var(--border)' }}>
        <div
          className="rounded-2xl p-4"
          style={{ background: 'var(--bg-soft)', border: '1px solid var(--border)' }}
        >
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <span className="truncate text-sm font-bold">{plan.name}</span>
            <span
              className="shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
              style={{ background: 'color-mix(in srgb, var(--accent) 16%, transparent)', color: 'var(--accent)' }}
            >
              Monthly
            </span>
          </div>

          <Meter
            label="Storage"
            value={`${storageUsedGB.toFixed(1)} / ${plan.limits.storageGB} GB`}
            pct={(storageUsedGB / plan.limits.storageGB) * 100}
          />
          <Meter
            label="Transcription"
            value={`${transcriptionLeft.toFixed(1)} mins left`}
            pct={(transcriptionUsedMin / plan.limits.transcriptionMinutes) * 100}
          />
          <Meter
            label="Audio Clean"
            value={`${cleansUsed} / ${plan.limits.audioCleans}`}
            pct={(cleansUsed / plan.limits.audioCleans) * 100}
            last
          />

          <button
            onClick={() => router.push('/dashboard/subscription')}
            className="btn-primary mt-4 w-full !rounded-xl !px-4 !py-2.5 text-sm"
          >
            <Sparkles size={15} /> Upgrade Now
          </button>
        </div>
      </div>
    </aside>
  );
}

function NavItem({
  href, label, icon: Icon, active,
}: { href: string; label: string; icon: any; active: boolean }) {
  return (
    <Link
      href={href}
      className="group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition"
      style={
        active
          ? { background: 'color-mix(in srgb, var(--accent) 14%, transparent)', color: 'var(--accent)' }
          : { color: 'var(--text-muted)' }
      }
    >
      {/* active indicator bar */}
      <span
        className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full transition-opacity"
        style={{ background: 'var(--accent)', opacity: active ? 1 : 0 }}
      />
      <Icon size={18} className="shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  );
}

function Meter({
  label, value, pct, last,
}: { label: string; value: string; pct: number; last?: boolean }) {
  const p = Math.min(100, Math.max(0, isFinite(pct) ? pct : 0));
  // Colour shifts as the user approaches the plan limit.
  const color = p >= 90 ? '#ef4444' : p >= 70 ? '#f5b74f' : 'var(--accent)';
  return (
    <div className={last ? '' : 'mb-3'}>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold" style={{ color: 'var(--text)' }}>{label}</span>
        <span className="truncate font-medium" style={{ color }}>{value}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--border)' }}>
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${Math.max(2, p)}%`, background: color }}
        />
      </div>
    </div>
  );
}
