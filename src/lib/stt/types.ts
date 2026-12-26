import type { ScriptMode } from '../languages';
import type { Span } from '../align';

export type EngineId = 'sarvam' | 'elevenlabs' | 'openai';

export interface SttWord {
  text: string;
  start: number;
  end: number;
  /** true when the engine measured this time; false when we had to estimate it. */
  measured: boolean;
}

export interface SttRequest {
  audio: Buffer;
  filename: string;
  mime: string;
  /** seconds, when known (always known for the WAV windows the browser sends) */
  duration?: number;
  /** ISO code, or 'auto' */
  language: string;
  script: ScriptMode;
  /** Names, brands and jargon the user told us to expect. */
  keyterms: string[];
  /** Where the browser heard a voice, in this clip's own time. */
  speech: Span[];
}

export interface SttResult {
  words: SttWord[];
  text: string;
  /** ISO code the engine heard (or was told) */
  language: string;
  engine: EngineId;
  /** true when the words are already in the script that was asked for */
  scriptDone: boolean;
}

/** An engine failure, tagged with whether another engine should be tried. */
export class SttError extends Error {
  constructor(message: string, public status = 500, public engine?: EngineId) {
    super(message);
    this.name = 'SttError';
  }
}
