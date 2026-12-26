/** Caption look: the style model, fonts, templates and keyword picking. */

export interface CapStyle {
  fontFamily: string; fontWeight: number; fontSize: number;
  bold: boolean; italic: boolean; underline: boolean; uppercase: boolean;
  align: 'left' | 'center' | 'right';
  posX: number; posY: number; boxWidth: number;
  colorMode: 'solid' | 'gradient'; color: string; color2: string;
  letterSpacing: number; lineSpacing: number;
  /* effects */
  dropShadow: boolean; shadowColor: string; shadowOpacity: number; shadowX: number; shadowY: number; shadowBlur: number;
  glow: boolean; glowColor: string; glowSize: number;
  textStroke: boolean; strokeColor: string; strokeWidth: number;
  depth: boolean; depthColor: string; depthSize: number;
  background: boolean; bgColor: string; bgRadius: number; bgPad: number;
  letterBoxes: boolean; letterBoxColor: string;
  /** curve: -100 … 100, 0 = straight */
  arc: number;
  /** stretch the words over the whole box width */
  spread: boolean;
  /** gap in % of frame width: words sit left and right of the subject */
  sideGap: number;
  /** draw behind the person (needs Masking) */
  behind: boolean;
  /* transitions: whole caption / every word / emphasized words */
  transition: string; holdTransition: string; outTransition: string;
  wordTransition: string; wordHold: string; wordOut: string;
  emTransition: string; emHold: string; emOut: string;
  speedMode: 'dynamic' | 'manual'; speed: number;
  /** words appear one by one as they are spoken, or all together */
  layout: 'splash' | 'center';
  /* emphasis */
  emphasisMode: 'emphasize' | 'spotlight';
  emColorMode: 'solid' | 'gradient'; emColor: string; emColor2: string;
  emSize: number; emFont: string; emWeight: number;
  emBold: boolean; emItalic: boolean; emUnderline: boolean; emUppercase: boolean; emGlow: boolean; emGlowColor: string;
  /** highlight the word being spoken right now */
  karaoke: 'off' | 'color' | 'box' | 'fade'; karaokeColor: string;
}

/** Extra per-word settings on top of CapStyle. */
export interface WordStyle extends Partial<CapStyle> { emphasized?: boolean; dx?: number; dy?: number; scale?: number }

export const DEFAULT_STYLE: CapStyle = {
  fontFamily: "'Inter', sans-serif", fontWeight: 800, fontSize: 32,
  bold: false, italic: false, underline: false, uppercase: false,
  align: 'center', posX: 50, posY: 77.8, boxWidth: 88,
  colorMode: 'solid', color: '#FFFFFF', color2: '#4f8cff',
  letterSpacing: 0, lineSpacing: 1.25,
  dropShadow: true, shadowColor: '#000000', shadowOpacity: 75, shadowX: 0, shadowY: 4, shadowBlur: 14,
  glow: false, glowColor: '', glowSize: 26,
  textStroke: false, strokeColor: '#000000', strokeWidth: 8,
  depth: false, depthColor: '#111827', depthSize: 6,
  background: false, bgColor: '#000000', bgRadius: 25, bgPad: 30,
  letterBoxes: false, letterBoxColor: '#000000',
  arc: 0, spread: false, sideGap: 0, behind: false,
  transition: 'none', holdTransition: 'none', outTransition: 'none',
  wordTransition: 'none', wordHold: 'none', wordOut: 'none',
  emTransition: '', emHold: '', emOut: '',
  speedMode: 'dynamic', speed: 70, layout: 'center',
  emphasisMode: 'emphasize', emColorMode: 'solid', emColor: '#C8FF00', emColor2: '#38D2F5',
  emSize: 8.8, emFont: "'Inter', sans-serif", emWeight: 900,
  emBold: true, emItalic: false, emUnderline: false, emUppercase: false, emGlow: false, emGlowColor: '',
  karaoke: 'off', karaokeColor: '#C8FF00',
};

/** Projects saved before this version: fill in what did not exist, and keep the
 *  look they had (shadow and layout behaved differently). */
export function upgradeStyle(raw: any): CapStyle {
  const s = { ...DEFAULT_STYLE, ...(raw || {}) } as CapStyle;
  if (raw && raw.shadowBlur === undefined) s.dropShadow = !!raw.dropShadow;
  if (raw && raw.karaoke === undefined && raw.layout === undefined) s.layout = 'center';
  return s;
}

