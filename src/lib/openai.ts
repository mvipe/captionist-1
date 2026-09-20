import OpenAI, { toFile } from 'openai';
import { alignWords, normToken, tokenize, spreadWordsOverSpan, AlignedWord, TimedWord, Span } from './align';
import { Caption, groupIntoCaptions, sanitizeCaptions } from './captions';

let client: OpenAI | null = null;

export function getOpenAI(): OpenAI {
  if (!client) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error('OPENAI_API_KEY is not set');
    client = new OpenAI({
      apiKey,
      // Whisper uploads can be slow; give them room and retry transient drops.
      timeout: 180_000,
      maxRetries: 3,
      ...(process.env.OPENAI_BASE_URL ? { baseURL: process.env.OPENAI_BASE_URL } : {}),
    });
  }
  return client;
}

export interface TranscriptSegment {
  id: number;
  start: number;
  end: number;
  text: string;
  /** anchored: at least one word sat on a real whisper timestamp. Short key
   *  because this rides in every segment of every response. */
  a?: boolean;
}

export interface TranscriptionResult {
  language: string;
  duration: number;
  text: string;
  segments: TranscriptSegment[];
  /** Diagnostics — surfaced to the client so it can report real coverage. */
  meta: {
    /** which model supplied the WORDS */
    source: 'aligned' | 'whisper-only' | 'accurate-only';
    whisperWords: number;
    accurateWords: number;
    /** 0..1 share of accurate words that got a real whisper timestamp */
    anchoredRatio: number;
    recoveredWords: number;
    /** false when the ACCURATE model call failed and we silently fell back to
     *  whisper-only. This used to be invisible, which meant a dead or
     *  unavailable model quietly disabled every accuracy improvement. */
    accurateOk: boolean;
    accurateError?: string;
  };
}

// OpenAI's transcription endpoints hard-cap uploads at 25 MB.
const MAX_BYTES = 25 * 1024 * 1024;

/** Model that provides WORD-LEVEL TIMESTAMPS. Only whisper-1 can do this. */
const TIMING_MODEL = process.env.OPENAI_TRANSCRIBE_MODEL || 'whisper-1';
/** Model that provides ACCURATE TEXT (no timestamps). Much better recall on
 *  Hindi / Indic / accented / music-backed speech than whisper-1. */
const ACCURATE_MODEL = process.env.OPENAI_ACCURATE_MODEL || 'gpt-4o-transcribe';
/** Set TRANSCRIBE_DUAL_MODEL=0 to fall back to whisper-only (cheaper, worse). */
const DUAL = (process.env.TRANSCRIBE_DUAL_MODEL ?? '1') !== '0';

// Map the language NAMES the UI/whisper use to ISO-639-1 codes. Whisper ignores
// an invalid value like "hindi" and silently auto-detects, which drops quiet
// segments — pinning the real code materially improves recall.
export const LANG_CODES: Record<string, string> = {
  hindi: 'hi', english: 'en', nepali: 'ne', urdu: 'ur', tamil: 'ta',
  malayalam: 'ml', gujarati: 'gu', bengali: 'bn', punjabi: 'pa', telugu: 'te',
  sindhi: 'sd', marathi: 'mr', kannada: 'kn', pushto: 'ps', pashto: 'ps', malay: 'ms',
  assamese: 'as', odia: 'or', oriya: 'or', sinhala: 'si', arabic: 'ar',
};

export function toLangCode(language?: string): string | undefined {
  const v = (language || '').toLowerCase().trim();
  if (!v || v === 'auto') return undefined;
  return LANG_CODES[v] || (v.length === 2 ? v : undefined);
}

// Short in-script priming samples bias the models toward the right language and
// script, and improve continuity so quiet speech is not skipped.
const PRIMING: Record<string, string> = {
  hi: 'नमस्ते। यह एक कहानी है। ध्यान से सुनिए।',
  mr: 'नमस्कार. ही एक गोष्ट आहे.',
  ne: 'नमस्ते। यो एउटा कथा हो।',
  ur: 'یہ ایک کہانی ہے۔',
  bn: 'এটি একটি গল্প।',
  ta: 'இது ஒரு கதை.',
  te: 'ఇది ఒక కథ.',
  ml: 'ഇതൊരു കഥയാണ്.',
  gu: 'આ એક વાર્તા છે.',
  kn: 'ಇದು ಒಂದು ಕಥೆ.',
  pa: 'ਇਹ ਇੱਕ ਕਹਾਣੀ ਹੈ।',
  as: 'এইটো এটা কাহিনী।',
  or: 'ଏହା ଏକ କାହାଣୀ।',
};

