'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileAudio, FileVideo, ImagePlus, Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { ref as storageRef, uploadBytes, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { storage, auth } from '@/lib/firebaseClient';
import { v4 as uuid } from 'uuid';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { PLANS } from '@/types';
import { authFetch } from '@/lib/authFetch';
import { transcribeVideo } from '@/lib/transcribeClient';
import { contentTypeOf, mediaDuration, mediaKind, MEDIA_ACCEPT, thumbnail } from '@/lib/mediaFile';
import LanguagePicker, { lastLanguage, lastWords, rememberLanguage, rememberWords, toKeyterms, WordsField } from '@/components/LanguagePicker';

const MAX_FILE = 1e9;

interface Item { id: string; file: File; kind: 'video' | 'audio'; duration: number; state: 'ready' | 'working' | 'done' | 'failed'; note: string; pct: number; projectId?: string }

export default function Uploader({ onDone }: { onDone?: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const { user, refresh } = useAuth();
  const plan = PLANS.find((p) => p.id === (user?.plan || 'free')) || PLANS[0];
  const [items, setItems] = useState<Item[]>([]);
  const [language, setLanguage] = useState('hi-latn');
  const [words, setWords] = useState('');
  const [manual, setManual] = useState(false);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  useEffect(() => { setLanguage(lastLanguage()); setWords(lastWords()); }, []);
  // Closing the tab mid-upload loses the work; ask first.
  useEffect(() => {
    if (!busy) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [busy]);

  const patch = (id: string, p: Partial<Item>) => setItems((all) => all.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const add = async (list: FileList | File[] | null) => {
    const next: Item[] = [];
    for (const file of Array.from(list || [])) {
      const kind = mediaKind(file);
      if (!kind) { toast.error(`${file.name}: use MP4, MOV, WebM, MP3, WAV or M4A`); continue; }
      if (file.size > MAX_FILE) { toast.error(`${file.name} is over 1 GB`); continue; }
      const duration = await mediaDuration(file);
      if (duration > plan.uploadDurationMinutes * 60 + 1) {
        toast.error(`${file.name} is ${Math.ceil(duration / 60)} min long. The ${plan.name} plan allows ${plan.uploadDurationMinutes} min per video.`, { duration: 6000 });
        continue;
      }
      next.push({ id: uuid(), file, kind, duration, state: 'ready', note: '', pct: 0 });
    }
    if (plan.id === 'free' && items.length + next.length > 1) {
      toast('Uploading several videos at once is included in paid plans.', { icon: 'ℹ️' });
      setItems((all) => [...all, ...next].slice(0, 1));
    } else setItems((all) => [...all, ...next]);
    if (inputRef.current) inputRef.current.value = '';
  };

  const processOne = async (it: Item): Promise<string> => {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Please sign in again.');
    const base = `captionist/${uid}/${uuid()}`;
    patch(it.id, { state: 'working', note: 'Starting…', pct: 0 });

    // The upload runs in the background while the captions are being made.
    const vref = storageRef(storage, `${base}-${it.file.name.replace(/[^\w.\- ]+/g, '_')}`);
    const task = uploadBytesResumable(vref, it.file, { contentType: contentTypeOf(it.file) });
    const uploaded = new Promise<string>((ok, bad) => task.on('state_changed',
      (s) => patch(it.id, { pct: Math.round((s.bytesTransferred / s.totalBytes) * 100) }), bad, () => getDownloadURL(vref).then(ok, bad)));
    uploaded.catch(() => {});

    try {
      let segments: any[] = [], lang = language, duration = it.duration;
      if (!manual) {
        try {
          const r = await transcribeVideo(it.file, language, { keyterms: toKeyterms(words), maxSeconds: plan.uploadDurationMinutes * 60, onProgress: (note) => patch(it.id, { note }) });
          segments = r.segments; lang = r.language; duration = r.duration;
        } catch (e: any) {
          if (e?.code !== 'DECODE' || it.file.size > 24 * 1024 * 1024) throw e;
          patch(it.id, { note: 'Uploading…' });
          const videoUrl = await uploaded;
          patch(it.id, { note: 'Transcribing…' });
          const res = await authFetch('/api/transcribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ videoUrl, language, keyterms: toKeyterms(words) }) });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(d.error || 'Transcription failed');
          segments = d.segments; lang = d.language; duration = d.duration || duration;
        }
      }
      patch(it.id, { note: 'Finishing upload…' });
      const [videoUrl, thumb] = await Promise.all([uploaded, it.kind === 'video' ? thumbnail(it.file) : null]);
      let thumbnailUrl: string | undefined;
      if (thumb) { const tref = storageRef(storage, `${base}-thumb.jpg`); thumbnailUrl = await uploadBytes(tref, thumb, { contentType: 'image/jpeg' }).then(() => getDownloadURL(tref)).catch(() => undefined); }
      const res = await authFetch('/api/projects', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: it.file.name.replace(/\.[^.]+$/, ''), videoUrl, thumbnailUrl, language: lang, segments, durationSeconds: duration, media: it.kind, sizeBytes: it.file.size }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Could not create the project');
      return d.project.id as string;
    } catch (e) { try { task.cancel(); } catch { /* already finished */ } throw e; }
  };

  const start = async () => {
    const todo = items.filter((i) => i.state === 'ready' || i.state === 'failed');
    if (!todo.length) return;
    rememberLanguage(language); rememberWords(words);
    setBusy(true);
    let lastId = '', ok = 0;
    for (const it of todo) {
      try { lastId = await processOne(it); ok++; patch(it.id, { state: 'done', note: 'Ready', projectId: lastId }); }
      catch (e: any) { patch(it.id, { state: 'failed', note: e?.message || 'Failed' }); }
    }
    setBusy(false); refresh?.(); onDone?.();
    if (todo.length === 1 && ok === 1) { router.push(`/dashboard/editor/${lastId}`); return; }
    if (ok) toast.success(`${ok} video${ok === 1 ? '' : 's'} captioned`);
  };

  const left = Math.max(0, plan.limits.transcriptionMinutes - (user?.usage?.transcriptionSecondsUsed || 0) / 60);
  const pending = items.filter((i) => i.state === 'ready' || i.state === 'failed').length;

  return (
    <div className={items.length ? 'surface p-4 sm:p-6' : ''} style={items.length ? { background: 'var(--bg-soft)' } : undefined}>
      <input ref={inputRef} type="file" multiple accept={MEDIA_ACCEPT} className="hidden" onChange={(e) => add(e.target.files)} />
      <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) add(e.dataTransfer.files); }}
        className={`dropzone grid w-full place-items-center rounded-2xl border border-dashed px-4 text-center disabled:opacity-60 ${items.length ? 'py-6' : 'py-12 sm:py-16'}`}
        style={{ borderColor: over ? 'var(--accent)' : 'color-mix(in srgb, var(--text-muted) 45%, transparent)', background: over ? 'color-mix(in srgb, var(--accent) 10%, transparent)' : 'var(--bg-soft)' }}>
        {!items.length && <span className="grid h-14 w-14 place-items-center rounded-2xl text-white" style={{ background: 'var(--accent)' }}><ImagePlus size={26} /></span>}
        <span className={items.length ? 'text-sm font-semibold' : 'mt-5 text-xl font-semibold'}>{items.length ? 'Add more files' : 'Drop your videos here, or click to choose'}</span>
        {!items.length && <span className="mt-1.5 text-[15px]" style={{ color: 'var(--text-muted)' }}>MP4, MOV, WebM, MP3, WAV or M4A. Up to 1 GB and {plan.uploadDurationMinutes} min each.</span>}
      </button>

      {items.length > 0 && (
        <>
          <ul className="mt-4 space-y-2">
            {items.map((it) => (
              <li key={it.id} className="flex items-center gap-3 rounded-xl border px-3 py-2.5" style={{ borderColor: 'var(--border)' }}>
                {it.kind === 'audio' ? <FileAudio size={18} style={{ color: 'var(--accent)' }} /> : <FileVideo size={18} style={{ color: 'var(--accent)' }} />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{it.file.name}</p>
                  {it.state !== 'ready' && (
                    <p className="text-xs" style={{ color: it.state === 'failed' ? '#ef4444' : 'var(--text-muted)' }} role={it.state === 'failed' ? 'alert' : undefined}>
                      {it.note}{it.state === 'working' && it.pct < 100 ? ` · uploading ${it.pct}%` : ''}
                    </p>
                  )}
                </div>
                {it.state === 'working' && <Loader2 size={16} className="animate-spin" style={{ color: 'var(--accent)' }} />}
                {it.state === 'failed' && <AlertCircle size={16} style={{ color: '#ef4444' }} />}
                {it.state === 'done' && <><CheckCircle2 size={16} style={{ color: '#22c55e' }} /><button className="text-xs font-semibold" style={{ color: 'var(--accent)' }} onClick={() => router.push(`/dashboard/editor/${it.projectId}`)}>Open</button></>}
                {it.state !== 'working' && !busy && <button aria-label={`Remove ${it.file.name}`} onClick={() => setItems((a) => a.filter((x) => x.id !== it.id))}><X size={16} style={{ color: 'var(--text-muted)' }} /></button>}
              </li>
            ))}
          </ul>
          {pending > 0 && (
            <div className="mt-5 space-y-4">
              {!manual && <><LanguagePicker value={language} onChange={setLanguage} disabled={busy} /><WordsField value={words} onChange={setWords} disabled={busy} /></>}
              <div className="flex flex-wrap items-center gap-4">
                <button onClick={start} disabled={busy} className="btn-primary">
                  {busy ? <><Loader2 className="animate-spin" size={18} /> Working…</> : manual ? 'Create without captions' : pending > 1 ? `Caption ${pending} videos` : 'Generate captions'}
                </button>
                <label className="flex cursor-pointer items-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
                  <input type="checkbox" checked={manual} disabled={busy} onChange={(e) => setManual(e.target.checked)} /> I will add captions myself
                </label>
                {!manual && plan.id !== 'studio' && <span className="ml-auto text-xs" style={{ color: 'var(--text-muted)' }}>{left.toFixed(1)} transcription min left</span>}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
