'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import type { Seg } from '@/lib/segments';
import { DEFAULT_STYLE, type CapStyle, type WordStyle } from '@/lib/captionStyle';

export interface Doc { segs: Seg[]; style: CapStyle; words: Record<string, WordStyle> }
export const EMPTY: Doc = { segs: [], style: DEFAULT_STYLE, words: {} };

/** The project being edited, with undo. Changes sharing a `merge` key within a
 *  second (dragging a slider, typing) become one undo step. */
export function useDoc() {
  const [doc, setDoc] = useState<Doc>(EMPTY);
  const [rev, setRev] = useState(0);
  const ref = useRef(doc);
  const past = useRef<Doc[]>([]), future = useRef<Doc[]>([]);
  const last = useRef<{ key?: string; at: number }>({ at: 0 });

  const put = useCallback((d: Doc) => { ref.current = d; setDoc(d); setRev((r) => r + 1); }, []);
  const update = useCallback((fn: (d: Doc) => Doc, merge?: string) => {
    const next = fn(ref.current);
    if (next === ref.current) return;
    const now = Date.now();
    if (!(merge && last.current.key === merge && now - last.current.at < 1000)) { past.current.push(ref.current); if (past.current.length > 100) past.current.shift(); }
    last.current = { key: merge, at: now };
    future.current = [];
    put(next);
  }, [put]);
  const step = useCallback((from: React.MutableRefObject<Doc[]>, to: React.MutableRefObject<Doc[]>) => {
    const d = from.current.pop(); if (!d) return;
    to.current.push(ref.current); last.current = { at: 0 }; put(d);
  }, [put]);
  const undo = useCallback(() => step(past, future), [step]);
  const redo = useCallback(() => step(future, past), [step]);
  const load = useCallback((d: Doc) => { past.current = []; future.current = []; ref.current = d; setDoc(d); setRev(0); }, []);
  return useMemo(() => ({ doc, ref, rev, update, undo, redo, load, canUndo: past.current.length > 0, canRedo: future.current.length > 0 }), [doc, rev, update, undo, redo, load]);
}
