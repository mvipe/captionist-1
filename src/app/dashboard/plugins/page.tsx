'use client';

import Link from 'next/link';
import { ArrowRight, Captions, Film, Layers } from 'lucide-react';

/** What works with each editor TODAY. This page used to show made-up version
 *  numbers for plugins that did not exist. */
const APPS = [
  { name: 'Adobe Premiere Pro', color: '#9999ff', short: 'Pr', steps: ['Export Transparent captions and place the .mov on the track above your video. Everything stays animated.', 'Or export an SRT, choose File, Import, then drag it to the timeline to get an editable caption track.'] },
  { name: 'Adobe After Effects', color: '#cf96fd', short: 'Ae', steps: ['Export Transparent captions and drop the .mov above your footage. It comes in with a straight alpha channel.', 'Bring your own motion the other way: copy keyframes in After Effects and paste them in Transitions, Upload animation.'] },
  { name: 'DaVinci Resolve', color: '#22d3ee', short: 'Da', steps: ['Import the transparent .mov into the Media Pool and place it on V2.', 'Or right-click the Media Pool, choose Import Subtitle and pick the SRT.'] },
  { name: 'Final Cut Pro', color: '#f59e0b', short: 'Fc', steps: ['Import the transparent .mov and connect it above your clip.', 'Or choose File, Import, Captions and pick the SRT.'] },
  { name: 'CapCut', color: '#34d399', short: 'Cc', steps: ['Export a Green screen video, add it as an overlay and use Remove BG, Chroma key.', 'On desktop, open Captions, Add captions, and import the SRT.'] },
];

export default function PluginsPage() {
  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6">
      <header>
        <h1 className="page-title">Use YesEditor with your editing app</h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>No plugin to install. Export from YesEditor in the format your app reads.</p>
      </header>
      <div className="grid gap-3 sm:grid-cols-3">
        {[[Layers, 'Transparent captions', 'ProRes 4444 .mov with your full style and motion'], [Captions, 'Subtitles', 'SRT or VTT, editable in the other app'], [Film, 'Animation import', 'Premiere presets, After Effects keyframes, Lottie']].map(([Icon, t, d]: any) => (
          <div key={t} className="surface flex items-start gap-3 p-4"><Icon size={18} className="mt-0.5 shrink-0" style={{ color: 'var(--accent)' }} /><div><p className="text-sm font-bold">{t}</p><p className="text-xs" style={{ color: 'var(--text-muted)' }}>{d}</p></div></div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {APPS.map((a) => (
          <section key={a.name} className="surface p-5">
            <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl text-sm font-extrabold text-black" style={{ background: a.color }}>{a.short}</span><h2 className="font-bold">{a.name}</h2></div>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>{a.steps.map((s) => <li key={s}>{s}</li>)}</ul>
          </section>
        ))}
        <section className="surface flex flex-col justify-between gap-4 p-5" style={{ background: 'var(--bg-soft)' }}>
          <p className="text-sm">Transparent and green screen captions are included from the Creator plan. SRT, VTT and text files are free on every plan.</p>
          <Link href="/dashboard/projects" className="btn-primary w-fit !py-2.5 text-sm">Open a project <ArrowRight size={15} /></Link>
        </section>
      </div>
    </div>
  );
}