/**
 * The prompt both models receive.
 *
 * We ONLY ever use rolling CONTEXT (the tail of the previous window's
 * transcript). We deliberately do NOT inject a fixed in-script "priming"
 * sentence any more:
 *
 *   A Devanagari priming prompt forced the models to WRITE in Devanagari — so an
 *   ENGLISH video whose language was mis-detected as Hindi got transliterated
 *   into Hindi script ("import" → "इंपोर्ट"). The priming that was meant to help
 *   Indic recall was actively destroying English transcription. The correct,
 *   non-destructive lever is the `language` parameter, which both models honour
 *   without rewriting the script of what was actually said.
 *
 *   PRIMING is kept below only as an OPTIONAL nudge the caller can pass in
 *   explicitly; it is never auto-applied.
 */
function buildPrompt(_langCode?: string, context?: string): string | undefined {
  const ctx = (context || '').replace(/\s+/g, ' ').trim();
  if (ctx) return ctx.length > 400 ? ctx.slice(-400) : ctx;
  return undefined;
}

export async function transcribeFile(file: File, language?: string): Promise<TranscriptionResult> {
  const buffer = Buffer.from(await file.arrayBuffer());
  return transcribeBuffer(buffer, file.name || 'audio.mp4', file.type || 'video/mp4', language);
}

/* ── Raw model calls ─────────────────────────────────────────────────────── */

interface WhisperRaw {
  language?: string;
  duration?: number;
  text: string;
  segments?: Array<{
    id: number; start: number; end: number; text: string;
    no_speech_prob?: number; avg_logprob?: number; compression_ratio?: number;
  }>;
  words?: Array<{ word: string; start: number; end: number }>;
}

async function callTimingModel(
  buffer: Buffer,
  filename: string,
  type: string,
  langCode?: string,
  context?: string
): Promise<WhisperRaw> {
  const openai = getOpenAI();
  const upload = await toFile(buffer, filename || 'audio.mp3', { type: type || 'audio/mpeg' });
  const prompt = buildPrompt(langCode, context);
  try {
    const resp = await openai.audio.transcriptions.create({
      file: upload,
      model: TIMING_MODEL,
      response_format: 'verbose_json',
      timestamp_granularities: ['segment', 'word'],
      temperature: 0,
      ...(langCode ? { language: langCode } : {}),
      ...(prompt ? { prompt } : {}),
    });
    return resp as unknown as WhisperRaw;
  } catch (e: any) {
    const cause = e?.cause?.code || e?.cause?.message || e?.code;
    const status = e?.status ? ` (HTTP ${e.status})` : '';
    const detail = cause ? ` [${cause}]` : '';
    throw new Error(`OpenAI ${TIMING_MODEL} failed${status}${detail}: ${e?.message || 'unknown error'}`);
  }
}

async function callAccurateModel(
  buffer: Buffer,
  filename: string,
  type: string,
  langCode?: string,
  context?: string
): Promise<string> {
  const openai = getOpenAI();
  const upload = await toFile(buffer, filename || 'audio.mp3', { type: type || 'audio/mpeg' });
  const prompt = buildPrompt(langCode, context);
  const resp = await openai.audio.transcriptions.create({
    file: upload,
    model: ACCURATE_MODEL,
    response_format: 'json',
    ...(langCode ? { language: langCode } : {}),
    ...(prompt ? { prompt } : {}),
  } as any);
  return ((resp as any)?.text || '').trim();
}

/**
 * ACCURATE text-only transcription (no timestamps). Kept as a public helper for
 * the gap-recovery route and for any caller that only needs words.
 */
export async function transcribeTextAccurate(
  buffer: Buffer,
  filename: string,
  type: string,
  language?: string
): Promise<{ text: string }> {
  if (buffer.byteLength > MAX_BYTES) {
    throw new Error(`Audio is ${(buffer.byteLength / 1024 / 1024).toFixed(1)} MB; max is 25 MB.`);
  }
  try {
    return { text: await callAccurateModel(buffer, filename, type, toLangCode(language)) };
  } catch (e: any) {
    const status = e?.status ? ` (HTTP ${e.status})` : '';
    throw new Error(`OpenAI ${ACCURATE_MODEL} failed${status}: ${e?.message || 'unknown error'}`);
  }
}

