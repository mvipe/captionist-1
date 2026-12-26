'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { getDownloadURL, ref as storageRef, uploadBytes, uploadBytesResumable } from 'firebase/storage';
import {
  ArrowLeft, AudioLines, ChevronDown, ChevronLeft, ChevronRight, Combine, Download, Languages, Loader2, Maximize2, PanelRightClose, PanelRightOpen, Pause, PersonStanding, Play, Plus,
  Redo2, RefreshCw, Replace, Search, Settings2, Sparkles, Trash2, Undo2, Upload, Volume2, VolumeX, Wand2, X, ZoomIn, ZoomOut,
} from 'lucide-react';
import { authFetch } from '@/lib/authFetch';
import { auth as fbAuth, storage } from '@/lib/firebaseClient';
import { useAuth } from '@/context/AuthContext';
import { PLANS, type Project } from '@/types';
import { closeGaps, delayAll, editText, findReplace, fromSentences, mergeRange, nextId, parseSubtitles, resplit, splitAt, stripChars, toSentences, wordTimes, type Seg, type SplitRule } from '@/lib/segments';
import { DEFAULT_STYLE, FONTS, TEMPLATES, FONT_SHEETS, pickKeywords, upgradeStyle, type CapStyle, type Tpl, type WordStyle } from '@/lib/captionStyle';
import { activeIndex, drawCaption, layoutCaption, styleFor, type Layout } from '@/lib/captionRenderer';
import { isCustomAnim, customAnimId, type CustomAnimation } from '@/lib/capAnim';
import { languageLabel, parseLanguageTag } from '@/lib/languages';
import { transcribeVideo } from '@/lib/transcribeClient';
import { contentTypeOf, mediaDuration, mediaKind, MEDIA_ACCEPT } from '@/lib/mediaFile';
import { rememberLanguage, rememberWords, toKeyterms } from '@/components/LanguagePicker';
import type { SubjectMask } from '@/lib/subjectMask';
import { useDoc, type Doc } from '@/components/editor/useDoc';
import CaptionList, { WordMenu, type LineAction, type WordAction } from '@/components/editor/CaptionList';
import Timeline, { type TimelineHandle } from '@/components/editor/Timeline';
import { TemplatesPanel, TextPanel, TransitionsPanel, type Preset, type Scope } from '@/components/editor/panels';
import ExportPanel from '@/components/editor/ExportPanel';
import ImportAnimation from '@/components/editor/ImportAnimation';
import { RecaptionDialog, TranslateDialog } from '@/components/editor/dialogs';
import { IconBtn, SliderRow, Switch, Tabs } from '@/components/editor/ui';

