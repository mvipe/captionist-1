'use client';

import { LANGUAGES, findLanguage, languageTag, parseLanguageTag, type ScriptMode } from '@/lib/languages';

/** Language + writing style. `value` is the stored tag, e.g. "hi-latn". */
export default function LanguagePicker({ value, onChange, disabled }: { value: string; onChange: (tag: string) => void; disabled?: boolean }) {
  const { code, script } = parseLanguageTag(value);
  const lang = findLanguage(code);
  const choices: Array<{ id: ScriptMode; label: string; sample?: string }> = lang?.hasScript
    ? [
        { id: 'roman', label: 'Roman', sample: lang.roman },
        { id: 'native', label: 'Native', sample: lang.native },
        ...(lang.sarvam ? [{ id: 'mixed' as const, label: 'Native + English', sample: code === 'hi' ? 'आज का video' : undefined }] : []),
      ]
    : code === 'auto' ? [{ id: 'native', label: 'Native' }, { id: 'roman', label: 'Roman' }] : [];
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-[180px] flex-1 flex-col gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
        Spoken language
        <select className="select w-full" value={code} disabled={disabled}
          onChange={(e) => { const l = findLanguage(e.target.value); onChange(languageTag(e.target.value, l && !l.hasScript ? 'native' : script)); }}>
          <option value="auto">Detect automatically</option>
          <optgroup label="Indian and South Asian">{LANGUAGES.filter((l) => l.group === 'desi').map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</optgroup>
          <optgroup label="World">{LANGUAGES.filter((l) => l.group === 'world').map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</optgroup>
        </select>
      </label>
      {choices.length > 0 && (
        <div className="flex flex-col gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
          Write captions in
          <div className="flex gap-1 rounded-xl p-1" role="radiogroup" aria-label="Write captions in" style={{ background: 'var(--card)', border: '1px solid var(--border)' }}>
            {choices.map((c) => {
              const on = script === c.id;
              return (
                <button key={c.id} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onChange(languageTag(code, c.id))}
                  className="rounded-lg px-3 py-1.5 text-left transition" style={on ? { background: 'var(--accent)', color: '#fff' } : { color: 'var(--text)' }}>
                  <span className="block text-xs font-bold leading-tight">{c.label}</span>
                  {c.sample && <span className="block text-[11px] font-medium leading-tight" style={{ opacity: 0.8 }}>{c.sample}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const LANG_KEY = 'yeseditor-language', WORDS_KEY = 'yeseditor-words';
const read = (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
/** Hinglish is the default: it is also correct for English speech. */
export const lastLanguage = () => read(LANG_KEY) || 'hi-latn';
export const rememberLanguage = (t: string) => write(LANG_KEY, t);
export const lastWords = () => read(WORDS_KEY);
export const rememberWords = (t: string) => write(WORDS_KEY, t);
export const toKeyterms = (t: string) => Array.from(new Set(t.split(/[,\n]/).map((x) => x.trim()).filter(Boolean))).slice(0, 50);

export function WordsField({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
      Names and special words (optional)
      <input className="input !py-2.5 text-sm" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder="SuperSquare, Prabhash, Meta Ads" />
      <span className="font-medium">Separate with commas. These get spelled your way.</span>
    </label>
  );
}