/* ── Hallucination filtering (deliberately minimal) ──────────────────────── */

/**
 * Only two shapes are ever rejected: the canned boilerplate whisper injects over
 * silence, and degenerate repetition ("the the the …").
 *
 * We deliberately do NOT filter on no_speech_prob / avg_logprob /
 * compression_ratio. For Indic and other desi languages those metrics are
 * routinely bad on PERFECTLY CLEAR speech, and filtering on them silently
 * deleted whole stretches of real captions.
 */
const HALLUCINATION_PATTERNS = [
  /thanks? for watching/i, /please subscribe/i, /subtitles? by/i,
  /amara\.org/i, /transcription by/i, /^\s*[♪♫\[\](){}]+\s*$/, /www\./i,
];

export interface SegSpan { start: number; end: number; text: string }

function isLoopingGarbage(text: string): boolean {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length > 6) {
    const uniq = new Set(words.map((w) => w.toLowerCase()));
    if (uniq.size <= 2) return true;
  }
  return false;
}

function cleanSegments(segs: WhisperRaw['segments']): { kept: SegSpan[]; hard: SegSpan[] } {
  const kept: SegSpan[] = [];
  const hard: SegSpan[] = [];
  for (const s of segs || []) {
    const text = (s.text || '').trim();
    if (!text) continue;
    if (HALLUCINATION_PATTERNS.some((re) => re.test(text))) { hard.push({ start: s.start, end: s.end, text }); continue; }
    if (isLoopingGarbage(text)) { hard.push({ start: s.start, end: s.end, text }); continue; }
    kept.push({ start: s.start, end: s.end, text });
  }
  // Safety net: if the filters removed everything, trust the raw segments.
  if (!kept.length && (segs || []).length) {
    return {
      kept: (segs || []).filter((s) => (s.text || '').trim())
        .map((s) => ({ start: s.start, end: s.end, text: s.text.trim() })),
      hard: [],
    };
  }
  return { kept, hard };
}

/** Split on sentence terminators without using a lookbehind (ES2017 target). */
function splitSentences(text: string): string[] {
  const out: string[] = [];
  let buf = '';
  for (const tok of (text || '').split(/\s+/)) {
    if (!tok) continue;
    buf = buf ? `${buf} ${tok}` : tok;
    if (/[.!?।॥]$/.test(tok)) { out.push(buf); buf = ''; }
  }
  if (buf) out.push(buf);
  return out;
}

const stripHallucinations = (text: string): string =>
  splitSentences(text)
    .filter((line) => line.trim() && !HALLUCINATION_PATTERNS.some((re) => re.test(line)) && !isLoopingGarbage(line))
    .join(' ')
    .trim();

/* ── The pipeline ────────────────────────────────────────────────────────── */

/**
 * Transcribe raw audio bytes into captions with **maximum recall**.
 *
 * Strategy:
 *   1. Run the TIMING model (whisper-1, word timestamps) and the ACCURATE model
 *      (gpt-4o-transcribe, text only) on the SAME audio, in parallel.
 *   2. Align the accurate word sequence onto whisper's timed words, so every
 *      accurate word gets a real (or interpolated) timestamp.
 *   3. Re-insert any whisper word that the accurate model missed and that no
 *      aligned word covers — so a word heard by EITHER model always survives.
 *   4. Re-insert any word present in whisper's SEGMENT text but absent from the
 *      caption track over that segment's span (whisper sometimes omits word
 *      timings for quiet speech while still reporting the words).
 *   5. Group into 1–3 word captions and normalise timings without deleting
 *      anything.
 *
 * If the accurate model fails or is disabled, this degrades gracefully to the
 * whisper-only path rather than erroring.
 */
