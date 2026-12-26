'use client';

import { memo, useEffect, useRef, useState } from 'react';
import { AlignHorizontalSpaceAround, ArrowLeftToLine, ArrowRightToLine, LayoutTemplate, Pencil, PersonStanding, Scissors, Sparkles, Spline, Trash2, Wand2, Zap } from 'lucide-react';
import type { Seg } from '@/lib/segments';
import { withScript, type WordStyle } from '@/lib/captionStyle';

export type WordAction = 'emphasize' | 'spotlight' | 'animate' | 'behind' | 'edit' | 'split' | 'prev' | 'next' | 'delete';
export type LineAction = 'behind' | 'arc' | 'spread' | 'template' | 'delete';

interface RowProps {
  seg: Seg; index: number; words: Record<string, WordStyle>; selected: boolean; selWords: string; editing: boolean; query: string;
  onSelect: (index: number, e: React.MouseEvent) => void;
  onWord: (key: string, wi: number, e: React.MouseEvent) => void;
  onLine: (index: number, a: LineAction) => void;
  onEdit: (id: number | null) => void;
  onText: (index: number, text: string) => void;
}
const FONT = withScript("'Inter',sans-serif");
const sameWords = (s: Seg, a: Record<string, WordStyle>, b: Record<string, WordStyle>) => a === b || !s.text.split(/\s+/).some((_, i) => a[`${s.id}:${i}`] !== b[`${s.id}:${i}`]);

const CaptionRow = memo(function CaptionRow({ seg, index, words, selected, selWords, editing, query, onSelect, onWord, onLine, onEdit, onText }: RowProps) {
  const sel = selWords ? selWords.split(',') : [];
  const [draft, setDraft] = useState(seg.text);
  useEffect(() => { if (editing) setDraft(seg.text); }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = () => { if (draft.trim() !== seg.text) onText(index, draft.trim()); onEdit(null); };
  const st = (seg.style || {}) as any;
  const rtl = /[\u0590-\u08FF]/.test(seg.text);
  return (
    <div data-cap-row={index} data-sel={selected || undefined} onClick={(e) => onSelect(index, e)} onDoubleClick={() => onEdit(seg.id)}
      className="cap-row group relative flex cursor-pointer items-start gap-2.5 px-2.5 py-2"
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 44px', ...(selected ? { background: 'color-mix(in srgb, var(--accent) 12%, transparent)', borderColor: 'var(--accent)' } : {}) } as React.CSSProperties}>
      <span className="cap-row-badge mt-0.5 grid h-6 min-w-6 shrink-0 place-items-center px-1 text-[11px]">{index + 1}</span>
      {editing ? (
        <textarea autoFocus dir="auto" value={draft} rows={Math.max(1, Math.ceil(draft.length / 28))} aria-label={`Text of caption ${index + 1}`} onChange={(e) => setDraft(e.target.value.replace(/\n/g, ' '))} onBlur={done} onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(); } if (e.key === 'Escape') { setDraft(seg.text); onEdit(null); } }}
          className="min-w-0 flex-1 resize-none rounded-lg border bg-transparent px-2 py-1 text-[15px] leading-snug outline-none" style={{ borderColor: 'var(--accent)', fontFamily: FONT }} />
      ) : (
        <div dir={rtl ? 'rtl' : undefined} className="flex min-w-0 flex-1 flex-wrap gap-x-1 gap-y-1 text-[15px] leading-snug" style={{ fontFamily: FONT }}>
          {seg.text.split(/\s+/).filter(Boolean).map((w, wi) => {
            const key = `${seg.id}:${wi}`, ws = words[key], on = sel.includes(key);
            const hit = query && w.toLowerCase().includes(query);
            return (
              <button key={wi} type="button" onClick={(e) => { e.stopPropagation(); onWord(key, wi, e); }} className="rounded-md px-1 text-left transition hover:bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]"
                style={{ ...(ws?.emphasized ? { background: 'color-mix(in srgb, var(--accent) 22%, transparent)', color: 'var(--accent)', fontWeight: 700 } : {}), ...(hit ? { background: '#f5b74f55' } : {}), ...(on ? { outline: '2px solid var(--accent)' } : {}) }}>{w}</button>
            );
          })}
        </div>
      )}
      <div className={`absolute right-1.5 top-1.5 items-center rounded-lg pl-1 shadow ${selected && !editing ? 'flex' : 'hidden'} ${editing ? '!hidden' : ''}`} style={{ background: 'var(--editor-surface)', border: '1px solid var(--editor-border)' }}>
        {([['behind', PersonStanding, 'Put behind the person', st.behind], ['arc', Spline, 'Curve this line', !!st.arc], ['spread', AlignHorizontalSpaceAround, 'Spread words across the line', st.spread], ['template', LayoutTemplate, 'Use another template on this line', false], ['delete', Trash2, 'Delete caption', false]] as const).map(([a, Icon, label, on]) => (
          <button key={a} type="button" title={label} aria-label={label} aria-pressed={a === 'template' || a === 'delete' ? undefined : !!on} onClick={(e) => { e.stopPropagation(); onLine(index, a); }}
            className="grid h-7 w-7 place-items-center rounded-md transition hover:bg-[var(--editor-panel)]" style={{ color: on ? 'var(--accent)' : a === 'delete' ? '#ef4444' : 'var(--text-muted)' }}><Icon size={15} /></button>
        ))}
      </div>
    </div>
  );
}, (a, b) => a.seg === b.seg && a.index === b.index && a.selected === b.selected && a.selWords === b.selWords && a.editing === b.editing && a.query === b.query && a.onSelect === b.onSelect && a.onWord === b.onWord && a.onLine === b.onLine && a.onText === b.onText && sameWords(a.seg, a.words, b.words));

