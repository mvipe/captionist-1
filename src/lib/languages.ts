/**
 * Every language YesEditor can caption, in one place.
 *
 * The uploader, the editor's Re-caption dialog, the project cards and the
 * server-side engine router all read this table, so adding a language here adds
 * it everywhere.
 */

/** How the words should be WRITTEN. */
export type ScriptMode =
  /** the language's own script — आज का वीडियो */
  | 'native'
  /** Latin letters — aaj ka video */
  | 'roman'
  /** own script, but English words stay English — आज का video */
  | 'mixed';

export interface Language {
  /** ISO-639-1 where one exists, otherwise 639-3. This is what gets stored. */
  code: string;
  name: string;
  /** Sample shown under the picker so people can see what "native" means. */
  native?: string;
  roman?: string;
  /** Sarvam `language_code`, when Sarvam supports the language. */
  sarvam?: string;
  /** ElevenLabs `language_code`, when Scribe lists the language. */
  eleven?: string;
  /** Written right-to-left in its own script. */
  rtl?: boolean;
  /** false = already written in Latin letters, so there is no script choice. */
  hasScript: boolean;
  group: 'desi' | 'world';
}

export const LANGUAGES: Language[] = [
  { code: 'hi', name: 'Hindi', native: 'आज का वीडियो', roman: 'aaj ka video', sarvam: 'hi-IN', eleven: 'hi', hasScript: true, group: 'desi' },
  { code: 'en', name: 'English', sarvam: 'en-IN', eleven: 'en', hasScript: false, group: 'desi' },
  { code: 'ur', name: 'Urdu', native: 'آج کی ویڈیو', roman: 'aaj ki video', sarvam: 'ur-IN', eleven: 'ur', rtl: true, hasScript: true, group: 'desi' },
  { code: 'bn', name: 'Bengali', native: 'আজকের ভিডিও', roman: 'ajker video', sarvam: 'bn-IN', eleven: 'bn', hasScript: true, group: 'desi' },
  { code: 'pa', name: 'Punjabi', native: 'ਅੱਜ ਦੀ ਵੀਡੀਓ', roman: 'ajj di video', sarvam: 'pa-IN', eleven: 'pa', hasScript: true, group: 'desi' },
  { code: 'mr', name: 'Marathi', native: 'आजचा व्हिडिओ', roman: 'aajcha video', sarvam: 'mr-IN', eleven: 'mr', hasScript: true, group: 'desi' },
  { code: 'gu', name: 'Gujarati', native: 'આજનો વીડિયો', roman: 'aajno video', sarvam: 'gu-IN', eleven: 'gu', hasScript: true, group: 'desi' },
  { code: 'ta', name: 'Tamil', native: 'இன்றைய வீடியோ', roman: 'indraya video', sarvam: 'ta-IN', eleven: 'ta', hasScript: true, group: 'desi' },
  { code: 'te', name: 'Telugu', native: 'ఈరోజు వీడియో', roman: 'eeroju video', sarvam: 'te-IN', eleven: 'te', hasScript: true, group: 'desi' },
  { code: 'kn', name: 'Kannada', native: 'ಇಂದಿನ ವಿಡಿಯೋ', roman: 'indina video', sarvam: 'kn-IN', eleven: 'kn', hasScript: true, group: 'desi' },
  { code: 'ml', name: 'Malayalam', native: 'ഇന്നത്തെ വീഡിയോ', roman: 'innathe video', sarvam: 'ml-IN', eleven: 'ml', hasScript: true, group: 'desi' },
  { code: 'or', name: 'Odia', native: 'ଆଜିର ଭିଡିଓ', roman: 'aajira video', sarvam: 'od-IN', eleven: 'or', hasScript: true, group: 'desi' },
  { code: 'as', name: 'Assamese', native: 'আজিৰ ভিডিঅ’', roman: 'aajir video', sarvam: 'as-IN', eleven: 'as', hasScript: true, group: 'desi' },
  { code: 'ne', name: 'Nepali', native: 'आजको भिडियो', roman: 'aajako video', sarvam: 'ne-IN', eleven: 'ne', hasScript: true, group: 'desi' },
  { code: 'sd', name: 'Sindhi', native: 'اڄ جي وڊيو', roman: 'ajj ji video', sarvam: 'sd-IN', eleven: 'sd', rtl: true, hasScript: true, group: 'desi' },
  { code: 'ks', name: 'Kashmiri', native: 'अज़्युक वीडियो', roman: 'azyuk video', sarvam: 'ks-IN', hasScript: true, group: 'desi' },
  { code: 'mai', name: 'Maithili', native: 'आजुक वीडियो', roman: 'aajuk video', sarvam: 'mai-IN', hasScript: true, group: 'desi' },
  { code: 'kok', name: 'Konkani', native: 'आयचो व्हिडिओ', roman: 'aicho video', sarvam: 'kok-IN', hasScript: true, group: 'desi' },
  { code: 'doi', name: 'Dogri', sarvam: 'doi-IN', hasScript: true, group: 'desi' },
  { code: 'sa', name: 'Sanskrit', sarvam: 'sa-IN', hasScript: true, group: 'desi' },
  { code: 'sat', name: 'Santali', sarvam: 'sat-IN', hasScript: true, group: 'desi' },
  { code: 'mni', name: 'Manipuri', sarvam: 'mni-IN', hasScript: true, group: 'desi' },
  { code: 'brx', name: 'Bodo', sarvam: 'brx-IN', hasScript: true, group: 'desi' },
  { code: 'ps', name: 'Pashto', native: 'د نن ویډیو', eleven: 'ps', rtl: true, hasScript: true, group: 'desi' },
  { code: 'fa', name: 'Persian', native: 'ویدیوی امروز', eleven: 'fa', rtl: true, hasScript: true, group: 'world' },
  { code: 'ar', name: 'Arabic', native: 'فيديو اليوم', eleven: 'ar', rtl: true, hasScript: true, group: 'world' },
  { code: 'ms', name: 'Malay', eleven: 'ms', hasScript: false, group: 'world' },
  { code: 'id', name: 'Indonesian', eleven: 'id', hasScript: false, group: 'world' },
  { code: 'es', name: 'Spanish', eleven: 'es', hasScript: false, group: 'world' },
  { code: 'fr', name: 'French', eleven: 'fr', hasScript: false, group: 'world' },
  { code: 'de', name: 'German', eleven: 'de', hasScript: false, group: 'world' },
  { code: 'pt', name: 'Portuguese', eleven: 'pt', hasScript: false, group: 'world' },
  { code: 'it', name: 'Italian', eleven: 'it', hasScript: false, group: 'world' },
  { code: 'tr', name: 'Turkish', eleven: 'tr', hasScript: false, group: 'world' },
  { code: 'ru', name: 'Russian', eleven: 'ru', hasScript: true, group: 'world' },
  { code: 'ja', name: 'Japanese', eleven: 'ja', hasScript: true, group: 'world' },
  { code: 'ko', name: 'Korean', eleven: 'ko', hasScript: true, group: 'world' },
  { code: 'zh', name: 'Chinese', eleven: 'zh', hasScript: true, group: 'world' },
];

