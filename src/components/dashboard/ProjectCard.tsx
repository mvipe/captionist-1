'use client';

import Link from 'next/link';
import { Play, Clock } from 'lucide-react';
import type { Project } from '@/types';

/** "English", "Hinglish (Roman)" … from whatever the pipeline stored. */
const LANG_LABEL: Record<string, string> = {
  en: 'English', english: 'English',
  hi: 'Hindi', hindi: 'Hindi',
  'hi-latn': 'Hinglish (Roman)',
  mr: 'Marathi', marathi: 'Marathi',
  bn: 'Bengali', bengali: 'Bengali',
  ta: 'Tamil', tamil: 'Tamil',
  te: 'Telugu', telugu: 'Telugu',
  gu: 'Gujarati', gujarati: 'Gujarati',
  kn: 'Kannada', kannada: 'Kannada',
  ml: 'Malayalam', malayalam: 'Malayalam',
  pa: 'Punjabi', punjabi: 'Punjabi',
  ur: 'Urdu', urdu: 'Urdu',
  ne: 'Nepali', nepali: 'Nepali',
};

function langLabel(raw?: string) {
  const v = (raw || '').toLowerCase().trim();
  if (!v || v === 'unknown' || v === 'auto') return 'Auto';
  return LANG_LABEL[v] || raw!.charAt(0).toUpperCase() + raw!.slice(1);
}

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

export function ProjectCard({ project }: { project: Project }) {
  const dur = duration(project.durationSeconds);

  return (
    <Link href={`/dashboard/editor/${project.id}`} className="group block">
      <div
        className="relative aspect-video overflow-hidden rounded-2xl transition-all duration-200 group-hover:-translate-y-1"
        style={{ background: 'var(--bg-soft)', border: '1px solid var(--border)' }}
      >
        {project.thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={project.thumbnailUrl} alt="" className="h-full w-full object-cover" />
        ) : project.videoUrl ? (
          <video
            src={project.videoUrl}
            muted
            loop
            playsInline
            preload="metadata"
            className="h-full w-full object-cover"
            onMouseEnter={(e) => { (e.currentTarget as HTMLVideoElement).play().catch(() => {}); }}
            onMouseLeave={(e) => {
              const v = e.currentTarget as HTMLVideoElement;
              v.pause();
              v.currentTime = 0;
            }}
          />
        ) : (
          <div className="grid h-full w-full place-items-center">
            <span className="gradient-text text-4xl font-bold opacity-30">C</span>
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
        {when(project.createdAt)} · {langLabel(project.language)}
      </p>
    </Link>
  );
}

export default ProjectCard;