export default function CaptionList({ segs, words, selLines, selWords, editing, query, ...on }: {
  segs: Seg[]; words: Record<string, WordStyle>; selLines: Set<number>; selWords: Set<string>; editing: number | null; query: string;
} & Pick<RowProps, 'onSelect' | 'onWord' | 'onLine' | 'onEdit' | 'onText'>) {
  const q = query.trim().toLowerCase();
  const byLine = new Map<string, string[]>();
  selWords.forEach((k) => { const id = k.split(':')[0]; byLine.set(id, [...(byLine.get(id) || []), k]); });
  let shown = 0;
  return (
    <>
      {segs.map((s, i) => {
        if (q && !s.text.toLowerCase().includes(q)) return null;
        shown++;
        return <CaptionRow key={s.id} seg={s} index={i} words={words} selected={selLines.has(s.id)} selWords={(byLine.get(String(s.id)) || []).join(',')} editing={editing === s.id} query={q} {...on} />;
      })}
      {q && !shown && <p className="px-3 py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No caption contains “{query}”.</p>}
      {!segs.length && <p className="px-4 py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No captions yet. Use Re-caption at the top, or press + Line to write one.</p>}
    </>
  );
}

/** Click a word → what to do with it. */
export function WordMenu({ at, word, first, last, state, onPick, onClose }: { at: { x: number; y: number }; word: string; first: boolean; last: boolean; state: WordStyle; onPick: (a: WordAction) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y });
  useEffect(() => {
    const el = ref.current; if (!el) return;
    setPos({ left: Math.max(8, Math.min(at.x, window.innerWidth - el.offsetWidth - 8)), top: Math.max(8, Math.min(at.y, window.innerHeight - el.offsetHeight - 8)) });
    el.querySelector<HTMLButtonElement>('button')?.focus();
  }, [at.x, at.y]);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        const b = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
        b[(b.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : b.length - 1)) % b.length]?.focus();
      }
    };
    window.addEventListener('pointerdown', down, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); };
  }, [onClose]);
  const spot = state.emphasized && state.emphasisMode === 'spotlight';
  const items: Array<[WordAction, any, string, boolean?, boolean?]> = [
    ['emphasize', Zap, state.emphasized && !spot ? 'Remove emphasis' : 'Emphasize'], ['spotlight', Sparkles, spot ? 'Remove spotlight' : 'Spotlight'],
    ['animate', Wand2, 'Animate this word'], ['behind', PersonStanding, state.behind ? 'Bring to front' : 'Send behind the person'],
    ['edit', Pencil, 'Edit text'], ['split', Scissors, 'Split caption here', first], ['prev', ArrowLeftToLine, 'Move to previous line'], ['next', ArrowRightToLine, 'Move to next line'], ['delete', Trash2, 'Delete word'],
  ];
  void last;
  return (
    <div ref={ref} role="menu" aria-label={`Options for ${word}`} className="fixed z-[70] w-56 rounded-xl border p-1.5 shadow-2xl" style={{ ...pos, background: 'var(--editor-surface)', borderColor: 'var(--editor-border)' }}>
      <p className="truncate px-2.5 pb-1 pt-1.5 text-sm font-bold" style={{ fontFamily: FONT }}>{word}</p>
      {items.map(([a, Icon, label, off]) => (
        <button key={a} role="menuitem" disabled={off} onClick={() => onPick(a)} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium outline-none transition hover:bg-[var(--editor-panel)] focus:bg-[var(--editor-panel)] disabled:opacity-35" style={{ color: a === 'delete' ? '#ef4444' : 'var(--text)' }}>
          <Icon size={15} style={{ opacity: 0.8 }} /> {label}
        </button>
      ))}
    </div>
  );
}
