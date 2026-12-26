import { alignWords, normToken, tokenize } from '../align';
import { findLanguage } from '../languages';
import { SttError, type SttRequest, type SttResult, type SttWord } from './types';

/**
 * OpenAI — works with the key you already have, used when neither Sarvam nor
 * ElevenLabs is configured or both fail.
 *
 * `gpt-transcribe` hears the words but returns no timestamps. `whisper-1` is the
 * only OpenAI model that does, and OpenAI switches it off on 26 Feb 2027. While
 * it is alive we take TIMES from it and WORDS from gpt-transcribe. After that
 * date (or the first time OpenAI says the model is gone) we stop calling it and
 * place the words on the speech the browser detected, so nothing breaks — but
 * highlight timing becomes an estimate. That is why Sarvam/ElevenLabs come first.
 */
const TEXT_MODEL = process.env.OPENAI_ACCURATE_MODEL && process.env.OPENAI_ACCURATE_MODEL !== 'gpt-4o-transcribe'
  ? process.env.OPENAI_ACCURATE_MODEL
  : 'gpt-transcribe';
const TIMING_MODEL = process.env.OPENAI_TRANSCRIBE_MODEL || 'whisper-1';
const WHISPER_SHUTDOWN = Date.UTC(2027, 1, 26);
let timingGone = false;

const base = () => (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');

async function post(r: SttRequest, fields: Array<[string, string]>): Promise<any> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new SttError('OPENAI_API_KEY is not set', 503, 'openai');
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(r.audio)], { type: r.mime }), r.filename);
  for (const [k, v] of fields) form.append(k, v);
  const res = await fetch(`${base()}/audio/transcriptions`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form,
    signal: AbortSignal.timeout(180_000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new SttError(`OpenAI ${res.status}: ${data?.error?.message || 'request failed'}`, res.status, 'openai');
  return data;
}

/** Some languages are rejected as a hint even though the model can hear them.
 *  A wrong hint must never cost the user their captions, so retry without it. */
async function withHint<T>(hint: Array<[string, string]>, call: (hint: Array<[string, string]>) => Promise<T>): Promise<T> {
  try { return await call(hint); }
  catch (e: any) {
    if (hint.length && e?.status === 400 && /language/i.test(e.message)) return call([]);
    throw e;
  }
}

async function readText(r: SttRequest, code?: string) {
  // Indian creators switch to English mid-sentence; say so.
  const hint: Array<[string, string]> = code
    ? (code === 'en' ? [['languages[]', 'en']] : [['languages[]', code], ['languages[]', 'en']])
    : [];
  const extra: Array<[string, string]> = r.keyterms.slice(0, 50)
    .map((k) => k.replace(/[<>\r\n]/g, ' ').trim()).filter(Boolean)
    .map((k) => ['keywords[]', k] as [string, string]);
  return withHint(hint, (h) => post(r, [['model', TEXT_MODEL], ['response_format', 'json'], ...h, ...extra]));
}

async function readTimes(r: SttRequest, code?: string): Promise<any | null> {
  if (timingGone || TIMING_MODEL === 'off' || Date.now() >= WHISPER_SHUTDOWN) return null;
  try {
    return await withHint(code ? [['language', code]] : [], (h) => post(r, [
      ['model', TIMING_MODEL], ['response_format', 'verbose_json'], ['temperature', '0'],
      ['timestamp_granularities[]', 'word'], ...h,
    ]));
  } catch (e: any) {
    if (e?.status === 404 || /deprecat|does not exist|not found|decommission/i.test(e?.message || '')) timingGone = true;
    console.warn('[stt] no timing from', TIMING_MODEL, '—', e?.message);
    return null;
  }
}

/** Lines whisper invents over silence. */
const BOILERPLATE = [/thanks? for watching/i, /please subscribe/i, /subtitles? by/i, /amara\.org/i, /transcription by/i];

export async function openaiTranscribe(r: SttRequest): Promise<SttResult> {
  const lang = findLanguage(r.language);
  const [textRes, timeRes] = await Promise.allSettled([readText(r, lang?.code), readTimes(r, lang?.code)]);
  const timing = timeRes.status === 'fulfilled' ? timeRes.value : null;
  if (textRes.status === 'rejected' && !timing?.words?.length) throw textRes.reason;

  const timed: SttWord[] = (timing?.words || [])
    .map((w: any) => ({ text: String(w.word || '').trim(), start: Number(w.start), end: Number(w.end), measured: true }))
    .filter((w: SttWord) => w.text && isFinite(w.start) && isFinite(w.end));

  let text = textRes.status === 'fulfilled' ? String(textRes.value?.text || '').trim() : '';
  if (text.length < 80 && BOILERPLATE.some((re) => re.test(text)) && !r.speech.length) text = '';
  const said = tokenize(text).filter((w) => normToken(w));

  let words: SttWord[];
  if (said.length) {
    const duration = r.duration || Number(timing?.duration) || undefined;
    words = alignWords(said, timed, 0, duration, r.speech).words
      .map((w) => ({ text: w.text, start: w.start, end: w.end, measured: w.anchored }));
  } else {
    words = textRes.status === 'fulfilled' ? [] : timed;
  }

  const heard = textRes.status === 'fulfilled' ? textRes.value?.languages?.[0]?.code : undefined;
  const code = lang?.code || findLanguage(heard || timing?.language)?.code || 'unknown';
  return {
    words, text: words.map((w) => w.text).join(' '), language: code, engine: 'openai',
    scriptDone: r.script === 'native' || findLanguage(code)?.hasScript === false,
  };
}
