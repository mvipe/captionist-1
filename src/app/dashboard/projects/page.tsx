'use client';

import { useEffect, useMemo, useState } from 'react';
import { authFetch } from '@/lib/authFetch';
import { ProjectCard } from '@/components/dashboard/ProjectCard';
import type { Project } from '@/types';
import { Loader2, VideoOff } from 'lucide-react';

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  useEffect(() => {
    (async () => {
      const res = await authFetch('/api/projects');
      if (res.ok) setProjects((await res.json()).projects || []);
      setLoading(false);
    })();
  }, []);

  useEffect(() => {
    const onSearch = (e: Event) => setQuery(String((e as CustomEvent).detail || ''));
    window.addEventListener('dashboard-search', onSearch);
    return () => window.removeEventListener('dashboard-search', onSearch);
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => (p.title || '').toLowerCase().includes(q));
  }, [projects, query]);

  return (
    <div className="mx-auto w-full max-w-[1400px]">
      <header className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">Recent Projects</h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
          Every video you have captioned.
        </p>
      </header>

      {loading ? (
        <div className="grid place-items-center py-20">
          <Loader2 className="animate-spin" size={26} style={{ color: 'var(--accent)' }} />
        </div>
      ) : shown.length === 0 ? (
        <div
          className="grid place-items-center rounded-2xl py-20 text-center"
          style={{ background: 'var(--bg-soft)', border: '1px dashed var(--border)' }}
        >
          <VideoOff size={30} style={{ color: 'var(--text-muted)' }} />
          <p className="mt-3 font-medium">{query ? 'No projects match that search' : 'No projects yet'}</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-4">
            {shown.map((p) => <ProjectCard key={p.id} project={p} />)}
          </div>
          <p className="mt-12 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            You&apos;ve reached the end
          </p>
        </>
      )}
    </div>
  );
}
