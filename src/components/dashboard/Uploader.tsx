'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { ref as storageRef, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { storage, auth } from '@/lib/firebaseClient';
import { v4 as uuid } from 'uuid';
import { useRouter } from 'next/navigation';
import { transcribeVideo } from '@/lib/transcribeClient';

const MAX_FILE = 1e9; // 1 GB — audio is extracted client-side, so video size no longer hits the 25 MB cap

export default function Uploader({ onDone }: { onDone?: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  // Language is now a real choice. Auto-detect mis-fires on Indian-accented
  // English (whisper guesses Hindi and transliterates it into Devanagari), so
  // the picker is back — and it defaults to English, the safe majority case.
  const [language, setLanguage] = useState('en');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('');
  const [uploadPct, setUploadPct] = useState<number | null>(null);

  const pick = (f: File | null) => {
    if (!f) return;
    if (f.size > MAX_FILE) return toast.error('Max file size is 1GB');
    if (!/(mp4|mov|quicktime)/i.test(f.type)) return toast.error('Only MP4 / MOV supported');
    setFile(f);
  };

  const authHeaders = async () => ({
    Authorization: `Bearer ${await auth.currentUser!.getIdToken()}`,
    'Content-Type': 'application/json',
  });

  const parseJson = async (res: Response) => {
    const raw = await res.text();
    try { return raw ? JSON.parse(raw) : {}; }
    catch { return { error: raw?.slice(0, 200) || `Request failed (${res.status})` }; }
  };

  const start = async () => {
    if (!file) return;
    setBusy(true);
    let uploadTask: ReturnType<typeof uploadBytesResumable> | null = null;
    try {
      const uid = auth.currentUser?.uid;
      if (!uid) throw new Error('Not signed in');
      const base = `captionist/${uid}/${uuid()}`;

      /* 1) Start the video upload IMMEDIATELY (background) — runs in parallel
            with audio extraction + transcription. */
      const vref = storageRef(storage, `${base}-${file.name}`);
      uploadTask = uploadBytesResumable(vref, file);
      const task = uploadTask;
      const videoUrlPromise = new Promise<string>((resolve, reject) => {
        task.on('state_changed',
          (s) => setUploadPct(Math.round((s.bytesTransferred / s.totalBytes) * 100)),
          reject,
          () => { setUploadPct(100); getDownloadURL(vref).then(resolve, reject); });
      });
      videoUrlPromise.catch(() => {}); // handled where awaited

      /* 2+3) Extract audio + transcribe (dual-model chunks + coverage recovery)
              via the shared module. If in-browser decoding fails on a SMALL file
              (odd codec), fall back to the server-side path. */
      let allSegments, detectedLang: string, totalAudioDur: number;
      let coveragePct = 100;
      let syncPct = 100;
      let accurateOk = true;
      try {
        const r = await transcribeVideo(file, base, language, setPhase);
        allSegments = r.segments; detectedLang = r.language; totalAudioDur = r.duration;
        coveragePct = Math.round((r.coverage?.ratio ?? 1) * 100);
        syncPct = Math.round((r.coverage?.anchoredRatio ?? 1) * 100);
        accurateOk = r.coverage?.accurateOk !== false;
      } catch (err) {
        console.warn('[uploader] client transcription failed:', err);
        if (file.size > 24 * 1024 * 1024) {
          task.cancel();
          throw new Error('Could not decode this video\'s audio in the browser — the file may be too large for this device\'s memory, or may use an unsupported codec. Try desktop Chrome, or a standard H.264/AAC MP4.');
        }
        // Legacy small-file path: server downloads the video itself and creates the project.
        setPhase('Uploading…');
        const videoUrl = await videoUrlPromise;
        setPhase('Transcribing…');
        const res = await fetch('/api/transcribe', {
          method: 'POST', headers: await authHeaders(),
          body: JSON.stringify({ videoUrl, language, title: file.name }),
        });
        const data = await parseJson(res);
        if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        toast.success('Captions ready!');
        setFile(null); onDone?.();
        router.push(`/dashboard/editor/${data.project.id}`);
        return;
      }
      /* 4) Wait for the video upload to complete, then create the project */
      setPhase('Finishing upload…');
      const videoUrl = await videoUrlPromise;
      setPhase('Finishing…');
      const res = await fetch('/api/projects', {
        method: 'POST', headers: await authHeaders(),
        body: JSON.stringify({
          title: file.name, videoUrl, language: detectedLang,
          transcript: { segments: allSegments }, durationSeconds: totalAudioDur,
        }),
      });
      const data = await parseJson(res);
      if (!res.ok) throw new Error(data.error || `Create failed (${res.status})`);

      // A dead accurate model used to be invisible — it must never be again.
      if (!accurateOk) {
        toast.error('Accuracy model unavailable — captions came from whisper only and will be worse. Check the console.', { duration: 8000 });
      }
      toast.success(
        coveragePct >= 99 && syncPct >= 90
          ? 'Captions ready — every voice line captioned, timing measured'
          : `Captions ready — ${coveragePct}% of speech captioned${syncPct < 90 ? `, timing measured on ${syncPct}%` : ''}`
      );
      setFile(null); onDone?.();
      router.push(`/dashboard/editor/${data.project.id}`);
    } catch (e: any) {
      try { uploadTask?.cancel(); } catch {}
      toast.error(e?.message || 'Failed to process');
    } finally {
      setBusy(false); setPhase(''); setUploadPct(null);
    }
  };

  return (
    <div className="surface p-6" style={{ background: 'var(--bg-soft)' }}>
      <input ref={inputRef} type="file" accept="video/mp4,video/quicktime" className="hidden" onChange={(e) => pick(e.target.files?.[0] || null)} />

      {!file ? (
        <button
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0] || null); }}
          className="dropzone grid w-full place-items-center rounded-2xl border border-dashed py-16"
          style={{ borderColor: 'var(--border)' }}
        >
          <ImagePlus size={40} style={{ color: 'var(--text-muted)' }} />
          <p className="mt-4 font-medium">Drop your video here or click to upload</p>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>Up to 1 GB — audio is extracted automatically</p>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Supports: MP4, MOV · Hindi videos can be captioned in Roman script</p>
        </button>
      ) : (
        <div>
          <div className="flex items-center justify-between rounded-xl border px-4 py-3" style={{ borderColor: 'var(--border)' }}>
            <span className="truncate text-sm">{file.name}</span>
            <button onClick={() => setFile(null)} disabled={busy}><X size={18} /></button>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2.5 text-sm font-medium" style={{ color: 'var(--text-muted)' }}>
              Language
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                disabled={busy}
                className="select"
              >
                <optgroup label="Most used">
                  <option value="en">English</option>
                  <option value="hi-latn">Hinglish — Roman script (aaj ka video)</option>
                  <option value="hi">Hindi — Devanagari (आज का वीडियो)</option>
                </optgroup>
                <optgroup label="Other languages">
                  <option value="mr">Marathi</option>
                  <option value="bn">Bengali</option>
                  <option value="ta">Tamil</option>
                  <option value="te">Telugu</option>
                  <option value="gu">Gujarati</option>
                  <option value="kn">Kannada</option>
                  <option value="ml">Malayalam</option>
                  <option value="pa">Punjabi</option>
                  <option value="ur">Urdu</option>
                  <option value="ne">Nepali</option>
                </optgroup>
                <optgroup label="Not sure">
                  <option value="auto">Auto-detect</option>
                </optgroup>
              </select>
            </label>
            <button onClick={start} disabled={busy} className="btn-primary">
              {busy ? (<><Loader2 className="animate-spin" size={18} /> {phase}{uploadPct !== null && uploadPct < 100 ? ` · video ${uploadPct}%` : ''}</>) : 'Generate Captions'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