export interface FontDef { label: string; family: string }
const f = (label: string, kind = 'sans-serif'): FontDef => ({ label, family: `'${label}', ${kind}` });
export const FONTS: FontDef[] = [
  f('Inter'), f('Poppins'), f('Montserrat'), f('Roboto'), f('Oswald'), f('Bebas Neue'), f('Anton'), f('Luckiest Guy', 'cursive'),
  f('Archivo Black'), f('Playfair Display', 'serif'), f('Bangers', 'cursive'), f('Permanent Marker', 'cursive'), f('Caveat', 'cursive'),
  f('DM Serif Display', 'serif'), f('Space Grotesk'), f('Rubik'),
  /* Indian scripts, display weights */
  f('Baloo 2'), f('Mukta'), f('Hind'), f('Teko'), f('Rajdhani'), f('Khand'), f('Tiro Devanagari Hindi', 'serif'), f('Noto Sans Devanagari'),
  f('Noto Nastaliq Urdu', 'serif'), f('Noto Sans Arabic'),
];

const G = (fams: string[]) => `https://fonts.googleapis.com/css2?${fams.map((x) => `family=${x}`).join('&')}&display=swap`;
/** Two sheets: display fonts, then one Noto face per script so that EVERY
 *  supported language has a real bold glyph instead of an empty box. */
export const FONT_SHEETS = [
  G(['Inter:ital,wght@0,400;0,500;0,600;0,700;0,800;0,900;1,700;1,900', 'Poppins:ital,wght@0,400;0,600;0,700;0,800;0,900;1,700;1,800', 'Montserrat:ital,wght@0,400;0,600;0,700;0,800;0,900;1,800', 'Roboto:wght@400;500;700;900', 'Oswald:wght@400;600;700', 'Bebas+Neue', 'Anton', 'Luckiest+Guy', 'Archivo+Black', 'Playfair+Display:ital,wght@0,600;0,700;0,800;0,900;1,700', 'Bangers', 'Permanent+Marker', 'Caveat:wght@500;700', 'DM+Serif+Display:ital@0;1', 'Space+Grotesk:wght@400;600;700', 'Rubik:wght@400;600;700;900']),
  G(['Baloo+2:wght@400;600;700;800', 'Mukta:wght@400;600;700;800', 'Hind:wght@400;600;700', 'Teko:wght@400;600;700', 'Rajdhani:wght@500;600;700', 'Khand:wght@400;600;700', 'Tiro+Devanagari+Hindi', 'Noto+Sans+Devanagari:wght@400;600;700;800;900', 'Noto+Sans+Bengali:wght@400;600;700;800;900', 'Noto+Sans+Gurmukhi:wght@400;600;700;800;900', 'Noto+Sans+Gujarati:wght@400;600;700;800;900', 'Noto+Sans+Oriya:wght@400;600;700;800;900', 'Noto+Sans+Tamil:wght@400;600;700;800;900', 'Noto+Sans+Telugu:wght@400;600;700;800;900', 'Noto+Sans+Kannada:wght@400;600;700;800;900', 'Noto+Sans+Malayalam:wght@400;600;700;800;900', 'Noto+Sans+Ol+Chiki:wght@400;700', 'Noto+Sans+Meetei+Mayek:wght@400;700', 'Noto+Sans+Arabic:wght@400;600;700;800;900', 'Noto+Nastaliq+Urdu:wght@400;700']),
];
/** Every script we caption, tried in turn after the chosen font. */
const SCRIPTS = ['Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Arabic', 'Ol Chiki', 'Meetei Mayek'].map((s) => `'Noto Sans ${s}'`).join(', ');
export const withScript = (fam: string) => `${fam.replace(/,\s*(sans-serif|serif|cursive)\s*$/, '')}, ${SCRIPTS}, sans-serif`;

export const WEIGHTS = [
  { label: 'Regular', value: 400 }, { label: 'Medium', value: 500 }, { label: 'Semibold', value: 600 },
  { label: 'Bold', value: 700 }, { label: 'Extra bold', value: 800 }, { label: 'Black', value: 900 },
];

