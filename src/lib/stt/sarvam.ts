import { findLanguage } from '../languages';
import { SttError, type SttRequest, type SttResult } from './types';

/**
 * Sarvam — first choice for Indian languages.
 *
 * One request returns the words, their real timestamps AND the script the user
 * asked for (`translit` writes Hinglish directly), so there is no second model
 * for timing and no third model for romanising.
 */
const URL = 'https://api.sarvam.ai/speech-to-text';
const MODEL = process.env.SARVAM_STT_MODEL || 'saaras:v4';

/** Hard limit of Sarvam's synchronous endpoint. */
export const SARVAM_MAX_SECONDS = 30;

const MODE = { native: 'transcribe', roman: 'translit', mixed: 'codemix' } as const;

export async function sarvamTranscribe(r: SttRequest): Promise<SttResult> {
  const key = process.env.SARVAM_API_KEY;
  if (!key) throw new SttError('SARVAM_API_KEY is not set', 503, 'sarvam');
  if ((r.duration ?? Infinity) > SARVAM_MAX_SECONDS) throw new SttError('Clip is longer than 30 s', 413, 'sarvam');

  const lang = findLanguage(r.language);
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(r.audio)], { type: r.mime }), r.filename);
  form.append('model', MODEL);
  form.append('mode', MODE[r.script]);
  form.append('language_code', lang?.sarvam || 'unknown');
  form.append('timestamp_granularity', 'word');
  const terms = r.keyterms.map((k) => k.slice(0, 64)).slice(0, 50);
  if (terms.length) form.append('keyterms', JSON.stringify(terms));

  const res = await fetch(URL, {
    method: 'POST', headers: { 'api-subscription-key': key }, body: form,
    signal: AbortSignal.timeout(60_000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new SttError(`Sarvam ${res.status}: ${data?.error?.message || data?.message || 'request failed'}`, res.status, 'sarvam');
  }

  const words = (Array.isArray(data.words) ? data.words : [])
    .map((w: any) => ({ text: String(w.text ?? '').trim(), start: Number(w.start), end: Number(w.end), measured: true }))
    .filter((w: any) => w.text && isFinite(w.start) && isFinite(w.end));

  return {
    words,
    text: String(data.transcript || words.map((w: any) => w.text).join(' ')),
    language: findLanguage(data.language_code)?.code || lang?.code || 'unknown',
    engine: 'sarvam',
    scriptDone: true,
  };
}