export async function transcribeBuffer(
  buffer: Buffer,
  filename: string,
  type: string,
  language?: string,
  /** Voice-activity spans in THIS buffer's own time base. Supplied by the
   *  browser (which has the PCM). Recovered words are only ever placed inside
   *  them, so a run of them can never be smeared across a music break. */
  speech?: Span[],
  /** Tail of the previous window's transcript, for continuity. */
  context?: string
): Promise<TranscriptionResult> {
  if (buffer.byteLength > MAX_BYTES) {
    throw new Error(
      `Audio is ${(buffer.byteLength / 1024 / 1024).toFixed(1)} MB, but OpenAI accepts a maximum of 25 MB. ` +
        `Use a shorter clip or a lower-bitrate file.`
    );
  }

  const langCode = toLangCode(language);

  const [timingRes, accurateRes] = await Promise.allSettled([
    callTimingModel(buffer, filename, type, langCode, context),
    DUAL
      ? callAccurateModel(buffer, filename, type, langCode, context)
      : Promise.resolve(''),
  ]);

  // A failure here used to vanish into allSettled, leaving the pipeline running
  // whisper-only while still reporting success. Capture it and hand it back.
  const accurateError =
    accurateRes.status === 'rejected'
      ? String(
          (accurateRes.reason as any)?.status
            ? `${ACCURATE_MODEL} HTTP ${(accurateRes.reason as any).status}: ${(accurateRes.reason as any)?.message || ''}`
            : (accurateRes.reason as any)?.message || accurateRes.reason
        ).slice(0, 300)
      : undefined;
  if (accurateError) console.error('[transcribe] ACCURATE MODEL FAILED —', accurateError);

  if (timingRes.status === 'rejected') {
    // No timings at all. If the accurate model worked we can still caption by
    // spreading its text across the clip; otherwise this is a hard failure.
    if (accurateRes.status === 'fulfilled' && accurateRes.value) {
      const words = tokenize(stripHallucinations(accurateRes.value));
      const approxDur = estimateDurationFromBytes(buffer.byteLength);
      const aligned = alignWords(words, [], 0, approxDur, speech).words;
      const caps = sanitizeCaptions(groupIntoCaptions(aligned));
      return buildResult(caps, language || 'unknown', approxDur, {
        source: 'accurate-only', whisperWords: 0, accurateWords: words.length,
        anchoredRatio: 0, recoveredWords: 0, accurateOk: true,
      });
    }
    throw timingRes.reason instanceof Error ? timingRes.reason : new Error(String(timingRes.reason));
  }

  const r = timingRes.value;
  const duration = r.duration || 0;
  const { kept, hard } = cleanSegments(r.segments);

  const inHard = (t: number) => hard.some((s) => t >= s.start - 0.05 && t <= s.end + 0.05);
  const timedWords: TimedWord[] = (r.words || [])
    .map((w) => ({ text: (w.word || '').trim(), start: w.start, end: w.end }))
    .filter((w) => w.text && isFinite(w.start) && isFinite(w.end))
    .filter((w) => !hard.length || !inHard((w.start + w.end) / 2));

  const accurateText =
    accurateRes.status === 'fulfilled' ? stripHallucinations(accurateRes.value || '') : '';
  const accurateWords = tokenize(accurateText).filter((w) => normToken(w));

  let alignedWords: AlignedWord[];
  let source: TranscriptionResult['meta']['source'];
  let anchoredRatio = 0;
  let recoveredWords = 0;

  if (accurateWords.length) {
    const res = alignWords(accurateWords, timedWords, 0, duration || undefined, speech);
    alignedWords = res.words;
    anchoredRatio = res.anchoredRatio;
    source = timedWords.length ? 'aligned' : 'accurate-only';
    // Step 3 — whisper heard it, the accurate model didn't, nothing covers it.
    if (res.orphans.length) {
      recoveredWords += res.orphans.length;
      alignedWords = alignedWords
        .concat(res.orphans.map((w) => ({ text: w.text, start: w.start, end: w.end, anchored: true })))
        .sort((a, b) => a.start - b.start);
    }
  } else {
    alignedWords = timedWords.map((w) => ({ text: w.text, start: w.start, end: w.end, anchored: true }));
    anchoredRatio = alignedWords.length ? 1 : 0;
    source = 'whisper-only';
  }

  // Step 4 — words present in whisper's SEGMENT text but missing from the track.
  const segRecovered = recoverFromSegments(alignedWords, kept, speech);
  if (segRecovered.length) {
    recoveredWords += segRecovered.length;
    alignedWords = alignedWords.concat(segRecovered).sort((a, b) => a.start - b.start);
  }

  // If everything failed, fall back to splitting the plain transcript text.
  if (!alignedWords.length) {
    const fallbackText = accurateText || (r.text || '').trim();
    const words = tokenize(fallbackText);
    if (words.length) {
      alignedWords = alignWords(words, [], 0, duration || estimateDurationFromBytes(buffer.byteLength), speech).words;
      source = 'accurate-only';
    }
  }

  const caps = sanitizeCaptions(groupIntoCaptions(alignedWords));

  return buildResult(caps, r.language || language || 'unknown', duration, {
    source,
    whisperWords: timedWords.length,
    accurateWords: accurateWords.length,
    anchoredRatio,
    recoveredWords,
    accurateOk: !accurateError && (!DUAL || accurateWords.length > 0),
    ...(accurateError ? { accurateError } : {}),
  });
}