export interface Tpl { name: string; premium?: boolean; patch: Partial<CapStyle>; tag: 'Bold' | 'Clean' | 'Highlight' | 'Glow' | 'Creative' }

const I = "'Inter', sans-serif", P = "'Poppins', sans-serif", M = "'Montserrat', sans-serif", A = "'Anton', sans-serif", B = "'Archivo Black', sans-serif", BB = "'Bebas Neue', sans-serif";
/** Each template resets every effect it does not use, so switching templates
 *  never leaves the previous one's glow or background behind. */
const t = (name: string, tag: Tpl['tag'], patch: Partial<CapStyle>, premium = false): Tpl => ({
  name, tag, premium, patch: {
    colorMode: 'solid', bold: false, italic: false, underline: false, uppercase: false, letterSpacing: 0,
    dropShadow: false, shadowColor: '#000000', shadowOpacity: 75, shadowX: 0, shadowY: 4, shadowBlur: 14,
    glow: false, glowColor: '', glowSize: 26, textStroke: false, strokeColor: '#000000', strokeWidth: 8, depth: false, depthSize: 6, background: false, bgRadius: 25, bgPad: 30,
    letterBoxes: false, arc: 0, spread: false, sideGap: 0, layout: 'center', karaoke: 'off',
    transition: 'none', holdTransition: 'none', outTransition: 'none', wordTransition: 'none', wordHold: 'none', wordOut: 'none', emTransition: '', emHold: '', emOut: '',
    emphasisMode: 'emphasize', emColorMode: 'solid', emSize: 8.8, emWeight: 900, emBold: true, emItalic: false, emUnderline: false, emUppercase: false, emGlow: false, emGlowColor: '',
    emFont: patch.fontFamily || I, ...patch,
  },
});

