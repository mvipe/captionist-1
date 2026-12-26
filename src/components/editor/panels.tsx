'use client';

import { useMemo, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bookmark, Crown, Loader2, Play, Plus, RotateCcw, Search, Star, Trash2, Upload } from 'lucide-react';
import { DEFAULT_STYLE, TEMPLATES, WEIGHTS, type CapStyle, type FontDef, type Tpl } from '@/lib/captionStyle';
import { customAnimId, type CustomAnimation } from '@/lib/capAnim';
import { HOLD_LIST, IN_LIST } from '@/lib/transitions';
import { ColorRow, Group, IconBtn, Row, SliderRow, SwitchRow, Tabs, Toggle } from './ui';
import { TemplatePreview, TransitionTile } from './previews';

const D = DEFAULT_STYLE;
type Patch = (p: Partial<CapStyle>, merge?: string) => void;
export type Scope = 'all' | 'line' | 'word';

function FontSelect({ value, fonts, onChange, label }: { value: string; fonts: FontDef[]; onChange: (v: string) => void; label: string }) {
  return (
    <select aria-label={label} className="select w-full !py-2 text-sm" value={value} onChange={(e) => onChange(e.target.value)} style={{ fontFamily: value }}>
      {!fonts.some((f) => f.family === value) && <option value={value}>{value.split(',')[0].replace(/'/g, '')}</option>}
      {fonts.map((f) => <option key={f.family} value={f.family} style={{ fontFamily: f.family }}>{f.label}</option>)}
    </select>
  );
}

/* ── Text ──────────────────────────────────────────────────────────────────── */

export function TextPanel({ st, patch, scope, setScope, hasLine, hasWord, wordText, wordXY, setWordXY, fonts, onAddFont, fontBusy, canFont, resetScope }: {
  st: CapStyle; patch: Patch; scope: Scope; setScope: (s: Scope) => void; hasLine: number; hasWord: number; wordText: string;
  wordXY: { dx: number; dy: number; scale: number }; setWordXY: (p: { dx?: number; dy?: number; scale?: number }) => void;
  fonts: FontDef[]; onAddFont: (f: File) => void; fontBusy: boolean; canFont: boolean; resetScope: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const set = <K extends keyof CapStyle>(k: K, merge = true) => (v: CapStyle[K]) => patch({ [k]: v } as any, merge ? `st-${k}` : undefined);
  const reset = (...k: (keyof CapStyle)[]) => () => patch(Object.fromEntries(k.map((x) => [x, D[x]])) as any);
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Tabs label="What to style" value={scope} onChange={setScope} items={[{ id: 'all', label: 'All captions' }, { id: 'line', label: hasLine > 1 ? `${hasLine} lines` : 'This line', disabled: !hasLine, title: hasLine ? '' : 'Select a caption first' }, { id: 'word', label: hasWord > 1 ? `${hasWord} words` : 'Word', disabled: !hasWord, title: hasWord ? '' : 'Click a word first' }]} />
        {scope !== 'all' && (
          <div className="flex items-center justify-between gap-2 px-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            <span className="truncate">{scope === 'word' ? <>Styling <b style={{ color: 'var(--accent)' }}>{wordText}</b></> : 'Only the selected captions change'}</span>
            <button className="shrink-0 font-semibold" style={{ color: 'var(--accent)' }} onClick={resetScope}>Clear own style</button>
          </div>
        )}
      </div>

      <Group title="Font">
        <Row label="Family" onReset={reset('fontFamily')}><FontSelect label="Font family" value={st.fontFamily} fonts={fonts} onChange={(v) => patch({ fontFamily: v })} /></Row>
        <Row label="Weight" onReset={reset('fontWeight')}>
          <select aria-label="Font weight" className="select w-full !py-2 text-sm" value={st.fontWeight} onChange={(e) => patch({ fontWeight: Number(e.target.value) })}>{WEIGHTS.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}</select>
        </Row>
        <SliderRow label="Size" min={10} max={120} value={st.fontSize} onChange={set('fontSize')} onReset={reset('fontSize')} />
        <input ref={file} type="file" accept=".ttf,.otf,.woff,.woff2" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onAddFont(f); e.target.value = ''; }} />
        <button onClick={() => file.current?.click()} disabled={fontBusy} className="btn-ghost w-full !py-2 text-xs disabled:opacity-60">{fontBusy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Add your own font {!canFont && <Crown size={12} style={{ color: '#f5b74f' }} />}</button>
      </Group>

      <Group title="Format">
        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-1 rounded-xl p-1" style={{ background: 'var(--editor-panel)' }}>
            <Toggle label="Uppercase" on={st.uppercase} onClick={() => patch({ uppercase: !st.uppercase })}><b className="text-xs">AA</b></Toggle>
            <Toggle label="Bold" on={st.bold} onClick={() => patch({ bold: !st.bold })}><b>B</b></Toggle>
            <Toggle label="Italic" on={st.italic} onClick={() => patch({ italic: !st.italic })}><i>I</i></Toggle>
            <Toggle label="Underline" on={st.underline} onClick={() => patch({ underline: !st.underline })}><u>U</u></Toggle>
          </div>
          <div className="flex gap-1 rounded-xl p-1" style={{ background: 'var(--editor-panel)' }}>
            {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([a, I]) => <Toggle key={a} label={`Align ${a}`} on={st.align === a} onClick={() => patch({ align: a })}><I size={15} /></Toggle>)}
          </div>
        </div>
        <SliderRow label="Letter spacing" min={-3} max={16} step={0.5} value={st.letterSpacing} onChange={set('letterSpacing')} onReset={reset('letterSpacing')} />
        <SliderRow label="Line spacing" min={1} max={2.2} step={0.05} value={st.lineSpacing} onChange={set('lineSpacing')} onReset={reset('lineSpacing')} />
      </Group>

      <Group title="Color">
        <Tabs label="Fill" value={st.colorMode} onChange={(v) => patch({ colorMode: v })} items={[{ id: 'solid', label: 'Solid' }, { id: 'gradient', label: 'Gradient' }]} />
        <ColorRow label="Color" value={st.color} onChange={set('color')} onReset={reset('color')} />
        {st.colorMode === 'gradient' && <ColorRow label="Second color" value={st.color2} onChange={set('color2')} onReset={reset('color2')} />}
      </Group>

      {scope === 'word' ? (
        <Group title="Word position and size">
          <SliderRow label="Move X" min={-50} max={50} step={0.5} value={wordXY.dx} unit="%" onChange={(v) => setWordXY({ dx: v })} onReset={() => setWordXY({ dx: 0 })} />
          <SliderRow label="Move Y" min={-50} max={50} step={0.5} value={wordXY.dy} unit="%" onChange={(v) => setWordXY({ dy: v })} onReset={() => setWordXY({ dy: 0 })} />
          <SliderRow label="Scale" min={0.4} max={3} step={0.05} value={wordXY.scale} onChange={(v) => setWordXY({ scale: v })} onReset={() => setWordXY({ scale: 1 })} />
        </Group>
      ) : (
        <Group title="Position">
          <SliderRow label="X" min={0} max={100} step={0.5} value={st.posX} unit="%" onChange={set('posX')} onReset={reset('posX')} />
          <SliderRow label="Y" min={0} max={100} step={0.5} value={st.posY} unit="%" onChange={set('posY')} onReset={reset('posY')} />
          <SliderRow label="Box width" min={20} max={100} value={st.boxWidth} unit="%" onChange={set('boxWidth')} onReset={reset('boxWidth')} />
          <SliderRow label="Curve" min={-100} max={100} value={st.arc} onChange={set('arc')} onReset={reset('arc')} />
          <SliderRow label="Left / right gap" min={0} max={70} value={st.sideGap} unit="%" onChange={set('sideGap')} onReset={reset('sideGap')} />
          <SwitchRow label="Spread words across the line" on={st.spread} onClick={() => patch({ spread: !st.spread })} />
        </Group>
      )}

      <Group title="Emphasis">
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>How highlighted words look. Click any word in the caption list to highlight it.</p>
        <Tabs label="Emphasis type" value={st.emphasisMode} onChange={(v) => patch({ emphasisMode: v })} items={[{ id: 'emphasize', label: 'Emphasize' }, { id: 'spotlight', label: 'Spotlight' }]} />
        <Tabs label="Emphasis fill" value={st.emColorMode} onChange={(v) => patch({ emColorMode: v })} items={[{ id: 'solid', label: 'Solid' }, { id: 'gradient', label: 'Gradient' }]} />
        <ColorRow label="Color" value={st.emColor} onChange={set('emColor')} onReset={reset('emColor')} />
        {st.emColorMode === 'gradient' && <ColorRow label="Second color" value={st.emColor2} onChange={set('emColor2')} onReset={reset('emColor2')} />}
        <SliderRow label="Size" min={4} max={18} step={0.1} value={st.emSize} onChange={set('emSize')} onReset={reset('emSize')} />
        <Row label="Font"><FontSelect label="Emphasis font" value={st.emFont} fonts={fonts} onChange={(v) => patch({ emFont: v })} /></Row>
        <Row label="Weight"><select aria-label="Emphasis weight" className="select w-full !py-2 text-sm" value={st.emWeight} onChange={(e) => patch({ emWeight: Number(e.target.value), emBold: Number(e.target.value) >= 700 })}>{WEIGHTS.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}</select></Row>
        <div className="flex w-fit gap-1 rounded-xl p-1" style={{ background: 'var(--editor-panel)' }}>
          <Toggle label="Emphasis uppercase" on={st.emUppercase} onClick={() => patch({ emUppercase: !st.emUppercase })}><b className="text-xs">AA</b></Toggle>
          <Toggle label="Emphasis italic" on={st.emItalic} onClick={() => patch({ emItalic: !st.emItalic })}><i>I</i></Toggle>
          <Toggle label="Emphasis underline" on={st.emUnderline} onClick={() => patch({ emUnderline: !st.emUnderline })}><u>U</u></Toggle>
        </div>
        <SwitchRow label="Glow" on={st.emGlow} onClick={() => patch({ emGlow: !st.emGlow })} />
        {st.emGlow && <ColorRow label="Glow color" value={st.emGlowColor || st.emColor} onChange={set('emGlowColor')} onReset={reset('emGlowColor')} />}
        <Row label="Spoken word">
          <select aria-label="Follow the spoken word" className="select w-full !py-2 text-sm" value={st.karaoke} onChange={(e) => patch({ karaoke: e.target.value as any })}>
            <option value="off">No highlight</option><option value="color">Change color</option><option value="box">Colored box</option><option value="fade">Dim upcoming words</option>
          </select>
        </Row>
        {(st.karaoke === 'color' || st.karaoke === 'box') && <ColorRow label="Spoken color" value={st.karaokeColor} onChange={set('karaokeColor')} onReset={reset('karaokeColor')} />}
      </Group>

      <Group title="Effects">
        <SwitchRow label="Drop shadow" on={st.dropShadow} onClick={() => patch({ dropShadow: !st.dropShadow })} />
        {st.dropShadow && <>
          <ColorRow label="Color" value={st.shadowColor} onChange={set('shadowColor')} />
          <SliderRow label="Opacity" min={0} max={100} value={st.shadowOpacity} unit="%" onChange={set('shadowOpacity')} />
          <SliderRow label="Offset X" min={-30} max={30} value={st.shadowX} onChange={set('shadowX')} />
          <SliderRow label="Offset Y" min={-30} max={30} value={st.shadowY} onChange={set('shadowY')} />
          <SliderRow label="Blur" min={0} max={60} value={st.shadowBlur} onChange={set('shadowBlur')} onReset={reset('shadowColor', 'shadowOpacity', 'shadowX', 'shadowY', 'shadowBlur')} />
        </>}
        <SwitchRow label="Glow" on={st.glow} onClick={() => patch({ glow: !st.glow })} />
        {st.glow && <><ColorRow label="Color" value={st.glowColor || st.color} onChange={set('glowColor')} onReset={reset('glowColor')} /><SliderRow label="Strength" min={4} max={70} value={st.glowSize} onChange={set('glowSize')} onReset={reset('glowSize')} /></>}
        <SwitchRow label="Text stroke" on={st.textStroke} onClick={() => patch({ textStroke: !st.textStroke })} />
        {st.textStroke && <><ColorRow label="Color" value={st.strokeColor} onChange={set('strokeColor')} onReset={reset('strokeColor')} /><SliderRow label="Width" min={1} max={30} value={st.strokeWidth} onChange={set('strokeWidth')} onReset={reset('strokeWidth')} /></>}
        <SwitchRow label="3D depth" on={st.depth} onClick={() => patch({ depth: !st.depth })} />
        {st.depth && <><ColorRow label="Color" value={st.depthColor} onChange={set('depthColor')} onReset={reset('depthColor')} /><SliderRow label="Depth" min={1} max={30} value={st.depthSize} onChange={set('depthSize')} onReset={reset('depthSize')} /></>}
        <SwitchRow label="Background" on={st.background} onClick={() => patch({ background: !st.background })} />
        {st.background && <><ColorRow label="Color" value={st.bgColor} onChange={set('bgColor')} onReset={reset('bgColor')} /><SliderRow label="Roundness" min={0} max={60} value={st.bgRadius} onChange={set('bgRadius')} onReset={reset('bgRadius')} /><SliderRow label="Padding" min={0} max={100} value={st.bgPad} onChange={set('bgPad')} onReset={reset('bgPad')} /></>}
        <SwitchRow label="Letter boxes" on={st.letterBoxes} onClick={() => patch({ letterBoxes: !st.letterBoxes, ...(!st.letterBoxes && st.letterSpacing < 3 ? { letterSpacing: 4 } : {}) })} />
        {st.letterBoxes && <ColorRow label="Box color" value={st.letterBoxColor} onChange={set('letterBoxColor')} onReset={reset('letterBoxColor')} />}
      </Group>
    </div>
  );
}

/* ── Templates ─────────────────────────────────────────────────────────────── */

const FAV = 'yeseditor-fav-templates';
const readFav = (): string[] => { try { return JSON.parse(localStorage.getItem(FAV) || '[]'); } catch { return []; } };

export interface Preset { id?: string; name: string; patch: Partial<CapStyle> }
export function TemplatesPanel({ applied, onApply, presets, onSavePreset, onDeletePreset, customs, fontsReady, paid, lineOnly }: {
  applied: string | null; onApply: (t: Tpl) => void; presets: Preset[]; onSavePreset: (name: string) => void; onDeletePreset: (p: Preset) => void; customs: CustomAnimation[]; fontsReady: number; paid: boolean; lineOnly: boolean;
}) {
  const [tab, setTab] = useState<'built' | 'mine'>('built'), [q, setQ] = useState(''), [tag, setTag] = useState('All'), [fav, setFav] = useState<string[]>(readFav), [name, setName] = useState<string | null>(null);
  const star = (n: string) => { const f = fav.includes(n) ? fav.filter((x) => x !== n) : [...fav, n]; setFav(f); try { localStorage.setItem(FAV, JSON.stringify(f)); } catch { /* private mode */ } };
  const list = useMemo(() => {
    const src: Array<Tpl & { preset?: Preset }> = tab === 'built' ? TEMPLATES : presets.map((p) => ({ name: p.name, patch: p.patch, tag: 'Clean' as const, preset: p }));
    return src.filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase()) && (tab === 'mine' || tag === 'All' || (tag === '★' ? fav.includes(t.name) : t.tag === tag)));
  }, [tab, presets, q, tag, fav]);
  const save = () => { const n = (name || '').trim(); if (n) onSavePreset(n); setName(null); };
  return (
    <div className="space-y-3">
      <Tabs label="Template source" value={tab} onChange={setTab} items={[{ id: 'built', label: 'Built-in' }, { id: 'mine', label: `My presets${presets.length ? ` (${presets.length})` : ''}` }]} />
      {lineOnly && <p className="text-xs" style={{ color: 'var(--accent)' }}>Applies to the selected captions only.</p>}
      <div className="flex gap-2">
        <div className="ed-search min-w-0 flex-1"><Search size={14} style={{ color: 'var(--text-muted)' }} /><input aria-label="Find a template" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a template" /></div>
        <button onClick={() => setName('')} className="btn-ghost !px-3 !py-2 text-xs"><Bookmark size={14} /> Save preset</button>
      </div>
      {name !== null && (
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="flex gap-2">
          <input autoFocus aria-label="Preset name" className="input !py-2 text-sm" placeholder="Preset name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn-primary !px-4 !py-2 text-xs" disabled={!name.trim()}>Save</button>
        </form>
      )}
      {tab === 'built' && (
        <div className="flex flex-wrap gap-1.5">
          {['All', '★', 'Bold', 'Clean', 'Highlight', 'Glow', 'Creative'].map((t) => <button key={t} aria-pressed={tag === t} aria-label={t === '★' ? 'Favourites' : t} onClick={() => setTag(t)} className="rounded-full border px-2.5 py-1 text-xs font-semibold" style={tag === t ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : { borderColor: 'var(--editor-border)', color: 'var(--text-muted)' }}>{t}</button>)}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        {list.map((t) => {
          const on = applied === t.name;
          return (
            <div key={(t.preset?.id || '') + t.name} className="overflow-hidden rounded-xl border" style={{ borderColor: on ? 'var(--accent)' : 'var(--editor-border)', background: 'var(--editor-panel)', boxShadow: on ? '0 0 0 1px var(--accent)' : 'none' }}>
              <button onClick={() => onApply(t)} aria-pressed={on} aria-label={`Apply ${t.name}`} className="block w-full" style={{ background: 'linear-gradient(135deg,#3b4252,#1f2430)' }}><TemplatePreview patch={t.patch} customs={customs} fontsReady={fontsReady} /></button>
              <div className="flex items-center gap-1 px-2.5 py-1.5">
                <span className="min-w-0 flex-1 truncate text-xs font-semibold">{t.name}</span>
                {t.premium && !paid && <Crown size={13} aria-label="Paid plan" style={{ color: '#f5b74f' }} />}
                {t.preset ? <button aria-label={`Delete ${t.name}`} onClick={() => onDeletePreset(t.preset!)}><Trash2 size={13} style={{ color: '#ef4444' }} /></button>
                  : <button aria-label={`Favourite ${t.name}`} aria-pressed={fav.includes(t.name)} onClick={() => star(t.name)}><Star size={13} fill={fav.includes(t.name) ? '#f5b74f' : 'none'} style={{ color: fav.includes(t.name) ? '#f5b74f' : 'var(--text-muted)' }} /></button>}
              </div>
            </div>
          );
        })}
      </div>
      {!list.length && <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>{tab === 'mine' ? 'Style your captions, then press Save preset to reuse the look.' : tag === '★' ? 'Tap the star on a template to keep it here.' : 'No template matches.'}</p>}
    </div>
  );
}

/* ── Transitions ───────────────────────────────────────────────────────────── */

type Target = 'line' | 'word' | 'em';
const KEYS: Record<Target, Record<'in' | 'hold' | 'out', keyof CapStyle>> = {
  line: { in: 'transition', hold: 'holdTransition', out: 'outTransition' },
  word: { in: 'wordTransition', hold: 'wordHold', out: 'wordOut' },
  em: { in: 'emTransition', hold: 'emHold', out: 'emOut' },
};
export function TransitionsPanel({ st, patch, customs, onDeleteCustom, onImport, onPreview, target, setTarget, note }: {
  st: CapStyle; patch: Patch; customs: CustomAnimation[]; onDeleteCustom: (a: CustomAnimation) => void; onImport: () => void; onPreview: () => void; target: Target; setTarget: (t: Target) => void; note: string;
}) {
  const [stage, setStage] = useState<'in' | 'hold' | 'out'>('in');
  const key = KEYS[target][stage], value = (st[key] as string) || 'none';
  const nameOf = (id: string) => id.startsWith('custom:') ? customs.find((c) => customAnimId(c.id) === id)?.name || 'Imported' : [...IN_LIST, ...HOLD_LIST].find((x) => x.id === id)?.name || 'None';
  const pick = (id: string) => { patch({ [key]: id } as any); onPreview(); };
  const list = stage === 'hold' ? HOLD_LIST : IN_LIST;
  const groups = Array.from(new Set(list.map((l) => l.group)));
  return (
    <div className="space-y-4">
      <Tabs label="What to animate" value={target} onChange={setTarget} items={[{ id: 'line', label: 'Whole caption' }, { id: 'word', label: 'Every word' }, { id: 'em', label: 'Highlighted' }]} />
      {note && <p className="text-xs" style={{ color: 'var(--accent)' }}>{note}</p>}
      <div className="grid grid-cols-3 gap-1 rounded-xl p-1" style={{ background: 'var(--editor-panel)', border: '1px solid var(--editor-border)' }}>
        {(['in', 'hold', 'out'] as const).map((s) => (
          <button key={s} aria-pressed={stage === s} onClick={() => setStage(s)} className="min-w-0 rounded-lg px-2 py-1.5 text-center" style={stage === s ? { background: 'color-mix(in srgb, var(--accent) 18%, transparent)' } : undefined}>
            <span className="block text-[11px] font-bold" style={{ color: stage === s ? 'var(--accent)' : 'var(--text-muted)' }}>{{ in: 'In', hold: 'Hold', out: 'Out' }[s]}</span>
            <span className="block truncate text-xs font-semibold">{nameOf((st[KEYS[target][s]] as string) || 'none')}</span>
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <button onClick={onPreview} className="btn-ghost !px-4 !py-2.5 text-xs"><Play size={13} /> Preview</button>
        <button onClick={onImport} className="btn-primary flex-1 whitespace-nowrap !px-3 !py-2.5 text-xs"><Upload size={13} /> Upload animation</button>
      </div>

      {stage !== 'hold' && customs.length > 0 && (
        <Group title="My animations">
          <div className="grid grid-cols-3 gap-2">
            {customs.map((a) => { const id = customAnimId(a.id); return (
              <TransitionTile key={a.id} id={id} name={a.name} stage={stage} on={value === id} customs={customs} onClick={() => pick(id)}>
                <button aria-label={`Delete ${a.name}`} title="Delete" onClick={() => onDeleteCustom(a)} className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-md" style={{ background: 'var(--editor-surface)', color: '#ef4444' }}><Trash2 size={11} /></button>
              </TransitionTile>); })}
          </div>
        </Group>
      )}
      {groups.map((g, gi) => (
        <Group key={stage + g} title={g}>
          <div className="grid grid-cols-3 gap-2">
            {gi === 0 && <TransitionTile id="none" name="None" stage={stage} on={value === 'none'} customs={customs} onClick={() => pick('none')} />}
            {list.filter((l) => l.group === g).map((l) => <TransitionTile key={l.id} id={l.id} name={l.name} stage={stage} on={value === l.id} customs={customs} onClick={() => pick(l.id)} />)}
          </div>
        </Group>
      ))}

      <Group title="Timing">
        <Row label="Words appear"><Tabs label="Words appear" value={st.layout} onChange={(v) => patch({ layout: v })} items={[{ id: 'splash', label: 'As spoken' }, { id: 'center', label: 'Together' }]} /></Row>
        <SwitchRow label="Choose the speed myself" on={st.speedMode === 'manual'} onClick={() => patch({ speedMode: st.speedMode === 'manual' ? 'dynamic' : 'manual' })} />
        {st.speedMode === 'manual' && <SliderRow label="Speed" min={10} max={130} value={st.speed} onChange={(v) => patch({ speed: v }, 'st-speed')} onReset={() => patch({ speed: 70 })} />}
      </Group>
    </div>
  );
}
export { IconBtn, RotateCcw };
