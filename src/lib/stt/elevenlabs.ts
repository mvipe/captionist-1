import { findLanguage } from '../languages';
import { SttError, type SttRequest, type SttResult } from './types';

/** ElevenLabs Scribe — everything Sarvam does not cover (Arabic, Persian,
 *  Pashto, Malay, Spanish …) and the automatic backup for what it does. */
const URL = 'https://api.elevenlabs.io/v1/speech-to-text';
const MODEL = process.env.ELEVENLABS_STT_MODEL || 'scribe_v3';

export async function elevenTranscribe(r: SttRequest): Promise<SttResult> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new SttError('ELEVENLABS_API_KEY is not set', 503, 'elevenlabs');

  const lang = findLanguage(r.language);
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(r.audio)], { type: r.mime }), r.filename);
  form.append('model_id', MODEL);
  form.append('timestamps_granularity', 'word');
  form.append('tag_audio_events', 'false'); // "(laughter)" does not belong in a caption
  if (lang?.eleven) form.append('language_code', lang.eleven);
  // Keyterms carry a surcharge, so they are only sent when the user typed some.
  for (const k of r.keyterms.slice(0, 100)) {
    const clean = k.replace(/[<>{}[\]\\]/g, '').split(/\s+/).slice(0, 5).join(' ').slice(0, 50);
    if (clean) form.append('keyterms', clean);
  }

  const res = await fetch(URL, {
    method: 'POST', headers: { 'xi-api-key': key }, body: form,
    signal: AbortSignal.timeout(180_000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data?.detail;
    throw new SttError(`ElevenLabs ${res.status}: ${d?.message || (typeof d === 'string' ? d : 'request failed')}`, res.status, 'elevenlabs');
  }

  const words = (Array.isArray(data.words) ? data.words : [])
    .filter((w: any) => w.type === undefined || w.type === 'word')
    .map((w: any) => ({ text: String(w.text ?? '').trim(), start: Number(w.start), end: Number(w.end), measured: true }))
    .filter((w: any) => w.text && isFinite(w.start) && isFinite(w.end));

  return {
    words,
    text: String(data.text || ''),
    language: findLanguage(data.language_code)?.code || lang?.code || 'unknown',
    engine: 'elevenlabs',
    scriptDone: r.script === 'native' || lang?.hasScript === false,
  };
}