export const TEMPLATES: Tpl[] = [
  t('Signature', 'Bold', { fontFamily: I, fontWeight: 900, color: '#FFFFFF', emColor: '#C8FF00', uppercase: true, layout: 'splash', dropShadow: true, wordTransition: 'pop' }),
  t('Clean', 'Clean', { fontFamily: P, fontWeight: 700, color: '#FFFFFF', emColor: '#4f8cff', dropShadow: true, transition: 'riseup' }),
  t('Minimal', 'Clean', { fontFamily: I, fontWeight: 600, color: '#FFFFFF', emColor: '#FFFFFF', emSize: 8, dropShadow: true, shadowBlur: 8 }),
  t('Impact', 'Bold', { fontFamily: B, fontWeight: 400, color: '#FFD400', emColor: '#FFFFFF', uppercase: true, textStroke: true, strokeWidth: 12, dropShadow: true, layout: 'splash', wordTransition: 'punch' }),
  t('Neon Pop', 'Glow', { fontFamily: BB, fontWeight: 400, fontSize: 40, color: '#38f5c8', emColor: '#ffffff', uppercase: true, glow: true, glowColor: '#38f5c8', layout: 'splash', wordTransition: 'pop' }),
  t('Tabahi', 'Bold', { fontFamily: A, fontWeight: 400, color: '#FFFFFF', emColor: '#ff2e2e', italic: true, uppercase: true, textStroke: true, dropShadow: true, layout: 'splash', wordTransition: 'slam', emHold: 'pulse' }, true),
  t('White Card', 'Clean', { fontFamily: I, fontWeight: 800, color: '#111827', emColor: '#2563eb', emSize: 8, background: true, bgColor: '#FFFFFF', bgRadius: 30, transition: 'fade', outTransition: 'fade' }, true),
  t('Mota', 'Bold', { fontFamily: B, fontWeight: 400, color: '#FFFFFF', emColor: '#22c55e', uppercase: true, dropShadow: true, textStroke: true, strokeWidth: 10, layout: 'splash', wordTransition: 'zoom' }, true),
  t('Speaker', 'Highlight', { fontFamily: M, fontWeight: 800, color: '#FFFFFF', karaoke: 'box', karaokeColor: '#7c3aed', emColor: '#FFFFFF', emSize: 8, dropShadow: true, shadowBlur: 10 }),
  t('Follow', 'Highlight', { fontFamily: P, fontWeight: 800, color: '#FFFFFF', karaoke: 'color', karaokeColor: '#FFD400', emColor: '#FFFFFF', emSize: 8, dropShadow: true, textStroke: true, strokeWidth: 6 }),
  t('Read Along', 'Highlight', { fontFamily: I, fontWeight: 800, color: '#FFFFFF', karaoke: 'fade', emColor: '#FFFFFF', emSize: 8, dropShadow: true }),
  t('Spotlight', 'Highlight', { fontFamily: I, fontWeight: 900, color: '#FFFFFF', emphasisMode: 'spotlight', emColor: '#C8FF00', emSize: 8, dropShadow: true, layout: 'splash', wordTransition: 'pop' }),
  t('Deep Glow', 'Glow', { fontFamily: P, fontWeight: 800, color: '#ffd9fb', emColor: '#ff3df0', uppercase: true, glow: true, glowColor: '#ff3df0', glowSize: 34, layout: 'splash', wordTransition: 'softfocus' }, true),
  t('Golden Hour', 'Glow', { fontFamily: "'DM Serif Display', serif", fontWeight: 400, fontSize: 38, color: '#fff3d6', emColor: '#ffc845', emItalic: true, emGlow: true, emGlowColor: '#ff9d00', emSize: 10, dropShadow: true, layout: 'splash', wordTransition: 'blurrise' }, true),
  t('Sunset', 'Creative', { fontFamily: P, fontWeight: 900, colorMode: 'gradient', color: '#ffb03a', color2: '#ff3d77', emColor: '#ffffff', uppercase: true, dropShadow: true, transition: 'scale' }),
  t('Ocean', 'Creative', { fontFamily: M, fontWeight: 900, colorMode: 'gradient', color: '#7dd3fc', color2: '#2563eb', emColor: '#ffffff', dropShadow: true, transition: 'riseup', holdTransition: 'float' }),
  t('3D Block', 'Creative', { fontFamily: "'Luckiest Guy', cursive", fontWeight: 400, fontSize: 38, color: '#FFFFFF', emColor: '#ffd400', depth: true, depthColor: '#b91c1c', depthSize: 9, uppercase: true, layout: 'splash', wordTransition: 'bounce' }, true),
  t('Comic', 'Creative', { fontFamily: "'Bangers', cursive", fontWeight: 400, fontSize: 42, color: '#ffe600', emColor: '#ff4d4d', letterSpacing: 1, textStroke: true, strokeWidth: 12, depth: true, depthColor: '#000000', depthSize: 5, uppercase: true, layout: 'splash', wordTransition: 'wobble' }),
  t('Tiles', 'Creative', { fontFamily: I, fontWeight: 900, fontSize: 28, color: '#111111', emColor: '#111111', emSize: 8, letterBoxes: true, letterBoxColor: '#FFFFFF', letterSpacing: 4, uppercase: true, layout: 'splash', wordTransition: 'drop' }, true),
  t('Typewriter', 'Creative', { fontFamily: "'Space Grotesk', sans-serif", fontWeight: 700, color: '#FFFFFF', emColor: '#38f5c8', emSize: 8, background: true, bgColor: '#0b0b11', bgRadius: 12, transition: 'typewriter' }),
  t('Marker', 'Creative', { fontFamily: "'Permanent Marker', cursive", fontWeight: 400, color: '#FFFFFF', emColor: '#ffe600', emUnderline: true, dropShadow: true, layout: 'splash', wordTransition: 'swing' }),
  t('Glitch', 'Creative', { fontFamily: BB, fontWeight: 400, fontSize: 44, color: '#FFFFFF', emColor: '#00f0ff', uppercase: true, letterSpacing: 1, dropShadow: true, layout: 'splash', wordTransition: 'glitch', emHold: 'jitter' }, true),
  t('Two Sides', 'Creative', { fontFamily: A, fontWeight: 400, fontSize: 40, color: '#FFFFFF', emColor: '#C8FF00', uppercase: true, dropShadow: true, sideGap: 34, boxWidth: 96, posY: 50, transition: 'fade' }, true),
  t('Arch', 'Creative', { fontFamily: M, fontWeight: 900, color: '#FFFFFF', emColor: '#f472b6', uppercase: true, dropShadow: true, arc: 35, transition: 'pop' }, true),
  t('Lower Third', 'Clean', { fontFamily: M, fontWeight: 700, fontSize: 26, color: '#FFFFFF', emColor: '#7dd3fc', emSize: 8, background: true, bgColor: '#0b0b11cc', bgRadius: 15, align: 'left', posX: 40, posY: 88, boxWidth: 70, transition: 'slideright', outTransition: 'slideleft' }),
  t('Seedha Saadha', 'Clean', { fontFamily: I, fontWeight: 800, color: '#FFFFFF', emColor: '#C8FF00', emSize: 8, background: true, bgColor: '#000000eb', bgRadius: 20 }, true),
  t('Desi Bold', 'Bold', { fontFamily: "'Baloo 2', sans-serif", fontWeight: 800, fontSize: 36, color: '#FFFFFF', emColor: '#ff9933', textStroke: true, strokeWidth: 8, dropShadow: true, layout: 'splash', wordTransition: 'pop' }),
  t('Rangoli', 'Bold', { fontFamily: "'Baloo 2', sans-serif", fontWeight: 800, fontSize: 36, color: '#FFFFFF', emColorMode: 'gradient', emColor: '#ff9933', emColor2: '#ff2e93', dropShadow: true, layout: 'splash', wordTransition: 'bounce' }),
];

