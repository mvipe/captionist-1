'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';

const muted = { color: 'var(--text-muted)' } as const;

export function Group({ title, children, start = true }: { title: string; children: React.ReactNode; start?: boolean }) {
  const [open, setOpen] = useState(start);
  return (
    <section>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="mb-2 flex w-full items-center gap-2 text-xs font-bold" style={muted}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {title}
      </button>
      {open && <div className="space-y-3">{children}</div>}
    </section>
  );
}
export function IconBtn({ onClick, label, on, disabled, children, small }: { onClick: () => void; label: string; on?: boolean; disabled?: boolean; children: React.ReactNode; small?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={on} disabled={disabled}
      className={`grid shrink-0 place-items-center rounded-lg transition disabled:opacity-40 ${small ? 'h-8 w-8' : 'h-9 w-9'}`}
      style={{ background: on ? 'color-mix(in srgb, var(--accent) 20%, transparent)' : 'var(--editor-panel)', color: on ? 'var(--accent)' : 'var(--text)' }}>{children}</button>
  );
}
export function Tabs<T extends string>({ value, items, onChange, label }: { value: T; items: Array<{ id: T; label: React.ReactNode; disabled?: boolean; title?: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-xl p-1" style={{ background: 'var(--editor-panel)', border: '1px solid var(--editor-border)' }}>
      {items.map((i) => {
        const on = value === i.id;
        return (
          <button key={i.id} type="button" role="radio" aria-checked={on} title={i.title} disabled={i.disabled} onClick={() => onChange(i.id)}
            className="flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition disabled:opacity-40"
            style={on ? { background: 'var(--accent)', color: '#fff' } : { color: 'var(--text-muted)' }}>{i.label}</button>
        );
      })}
    </div>
  );
}
export function Toggle({ on, onClick, label, children }: { on: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} title={label} onClick={onClick} className="grid h-8 w-9 place-items-center rounded-lg transition"
      style={{ background: on ? 'var(--accent)' : 'transparent', color: on ? '#fff' : 'var(--text-muted)' }}>{children}</button>
  );
}
export function Row({ label, children, onReset }: { label: string; children: React.ReactNode; onReset?: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-[92px] shrink-0 text-[13px]" style={muted}>{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      {onReset && <IconBtn small label={`Reset ${label.toLowerCase()}`} onClick={onReset}><RotateCcw size={13} /></IconBtn>}
    </div>
  );
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const full = (v: string) => { let h = v.replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); return `#${h}`; };

/** The box keeps what is being typed and only applies a complete colour; half a
 *  hex code used to be sent to the canvas on every keystroke. */
export function ColorRow({ label, value, onChange, onReset }: { label: string; value: string; onChange: (v: string) => void; onReset?: () => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const solid = HEX.test(value) ? full(value).slice(0, 7) : '#000000';
  const alpha = HEX.test(value) && full(value).length === 9 ? full(value).slice(7) : '';
  return (
    <Row label={label} onReset={onReset}>
      <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border px-2 py-1.5" style={{ background: 'var(--editor-panel)', borderColor: HEX.test(draft) ? 'var(--editor-border)' : '#ef4444' }}>
        <input type="color" aria-label={`${label} picker`} value={solid} onChange={(e) => onChange(e.target.value + alpha)} className="h-6 w-7 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0" />
        <input aria-label={`${label} hex`} value={draft.replace('#', '').toUpperCase()} maxLength={9} spellCheck={false}
          onChange={(e) => { const v = `#${e.target.value.replace(/[^0-9a-f]/gi, '')}`; setDraft(v); if (HEX.test(v) && v.length !== 4) onChange(v); }}
          onBlur={() => { if (HEX.test(draft)) onChange(full(draft)); else setDraft(value); }}
          className="w-full min-w-0 bg-transparent font-mono text-sm outline-none" />
      </div>
    </Row>
  );
}

export function SliderRow({ label, min, max, step = 1, value, onChange, onReset, unit = '' }: { label: string; min: number; max: number; step?: number; value: number; onChange: (v: number) => void; onReset?: () => void; unit?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = step < 0.1 ? value.toFixed(2) : step < 1 ? value.toFixed(1) : String(Math.round(value));
  const commit = () => { const n = parseFloat(draft ?? ''); if (isFinite(n)) onChange(Math.min(max, Math.max(min, n))); setDraft(null); };
  return (
    <Row label={label} onReset={onReset}>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1" />
      <div className="flex w-[58px] items-center rounded-lg border px-1.5 py-1 text-xs" style={{ background: 'var(--editor-panel)', borderColor: 'var(--editor-border)' }}>
        <input aria-label={`${label} value`} inputMode="decimal" value={draft ?? shown} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} className="w-full min-w-0 bg-transparent text-right tabular-nums outline-none" />
        {unit && <span className="pl-0.5" style={muted}>{unit}</span>}
      </div>
    </Row>
  );
}

export function Switch({ on, onClick, label, disabled }: { on: boolean; onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick} className="relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-40" style={{ background: on ? 'var(--accent)' : 'var(--editor-border)' }}>
      <span className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all" style={{ left: on ? 22 : 2 }} />
    </button>
  );
}
export const SwitchRow = ({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) => (
  <div className="flex items-center justify-between py-0.5"><span className="text-[13px]" style={muted}>{label}</span><Switch label={label} on={on} onClick={onClick} /></div>
);

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center p-4" style={{ background: 'rgba(0,0,0,.6)' }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`editor-scroll max-h-[88vh] w-full overflow-y-auto rounded-2xl border p-5 shadow-2xl ${wide ? 'max-w-2xl' : 'max-w-lg'}`} style={{ background: 'var(--editor-surface)', borderColor: 'var(--editor-border)' }}>
        <div className="mb-4 flex items-center justify-between gap-4"><h2 className="text-lg font-bold">{title}</h2><button onClick={onClose} className="text-sm font-semibold" style={muted}>Close</button></div>
        {children}
      </div>
    </div>
  );
}
