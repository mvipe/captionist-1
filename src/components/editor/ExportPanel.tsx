'use client';

import { useEffect, useRef, useState } from 'react';
import { Captions, Crown, FileText, Layers, Loader2, MonitorPlay, Video } from 'lucide-react';
import toast from 'react-hot-toast';
import { buildSrt, buildVtt } from '@/lib/segments';
import { TEMPLATES } from '@/lib/captionStyle';
import type { CustomAnimation } from '@/lib/capAnim';
import type { SubjectMask } from '@/lib/subjectMask';
import type { Plan } from '@/types';
import type { Doc } from './useDoc';
import { Tabs } from './ui';

type Kind = 'video' | 'alpha' | 'screen' | 'subs' | 'text';

export function saveBlob(b: Blob, name: string) {
  const u = URL.createObjectURL(b), a = document.createElement('a');
  a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  // Revoking straight away cancelled large downloads in Chrome.
  setTimeout(() => URL.revokeObjectURL(u), 60_000);
}
export const fileName = (t: string) => (t || 'captions').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'captions';

export default function ExportPanel({ doc, title, plan, isAudio, getFile, customs, cleaned, getMask, usesMask, appliedTpl, onBusy, onUpgrade }: {
  doc: Doc; title: string; plan: Plan; isAudio: boolean; getFile: () => Promise<Blob>; customs: CustomAnimation[]; cleaned: AudioBuffer | null;
  getMask: () => Promise<SubjectMask>; usesMask: boolean; appliedTpl: string | null; onBusy: (b: boolean) => void; onUpgrade: () => void;
}) {
  const L = plan.limits;
  const [kind, setKind] = useState<Kind>('video');
  const [size, setSize] = useState<720 | 1080 | 2160>(L.maxExport >= 1080 ? 1080 : 720);
  const [fps, setFps] = useState<30 | 60>(30);
  const [screen, setScreen] = useState<'green' | 'blue'>('green');
  const [sub, setSub] = useState<'srt' | 'vtt'>('srt');
  const [text, setText] = useState<'txt' | 'docx' | 'md'>('txt');
  const [pct, setPct] = useState(-1);
  const [eta, setEta] = useState('');
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const busy = pct >= 0;
  const premium = !!TEMPLATES.find((t) => t.name === appliedTpl)?.premium;
  const free = plan.id === 'free';

  const lock = (() => {
    if (kind === 'video') {
      if (free && premium) return `“${appliedTpl}” is a paid template. Pick a free one or upgrade.`;
      if (size > L.maxExport) return `${size === 2160 ? '4K' : `${size}p`} is not included in the ${plan.name} plan.`;
      if (fps === 60 && !L.fps60) return '60 fps is included from the Creator plan.';
    }
    if ((kind === 'alpha' || kind === 'screen') && !L.alphaExport) return 'Captions without the video are included from the Creator plan.';
    if (kind === 'text' && text !== 'txt' && !L.transcriptDocs) return 'Word and Markdown transcripts are included from the Editor plan.';
    return '';
  })();

  const run = async () => {
    const name = fileName(title);
    if (!doc.segs.length) { toast.error('There are no captions to export yet.'); return; }
    if (kind === 'subs') { saveBlob(new Blob([sub === 'srt' ? `\uFEFF${buildSrt(doc.segs)}` : buildVtt(doc.segs)], { type: 'text/plain;charset=utf-8' }), `${name}.${sub}`); return; }
    if (kind === 'text') {
      const f = await import('@/lib/transcriptFiles');
      saveBlob(text === 'docx' ? f.transcriptDocx(title, doc.segs) : new Blob([text === 'md' ? f.transcriptMd(title, doc.segs) : f.transcriptTxt(doc.segs)], { type: 'text/plain;charset=utf-8' }), `${name}.${text}`);
      return;
    }
    const ext = kind === 'alpha' ? 'mov' : 'mp4';
    const out = `${name}${kind === 'alpha' ? '-captions' : kind === 'screen' ? `-${screen}screen` : ''}-${size === 2160 ? '4K' : `${size}p`}.${ext}`;
    let writable: any = null;
    // Transparent video is large. Stream it to disk instead of holding it in memory.
    if (kind === 'alpha' && 'showSaveFilePicker' in window) {
      try { writable = await (await (window as any).showSaveFilePicker({ suggestedName: out, types: [{ description: 'QuickTime ProRes 4444', accept: { 'video/quicktime': ['.mov'] } }] })).createWritable(); }
      catch (e: any) { if (e?.name === 'AbortError') return; }
    }
    const ac = new AbortController(); abort.current = ac;
    setPct(0); setEta(''); onBusy(true);
    const t0 = performance.now();
    try {
      const [{ exportCaptions }, file] = await Promise.all([import('@/lib/exportVideo'), getFile()]);
      const mask = kind === 'video' && usesMask && L.masking ? await getMask() : null; mask?.reset();
      const blob = await exportCaptions({
        file, kind: kind === 'screen' ? screen : (kind as 'video' | 'alpha'), size, fps, segs: doc.segs, style: doc.style, wordStyles: doc.words, customs, cleaned, mask,
        watermark: L.watermark ? 'YesEditor' : null, writable, signal: ac.signal,
        onProgress: (p) => { setPct(Math.round(p * 100)); const s = (performance.now() - t0) / 1000; if (p > 0.03 && s > 3) { const left = Math.round((s / p) * (1 - p)); setEta(left > 90 ? `about ${Math.round(left / 60)} min left` : `${left} s left`); } },
      });
      if (blob) saveBlob(blob, out);
      toast.success('Export finished');
    } catch (e: any) {
      if (writable) await writable.abort?.().catch(() => {});
      if (e?.name !== 'AbortError') { console.error('[export]', e); toast.error(e?.message || 'Export failed', { duration: 8000 }); }
    } finally { setPct(-1); setEta(''); onBusy(false); abort.current = null; }
  };

  const kinds: Array<[Kind, any, string, string, boolean]> = [
    ['video', Video, isAudio ? 'Audio with captions' : 'Video', 'MP4 with captions burned in', false],
    ['alpha', Layers, 'Transparent captions', 'ProRes 4444 for Premiere, After Effects, Resolve, Final Cut', !L.alphaExport],
    ['screen', MonitorPlay, 'Green or blue screen', 'Captions on a solid color', !L.alphaExport],
    ['subs', Captions, 'Subtitles', 'SRT or VTT file', false],
    ['text', FileText, 'Transcript', 'Text, Word or Markdown', false],
  ];
  return (
    <div className="space-y-5">
      <div role="radiogroup" aria-label="Export type" className="space-y-1.5">
        {kinds.map(([id, Icon, name, desc, locked]) => (
          <button key={id} role="radio" aria-checked={kind === id} disabled={busy} onClick={() => setKind(id)} className="flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition"
            style={{ borderColor: kind === id ? 'var(--accent)' : 'var(--editor-border)', background: kind === id ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : 'var(--editor-panel)' }}>
            <Icon size={18} style={{ color: kind === id ? 'var(--accent)' : 'var(--text-muted)' }} />
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{name}</span><span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{desc}</span></span>
            {locked && <Crown size={14} aria-label="Paid plan" style={{ color: '#f5b74f' }} />}
          </button>
        ))}
      </div>
      {(kind === 'video' || kind === 'alpha' || kind === 'screen') && <>
        {kind === 'screen' && <Tabs label="Screen color" value={screen} onChange={setScreen} items={[{ id: 'green', label: 'Green' }, { id: 'blue', label: 'Blue' }]} />}
        <div><p className="mb-1.5 text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Resolution</p>
          <Tabs label="Resolution" value={String(size)} onChange={(v) => setSize(Number(v) as any)} items={([720, 1080, 2160] as const).map((s) => ({ id: String(s), disabled: busy, label: <>{s === 2160 ? '4K' : `${s}p`}{s > L.maxExport && kind === 'video' && <Crown size={12} style={{ color: '#f5b74f' }} />}</> }))} /></div>
        <div><p className="mb-1.5 text-xs font-bold" style={{ color: 'var(--text-muted)' }}>Frame rate</p>
          <Tabs label="Frame rate" value={String(fps)} onChange={(v) => setFps(Number(v) as any)} items={([30, 60] as const).map((f) => ({ id: String(f), disabled: busy, label: <>{f} fps{f === 60 && !L.fps60 && <Crown size={12} style={{ color: '#f5b74f' }} />}</> }))} /></div>
      </>}
      {kind === 'subs' && <Tabs label="Subtitle format" value={sub} onChange={setSub} items={[{ id: 'srt', label: 'SRT' }, { id: 'vtt', label: 'VTT' }]} />}
      {kind === 'text' && <Tabs label="Transcript format" value={text} onChange={setText} items={[{ id: 'txt', label: 'Text' }, { id: 'docx', label: 'Word' }, { id: 'md', label: 'Markdown' }]} />}
      {kind === 'video' && L.watermark && !lock && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Free exports carry a small YesEditor mark.</p>}
      {lock && <div className="rounded-xl p-3 text-sm" style={{ background: 'rgba(245,183,79,.12)', color: '#d9962b' }}>{lock} <button className="font-bold underline" onClick={onUpgrade}>See plans</button></div>}
      {busy ? (
        <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--editor-border)', background: 'var(--editor-panel)' }} role="status">
          <div className="mb-2 flex justify-between text-sm"><span className="flex items-center gap-2 font-semibold"><Loader2 size={14} className="animate-spin" /> Exporting {pct}%</span><span style={{ color: 'var(--text-muted)' }}>{eta}</span></div>
          <div className="h-2 overflow-hidden rounded-full" style={{ background: 'var(--editor-border)' }}><div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--accent)' }} /></div>
          <div className="mt-2.5 flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}><span>You can switch tabs. Keep this one open.</span><button className="font-bold" style={{ color: '#ef4444' }} onClick={() => abort.current?.abort()}>Cancel</button></div>
        </div>
      ) : <button onClick={run} disabled={!!lock} className="btn-primary w-full !py-3 disabled:opacity-50">{kind === 'subs' || kind === 'text' ? 'Download' : 'Export'}</button>}
    </div>
  );
}
