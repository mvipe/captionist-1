'use client';

import Link from 'next/link';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { AudioLines, Clock, Play, Trash2 } from 'lucide-react';
import { authFetch } from '@/lib/authFetch';
import type { Project } from '@/types';
import { languageLabel } from '@/lib/languages';

/** "Today" / "Yesterday" / "12 Sep" — friendlier than a raw date. */
function when(ts: number) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function duration(sec?: number) {
  if (!sec || !isFinite(sec)) return null;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function ProjectCard({ project, onDeleted }: { project: Project; onDeleted?: (id: string) => void }) {
  const dur = duration(project.durationSeconds);
  const [gone, setGone] = useState(false);
  const remove = async (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (!window.confirm(`Delete “${project.title}”? The video and its captions are removed for good.`)) return;
    const r = await authFetch(`/api/projects/${project.id}`, { method: 'DELETE' }).catch(() => null);
    if (!r?.ok) { toast.error('The project could not be deleted'); return; }
    setGone(true); onDeleted?.(project.id); toast.success('Project deleted');
  };
  if (gone) return null;

  return (
    <Link href={`/dashboard/editor/${project.id}`} className="group block">
      <div
        className="relative aspect-video overflow-hidden rounded-2xl transition-all duration-200 group-hover:-translate-y-1"
        style={{ background: 'var(--bg-soft)', border: '1px solid var(--border)' }}
      >
        {project.thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={project.thumbnailUrl} alt="" className="h-full w-full object-contain" />
        ) : project.videoUrl && project.media !== 'audio' ? (
          <video
            src={project.videoUrl}
            muted
            loop
            playsInline
            preload="metadata"
            className="h-full w-full object-contain"
            onMouseEnter={(e) => { (e.currentTarget as HTMLVideoElement).play().catch(() => {}); }}
            onMouseLeave={(e) => {
              const v = e.currentTarget as HTMLVideoElement;
              v.pause();
              v.currentTime = 0;
            }}
          />
        ) : (
          <div className="grid h-full w-full place-items-center">
            <AudioLines size={34} style={{ color: 'var(--text-muted)', opacity: 0.5 }} />
          </div>
        )}

        {/* hover scrim + play */}
        <div className="absolute inset-0 grid place-items-center opacity-0 transition group-hover:opacity-100" style={{ background: 'rgba(0,0,0,.35)' }}>
          <span
            className="grid h-12 w-12 place-items-center rounded-full text-white"
            style={{ background: 'var(--accent)', boxShadow: '0 8px 24px rgba(0,0,0,.45)' }}
          >
            <Play size={20} className="ml-0.5" />
          </span>
        </div>

        <button type="button" onClick={remove} aria-label={`Delete ${project.title}`} title="Delete" className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-lg text-white opacity-0 transition focus-visible:opacity-100 group-hover:opacity-100" style={{ background: 'rgba(0,0,0,.65)' }}><Trash2 size={14} /></button>

        {dur && (
          <span
            className="absolute bottom-2 right-2 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-white"
            style={{ background: 'rgba(0,0,0,.7)' }}
          >
            <Clock size={10} /> {dur}
          </span>
        )}
      </div>

      <p className="mt-2.5 truncate text-sm font-semibold transition group-hover:text-[var(--accent)]">
        {project.title}
      </p>
      <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-muted)' }}>
        {when(project.createdAt)} · {languageLabel(project.language)}
      </p>
    </Link>
  );
}

export default ProjectCard;