/* ── Smart highlights ──────────────────────────────────────────────────────── */

const STOP = new Set((
  'a an the and or but so if of in on at to from for with by as is are was were be been being am do does did done have has had will would can could shall should may might must not no yes i me my mine you your he him his she her it its we us our they them their this that these those there here what which who whom when where why how all any some more most very just than then too also into over about up down out off again only own same such because while during before after each few other like get got go going went come came say said know think want need make made let one two okay ok um uh really well now much many ' +
  'hai hain ho hu hoon tha thi the ka ki ke ko se me mein main par pe aur ya bhi hi to toh na nahi nahin mat kya kyun kyu kaise kab kahan kaun jo jab tab agar lekin magar par yeh ye yah woh wo vo is us in un iska uska apna apne apni mera meri mere tera teri tere tum aap hum ham main mujhe tumhe unhe inhe kar karo karna karke karte karti raha rahe rahi gaya gaye gayi diya diye di liya lo le de do ek bas ab phir fir sab kuch koi bahut wala wale wali tak liye saath haan ji ' +
  'है हैं हो हूँ हूं था थी थे का की के को से में मैं पर पे और या भी ही तो न ना नहीं मत क्या क्यों कैसे कब कहाँ कहां कौन जो जब तब अगर लेकिन मगर यह ये वह वो वे इस उस इन उन इसका उसका अपना अपने अपनी मेरा मेरी मेरे तेरा तुम आप हम मुझे तुम्हें कर करो करना करके करते करती रहा रहे रही गया गए गयी दिया दिए दी लिया लो ले दे दो एक बस अब फिर सब कुछ कोई बहुत वाला वाले वाली तक लिए साथ हाँ जी'
).split(/\s+/));

const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{M}\p{N}₹$%]/gu, '');

/** The word worth highlighting in each caption: numbers and money first, then
 *  the longest word that is not filler, preferring ones the video keeps coming
 *  back to. Runs on the device in milliseconds and costs nothing. */
export function pickKeywords(segs: Array<{ id: number; text: string }>): string[] {
  const freq = new Map<string, number>();
  segs.forEach((s) => s.text.split(/\s+/).forEach((w) => { const b = bare(w); if (b) freq.set(b, (freq.get(b) || 0) + 1); }));
  const keys: string[] = [];
  let sinceLast = 9;
  for (const s of segs) {
    let best = -1, score = 0;
    s.text.split(/\s+/).filter(Boolean).forEach((w, i) => {
      const b = bare(w);
      if (!b || STOP.has(b)) return;
      const n = Array.from(b).length;
      const v = /\p{N}/u.test(b) ? 12 : n < 4 && !/[^\u0000-\u024F]/.test(b) ? 0 : Math.min(9, n) + Math.min(3, (freq.get(b) || 1) - 1);
      if (v > score) { score = v; best = i; }
    });
    sinceLast++;
    if (best >= 0 && (score >= 6 || sinceLast > 2)) { keys.push(`${s.id}:${best}`); sinceLast = 0; }
  }
  return keys;
}
