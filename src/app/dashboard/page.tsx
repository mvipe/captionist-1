'use client';

import Link from 'next/link';
import { useEffect, useState, useCallback, useMemo } from 'react';
import Uploader from '@/components/dashboard/Uploader';
import { ProjectCard } from '@/components/dashboard/ProjectCard';
import { authFetch } from '@/lib/authFetch';
import { useAuth } from '@/context/AuthContext';
import type { Project } from '@/types';
import { Loader2, VideoOff } from 'lucide-react';

export default function DashboardHome() {
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    const res = await authFetch('/api/projects');
    if (res.ok) {
      const data = await res.json();
      setProjects(data.projects || []);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // The search box lives in the Topbar; it broadcasts what the user types.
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

  const firstName = (user?.name || '').split(' ')[0];

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-8">
      <header>
        <h1 className="page-title">
          {firstName ? `Welcome back, ${firstName}` : 'Welcome back'}
        </h1>
        <p className="page-sub">
          Upload a video to caption it, or pick up where you left off.
        </p>
      </header>

      <Uploader onDone={load} />

      <section>
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-bold">
            {query ? 'Search results' : 'Recent videos'}
            {!loading && (
              <span className="ml-2 text-sm font-medium" style={{ color: 'var(--text-muted)' }}>
                {shown.length}
              </span>
            )}
          </h2>
          {!query && projects.length > 8 && <Link href="/dashboard/projects" className="text-[15px] font-semibold" style={{ color: 'var(--accent)' }}>See all</Link>}
        </div>

        {loading ? (
          <div className="grid place-items-center py-16">
            <Loader2 className="animate-spin" size={26} style={{ color: 'var(--accent)' }} />
          </div>
        ) : shown.length === 0 ? (
          <div
            className="grid place-items-center rounded-2xl py-16 text-center"
            style={{ background: 'var(--bg-soft)', border: '1px dashed var(--border)' }}
          >
            <VideoOff size={30} style={{ color: 'var(--text-muted)' }} />
            <p className="mt-3 font-medium">
              {query ? 'No videos match that search' : 'No videos yet'}
            </p>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
              {query ? 'Try a different title.' : 'Upload one above to generate captions.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-4">
            {(query ? shown : shown.slice(0, 8)).map((p) => <ProjectCard key={p.id} project={p} onDeleted={(x) => setProjects((all) => all.filter((q) => q.id !== x))} />)}
          </div>
        )}
      </section>
    </div>
  );
}
