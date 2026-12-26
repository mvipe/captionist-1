'use client';

import { useEffect, useRef, useState } from 'react';
import { GraduationCap, Loader2, Play, Search } from 'lucide-react';
import type { Tutorial } from '@/types';

const youTube = (u: string) => /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/))([\w-]{11})/.exec(u)?.[1];

export default function TutorialsPage() {
  const [all, setAll] = useState<Tutorial[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Tutorial | null>(null);
  const player = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch('/api/tutorials').then((r) => (r.ok ? r.json() : { tutorials: [] })).then((d) => setAll(d.tutorials || [])).catch(() => {}).finally(() => setLoading(false));
  }, []);
  useEffect(() => { if (open) player.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [open]);

  const shown = all.filter((t) => t.title.toLowerCase().includes(q.trim().toLowerCase()));
  const yt = open && youTube(open.videoUrl);

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Tutorials</h1>
          <p className="page-sub">Short lessons on captioning, styling and exporting.</p>
        </div>
        {all.length > 4 && (
          <label className="flex items-center gap-2 rounded-xl px-4 py-2.5" style={{ background: 'var(--bg-soft)', border: '1px solid var(--border)' }}>
            <Search size={16} style={{ color: 'var(--text-muted)' }} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a lesson" aria-label="Find a lesson" className="bg-transparent text-sm outline-none" />
          </label>
        )}
      </header>

      {open && (
        <div ref={player} className="max-w-[960px]">
          <div className="aspect-video overflow-hidden rounded-2xl bg-black">
            {yt
              ? <iframe key={open.id} src={`https://www.youtube-nocookie.com/embed/${yt}?autoplay=1`} title={open.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="h-full w-full" />
              : <video key={open.id} src={open.videoUrl} poster={open.thumbnailUrl} controls autoPlay playsInline className="h-full w-full" />}
          </div>
          <h2 className="mt-4 text-xl font-semibold">{open.title}</h2>
          {open.description && <p className="mt-1" style={{ color: 'var(--text-muted)' }}>{open.description}</p>}
        </div>
      )}

      {loading ? (
        <div className="grid place-items-center py-20"><Loader2 className="animate-spin" size={26} style={{ color: 'var(--accent)' }} /></div>
      ) : !shown.length ? (
        <div className="grid place-items-center rounded-2xl px-6 py-20 text-center" style={{ background: 'var(--bg-soft)', border: '1px dashed var(--border)' }}>
          <GraduationCap size={32} style={{ color: 'var(--text-muted)' }} />
          <p className="mt-3 text-lg font-semibold">{q ? 'No lesson matches that search' : 'Lessons are on the way'}</p>
          <p className="mt-1" style={{ color: 'var(--text-muted)' }}>{q ? 'Try a shorter word.' : 'New tutorials will appear here.'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((t) => (
            <button key={t.id} type="button" onClick={() => setOpen(t)} aria-pressed={open?.id === t.id} className="group text-left">
              <span className="relative block aspect-video overflow-hidden rounded-2xl" style={{ background: 'var(--bg-soft)', border: `1px solid ${open?.id === t.id ? 'var(--accent)' : 'var(--border)'}` }}>
                {(t.thumbnailUrl || youTube(t.videoUrl)) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={t.thumbnailUrl || `https://i.ytimg.com/vi/${youTube(t.videoUrl)}/hqdefault.jpg`} alt="" loading="lazy" className="h-full w-full object-cover" />
                )}
                <span className="absolute inset-0 grid place-items-center"><span className="grid h-12 w-12 place-items-center rounded-full text-white transition-transform group-hover:scale-110" style={{ background: 'rgba(0,0,0,.6)' }}><Play size={20} className="ml-0.5" /></span></span>
                {t.duration && <span className="absolute bottom-2 right-2 rounded-md px-1.5 py-0.5 text-xs font-semibold text-white" style={{ background: 'rgba(0,0,0,.7)' }}>{t.duration}</span>}
              </span>
              <span className="mt-2.5 block font-semibold leading-snug">{t.title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
