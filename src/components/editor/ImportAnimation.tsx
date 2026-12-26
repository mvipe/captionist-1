'use client';

import { useRef, useState } from 'react';
import { ClipboardPaste, FileUp, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { authFetch } from '@/lib/authFetch';
import { ANIMATION_ACCEPT, importAnimationFile, importAnimationText, type ImportedAnimation } from '@/lib/animImport';
import type { CustomAnimation } from '@/lib/capAnim';
import { Dialog } from './ui';
import { TransitionTile } from './previews';

const asCustom = (a: ImportedAnimation, i: number): CustomAnimation => ({ id: `new${i}`, name: a.name, css: a.css, keyframe: a.keyframe, duration: a.duration });

export default function ImportAnimation({ onClose, onAdded }: { onClose: () => void; onAdded: (a: CustomAnimation[]) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<Array<ImportedAnimation & { keep: boolean }>>([]);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [over, setOver] = useState(false), [pasting, setPasting] = useState(false);

  const show = (list: ImportedAnimation[]) => setFound(list.map((a, i) => ({ ...a, keep: i < 6 })));
  const read = async (f?: File | null) => {
    if (!f) return;
    setError(''); setBusy(true); setFound([]);
    try { show(await importAnimationFile(f)); } catch (e: any) { setError(e?.message || 'That file could not be read.'); }
    finally { setBusy(false); if (file.current) file.current.value = ''; }
  };
  const paste = (text: string) => { setError(''); try { show(importAnimationText(text)); setPasting(false); } catch (e: any) { setError(e.message); } };
  const save = async () => {
    setBusy(true);
    const added: CustomAnimation[] = [];
    for (const a of found.filter((x) => x.keep)) {
      const r = await authFetch('/api/animations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: a.name.trim() || 'My animation', css: a.css, keyframe: a.keyframe, duration: a.duration }) }).catch(() => null);
      const d = await r?.json().catch(() => ({}));
      if (r?.ok) added.push(d.animation); else { setError(d?.error || 'Could not save the animation.'); break; }
    }
    setBusy(false);
    if (added.length) { onAdded(added); toast.success(added.length === 1 ? `“${added[0].name}” added` : `${added.length} animations added`); }
    if (added.length === found.filter((x) => x.keep).length) onClose();
  };
  const customs = found.map(asCustom), n = found.filter((x) => x.keep).length;

  return (
    <Dialog title="Upload animation" onClose={onClose} wide>
      <input ref={file} type="file" accept={ANIMATION_ACCEPT} className="hidden" onChange={(e) => read(e.target.files?.[0])} />
      {!found.length && (
        <>
          <button type="button" onClick={() => file.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); read(e.dataTransfer.files?.[0]); }}
            className="dropzone grid w-full place-items-center rounded-2xl border border-dashed px-4 py-8 text-center" style={{ borderColor: over ? 'var(--accent)' : 'var(--editor-border)' }}>
            {busy ? <Loader2 className="animate-spin" /> : <FileUp size={26} style={{ color: 'var(--accent)' }} />}
            <span className="mt-3 text-sm font-semibold">Drop an animation file or click to choose</span>
            <span className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>.prfpset, .prproj, .mogrt, .json, .lottie or .css</span>
          </button>
          <div className="mt-4 grid gap-3 text-[13px] leading-relaxed sm:grid-cols-2" style={{ color: 'var(--text-muted)' }}>
            <div className="rounded-xl p-3" style={{ background: 'var(--editor-panel)' }}>
              <p className="mb-1 font-bold" style={{ color: 'var(--text)' }}>From Premiere Pro</p>
              In Effect Controls, right-click the animated Motion, Opacity or Transform effect, choose Save Preset. In the Effects panel, right-click that preset and choose Export Presets. Upload the .prfpset file.
            </div>
            <div className="rounded-xl p-3" style={{ background: 'var(--editor-panel)' }}>
              <p className="mb-1 font-bold" style={{ color: 'var(--text)' }}>From After Effects</p>
              Select the layer’s keyframes, press Ctrl+C and paste them below. Or export with the Bodymovin/Lottie extension and upload the .json file.
            </div>
          </div>
          {pasting ? (
            <textarea autoFocus aria-label="Paste keyframes" placeholder="Press Ctrl+V to paste your After Effects keyframes or CSS @keyframes" onPaste={(e) => { const t = e.clipboardData.getData('text'); if (t) { e.preventDefault(); paste(t); } }} className="input mt-3 h-28 font-mono text-xs" />
          ) : <button onClick={() => setPasting(true)} className="btn-ghost mt-3 w-full !py-2.5 text-sm"><ClipboardPaste size={15} /> Paste keyframes</button>}
        </>
      )}
      {error && <p role="alert" className="mt-3 rounded-xl p-3 text-sm" style={{ background: 'rgba(239,68,68,.1)', color: '#ef4444' }}>{error}</p>}
      {found.length > 0 && (
        <>
          <p className="mb-3 text-sm" style={{ color: 'var(--text-muted)' }}>Found {found.length} animation{found.length === 1 ? '' : 's'} from {found[0].source}. Point at one to play it.</p>
          <ul className="space-y-2">
            {found.map((a, i) => (
              <li key={i} className="flex items-center gap-3 rounded-xl p-2" style={{ background: 'var(--editor-panel)' }}>
                <input type="checkbox" aria-label={`Add ${a.name}`} checked={a.keep} onChange={(e) => setFound((f) => f.map((x, k) => (k === i ? { ...x, keep: e.target.checked } : x)))} />
                <div className="w-24 shrink-0"><TransitionTile id={`custom:new${i}`} name={`${a.duration.toFixed(2)} s`} stage="in" on={false} customs={customs} onClick={() => {}} /></div>
                <input aria-label="Name" className="input !py-2 text-sm" value={a.name} maxLength={40} onChange={(e) => setFound((f) => f.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
              </li>
            ))}
          </ul>
          <div className="mt-4 flex gap-3">
            <button onClick={() => { setFound([]); setError(''); }} className="btn-ghost flex-1 !py-2.5 text-sm">Choose another file</button>
            <button onClick={save} disabled={!n || busy} className="btn-primary flex-1 !py-2.5 text-sm disabled:opacity-50">{busy && <Loader2 size={15} className="animate-spin" />} Add {n || ''} to my animations</button>
          </div>
        </>
      )}
    </Dialog>
  );
}
