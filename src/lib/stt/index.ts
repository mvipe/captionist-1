import { findLanguage } from '../languages';
import { romanizeWords } from '../textModel';
import { sarvamTranscribe, SARVAM_MAX_SECONDS } from './sarvam';
import { elevenTranscribe } from './elevenlabs';
import { openaiTranscribe } from './openaiStt';
import { SttError, type EngineId, type SttRequest, type SttResult } from './types';

export * from './types';

const RUN: Record<EngineId, (r: SttRequest) => Promise<SttResult>> = {
  sarvam: sarvamTranscribe, elevenlabs: elevenTranscribe, openai: openaiTranscribe,
};

const configured = (id: EngineId) => !!process.env[
  id === 'sarvam' ? 'SARVAM_API_KEY' : id === 'elevenlabs' ? 'ELEVENLABS_API_KEY' : 'OPENAI_API_KEY'
];

/** Best engine first, only those with a key and only those that speak the language. */
export function enginesFor(language: string): EngineId[] {
  const lang = findLanguage(language);
  const order: EngineId[] = [];
  if (!lang || lang.sarvam) order.push('sarvam');
  if (!lang || lang.eleven) order.push('elevenlabs');
  order.push('openai');
  return order.filter(configured);
}

export interface WindowPlanHint { engine: EngineId | null; windowSeconds: number; concurrency: number }

/** Longest clip the browser should send, given who will transcribe it.
 *  Longer clips give a model more context; WAV at 16 kHz is 32 KB/s and
 *  serverless hosts cap request bodies at 4.5 MB, hence 120 s. */
export function planFor(language: string): WindowPlanHint {
  const engine = enginesFor(language)[0] || null;
  if (engine === 'sarvam') return { engine, windowSeconds: 27, concurrency: 4 };
  if (engine === 'elevenlabs') return { engine, windowSeconds: 120, concurrency: 3 };
  return { engine, windowSeconds: 45, concurrency: 4 };
}

export interface SttOutcome extends SttResult { failures: string[]; /** Roman script was asked for but could not be made */ notRoman?: boolean }

/**
 * Transcribe one clip with ONE engine. The next engine is only called when the
 * previous one actually failed, so a normal clip is paid for exactly once.
 */
export async function transcribe(r: SttRequest): Promise<SttOutcome> {
  const engines = enginesFor(r.language);
  if (!engines.length) {
    throw new SttError('No transcription key is configured. Set SARVAM_API_KEY, ELEVENLABS_API_KEY or OPENAI_API_KEY.', 503);
  }
  const failures: string[] = [];
  let last: any;
  for (const id of engines) {
    if (id === 'sarvam' && (r.duration ?? Infinity) > SARVAM_MAX_SECONDS && engines.length > 1) continue;
    try {
      const out = await RUN[id](r);
      if (!out.scriptDone && r.script === 'roman' && out.words.length) {
        // The words are already paid for: if only the script change fails, keep them.
        try {
          const roman = await romanizeWords(out.words.map((w) => w.text));
          out.words = out.words.map((w, i) => ({ ...w, text: roman[i] || w.text }));
          out.text = out.words.map((w) => w.text).join(' ');
        } catch (e: any) {
          failures.push(`roman: ${String(e?.message || e).slice(0, 160)}`);
          return { ...out, failures, notRoman: true };
        }
      }
      return { ...out, failures };
    } catch (e: any) {
      last = e;
      failures.push(String(e?.message || e).slice(0, 200));
      console.error(`[stt] ${id} failed:`, e?.message || e);
    }
  }
  throw last instanceof Error ? last : new SttError('Transcription failed');
}