function buildResult(
  caps: Caption[],
  language: string,
  duration: number,
  meta: TranscriptionResult['meta']
): TranscriptionResult {
  return {
    language,
    duration: duration || (caps.length ? caps[caps.length - 1].end : 0),
    text: caps.map((c) => c.text).join(' '),
    segments: caps.map((c, i) => ({ id: i, start: c.start, end: c.end, text: c.text, a: !!c.anchored })),
    meta,
  };
}

/** ~64 kbps mono MP3 → seconds. Only used when the timing model gave us nothing. */
function estimateDurationFromBytes(bytes: number): number {
  return Math.max(1, bytes / (64_000 / 8));
}

/**
 * whisper sometimes reports a word in a segment's TEXT but omits it from the
 * word-timestamp list (typical for quiet or fast speech). Those words used to
 * disappear entirely. Here we do a multiset difference per segment and drop the
 * missing words into the parts of that segment nothing covers yet.
 */
function recoverFromSegments(words: AlignedWord[], kept: SegSpan[], speech?: Span[]): AlignedWord[] {
  if (!kept.length) return [];
  const extra: AlignedWord[] = [];
  const MIN_HOLE = 0.35;
  const PAD = 0.06;

  for (const s of kept) {
    if (s.end - s.start < 0.15) continue;
    const segWords = tokenize(s.text);
    if (!segWords.length) continue;

    const inside = words
      .filter((w) => w.end > s.start && w.start < s.end)
      .map((w) => ({ start: Math.max(s.start, w.start - PAD), end: Math.min(s.end, w.end + PAD), text: w.text }))
      .sort((a, b) => a.start - b.start);

    // Which of the segment's own words are not on screen anywhere in its span?
    const have = new Map<string, number>();
    for (const w of inside) {
      const n = normToken(w.text);
      if (n) have.set(n, (have.get(n) || 0) + 1);
    }
    const missing: string[] = [];
    for (const w of segWords) {
      const n = normToken(w);
      const c = have.get(n) || 0;
      if (n && c > 0) have.set(n, c - 1);
      else missing.push(w);
    }
    if (!missing.length) continue;

    // Where is there room?
    const holes: Array<[number, number]> = [];
    let cursor = s.start;
    for (const w of inside) {
      if (w.start > cursor + MIN_HOLE) holes.push([cursor, w.start]);
      cursor = Math.max(cursor, w.end);
    }
    if (s.end > cursor + MIN_HOLE) holes.push([cursor, s.end]);
    if (!holes.length) continue;

    // Spread the missing words across the holes, weighted by hole length. Every
    // missing word is emitted — the last hole absorbs whatever is left.
    const totalHole = holes.reduce((a, h) => a + (h[1] - h[0]), 0) || 1;
    let wi = 0;
    for (let h = 0; h < holes.length && wi < missing.length; h++) {
      const isLast = h === holes.length - 1;
      const take = isLast
        ? missing.length - wi
        : Math.max(1, Math.round((missing.length * (holes[h][1] - holes[h][0])) / totalHole));
      const slice = missing.slice(wi, wi + take);
      wi += slice.length;
      if (!slice.length) continue;
      const [a, b] = holes[h];
      // Lay them over the parts of the hole that actually contain a voice, so a
      // recovered run is never stretched across a pause or a music break.
      for (const w of spreadWordsOverSpan(slice, a, b, speech)) {
        extra.push({ text: w.text, start: w.start, end: Math.max(w.start + 0.08, w.end), anchored: false });
      }
    }
  }
  return extra;
}

/* ── Export helpers ──────────────────────────────────────────────────────── */

/** Convert transcription segments to an SRT string. */
export function segmentsToSrt(segments: TranscriptSegment[]): string {
  const fmt = (t: number) => {
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = Math.floor(t % 60);
    const ms = Math.floor((t - Math.floor(t)) * 1000);
    const pad = (n: number, w = 2) => String(n).padStart(w, '0');
    return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
  };
  return segments
    .map((seg, i) => `${i + 1}\n${fmt(seg.start)} --> ${fmt(seg.end)}\n${seg.text}\n`)
    .join('\n');
}