type Tab = 'text' | 'templates' | 'transitions' | 'audio' | 'masking' | 'export';
const TABS: Array<[Tab, string]> = [['text', 'Text'], ['templates', 'Templates'], ['transitions', 'Transitions'], ['audio', 'Audio'], ['masking', 'Masking']];
const muted = { color: 'var(--text-muted)' } as const;
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;
const PUNCT = /[.,!?;:"“”‘’—–…।॥،؟۔]/g;
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t % 1) * 10)}`;
const typing = (el: Element | null) => !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || (el as HTMLElement).isContentEditable) && !(el instanceof HTMLInputElement && ['range', 'checkbox', 'color'].includes(el.type));
const track = (d: Doc) => ({ segs: d.segs, styles: d.words as any });

export default function EditorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, refresh } = useAuth();
  const plan = PLANS.find((p) => p.id === (user?.plan || 'free')) || PLANS[0];
  const L = plan.limits;

  const ed = useDoc();
  const { doc, update } = ed;
  const { segs, style, words } = doc;

  const [project, setProject] = useState<Project | null>(null);
  const [title, setTitle] = useState('');
  const [src, setSrc] = useState('');
  const [duration, setDuration] = useState(0);
  const [ratio, setRatio] = useState(16 / 9);
  const [playing, setPlaying] = useState(false);
  const [isMuted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved');

  const [tab, setTab] = useState<Tab>('templates');
  const [scope, setScope] = useState<Scope>('all');
  const [selLines, setSelLines] = useState<Set<number>>(new Set());
  const [selWords, setSelWords] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ key: string; x: number; y: number } | null>(null);
  const [trTarget, setTrTarget] = useState<'line' | 'word' | 'em'>('line');
  const [appliedTpl, setAppliedTpl] = useState<string | null>(null);
  const [tools, setTools] = useState(false);
  const [query, setQuery] = useState(''), [replaceWith, setReplaceWith] = useState(''), [showReplace, setShowReplace] = useState(false);
  const [rule, setRule] = useState<'1' | '2' | '3' | '4' | '6' | 'chars'>('3'), [maxChars, setMaxChars] = useState(24), [lines, setLines] = useState(1);
  const [delay, setDelay] = useState(0);
  const [tlMode, setTlMode] = useState<'word' | 'line'>('line');
  const [px, setPx] = useState(40);
  const [panels, setPanels] = useState(true);
  const [mobile, setMobile] = useState<'none' | 'captions' | 'style'>('none');
  const [dialog, setDialog] = useState<'none' | 'import' | 'recaption' | 'translate'>('none');
  const [working, setWorking] = useState('');
  const [translating, setTranslating] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [presets, setPresets] = useState<Preset[]>([]);
  const [customs, setCustoms] = useState<CustomAnimation[]>([]);
  const [userFonts, setUserFonts] = useState<{ id: string; name: string; url: string }[]>([]);
  const [fontBusy, setFontBusy] = useState(false);
  const [fontsReady, setFontsReady] = useState(0);
  const [cleaned, setCleaned] = useState<AudioBuffer | null>(null);
  const [cleanUrl, setCleanUrl] = useState('');
  const [cleanOn, setCleanOn] = useState(false);
  const [cleanPct, setCleanPct] = useState(-1);
  const [maskState, setMaskState] = useState<'off' | 'loading' | 'on'>('off');

  const video = useRef<HTMLVideoElement>(null), cleanEl = useRef<HTMLAudioElement>(null);
  const stage = useRef<HTMLDivElement>(null), wrap = useRef<HTMLDivElement>(null), overlay = useRef<HTMLCanvasElement>(null), frame = useRef<HTMLDivElement>(null);
  const guideX = useRef<HTMLDivElement>(null), guideY = useRef<HTMLDivElement>(null);
  const tl = useRef<TimelineHandle>(null), clockEl = useRef<HTMLSpanElement>(null), seek = useRef<HTMLInputElement>(null);
  const time = useRef(0), dirty = useRef(true), layoutRef = useRef<{ layout: Layout; seg: Seg } | null>(null);
  const preview = useRef<{ from: number; to: number; at: number } | null>(null);
  const mediaBlob = useRef<Blob | null>(null), mediaWait = useRef<Promise<Blob> | null>(null);
  const mask = useRef<SubjectMask | null>(null), maskFrame = useRef<{ canvas: HTMLCanvasElement; t: number } | null>(null), maskBusy = useRef(false);
  const anchor = useRef(-1), delayBase = useRef<Seg[] | null>(null), replaceInput = useRef<HTMLInputElement>(null), subsInput = useRef<HTMLInputElement>(null);

  const isAudio = project?.media === 'audio';
  // Start with short clips filling the timeline and long ones at a readable zoom.
  const zoomed = useRef(false);
  useEffect(() => { if (!zoomed.current && duration > 0) { zoomed.current = true; setPx(Math.min(110, Math.max(36, (window.innerWidth - 40) / duration))); } }, [duration]);
  const total = Math.max(0.1, duration || segs[segs.length - 1]?.end || 1);

  /* ── Load ──────────────────────────────────────────────────────────────── */

  const loadFonts = useCallback(() => {
    FONT_SHEETS.forEach((href) => { if (!document.querySelector(`link[href="${href}"]`)) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l); } });
  }, []);
  useEffect(() => {
    loadFonts();
    const bump = () => { dirty.current = true; setFontsReady((n) => n + 1); };
    document.fonts?.addEventListener?.('loadingdone', bump);
    return () => document.fonts?.removeEventListener?.('loadingdone', bump);
  }, [loadFonts]);

  useEffect(() => {
    let off = false;
    (async () => {
      const res = await authFetch(`/api/projects/${id}`).catch(() => null);
      if (off) return;
      if (!res?.ok) { toast.error('Could not open this project'); router.replace('/dashboard/projects'); return; }
      const p = (await res.json()).project;
      const seen = new Set<number>(); let n = 1;
      const list: Seg[] = (p.transcript?.segments || []).map((s: any) => { let sid = Number(s.id) || n; while (seen.has(sid)) sid = 100000 + n++; seen.add(sid); n++; return { ...s, id: sid }; }).sort((a: Seg, b: Seg) => a.start - b.start);
      ed.load({ segs: list, style: p.style ? upgradeStyle(p.style) : { ...DEFAULT_STYLE, ...(plainLook()) }, words: p.wordStyles || {} });
      setProject(p); setTitle(p.title || 'Untitled'); setDuration(p.durationSeconds || 0); setSrc(p.videoUrl);
    })();
    (async () => {
      const get = async (u: string) => { const r = await authFetch(u).catch(() => null); return r?.ok ? r.json() : {}; };
      const [a, b, c] = await Promise.all([get('/api/presets'), get('/api/fonts'), get('/api/animations')]);
      if (off) return;
      setPresets(a.presets || []); setUserFonts(b.fonts || []); setCustoms(c.animations || []);
    })();
    return () => { off = true; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  /* One download of the media serves playback, waveform, cleaning, masking and export. */
  const getFile = useCallback(async (): Promise<Blob> => {
    if (mediaBlob.current) return mediaBlob.current;
    if (!mediaWait.current) {
      const url = project?.videoUrl; if (!url) throw new Error('The video is not ready yet.');
      mediaWait.current = fetch(url).then(async (r) => { if (!r.ok) throw new Error(`The video could not be downloaded (${r.status}).`); const b = await r.blob(); mediaBlob.current = b; return b; })
        .catch((e) => { mediaWait.current = null; throw e instanceof TypeError ? new Error('The video could not be downloaded. Check your connection and the storage CORS settings.') : e; });
    }
    return mediaWait.current;
  }, [project?.videoUrl]);

  useEffect(() => {
    if (!project?.videoUrl) return;
    let off = false, url = '';
    (async () => {
      const b = await getFile().catch(() => null);
      if (!b || off) return;
      // Play from the local copy, so a slow connection cannot stall playback.
      url = URL.createObjectURL(b);
      const v = video.current, at = v?.currentTime || 0, was = !!v && !v.paused;
      if (v) v.addEventListener('loadedmetadata', () => { v.currentTime = at; if (was) v.play().catch(() => {}); }, { once: true });
      setSrc(url);
      const { waveform } = await import('@/lib/audioClean');
      const w = await waveform(b).catch(() => null); if (!off && w) setPeaks(w);
    })();
    return () => { off = true; if (url) URL.revokeObjectURL(url); };
  }, [project?.videoUrl, getFile]);

  useEffect(() => {
    userFonts.forEach((f) => { if (document.querySelector(`style[data-font="${f.id}"]`)) return; const s = document.createElement('style'); s.dataset.font = f.id; s.textContent = `@font-face{font-family:'${f.name}';src:url('${f.url}');font-display:swap;}`; document.head.appendChild(s); });
  }, [userFonts]);
  const fonts = useMemo(() => [...userFonts.map((f) => ({ label: f.name, family: `'${f.name}', sans-serif` })), ...FONTS], [userFonts]);
  // Canvas text does not trigger font downloads by itself.
  useEffect(() => {
    const fams = new Set([style.fontFamily, style.emFont, ...segs.flatMap((s) => [s.style?.fontFamily, s.style?.emFont]), ...Object.values(words).flatMap((w) => [w.fontFamily, w.emFont])].filter(Boolean) as string[]);
    const text = segs.slice(0, 80).map((s) => s.text).join(' ') || 'Aa';
    Promise.all(Array.from(fams).flatMap((f) => [style.fontWeight, style.emWeight, 700, 800].map((w) => document.fonts?.load(`${w} 40px ${f}`, text).catch(() => [])))).then(() => { dirty.current = true; });
  }, [style.fontFamily, style.emFont, style.fontWeight, style.emWeight, words, segs, userFonts]);

  /* ── Save: automatic, two seconds after the last change ────────────────── */

  const titleRef = useRef(title); titleRef.current = title;
  const savedRev = useRef(0), savedTitle = useRef('');
  const save = useCallback(async (keepalive = false) => {
    const d = ed.ref.current, rev = saveRev.current, t = titleRef.current;
    setSaveState('saving');
    const body = JSON.stringify({ title: t, segments: d.segs, style: d.style, wordStyles: d.words });
    const r = await authFetch(`/api/projects/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body, keepalive: keepalive && body.length < 60_000 }).catch(() => null);
    if (r?.ok) { savedRev.current = rev; savedTitle.current = t; setSaveState(saveRev.current === rev && titleRef.current === t ? 'saved' : 'dirty'); return true; }
    setSaveState('error');
    if (r?.status === 413) toast.error('This project has too many captions to save.');
    return false;
  }, [id, ed.ref]);
  const saveRev = useRef(0); saveRev.current = ed.rev;
  useEffect(() => { if (project && !savedTitle.current) savedTitle.current = project.title || 'Untitled'; }, [project]);
  useEffect(() => {
    if (!project || (ed.rev === savedRev.current && (title === savedTitle.current || !savedTitle.current))) return;
    setSaveState('dirty');
    const t = setTimeout(() => { save(); }, 2000);
    return () => clearTimeout(t);
  }, [ed.rev, title, project, save]);
  useEffect(() => {
    if (saveState === 'saved' && !exporting) return;
    const h = (e: BeforeUnloadEvent) => { if (saveState !== 'saved') save(true); e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [saveState, exporting, save]);
  const leave = async () => { if (exporting && !window.confirm('An export is still running. Leave and cancel it?')) return; if (saveState !== 'saved') await save(); router.push('/dashboard'); };

  /* ── Drawing and playback ──────────────────────────────────────────────── */

  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el);
    return () => ro.disconnect();
  }, [project]);
  const stageW = Math.max(120, Math.floor(Math.min(box.w, box.h * ratio))), stageH = Math.round(stageW / ratio);
  useEffect(() => {
    const c = overlay.current; if (!c) return;
    const k = Math.min(2, window.devicePixelRatio || 1); c.width = Math.round(stageW * k); c.height = Math.round(stageH * k); dirty.current = true;
  }, [stageW, stageH, project]);
  useEffect(() => { dirty.current = true; }, [doc, customs, selLines, selWords, tab, maskState]);

  const customsRef = useRef(customs); customsRef.current = customs;
  const selRef = useRef({ lines: selLines, words: selWords }); selRef.current = { lines: selLines, words: selWords };
  const totalRef = useRef(total); totalRef.current = total;
  const activeRow = useRef(-1);

  const paint = useCallback((t: number) => {
    const c = overlay.current, x = c?.getContext('2d'); if (!c || !x) return;
    const d = ed.ref.current, i = activeIndex(d.segs, t);
    x.clearRect(0, 0, c.width, c.height);
    if (i < 0) { layoutRef.current = null; if (frame.current) frame.current.style.display = 'none'; return; }
    const seg = d.segs[i], layout = layoutCaption(x, seg, d.style, d.words, c.width, c.height);
    layoutRef.current = { layout, seg };
    const behind = styleFor(seg, d.style).behind || layout.words.some((w) => w.st.behind);
    // Paused: show the finished caption, not the first instant of its entrance
    // (which is usually invisible). Playing and Preview show the real motion.
    const opts = { customs: customsRef.current, settled: !!video.current?.paused && !preview.current };
    if (behind && maskFrame.current) {
      drawCaption(x, seg, d.style, d.words, c.width, c.height, t, { ...opts, layer: 'behind' }, layout);
      x.drawImage(maskFrame.current.canvas, 0, 0, c.width, c.height);
      drawCaption(x, seg, d.style, d.words, c.width, c.height, t, { ...opts, layer: 'front' }, layout);
    } else drawCaption(x, seg, d.style, d.words, c.width, c.height, t, opts, layout);

    const f = frame.current; if (!f) return;
    const k = c.clientWidth / c.width || 1, sw = Array.from(selRef.current.words).filter((w) => w.startsWith(`${seg.id}:`));
    const wb = sw.length === 1 ? layout.boxes.find((b) => b.key === sw[0]) : null;
    const b = wb || (selRef.current.lines.has(seg.id) || sw.length ? layout.box : null);
    f.style.display = b ? 'block' : 'none';
    if (b) Object.assign(f.style, { left: `${b.x * k - 4}px`, top: `${b.y * k - 4}px`, width: `${b.w * k + 8}px`, height: `${b.h * k + 8}px` });
    f.dataset.word = wb ? '1' : '';
  }, [ed.ref]);

  useEffect(() => {
    let raf = 0, last = -1;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const v = video.current; if (!v) return;
      const p = preview.current;
      let t = v.currentTime;
      if (p) { t = p.from + (performance.now() - p.at) / 1000; if (t >= p.to || !v.paused) { preview.current = null; t = v.currentTime; dirty.current = true; } }
      if (t === last && !dirty.current) return;
      last = t; dirty.current = false; time.current = v.currentTime;
      paint(t);
      const now = v.currentTime;
      if (clockEl.current) clockEl.current.textContent = clock(now);
      if (seek.current && document.activeElement !== seek.current) seek.current.value = String(now);
      if (seek.current) seek.current.style.background = `linear-gradient(to right, var(--accent) ${(now / totalRef.current) * 100}%, var(--editor-border) 0)`;
      tl.current?.setTime(now, !v.paused);
      const i = activeIndex(ed.ref.current.segs, now);
      if (i !== activeRow.current) {
        document.querySelectorAll('[data-on="1"]').forEach((e) => e.removeAttribute('data-on'));
        if (i >= 0) {
          document.querySelector(`[data-tl-seg="${i}"]`)?.setAttribute('data-on', '1');
          const row = document.querySelector<HTMLElement>(`[data-cap-row="${i}"]`); row?.setAttribute('data-on', '1');
          const list = row?.parentElement;
          if (row && list && !v.paused) { const a = row.offsetTop - list.offsetTop; if (a < list.scrollTop || a > list.scrollTop + list.clientHeight - 80) list.scrollTo({ top: Math.max(0, a - 80) }); }
        }
        activeRow.current = i;
      }
      // Keep the cleaned track glued to the picture.
      const a = cleanEl.current;
      if (a && !a.paused && Math.abs(a.currentTime - now) > 0.09) a.currentTime = now;
      // Person mask for the frame on screen, only when a caption needs it.
      const cur = layoutRef.current;
      if (mask.current && cur && !maskBusy.current && maskFrame.current?.t !== now && v.readyState >= 2 && (styleFor(cur.seg, ed.ref.current.style).behind || cur.layout.words.some((w) => w.st.behind))) {
        maskBusy.current = true;
        const c = overlay.current!;
        mask.current.cutout(v, c.width, c.height).then((canvas) => { maskFrame.current = { canvas, t: now }; dirty.current = true; }).catch(() => {}).finally(() => { maskBusy.current = false; });
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [paint, ed.ref, project]);

  const goto = useCallback((t: number) => { const v = video.current; if (!v) return; preview.current = null; v.currentTime = Math.max(0, Math.min(totalRef.current - 0.01, t)); dirty.current = true; }, []);
  const toggle = useCallback(() => { const v = video.current; if (!v) return; if (v.paused) v.play().catch(() => toast.error('The video could not be played.')); else v.pause(); }, []);
  useEffect(() => { if (video.current) { video.current.playbackRate = rate; video.current.preservesPitch = true; } if (cleanEl.current) cleanEl.current.playbackRate = rate; }, [rate, src, cleanUrl]);
  useEffect(() => {
    const v = video.current, a = cleanEl.current; if (!v) return;
    v.muted = isMuted || (cleanOn && !!cleanUrl);
    if (!a) return;
    a.muted = isMuted || !cleanOn;
    const sync = () => { a.currentTime = v.currentTime; if (v.paused || !cleanOn) a.pause(); else a.play().catch(() => {}); };
    sync(); ['play', 'pause', 'seeked', 'ended'].forEach((e) => v.addEventListener(e, sync));
    return () => ['play', 'pause', 'seeked', 'ended'].forEach((e) => v.removeEventListener(e, sync));
  }, [cleanOn, cleanUrl, isMuted, src]);

  /** Play the transition of the caption on screen (or the next one) in place. */
  const playPreview = useCallback(() => {
    const v = video.current, d = ed.ref.current; if (!v || !d.segs.length) return;
    v.pause();
    const chosen = d.segs.findIndex((s) => selRef.current.lines.has(s.id) || Array.from(selRef.current.words).some((k) => k.startsWith(`${s.id}:`)));
    let i = chosen >= 0 ? chosen : activeIndex(d.segs, v.currentTime);
    if (i < 0) i = Math.max(0, d.segs.findIndex((s) => s.start >= v.currentTime));
    const s = d.segs[i], mid = Math.min(s.end - 0.02, s.start + (s.end - s.start) * 0.75);
    if (activeIndex(d.segs, v.currentTime) !== i) v.currentTime = mid;
    preview.current = { from: s.start, to: s.end, at: performance.now() };
  }, [ed.ref]);

  /* ── Selecting ─────────────────────────────────────────────────────────── */

  const clear = useCallback(() => { setSelLines(new Set()); setSelWords(new Set()); setScope('all'); anchor.current = -1; }, []);
  const selectLine = useCallback((i: number, e: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }) => {
    const list = ed.ref.current.segs, sid = list[i]?.id; if (sid === undefined) return;
    setSelWords(new Set());
    if (e.shiftKey && anchor.current >= 0) { const [a, b] = [Math.min(anchor.current, i), Math.max(anchor.current, i)]; setSelLines(new Set(list.slice(a, b + 1).map((s) => s.id))); }
    else if (e.ctrlKey || e.metaKey) { anchor.current = i; setSelLines((p) => { const n = new Set(p); if (n.has(sid)) n.delete(sid); else n.add(sid); return n; }); }
    else { anchor.current = i; setSelLines(new Set([sid])); }
    setScope((s) => (s === 'word' ? 'all' : s));
  }, [ed.ref]);
  const onRow = useCallback((i: number, e: React.MouseEvent) => { selectLine(i, e); if (!e.shiftKey && !e.ctrlKey && !e.metaKey) goto(ed.ref.current.segs[i].start + 0.02); }, [selectLine, goto, ed.ref]);
  const selectWord = useCallback((key: string, additive: boolean) => {
    setSelLines(new Set());
    setSelWords((p) => { const n = new Set(additive ? p : []); if (additive && p.has(key)) n.delete(key); else n.add(key); return n; });
    setScope('word');
  }, []);
  const onWord = useCallback((key: string, _wi: number, e: React.MouseEvent) => {
    const add = e.ctrlKey || e.metaKey || e.shiftKey;
    selectWord(key, add);
    const [sid, wi] = key.split(':').map(Number), s = ed.ref.current.segs.find((x) => x.id === sid);
    if (s) goto((wordTimes(s)[wi]?.[0] ?? s.start) + 0.02);
    if (!add) { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMenu({ key, x: r.left, y: r.bottom + 6 }); }
  }, [selectWord, goto, ed.ref]);
  useEffect(() => { // forget selections whose caption no longer exists
    const ids = new Set(segs.map((s) => s.id));
    setSelLines((p) => (Array.from(p).every((x) => ids.has(x)) ? p : new Set(Array.from(p).filter((x) => ids.has(x)))));
    setSelWords((p) => (Array.from(p).every((k) => ids.has(Number(k.split(':')[0]))) ? p : new Set(Array.from(p).filter((k) => ids.has(Number(k.split(':')[0]))))));
  }, [segs]);
  const realScope: Scope = scope === 'word' && selWords.size ? 'word' : scope === 'line' && selLines.size ? 'line' : 'all';

  /* ── Styling ───────────────────────────────────────────────────────────── */

  const patch = useCallback((p: Partial<CapStyle>, merge?: string) => {
    const keys = Object.keys(p), { lines: sl, words: sw } = selRef.current;
    update((d) => {
      if (realScope === 'word') { const w = { ...d.words }; sw.forEach((k) => { w[k] = { ...w[k], ...p }; }); return { ...d, words: w }; }
      const drop = (o: any) => { let hit = false; const r: any = {}; for (const k in o) if (keys.includes(k)) hit = true; else r[k] = o[k]; return hit ? r : o; };
      // Changing the whole project (or line) also clears the same setting further
      // down, otherwise a word styled earlier would silently ignore the change.
      const inScope = (sid: number) => realScope === 'all' || sl.has(sid);
      const w: Record<string, WordStyle> = {}; let wHit = false;
      for (const k in d.words) { const o = inScope(Number(k.split(':')[0])) ? drop(d.words[k]) : d.words[k]; if (o !== d.words[k]) wHit = true; w[k] = o; }
      const ws = wHit ? w : d.words;
      if (realScope === 'line') return { ...d, words: ws, segs: d.segs.map((s) => (sl.has(s.id) ? { ...s, style: { ...s.style, ...p } } : s)) };
      return { segs: d.segs.map((s) => { if (!s.style) return s; const o = drop(s.style); return o === s.style ? s : { ...s, style: Object.keys(o).length ? o : undefined }; }), style: { ...d.style, ...p }, words: ws };
    }, merge && `${merge}-${realScope}`);
  }, [update, realScope]);

  const target: CapStyle = useMemo(() => {
    if (realScope === 'word') { const k = Array.from(selWords)[0], s = segs.find((x) => k.startsWith(`${x.id}:`)); return { ...(s ? styleFor(s, style) : style), ...words[k] } as CapStyle; }
    if (realScope === 'line') { const s = segs.find((x) => selLines.has(x.id)); if (s) return styleFor(s, style); }
    return style;
  }, [realScope, selWords, selLines, segs, style, words]);
  const firstWord = Array.from(selWords)[0], wordText = firstWord ? segs.find((s) => firstWord.startsWith(`${s.id}:`))?.text.split(/\s+/)[Number(firstWord.split(':')[1])] || '' : '';

  const applyTemplate = (t: Tpl) => {
    const p = { ...t.patch };
    // Position belongs to the video, so templates leave it alone. A few are ABOUT
    // position; when leaving one of those, put the captions back where they belong.
    const was = TEMPLATES.find((x) => x.name === appliedTpl)?.patch;
    if (was && was.posY !== undefined && p.posY === undefined && style.posY === was.posY) Object.assign(p, { posX: 50, posY: DEFAULT_STYLE.posY, boxWidth: DEFAULT_STYLE.boxWidth, align: 'center' });
    if (realScope !== 'line') setAppliedTpl(t.name);
    patch(p);
    if (realScope === 'all' && !Object.values(ed.ref.current.words).some((w) => w.emphasized)) highlight(true);
    playPreview();
  };
  const highlight = (merge = false) => {
    update((d) => { const w: Record<string, WordStyle> = {}; for (const k in d.words) { const { emphasized: _e, emphasisMode: _m, ...rest } = d.words[k]; if (Object.keys(rest).length) w[k] = rest; } pickKeywords(d.segs).forEach((k) => { w[k] = { ...w[k], emphasized: true }; }); return { ...d, words: w }; }, merge ? undefined : 'highlight');
  };

  const lineAction = useCallback((i: number, a: LineAction) => {
    const s = ed.ref.current.segs[i]; if (!s) return;
    if (a === 'delete') { update((d) => ({ ...d, segs: d.segs.filter((x) => x.id !== s.id) })); return; }
    setSelWords(new Set()); setSelLines(new Set([s.id])); anchor.current = i; goto(s.start + 0.02);
    if (a === 'template') { setScope('line'); setTab('templates'); setMobile((m) => (m === 'captions' ? 'style' : m)); return; }
    if (a === 'behind' && !mask.current) enableMaskRef.current();
    const cur = styleFor(s, ed.ref.current.style);
    update((d) => ({ ...d, segs: d.segs.map((x) => (x.id === s.id ? { ...x, style: { ...x.style, ...(a === 'behind' ? { behind: !cur.behind } : a === 'arc' ? { arc: cur.arc ? 0 : 40 } : { spread: !cur.spread }) } } : x)) }));
  }, [ed.ref, update, goto]);

  const wordAction = (a: WordAction) => {
    if (!menu) return;
    const key = menu.key, [sid, wi] = key.split(':').map(Number), i = segs.findIndex((s) => s.id === sid), s = segs[i];
    setMenu(null); if (!s) return;
    const n = s.text.split(/\s+/).filter(Boolean).length, w = words[key] || {};
    const put = (p: WordStyle) => update((d) => ({ ...d, words: { ...d.words, [key]: { ...d.words[key], ...p } } }));
    const moveTo = (dir: -1 | 1) => update((d) => {
      // Join with the neighbour, then cut again one word further along.
      const j = dir < 0 ? i - 1 : i; if (j < 0 || !d.segs[j + 1]) return d;
      const left = d.segs[j].text.split(/\s+/).filter(Boolean).length, merged = mergeRange(track(d), j, j + 1);
      const cut = dir < 0 ? left + wi + 1 : wi, all = merged.segs[j].text.split(/\s+/).length;
      const r = cut >= all ? merged : splitAt(merged, j, cut);
      return { ...d, segs: r.segs, words: r.styles as any };
    });
    switch (a) {
      case 'emphasize': put(w.emphasized && w.emphasisMode !== 'spotlight' ? { emphasized: false } : { emphasized: true, emphasisMode: 'emphasize' }); break;
      case 'spotlight': put(w.emphasized && w.emphasisMode === 'spotlight' ? { emphasized: false } : { emphasized: true, emphasisMode: 'spotlight' }); break;
      case 'animate': selectWord(key, false); setTrTarget('word'); setTab('transitions'); setMobile((m) => (m === 'captions' ? 'style' : m)); break;
      case 'behind': if (!mask.current && !w.behind) enableMask(); put({ behind: !w.behind }); break;
      case 'edit': setEditing(sid); break;
      case 'split': update((d) => { const r = splitAt(track(d), i, wi); return { ...d, segs: r.segs, words: r.styles as any }; }); break;
      case 'prev': if (i === 0) toast('This is the first caption.'); else moveTo(-1); break;
      case 'next': if (i === segs.length - 1) toast('This is the last caption.'); else moveTo(1); break;
      case 'delete': update((d) => {
        if (n <= 1) return { ...d, segs: d.segs.filter((x) => x.id !== sid) };
        const list = s.text.split(/\s+/).filter(Boolean), t = wordTimes(s), st: Record<string, WordStyle> = { ...d.words };
        for (let k = 0; k < n; k++) delete st[`${sid}:${k}`];
        for (let k = 0, o = 0; k < n; k++) if (k !== wi) { if (d.words[`${sid}:${k}`]) st[`${sid}:${o}`] = d.words[`${sid}:${k}`]; o++; }
        return { ...d, words: st, segs: d.segs.map((x) => (x.id === sid ? { ...x, text: list.filter((_, k) => k !== wi).join(' '), ...(x.wt ? { wt: t.filter((_, k) => k !== wi) } : {}) } : x)) };
      }); break;
    }
  };

  const onText = useCallback((i: number, text: string) => update((d) => (text ? { ...d, segs: d.segs.map((s, k) => (k === i ? editText(s, text) : s)) } : { ...d, segs: d.segs.filter((_, k) => k !== i) })), [update]);
  const onSeg = useCallback((i: number, seg: Seg, merge: string) => update((d) => ({ ...d, segs: d.segs.map((s, k) => (k === i ? seg : s)) }), merge), [update]);
  const removeSelected = useCallback(() => {
    const { lines: a } = selRef.current; if (!a.size) return;
    update((d) => ({ ...d, segs: d.segs.filter((s) => !a.has(s.id)) }));
    toast.success(`${a.size} caption${a.size === 1 ? '' : 's'} deleted. Ctrl+Z to undo.`); clear();
  }, [update, clear]);
  const addLine = () => {
    const t = time.current; const cur = activeIndex(segs, t);
    const start = cur >= 0 ? segs[cur].end : t, next = segs.find((s) => s.start >= start)?.start ?? total;
    if (next - start < 0.25) { toast('No room here. Move the playhead to a gap, or shorten a caption.'); return; }
    const s: Seg = { id: nextId(segs), start, end: Math.min(next, start + 1.8), text: 'New caption' };
    update((d) => ({ ...d, segs: [...d.segs, s].sort((a, b) => a.start - b.start) }));
    setSelLines(new Set([s.id])); setSelWords(new Set()); setEditing(s.id); goto(start + 0.02);
  };
  const mergeSelected = () => { const idx = segs.map((s, i) => (selLines.has(s.id) ? i : -1)).filter((i) => i >= 0); if (idx.length < 2) return; update((d) => { const r = mergeRange(track(d), idx[0], idx[idx.length - 1]); return { ...d, segs: r.segs, words: r.styles as any }; }); clear(); };

  /* ── Keyboard ──────────────────────────────────────────────────────────── */
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (dialog !== 'none' || menu || working || typing(document.activeElement)) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) ed.redo(); else ed.undo(); }
    else if (mod && k === 'y') { e.preventDefault(); ed.redo(); }
    else if (mod && k === 's') { e.preventDefault(); save(); }
    else if (mod && k === 'a') { e.preventDefault(); setSelWords(new Set()); setSelLines(new Set(segs.map((s) => s.id))); }
    else if (e.key === ' ') {
      // Space plays, unless someone is moving through buttons with the keyboard.
      const el = document.activeElement as HTMLElement | null;
      if (el instanceof HTMLButtonElement && el.matches(':focus-visible')) return;
      e.preventDefault(); el?.blur?.(); toggle();
    }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (selLines.size) { e.preventDefault(); removeSelected(); } }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { if (document.activeElement instanceof HTMLInputElement) return; e.preventDefault(); goto(time.current + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / 30)); }
    else if (e.key === 'Escape') clear();
  };
  useEffect(() => { const h = (e: KeyboardEvent) => keys.current(e); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);

  /* ── Working on the picture ────────────────────────────────────────────── */

  const stageDown = (e: React.PointerEvent) => {
    if (e.button) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    const hit = layoutRef.current, r = stage.current!.getBoundingClientRect(), k = (overlay.current!.width || 1) / r.width;
    const x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k, x0 = e.clientX, y0 = e.clientY;
    const inside = (b: { x: number; y: number; w: number; h: number }, m = 6) => x >= b.x - m && x <= b.x + b.w + m && y >= b.y - m && y <= b.y + b.h + m;
    const word = hit?.layout.boxes.find((b) => inside(b, 2)), on = !!hit && (!!word || inside(hit.layout.box));
    if (!on || !hit) { const up = (ev: PointerEvent) => { window.removeEventListener('pointerup', up); if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) { if (selLines.size || selWords.size) clear(); else toggle(); } }; window.addEventListener('pointerup', up); return; }
    e.preventDefault();
    const seg = hit.seg, i = segs.findIndex((s) => s.id === seg.id), st0 = styleFor(seg, style);
    const one = word && selWords.has(word.key) ? word.key : null, w0 = one ? { dx: words[one]?.dx || 0, dy: words[one]?.dy || 0 } : null;
    // A line that has its own position (or is being styled on its own) moves alone.
    const alone = seg.style?.posX !== undefined || seg.style?.posY !== undefined || (scope === 'line' && selLines.has(seg.id));
    let moved = false;
    const mv = (ev: PointerEvent) => {
      const dx = ((ev.clientX - x0) / r.width) * 100, dy = ((ev.clientY - y0) / r.height) * 100;
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      moved = true;
      if (one && w0) { update((d) => ({ ...d, words: { ...d.words, [one]: { ...d.words[one], dx: w0.dx + dx, dy: w0.dy + dy } } }), `drag${one}`); return; }
      let nx = Math.max(0, Math.min(100, st0.posX + dx)), ny = Math.max(0, Math.min(100, st0.posY + dy));
      const sx = Math.abs(nx - 50) < 1.2, sy = Math.abs(ny - 50) < 1.2; if (sx) nx = 50; if (sy) ny = 50;
      if (guideX.current) guideX.current.style.display = sx ? 'block' : 'none'; if (guideY.current) guideY.current.style.display = sy ? 'block' : 'none';
      const p = { posX: Math.round(nx * 10) / 10, posY: Math.round(ny * 10) / 10 };
      update((d) => (alone ? { ...d, segs: d.segs.map((s) => (s.id === seg.id ? { ...s, style: { ...s.style, ...p } } : s)) } : { ...d, style: { ...d.style, ...p } }), 'drag');
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (guideX.current) guideX.current.style.display = 'none'; if (guideY.current) guideY.current.style.display = 'none';
      if (moved) return;
      video.current?.pause();
      if (word && (selLines.has(seg.id) || selWords.size)) selectWord(word.key, ev.ctrlKey || ev.metaKey || ev.shiftKey); else selectLine(i, ev);
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  const resize = (e: React.PointerEvent, kind: 'size' | 'width', dir: number) => {
    e.stopPropagation(); e.preventDefault();
    const hit = layoutRef.current; if (!hit) return;
    const r = stage.current!.getBoundingClientRect(), seg = hit.seg, st0 = styleFor(seg, style), wk = Array.from(selWords).find((k) => k.startsWith(`${seg.id}:`));
    const cx = r.left + (hit.layout.cx / overlay.current!.width) * r.width, d0 = Math.max(12, Math.abs(e.clientX - cx)), s0 = wk ? words[wk]?.scale || 1 : 1;
    const alone = scope === 'line' && selLines.has(seg.id), x0 = e.clientX;
    const mv = (ev: PointerEvent) => {
      const k = Math.max(0.2, Math.abs(ev.clientX - cx) / d0);
      if (kind === 'size' && wk) { update((d) => ({ ...d, words: { ...d.words, [wk]: { ...d.words[wk], scale: Math.max(0.4, Math.min(3, s0 * (1 + ((ev.clientX - x0) * dir) / 120))) } } }), 'resize'); return; }
      const p: Partial<CapStyle> = kind === 'size' ? { fontSize: Math.round(Math.max(10, Math.min(120, st0.fontSize * k))) } : { boxWidth: Math.round(Math.max(20, Math.min(100, st0.boxWidth + (((ev.clientX - x0) * dir) / r.width) * 200))) };
      update((d) => (alone ? { ...d, segs: d.segs.map((s) => (s.id === seg.id ? { ...s, style: { ...s.style, ...p } } : s)) } : { ...d, style: { ...d.style, ...p } }), 'resize');
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };

  /* ── Bigger jobs ───────────────────────────────────────────────────────── */

  const recaption = async (lang: string, wordsText: string) => {
    setDialog('none'); rememberLanguage(lang); rememberWords(wordsText); video.current?.pause();
    setWorking('Preparing…');
    try {
      const r = await transcribeVideo(await getFile(), lang, { keyterms: toKeyterms(wordsText), split: ruleOf(rule, maxChars), onProgress: setWorking });
      update((d) => ({ ...d, segs: r.segments, words: Object.fromEntries(pickKeywords(r.segments).map((k) => [k, { emphasized: true }])) }));
      clear(); setProject((p) => (p ? { ...p, language: r.language } : p));
      await authFetch(`/api/projects/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: r.language }) }).catch(() => {});
      refresh?.(); toast.success(`${r.segments.length} captions ready`); if (r.notRoman) toast('Some captions stayed in the native script. Use Caption tools, Convert to Roman script.', { duration: 7000 });
    } catch (e: any) { toast.error(e?.message || 'Transcription failed', { duration: 7000 }); }
    finally { setWorking(''); }
  };
  const translate = async (to: string) => {
    setTranslating(true);
    try {
      const sn = toSentences(segs);
      const r = await authFetch('/api/translate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sentences: sn.map((s) => s.text), target: to }) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Translation failed');
      const next = fromSentences(sn, d.sentences, ruleOf(rule, maxChars), lines);
      update((x) => ({ ...x, segs: next, words: Object.fromEntries(pickKeywords(next).map((k) => [k, { emphasized: true }])) }));
      clear(); setDialog('none'); toast.success(`Translated into ${to}`);
    } catch (e: any) { toast.error(e?.message || 'Translation failed'); }
    finally { setTranslating(false); }
  };
  const romanize = async () => {
    setWorking('Converting to Roman script…');
    try {
      const r = await authFetch('/api/romanize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lines: segs.map((s) => s.text) }) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Failed');
      update((x) => ({ ...x, segs: x.segs.map((s, i) => editText(s, d.roman[i] || s.text)) })); toast.success('Captions are in Roman script. Ctrl+Z to go back.');
      if (d.via === 'rules') toast(`Basic spelling was used, so check a few words. ${d.why || ''}`, { duration: 9000 });
    } catch (e: any) { toast.error(e?.message || 'Could not convert'); } finally { setWorking(''); }
  };
  const replaceMedia = async (f?: File) => {
    if (replaceInput.current) replaceInput.current.value = ''; if (!f) return;
    const kind = mediaKind(f); if (!kind) { toast.error('Use an MP4, MOV, WebM, MP3, WAV or M4A file'); return; }
    if (f.size > 1e9) { toast.error('The file is over 1 GB'); return; }
    const secs = await mediaDuration(f);
    if (secs > plan.uploadDurationMinutes * 60 + 1) { toast.error(`Your plan allows up to ${plan.uploadDurationMinutes} min per video.`); return; }
    setWorking('Uploading the new video…');
    try {
      const uid = fbAuth.currentUser?.uid; if (!uid) throw new Error('Please sign in again.');
      const r = storageRef(storage, `captionist/${uid}/${Date.now()}-${f.name.replace(/[^\w.\- ]+/g, '_')}`), task = uploadBytesResumable(r, f, { contentType: contentTypeOf(f) });
      await new Promise<void>((ok, bad) => task.on('state_changed', (s) => setWorking(`Uploading the new video… ${Math.round((s.bytesTransferred / s.totalBytes) * 100)}%`), bad, () => ok()));
      const videoUrl = await getDownloadURL(r);
      const res = await authFetch(`/api/projects/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ videoUrl, sizeBytes: f.size, durationSeconds: secs, media: kind }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not replace the video');
      mediaBlob.current = null; mediaWait.current = null; maskFrame.current = null; setPeaks(null); setCleaned(null); setCleanUrl(''); setCleanOn(false);
      setProject((p) => (p ? { ...p, videoUrl, media: kind, durationSeconds: secs, audioCleaned: false } : p)); setDuration(secs); setSrc(videoUrl);
      toast.success('Video replaced. Your captions and style are kept.');
    } catch (e: any) { toast.error(e?.message || 'Could not replace the video'); } finally { setWorking(''); }
  };
  const importSubs = async (f?: File) => {
    if (subsInput.current) subsInput.current.value = ''; if (!f) return;
    const list = parseSubtitles(await f.text());
    if (!list.length) { toast.error('No subtitles were found in that file.'); return; }
    update((d) => ({ ...d, segs: list, words: {} })); clear(); toast.success(`${list.length} captions imported`);
  };
  const clean = async () => {
    setCleanPct(0);
    try {
      const r = await authFetch('/api/audio-clean', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: id }) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Failed');
      const m = await import('@/lib/audioClean'); const b = await m.cleanAudio(await getFile(), (p) => setCleanPct(Math.round(p * 100)));
      setCleaned(b); setCleanUrl(URL.createObjectURL(m.audioBufferToWav(b))); setCleanOn(true); refresh?.();
      setProject((p) => (p ? { ...p, audioCleaned: true } : p));
    } catch (e: any) { toast.error(e?.message || 'Cleaning failed'); } finally { setCleanPct(-1); }
  };
  const enableMask = async () => {
    if (!L.masking) { toast('Captions behind the person are included from the Creator plan.', { icon: '👑' }); setTab('masking'); return; }
    if (mask.current || maskState === 'loading') return;
    setMaskState('loading');
    try { mask.current = await (await import('@/lib/subjectMask')).SubjectMask.load(); setMaskState('on'); }
    catch (e: any) { setMaskState('off'); toast.error(e?.message || 'Masking could not start on this device.'); }
  };
  const enableMaskRef = useRef(enableMask); enableMaskRef.current = enableMask;
  useEffect(() => () => mask.current?.close(), []);
  const usesMask = style.behind || segs.some((s) => s.style?.behind) || Object.values(words).some((w) => w.behind);
  useEffect(() => { if (project && usesMask && L.masking && !mask.current) enableMaskRef.current(); }, [project]); // eslint-disable-line react-hooks/exhaustive-deps
  const getMask = async () => { if (!mask.current) mask.current = await (await import('@/lib/subjectMask')).SubjectMask.load(); return mask.current; };

  const addFont = async (f: File) => {
    if (plan.id === 'free') { toast('Custom fonts are included in paid plans.', { icon: '👑' }); return; }
    if (!/\.(ttf|otf|woff2?)$/i.test(f.name) || f.size > 8 * 1024 * 1024) { toast.error('Use a .ttf, .otf or .woff2 font under 8 MB'); return; }
    setFontBusy(true);
    try {
      const uid = fbAuth.currentUser?.uid; if (!uid) throw new Error('Please sign in again.');
      const name = f.name.replace(/\.[^.]+$/, '').replace(/['"<>\\]/g, '').slice(0, 50), r = storageRef(storage, `captionist/${uid}/fonts/${Date.now()}-${f.name.replace(/[^\w.\-]+/g, '_')}`);
      await uploadBytes(r, f); const url = await getDownloadURL(r);
      const res = await authFetch('/api/fonts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, url }) }), d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed');
      setUserFonts((p) => [d.font, ...p]); patch({ fontFamily: `'${d.font.name}', sans-serif` }); toast.success(`${name} added`);
    } catch (e: any) { toast.error(e?.message || 'The font could not be added'); } finally { setFontBusy(false); }
  };
  const savePreset = async (name: string) => {
    const { posX: _x, posY: _y, ...look } = style;
    const r = await authFetch('/api/presets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, patch: look }) }).catch(() => null), d = await r?.json().catch(() => ({}));
    if (!r?.ok) { toast.error(d?.error || 'The preset could not be saved'); return; }
    setPresets((p) => [d.preset, ...p]); toast.success('Preset saved');
  };
  const deletePreset = async (p: Preset) => { if (!p.id || !window.confirm(`Delete the preset “${p.name}”?`)) return; const r = await authFetch(`/api/presets?id=${encodeURIComponent(p.id)}`, { method: 'DELETE' }).catch(() => null); if (r?.ok) setPresets((x) => x.filter((y) => y.id !== p.id)); else toast.error('Could not delete it'); };
  const deleteCustom = async (a: CustomAnimation) => {
    if (!window.confirm(`Delete “${a.name}”?`)) return;
    const r = await authFetch(`/api/animations?id=${encodeURIComponent(a.id)}`, { method: 'DELETE' }).catch(() => null);
    if (!r?.ok) { toast.error('Could not delete it'); return; }
    setCustoms((p) => p.filter((x) => x.id !== a.id));
    const gone = customAnimId(a.id), wipe = (o: any) => { if (!o) return o; const n = { ...o }; for (const k in n) if (isCustomAnim(n[k]) && n[k] === gone) n[k] = 'none'; return n; };
    update((d) => ({ segs: d.segs.map((s) => (s.style ? { ...s, style: wipe(s.style) } : s)), style: wipe(d.style), words: Object.fromEntries(Object.entries(d.words).map(([k, w]) => [k, wipe(w)])) }));
  };

  /* ── Screen ────────────────────────────────────────────────────────────── */

  if (!project) return <div className="fixed inset-0 z-50 grid place-items-center" style={{ background: 'var(--editor-bg)' }}><Loader2 className="animate-spin" style={{ color: 'var(--accent)' }} size={30} /></div>;

  const menuSeg = menu ? segs.find((s) => menu.key.startsWith(`${s.id}:`)) : null, menuWi = menu ? Number(menu.key.split(':')[1]) : 0, menuWords = menuSeg?.text.split(/\s+/).filter(Boolean) || [];
  const isNative = segs.some((s) => /[^\u0000-\u024F\u2000-\u2BFF\p{Emoji}\uFE0F]/u.test(s.text));
  const tool = 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition hover:bg-[var(--editor-panel)]';

  const captionPanel = (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-3 pt-3">
        <h2 className="flex-1 text-base font-bold">Captions <span className="text-xs font-medium" style={muted}>{segs.length}</span></h2>
        <button aria-expanded={tools} onClick={() => setTools((v) => !v)} className="ed-tool-btn !px-2.5 !py-1.5 !text-xs" data-on={tools || undefined}><Settings2 size={13} /> Caption tools <ChevronDown size={12} style={{ transform: tools ? 'rotate(180deg)' : 'none' }} /></button>
      </div>
      <div className="space-y-2 px-3 py-2">
        <div className="ed-search"><Search size={14} style={muted} /><input aria-label="Find in captions" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a word" />{query && <button aria-label="Clear search" onClick={() => setQuery('')}><X size={13} style={muted} /></button>}<button aria-pressed={showReplace} title="Find and replace" aria-label="Find and replace" onClick={() => setShowReplace((v) => !v)}><Replace size={14} style={{ color: showReplace ? 'var(--accent)' : 'var(--text-muted)' }} /></button></div>
        {showReplace && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const r = findReplace(segs, query.trim(), replaceWith.trim(), { wholeWord: false }); if (!r.count) { toast('No match found.'); return; } update((d) => ({ ...d, segs: r.segs })); toast.success(`${r.count} replaced`); }}>
            <input aria-label="Replace with" className="input !rounded-xl !px-3 !py-2 text-xs" value={replaceWith} onChange={(e) => setReplaceWith(e.target.value)} placeholder="Replace with" /><button disabled={!query.trim()} className="btn-ghost !px-3 !py-2 text-xs disabled:opacity-40">Replace all</button>
          </form>
        )}
      </div>
      {tools && (
        <div className="editor-scroll mx-3 mb-2 max-h-[46vh] shrink-0 space-y-3 overflow-y-auto rounded-xl border p-3" style={{ borderColor: 'var(--editor-border)' }}>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold" style={muted}>Words per caption<select className="select mt-1 w-full !py-1.5 text-xs" value={rule} onChange={(e) => setRule(e.target.value as any)}>{['1', '2', '3', '4', '6'].map((n) => <option key={n} value={n}>{n}</option>)}<option value="chars">By characters</option></select></label>
            {rule === 'chars' && <label className="text-xs font-semibold" style={muted}>Characters<input type="number" min={6} max={80} className="input mt-1 !px-3 !py-1.5 text-xs" value={maxChars} onChange={(e) => setMaxChars(Math.max(1, Number(e.target.value) || 1))} /></label>}
            <label className="text-xs font-semibold" style={muted}>Lines<select className="select mt-1 w-full !py-1.5 text-xs" value={lines} onChange={(e) => setLines(Number(e.target.value))}>{[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          </div>
          <button className="btn-primary w-full !py-2 text-xs" disabled={!segs.length} onClick={() => { update((d) => { const r = resplit(track(d), ruleOf(rule, maxChars), lines); return { ...d, segs: r.segs, words: r.styles as any }; }); clear(); }}>Apply to all captions</button>
          <div className="-mx-1">
            <button className={tool} onClick={() => highlight()}><Sparkles size={14} style={muted} /> Highlight key words</button>
            <button className={tool} onClick={() => update((d) => ({ ...d, words: Object.fromEntries(Object.entries(d.words).map(([k, w]) => { const { emphasized: _e, emphasisMode: _m, ...r } = w; return [k, r]; }).filter(([, w]) => Object.keys(w as any).length)) as any }))}><X size={14} style={muted} /> Remove highlights</button>
            <button className={tool} onClick={() => update((d) => { const r = stripChars(track(d), PUNCT); return { ...d, segs: r.segs, words: r.styles as any }; })}><X size={14} style={muted} /> Remove punctuation</button>
            <button className={tool} onClick={() => update((d) => { const r = stripChars(track(d), EMOJI); return { ...d, segs: r.segs, words: r.styles as any }; })}><X size={14} style={muted} /> Remove emoji</button>
            <button className={tool} onClick={() => update((d) => ({ ...d, segs: closeGaps(d.segs) }))}><Combine size={14} style={muted} /> Remove gaps between captions</button>
            {isNative && <button className={tool} onClick={romanize}><Languages size={14} style={muted} /> Convert to Roman script</button>}
            <button className={tool} onClick={() => setDialog('translate')}><Languages size={14} style={muted} /> Translate captions</button>
            <button className={tool} onClick={() => subsInput.current?.click()}><Upload size={14} style={muted} /> Import SRT or VTT</button>
          </div>
          <SliderRow label="Caption delay" min={-5} max={5} step={0.05} unit="s" value={delay} onReset={() => { if (delayBase.current) update((d) => ({ ...d, segs: delayBase.current! }), 'delay'); setDelay(0); delayBase.current = null; }}
            onChange={(v) => { if (!delayBase.current) delayBase.current = segs; const b = delayBase.current; setDelay(v); update((d) => ({ ...d, segs: delayAll(b, v) }), 'delay'); }} />
        </div>
      )}
      {selLines.size > 0 && (
        // Floats over the list. Sitting above it, it pushed the rows down between
        // the two clicks of a double-click and the wrong caption was edited.
        <div className="absolute inset-x-3 bottom-3 z-10 flex items-center gap-3 rounded-xl border px-3 py-2.5 text-xs font-semibold shadow-xl" style={{ background: 'var(--editor-surface)', borderColor: 'var(--accent)' }}>
          <span className="flex-1">{selLines.size} selected</span>
          {selLines.size > 1 && <button onClick={mergeSelected} style={{ color: 'var(--accent)' }}>Merge</button>}
          <button onClick={() => { setScope('line'); setTab('text'); setMobile((m) => (m === 'captions' ? 'style' : m)); }} style={{ color: 'var(--accent)' }}>Style</button>
          <button onClick={removeSelected} style={{ color: '#ef4444' }}>Delete</button><button onClick={clear} style={muted}>Clear</button>
        </div>
      )}
      <div className="editor-scroll relative min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-16">
        <CaptionList segs={segs} words={words} selLines={selLines} selWords={selWords} editing={editing} query={query} onSelect={onRow} onWord={onWord} onLine={lineAction} onEdit={setEditing} onText={onText} />
      </div>
    </div>
  );

  const stylePanel = (
    <div className="flex h-full min-h-0 flex-col">
      <div role="tablist" className="flex shrink-0 border-b px-1.5 pt-1.5" style={{ borderColor: 'var(--editor-border)' }}>
        {TABS.map(([t, name]) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className="ed-tab !px-2.5 !py-2.5" data-on={tab === t || undefined}>{name}{tab === t && <span className="ed-tab-underline" />}</button>)}
      </div>
      <div className="editor-scroll min-h-0 flex-1 overflow-y-auto p-4">
        {tab === 'text' && <TextPanel st={target} patch={patch} scope={realScope} setScope={setScope} hasLine={selLines.size} hasWord={selWords.size} wordText={selWords.size > 1 ? `${selWords.size} words` : wordText}
          wordXY={{ dx: words[firstWord]?.dx || 0, dy: words[firstWord]?.dy || 0, scale: words[firstWord]?.scale || 1 }}
          setWordXY={(p) => update((d) => { const w = { ...d.words }; selWords.forEach((k) => { w[k] = { ...w[k], ...p }; }); return { ...d, words: w }; }, `wxy${Object.keys(p)[0]}`)}
          resetScope={() => update((d) => (realScope === 'word' ? { ...d, words: Object.fromEntries(Object.entries(d.words).filter(([k]) => !selWords.has(k))) } : { ...d, segs: d.segs.map((s) => (selLines.has(s.id) ? { ...s, style: undefined } : s)) }))}
          fonts={fonts} onAddFont={addFont} fontBusy={fontBusy} canFont={plan.id !== 'free'} />}
        {tab === 'templates' && <TemplatesPanel applied={appliedTpl} onApply={applyTemplate} presets={presets} onSavePreset={savePreset} onDeletePreset={deletePreset} customs={customs} fontsReady={fontsReady} paid={plan.id !== 'free'} lineOnly={realScope === 'line'} />}
        {tab === 'transitions' && <TransitionsPanel st={target} patch={patch} customs={customs} onDeleteCustom={deleteCustom} onImport={() => setDialog('import')} onPreview={playPreview} target={trTarget} setTarget={setTrTarget} note={realScope === 'word' ? `Only “${selWords.size > 1 ? `${selWords.size} words` : wordText}” changes` : realScope === 'line' ? 'Only the selected captions change' : ''} />}
        {tab === 'audio' && (
          <div className="space-y-4">
            <h3 className="text-base font-bold">Clean the audio</h3>
            <p className="text-sm" style={muted}>Reduces traffic, fan noise, hiss and crowd sound, and evens out the voice. Background music gets quieter too.</p>
            {cleaned ? (
              <div className="space-y-3">
                <Tabs label="Compare" value={cleanOn ? 'after' : 'before'} onChange={(v) => setCleanOn(v === 'after')} items={[{ id: 'before', label: 'Before' }, { id: 'after', label: 'After' }]} />
                <p className="text-xs" style={muted}>Press play and switch to compare. Exports use {cleanOn ? 'the cleaned audio' : 'the original audio'}.</p>
              </div>
            ) : (
              <button onClick={clean} disabled={cleanPct >= 0} className="btn-primary w-full !py-3 disabled:opacity-70">{cleanPct >= 0 ? <><Loader2 size={16} className="animate-spin" /> Cleaning {cleanPct}%</> : <><AudioLines size={16} /> Clean audio</>}</button>
            )}
            <p className="text-xs" style={muted}>{project.audioCleaned ? 'This project is already counted, so cleaning it again is free.' : `${Math.max(0, L.audioCleans - (user?.usage?.audioCleansUsed || 0))} of ${L.audioCleans} cleans left in your plan`}</p>
          </div>
        )}
        {tab === 'masking' && (
          <div className="space-y-4">
            <h3 className="text-base font-bold">Captions behind the person</h3>
            <p className="text-sm" style={muted}>Finds the person in your video so captions can pass behind them. Works best with one person clearly in front of the background, and big captions placed at head height.</p>
            {!L.masking ? <button onClick={() => router.push('/dashboard/subscription')} className="btn-primary w-full !py-3">Included from the Creator plan. See plans</button>
              : isAudio ? <p className="text-sm">This project has no picture.</p>
              : (
                <div className="flex items-center justify-between rounded-xl border p-3.5" style={{ borderColor: 'var(--editor-border)', background: 'var(--editor-panel)' }}>
                  <span className="flex items-center gap-2.5 text-sm font-semibold">{maskState === 'loading' ? <Loader2 size={17} className="animate-spin" /> : <PersonStanding size={17} style={{ color: 'var(--accent)' }} />} All captions behind</span>
                  <Switch label="All captions behind the person" on={style.behind} disabled={maskState === 'loading'} onClick={() => { if (!style.behind) enableMask(); update((d) => ({ ...d, style: { ...d.style, behind: !d.style.behind } })); }} />
                </div>
              )}
            {L.masking && !isAudio && <p className="text-xs" style={muted}>For a single line or word, use the person icon in the caption list, or click a word and choose Send behind the person.</p>}
          </div>
        )}
        {tab === 'export' && <ExportPanel doc={doc} title={title} plan={plan} isAudio={isAudio} getFile={getFile} customs={customs} cleaned={cleanOn ? cleaned : null} getMask={getMask} usesMask={usesMask} appliedTpl={appliedTpl} onBusy={setExporting} onUpgrade={() => router.push('/dashboard/subscription')} />}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col" style={{ background: 'var(--editor-bg)', color: 'var(--text)' }}>
      <input ref={replaceInput} type="file" accept={MEDIA_ACCEPT} className="hidden" onChange={(e) => replaceMedia(e.target.files?.[0])} />
      <input ref={subsInput} type="file" accept=".srt,.vtt" className="hidden" onChange={(e) => importSubs(e.target.files?.[0])} />
      <header className="flex shrink-0 items-center gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--editor-border)', background: 'var(--editor-surface)' }}>
        <IconBtn label="Back to dashboard" onClick={leave}><ArrowLeft size={17} /></IconBtn>
        <input aria-label="Project name" value={title} onChange={(e) => setTitle(e.target.value)} className="min-w-0 max-w-[340px] flex-1 truncate rounded-lg bg-transparent px-2 py-1 text-[15px] font-bold outline-none focus:bg-[var(--editor-panel)]" />
        <span className="hidden text-xs md:inline" style={muted}>{languageLabel(project.language)}</span>
        <span className="ml-1 hidden text-xs sm:inline" role="status" style={{ color: saveState === 'error' ? '#ef4444' : 'var(--text-muted)' }}>{saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : saveState === 'error' ? <button onClick={() => save()} className="font-semibold underline">Not saved. Try again</button> : 'Editing…'}</span>
        <div className="hidden flex-1 sm:block" />
        <IconBtn label="Undo (Ctrl+Z)" disabled={!ed.canUndo} onClick={ed.undo}><Undo2 size={16} /></IconBtn>
        <span className="hidden sm:block"><IconBtn label="Redo (Ctrl+Shift+Z)" disabled={!ed.canRedo} onClick={ed.redo}><Redo2 size={16} /></IconBtn></span>
        <button onClick={() => setDialog('recaption')} className="btn-ghost !px-3 !py-2 text-xs" aria-label="Re-caption"><Wand2 size={14} /><span className="hidden md:inline">Re-caption</span></button>
        <button onClick={() => { setTab('export'); setPanels(true); if (window.innerWidth < 1024) setMobile('style'); }} className="btn-primary !px-4 !py-2 text-xs"><Download size={14} /> Export</button>
      </header>

      <div className="flex min-h-0 flex-1">
        {panels && <aside className="hidden w-[330px] shrink-0 border-r lg:block xl:w-[360px]" style={{ borderColor: 'var(--editor-border)', background: 'var(--editor-surface)' }}>{captionPanel}</aside>}
        <main className="flex min-w-0 flex-1 flex-col">
          <div ref={wrap} className="m-3 flex min-h-0 flex-1 items-center justify-center overflow-hidden">
            <div ref={stage} onPointerDown={stageDown} className="relative touch-none select-none overflow-hidden rounded-xl bg-black" style={{ width: stageW, height: stageH }}>
              <video ref={video} src={src} crossOrigin="anonymous" playsInline preload="auto" className="h-full w-full object-contain"
                onPlay={() => { setPlaying(true); dirty.current = true; }} onPause={() => { setPlaying(false); dirty.current = true; }} onSeeked={() => { dirty.current = true; }}
                onLoadedMetadata={(e) => { const v = e.currentTarget; if (isFinite(v.duration)) setDuration(v.duration); setRatio(v.videoWidth ? v.videoWidth / v.videoHeight : 9 / 16); v.playbackRate = rate; dirty.current = true; }}
                onError={() => { if (src.startsWith('http')) toast.error('This video could not be loaded.'); }} />
              {cleanUrl && <audio ref={cleanEl} src={cleanUrl} preload="auto" />}
              {isAudio && <div className="absolute inset-0 grid place-items-center" style={{ background: 'linear-gradient(160deg,#1f2430,#0b0b11)' }}><AudioLines size={42} style={{ color: '#4b5563' }} /></div>}
              <canvas ref={overlay} className="pointer-events-none absolute inset-0 h-full w-full" />
              <div ref={guideX} className="pointer-events-none absolute inset-y-0 left-1/2 hidden w-px" style={{ background: 'var(--accent)' }} /><div ref={guideY} className="pointer-events-none absolute inset-x-0 top-1/2 hidden h-px" style={{ background: 'var(--accent)' }} />
              <div ref={frame} className="pointer-events-none absolute hidden rounded-md" style={{ border: '1.5px dashed var(--accent)' }}>
                {([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([a, b]) => <span key={`${a}${b}`} onPointerDown={(e) => resize(e, 'size', a)} className="pointer-events-auto absolute h-3 w-3 rounded-full border-2 border-white" style={{ background: 'var(--accent)', cursor: a === b ? 'nwse-resize' : 'nesw-resize', [a < 0 ? 'left' : 'right']: -7, [b < 0 ? 'top' : 'bottom']: -7 }} />)}
                {([-1, 1] as const).map((a) => <span key={a} onPointerDown={(e) => resize(e, 'width', a)} className="pointer-events-auto absolute top-1/2 h-5 w-2 -translate-y-1/2 rounded border-2 border-white" style={{ background: 'var(--accent)', cursor: 'ew-resize', [a < 0 ? 'left' : 'right']: -6 }} />)}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 px-3 pb-3">
            <button aria-label={playing ? 'Pause' : 'Play'} title="Space" onClick={toggle} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white" style={{ background: 'var(--accent)' }}>{playing ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}</button>
            <span className="shrink-0 text-xs tabular-nums" style={muted}><span ref={clockEl} style={{ color: 'var(--text)' }}>0:00.0</span> / {clock(total)}</span>
            <input ref={seek} aria-label="Seek" type="range" min={0} max={total} step={0.01} defaultValue={0} onInput={(e) => goto(Number(e.currentTarget.value))} onPointerUp={(e) => e.currentTarget.blur()} className="seekbar min-w-0 flex-1" />
            <IconBtn small label={isMuted ? 'Unmute' : 'Mute'} onClick={() => setMuted((m) => !m)}>{isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}</IconBtn>
            <select aria-label="Playback speed" value={rate} onChange={(e) => setRate(Number(e.target.value))} className="hidden h-8 rounded-lg px-1.5 text-xs font-semibold sm:block" style={{ background: 'var(--editor-panel)', color: 'var(--text)' }}>{[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => <option key={r} value={r}>{r}x</option>)}</select>
            <IconBtn small label="Replace video" onClick={() => replaceInput.current?.click()}><RefreshCw size={14} /></IconBtn>
            <span className="hidden lg:block"><IconBtn small label={panels ? 'Hide panels' : 'Show panels'} onClick={() => setPanels((p) => !p)}>{panels ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}</IconBtn></span>
            <IconBtn small label="Full screen" onClick={() => { if (document.fullscreenElement) document.exitFullscreen(); else wrap.current?.requestFullscreen?.().catch(() => {}); }}><Maximize2 size={14} /></IconBtn>
          </div>
        </main>
        {panels && <aside className="hidden w-[350px] shrink-0 border-l lg:block xl:w-[380px]" style={{ borderColor: 'var(--editor-border)', background: 'var(--editor-surface)' }}>{stylePanel}</aside>}
      </div>

      <div className="shrink-0 border-t px-3 pb-2 pt-2" style={{ borderColor: 'var(--editor-border)', background: 'var(--editor-surface)' }}>
        <div className="flex items-center gap-1.5">
          <div className="w-32"><Tabs label="Timeline shows" value={tlMode} onChange={setTlMode} items={[{ id: 'line', label: 'Lines' }, { id: 'word', label: 'Words' }]} /></div>
          <button onClick={addLine} className="btn-ghost !px-2.5 !py-1.5 text-xs"><Plus size={13} /> Line</button>
          <IconBtn small label="Previous caption" onClick={() => { const s = [...segs].reverse().find((x) => x.start < time.current - 0.1); if (s) goto(s.start + 0.02); }}><ChevronLeft size={15} /></IconBtn>
          <IconBtn small label="Next caption" onClick={() => { const s = segs.find((x) => x.start > time.current + 0.02); if (s) goto(s.start + 0.02); }}><ChevronRight size={15} /></IconBtn>
          <IconBtn small label="Delete selected captions" disabled={!selLines.size} onClick={removeSelected}><Trash2 size={14} /></IconBtn>
          <div className="flex-1" />
          <span className="hidden sm:block"><IconBtn small label="Zoom out" onClick={() => setPx((z) => Math.max(4, z / 1.4))}><ZoomOut size={14} /></IconBtn></span>
          <input aria-label="Timeline zoom" type="range" min={Math.log(4)} max={Math.log(240)} step={0.01} value={Math.log(px)} onChange={(e) => setPx(Math.exp(Number(e.target.value)))} className="hidden w-24 sm:block" />
          <span className="hidden sm:block"><IconBtn small label="Zoom in" onClick={() => setPx((z) => Math.min(240, z * 1.4))}><ZoomIn size={14} /></IconBtn></span>
        </div>
        <Timeline ref={tl} segs={segs} words={words} duration={total} mode={tlMode} pxPerSec={px} setPxPerSec={setPx} peaks={peaks} selLines={selLines} selWords={selWords} onSeek={goto} onSelectLine={selectLine} onSelectWord={selectWord} onChange={onSeg} />
      </div>

      <nav className="grid shrink-0 grid-cols-2 border-t lg:hidden" style={{ borderColor: 'var(--editor-border)', background: 'var(--editor-surface)' }}>
        <button onClick={() => setMobile('captions')} className="py-3 text-sm font-semibold">Captions</button><button onClick={() => setMobile('style')} className="py-3 text-sm font-semibold">Style and export</button>
      </nav>
      {mobile !== 'none' && (
        <div className="fixed inset-0 z-[60] lg:hidden" style={{ background: 'rgba(0,0,0,.35)' }} onClick={(e) => { if (e.target === e.currentTarget) setMobile('none'); }}>
          <div className="absolute inset-x-0 bottom-0 flex h-[62vh] flex-col rounded-t-2xl border-t" style={{ background: 'var(--editor-surface)', borderColor: 'var(--editor-border)' }}>
            <button onClick={() => setMobile('none')} className="flex shrink-0 items-center justify-end gap-1 px-4 pt-3 text-xs font-semibold" style={muted}><X size={14} /> Close</button>
            <div className="min-h-0 flex-1">{mobile === 'captions' ? captionPanel : stylePanel}</div>
          </div>
        </div>
      )}

      {menu && menuSeg && <WordMenu at={menu} word={menuWords[menuWi] || ''} first={menuWi === 0} last={menuWi === menuWords.length - 1} state={words[menu.key] || {}} onPick={wordAction} onClose={() => setMenu(null)} />}
      {dialog === 'import' && <ImportAnimation onClose={() => setDialog('none')} onAdded={(a) => { setCustoms((p) => [...a, ...p]); setTab('transitions'); }} />}
      {dialog === 'recaption' && <RecaptionDialog language={parseLanguageTag(project.language).code === 'auto' ? 'hi-latn' : project.language} onClose={() => setDialog('none')} onRun={recaption} />}
      {dialog === 'translate' && <TranslateDialog busy={translating} allowed={L.aiTranslation} onClose={() => setDialog('none')} onRun={translate} onUpgrade={() => router.push('/dashboard/subscription')} />}
      {working && (
        <div role="status" className="fixed inset-0 z-[90] grid place-items-center" style={{ background: 'rgba(0,0,0,.6)' }}>
          <div className="flex items-center gap-3 rounded-2xl border px-6 py-5 text-sm font-semibold" style={{ background: 'var(--editor-surface)', borderColor: 'var(--editor-border)' }}><Loader2 className="animate-spin" size={20} style={{ color: 'var(--accent)' }} /> {working}</div>
        </div>
      )}
    </div>
  );
}

const ruleOf = (r: string, chars: number): SplitRule => (r === 'chars' ? { chars } : { words: Number(r) });
/** New projects open with a readable default look. */
const plainLook = (): Partial<CapStyle> => ({ fontWeight: 800, dropShadow: true });