/** Names and alternative codes seen in older projects and in engine responses. */
const ALIASES: Record<string, string> = {
  od: 'or', ori: 'or', oriya: 'or', pushto: 'ps', pus: 'ps', bangla: 'bn', farsi: 'fa',
  hin: 'hi', eng: 'en', urd: 'ur', ben: 'bn', pan: 'pa', mar: 'mr', guj: 'gu', tam: 'ta',
  tel: 'te', kan: 'kn', mal: 'ml', asm: 'as', nep: 'ne', snd: 'sd', kas: 'ks', fas: 'fa',
  per: 'fa', ara: 'ar', msa: 'ms', may: 'ms', ind: 'id', spa: 'es', fra: 'fr', deu: 'de',
  por: 'pt', ita: 'it', tur: 'tr', rus: 'ru', jpn: 'ja', kor: 'ko', cmn: 'zh', zho: 'zh', san: 'sa',
};

const BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l]));
const BY_NAME = new Map(LANGUAGES.map((l) => [l.name.toLowerCase(), l]));

/** Resolve "hi", "hi-IN", "hin", "hindi", "Hindi" or "hi-latn" to a language. */
export function findLanguage(raw?: string | null): Language | undefined {
  const v = String(raw || '').toLowerCase().trim();
  if (!v || v === 'auto' || v === 'unknown') return undefined;
  const base = v.split(/[-_]/)[0];
  return BY_CODE.get(v) || BY_NAME.get(v) || BY_CODE.get(ALIASES[v] || '') || BY_CODE.get(base) || BY_CODE.get(ALIASES[base] || '');
}

