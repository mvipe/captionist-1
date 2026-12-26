'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import LanguagePicker, { lastWords, WordsField } from '@/components/LanguagePicker';
import { TRANSLATE_TARGETS } from '@/lib/languages';
import { Dialog } from './ui';

export function RecaptionDialog({ language, onClose, onRun }: { language: string; onClose: () => void; onRun: (lang: string, words: string) => void }) {
  const [lang, setLang] = useState(language), [words, setWords] = useState(lastWords);
  return (
    <Dialog title="Re-caption this video" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Listens to the video again and replaces the captions. Your style stays, and Undo brings the old captions back. Uses transcription minutes if you change the language or words.</p>
        <LanguagePicker value={lang} onChange={setLang} />
        <WordsField value={words} onChange={setWords} />
        <button onClick={() => onRun(lang, words)} className="btn-primary w-full !py-3">Re-caption</button>
      </div>
    </Dialog>
  );
}

export function TranslateDialog({ busy, allowed, onClose, onRun, onUpgrade }: { busy: boolean; allowed: boolean; onClose: () => void; onRun: (target: string) => void; onUpgrade: () => void }) {
  const [target, setTarget] = useState('English');
  return (
    <Dialog title="Translate captions" onClose={busy ? () => {} : onClose}>
      <div className="space-y-4">
        <label className="flex flex-col gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>Translate into
          <select className="select w-full" value={target} disabled={busy} onChange={(e) => setTarget(e.target.value)}>{TRANSLATE_TARGETS.map((t) => <option key={t}>{t}</option>)}</select>
        </label>
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Whole sentences are translated and placed back in time. Undo brings the original captions back.</p>
        {allowed ? <button disabled={busy} onClick={() => onRun(target)} className="btn-primary w-full !py-3 disabled:opacity-60">{busy && <Loader2 size={16} className="animate-spin" />} {busy ? 'Translating…' : 'Translate'}</button>
          : <button onClick={onUpgrade} className="btn-primary w-full !py-3">Included from the Editor plan. See plans</button>}
      </div>
    </Dialog>
  );
}