/** The stored form of a choice: "hi", "hi-latn", "hi-mixed", "auto", "auto-latn". */
export function languageTag(code: string, script: ScriptMode): string {
  const base = code || 'auto';
  if (script === 'roman') return `${base}-latn`;
  if (script === 'mixed') return `${base}-mixed`;
  return base;
}

export function parseLanguageTag(tag?: string | null): { code: string; script: ScriptMode } {
  const v = String(tag || 'auto').toLowerCase().trim();
  const script: ScriptMode = /-latn$/.test(v) ? 'roman' : /-mixed$/.test(v) ? 'mixed' : 'native';
  const base = v.replace(/-(latn|mixed)$/, '');
  return { code: findLanguage(base)?.code || 'auto', script };
}

/** "Hindi", "Hinglish", "Tamil (Roman)", "Auto" — for chips and cards. */
export function languageLabel(tag?: string | null): string {
  const { code, script } = parseLanguageTag(tag);
  const l = findLanguage(code);
  if (!l) return 'Auto';
  if (script === 'roman' && l.hasScript) return l.code === 'hi' ? 'Hinglish' : `${l.name} (Roman)`;
  if (script === 'mixed' && l.hasScript) return `${l.name} + English`;
  return l.name;
}

/** Targets offered by "Translate captions". */
export const TRANSLATE_TARGETS: string[] = [
  'English', 'Hindi', 'Hinglish (Hindi in Roman script)', 'Urdu', 'Bengali', 'Punjabi', 'Marathi', 'Gujarati', 'Tamil', 'Telugu',
  'Kannada', 'Malayalam', 'Odia', 'Assamese', 'Nepali', 'Sindhi', 'Kashmiri', 'Maithili', 'Konkani', 'Sanskrit',
  'Pashto', 'Persian', 'Arabic', 'Sinhala', 'Malay', 'Indonesian', 'Filipino', 'Vietnamese', 'Thai', 'Burmese',
  'Khmer', 'Lao', 'Chinese (Simplified)', 'Chinese (Traditional)', 'Japanese', 'Korean', 'Mongolian', 'Spanish',
  'French', 'German', 'Portuguese (Brazil)', 'Portuguese (Portugal)', 'Italian', 'Dutch', 'Russian', 'Ukrainian',
  'Polish', 'Czech', 'Slovak', 'Hungarian', 'Romanian', 'Bulgarian', 'Serbian', 'Croatian', 'Slovenian', 'Greek',
  'Turkish', 'Azerbaijani', 'Kazakh', 'Uzbek', 'Georgian', 'Armenian', 'Hebrew', 'Swedish', 'Norwegian', 'Danish',
  'Finnish', 'Icelandic', 'Estonian', 'Latvian', 'Lithuanian', 'Irish', 'Welsh', 'Catalan', 'Basque', 'Swahili',
  'Amharic', 'Somali', 'Hausa', 'Yoruba', 'Zulu', 'Afrikaans',
];
