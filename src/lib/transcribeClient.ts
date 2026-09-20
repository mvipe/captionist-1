'use client';

/**
 * Shared client-side transcription orchestration.
 *
 * Used by BOTH the upload flow (Uploader) and the editor's "Re-caption" button,
 * so the exact same pipeline runs everywhere.
 *
 * Passes
 * ──────
 *  1. MAIN — short windows (45 s, 3 s of context audio on BOTH sides), each
 *     transcribed by two models and aligned server-side. Windows run IN ORDER so
 *     each one receives the tail of the previous window's transcript as context;
 *     that keeps names, spelling and sentence flow consistent and stops the
 *     models guessing at window edges.
 *
 *  2. GAP FILL — every uncaptioned stretch is re-transcribed, whether or not the
 *     voice detector thinks there is speech in it. Trusting the detector to
 *     decide *whether to look* meant one detector miss left a vacant stretch on
 *     the timeline; now it only decides where recovered words are *placed*.
 *
 *  3. RE-SYNC — captions whose timing was interpolated rather than measured get
 *     re-transcribed in short windows and replaced, but only when the new result
 *     is well anchored AND says substantially the same thing, so a re-sync can
 *     never rewrite correct text.
 *
 * Nothing is ever discarded for overlapping in time — only verbatim duplicates.
 */
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage, auth } from '@/lib/firebaseClient';
import { extractAudioChunks, encodePcmRange, speechRegions, spansInWindow } from '@/lib/audioExtract';
import { normToken, dominantScript } from '@/lib/align';
import {
  Caption,
  Span,
  clipToWindow,
  coverageReport,
  mergeCaptions,
  mergeSpans,
  replaceSpan,
  sanitizeCaptions,
  suspectSpans,
} from '@/lib/captions';

export type { Caption } from '@/lib/captions';

export interface TranscribeResult {
  segments: Caption[];
  language: string;
  duration: number;
  coverage: {
    /** 0..1 — share of detected speech that ended up with a caption. */
    ratio: number;
    /** 0..1 — share of captions whose timing was MEASURED, not interpolated. */
    anchoredRatio: number;
    speechSeconds: number;
    coveredSeconds: number;
    holes: Span[];
    looseSpans: Span[];
    requests: number;
    /** false when the accurate model failed — the transcript is whisper-only
     *  and WILL be less accurate. Surfaced so it can never fail silently. */
    accurateOk: boolean;
    accurateError?: string;
  };
}

/* ── Tunables ────────────────────────────────────────────────────────────── */

/** Windows run in order so each can use the previous one's text as context.
 *  Very long videos give that up for speed. */
const SEQUENTIAL_WINDOW_LIMIT = 30;
const LONG_VIDEO_CONCURRENCY = 3;

/** Gap filling is deliberately aggressive: cost is per second of audio, and a
 *  missing caption is the thing being fixed. */
const MIN_GAP = 1.2;
const JOIN_GAPS = 1.0;
const GAP_PAD = 1.0;
const MIN_GAP_WINDOW = 4;
const MAX_GAP_WINDOW = 25;
const MAX_GAP_REQUESTS = 80;
const GAP_ROUNDS = 3;

const RESYNC_MIN_SPAN = 2.5;
const RESYNC_PAD = 1.0;
const RESYNC_MIN_WINDOW = 5;
const RESYNC_MAX_WINDOW = 20;
const MAX_RESYNC_REQUESTS = 25;
/** A re-sync result must be this well anchored to be trusted… */
const RESYNC_MIN_ANCHORED = 0.45;
/** …and must be saying the same thing, so it only fixes TIMING, never text. */
const RESYNC_MIN_SIMILARITY = 0.6;

/* ── Helpers ─────────────────────────────────────────────────────────────── */

const authHeaders = async () => ({
  Authorization: `Bearer ${await auth.currentUser!.getIdToken()}`,
  'Content-Type': 'application/json',
});

const parseJson = async (res: Response) => {
  const raw = await res.text();
  try { return raw ? JSON.parse(raw) : {}; }
  catch { return { error: raw?.slice(0, 200) || `Request failed (${res.status})` }; }
};

interface WindowResult {
  segments: Caption[];
  text: string;
  language?: string;
  duration?: number;
  anchoredRatio: number;
  accurateOk: boolean;
  accurateError?: string;
}

async function transcribeBlob(
  blob: Blob,
  path: string,
  language: string,
  speech: Span[],
  context: string,
  attempt = 0
): Promise<WindowResult> {
  try {
    const aref = storageRef(storage, path);
    await uploadBytes(aref, blob, { contentType: 'audio/mpeg' });
    const audioUrl = await getDownloadURL(aref);
    const res = await fetch('/api/transcribe-chunk', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ audioUrl, language, speech, context }),
    });
    const data = await parseJson(res);
    if (!res.ok) {
      if (res.status === 401 || res.status === 402) throw new Error(data.error || `Request failed (${res.status})`);
      throw Object.assign(new Error(data.error || `Transcription failed (${res.status})`), { retryable: true });
    }
    const segments: Caption[] = ((data.segments || []) as any[])
      .filter((s) => s && s.text && String(s.text).trim())
      .map((s) => ({
        start: Number(s.start) || 0,
        end: Number(s.end) || 0,
        text: String(s.text).trim(),
        anchored: !!s.a,
      }));
    return {
      segments,
      text: String(data.text || segments.map((s) => s.text).join(' ')),
      language: data.language,
      duration: data.duration,
      anchoredRatio: Number(data.meta?.anchoredRatio) || 0,
      accurateOk: data.meta ? data.meta.accurateOk !== false : true,
      accurateError: data.meta?.accurateError,
    };
  } catch (e: any) {
    if (attempt < 1 && e?.retryable !== false) {
      await new Promise((r) => setTimeout(r, 1200));
      return transcribeBlob(blob, path, language, speech, context, attempt + 1);
    }
    throw e;
  }
}

async function pool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
  onSettled?: () => void
): Promise<Array<{ ok: true; value: R } | { ok: false; error: any }>> {
  const out = new Array<{ ok: true; value: R } | { ok: false; error: any }>(items.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      try { out[i] = { ok: true, value: await fn(items[i], i) }; }
      catch (error) { out[i] = { ok: false, error }; }
      onSettled?.();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function spansToWindows(
  spans: Span[],
  totalDur: number,
  { join, pad, min, max }: { join: number; pad: number; min: number; max: number }
): Span[] {
  const joined = mergeSpans(spans.map(([a, b]) => [a, b] as Span), join);
  const windows: Span[] = [];
  for (const [a, b] of joined) {
    let from = Math.max(0, a - pad);
    let to = Math.min(totalDur, b + pad);
    if (to - from < min) {
      const grow = (min - (to - from)) / 2;
      from = Math.max(0, from - grow);
      to = Math.min(totalDur, to + grow);
    }
    while (to - from > max) {
      windows.push([from, from + max]);
      from = from + max - 1;
    }
    if (to > from) windows.push([from, to]);
  }
  return windows;
}

/**
 * Every uncaptioned stretch, WITHOUT consulting the voice detector.
 *
 * The detector is good but not perfect, and when it was the gatekeeper a single
 * miss meant a stretch was never even looked at — which is what a vacant block
 * on the timeline actually is. Re-transcribing a genuinely silent gap costs one
 * cheap request and returns nothing; missing real speech costs the user.
 */
function captionGaps(caps: Caption[], totalDur: number, minGap: number): Span[] {
  const gaps: Span[] = [];
  let cursor = 0;
  for (const c of caps) {
    if (c.start - cursor >= minGap) gaps.push([cursor, c.start]);
    cursor = Math.max(cursor, c.end);
  }
  if (totalDur - cursor >= minGap) gaps.push([cursor, totalDur]);
  return gaps;
}

/** Multiset token overlap, 0..1 — used so a re-sync can only fix timing. */
function similarity(a: string, b: string): number {
  const ta = a.split(/\s+/).map(normToken).filter(Boolean);
  const tb = b.split(/\s+/).map(normToken).filter(Boolean);
  if (!ta.length || !tb.length) return 0;
  const have = new Map<string, number>();
  for (const t of ta) have.set(t, (have.get(t) || 0) + 1);
  let hit = 0;
  for (const t of tb) {
    const n = have.get(t) || 0;
    if (n > 0) { have.set(t, n - 1); hit++; }
  }
  return hit / Math.max(ta.length, tb.length);
}

const capsText = (caps: Caption[]) => caps.map((c) => c.text).join(' ');
const tail = (s: string, n = 400) => {
  const t = (s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(-n) : t;
};

/* ── Main entry point ────────────────────────────────────────────────────── */

export async function transcribeVideo(
  file: File,
  base: string,
  language: string,
  onProgress?: (label: string) => void
): Promise<TranscribeResult> {
  // "hi-latn" = transcribe as Hindi, then write it in ROMAN script (Hinglish).
  // This is what Indian creators actually publish — "aaj ke is video mein" reads
  // right, "आज के इस वीडियो में" does not, even though both are correct.
  const wantRoman = /-latn$/i.test(language || '');
  const askLanguage = wantRoman ? language.replace(/-latn$/i, '') : (language || 'auto');

  const { chunks, pcm, sampleRate, durationSec, windowSeconds } = await extractAudioChunks(file, onProgress);

  onProgress?.('Analysing audio…');
  const speech = speechRegions(pcm, sampleRate);

  let pinnedLanguage = askLanguage || 'auto';
  let detectedLang = askLanguage || 'auto';
  let totalDur = durationSec || 0;
  let requests = 0;
  let accurateOk = true;
  let accurateError: string | undefined;

  const noteAccurate = (r: { accurateOk: boolean; accurateError?: string }) => {
    if (!r.accurateOk) {
      accurateOk = false;
      if (!accurateError) accurateError = r.accurateError || 'accurate model unavailable';
    }
  };

  const windowSpeech = (from: number, to: number) => spansInWindow(speech, from, to);

  /* ── Pass 1: main windows, in order, with rolling context ──────────────── */

  const collected: Caption[][] = chunks.map(() => []);
  let rollingText = '';

  const takeOwned = (index: number, segs: Caption[]) => {
    const c = chunks[index];
    const shifted = segs.map((s) => ({
      start: s.start + c.offsetSec,
      end: s.end + c.offsetSec,
      text: s.text,
      anchored: s.anchored,
    }));
    collected[index] = clipToWindow(
      shifted,
      c.isFirst ? 0 : c.windowStartSec,
      c.isLast ? Number.POSITIVE_INFINITY : c.windowEndSec
    );
  };

  const runWindow = async (index: number, context: string) => {
    const c = chunks[index];
    const r = await transcribeBlob(
      c.blob,
      `${base}-w${index}.mp3`,
      pinnedLanguage,
      windowSpeech(c.offsetSec, c.offsetSec + c.durationSec),
      context
    );
    requests++;
    noteAccurate(r);
    if (r.language && r.language !== 'unknown') {
      if (detectedLang === 'auto' || !detectedLang) detectedLang = r.language;
      if (pinnedLanguage === 'auto') {
        // Guard against the English→Devanagari disaster: if the model actually
        // WROTE in Latin script, the audio is English regardless of what
        // whisper's language field guessed (it says "hindi" for a lot of
        // Indian-accented English). Trust the script we can see.
        const script = dominantScript(r.text || r.segments.map((s) => s.text).join(' '));
        if (script === 'latin') { pinnedLanguage = 'en'; detectedLang = 'english'; }
        else pinnedLanguage = r.language;
      }
    }
    totalDur = Math.max(totalDur, c.windowEndSec);
    takeOwned(index, r.segments);
    return r;
  };

  const sequential = chunks.length <= SEQUENTIAL_WINDOW_LIMIT;
  if (sequential) {
    for (let i = 0; i < chunks.length; i++) {
      onProgress?.(chunks.length > 1 ? `Transcribing ${i + 1}/${chunks.length}…` : 'Transcribing…');
      try {
        const r = await runWindow(i, rollingText);
        rollingText = tail(r.text);
      } catch (e: any) {
        if (i === 0) throw e; // nothing will work — surface it
        console.warn(`[transcribe] window ${i} failed:`, e?.message || e);
      }
    }
  } else {
    // Very long video: the first window still runs alone to pin the language,
    // then the rest run several at a time using the most recent text as context.
    onProgress?.(`Transcribing 1/${chunks.length}…`);
    const first = await runWindow(0, '');
    rollingText = tail(first.text);

    let done = 1;
    const results = await pool(
      chunks.slice(1).map((_, i) => i + 1),
      LONG_VIDEO_CONCURRENCY,
      async (index) => {
        const r = await runWindow(index, rollingText);
        rollingText = tail(r.text);
        return r;
      },
      () => { done++; onProgress?.(`Transcribing ${Math.min(done, chunks.length)}/${chunks.length}…`); }
    );
    const failures = results.filter((r) => !r.ok);
    if (failures.length === results.length && results.length) {
      const f = failures[0] as { ok: false; error: any };
      throw f.error instanceof Error ? f.error : new Error(String(f.error));
    }
    failures.forEach((f) => console.warn('[transcribe] window failed:', (f as any).error?.message));
  }

  let captions = sanitizeCaptions(collected.flat());
  if (!totalDur) totalDur = captions.length ? captions[captions.length - 1].end : 0;

  if (!accurateOk) {
    console.error(
      '[transcribe] ⚠️  The accurate model (gpt-4o-transcribe) did not run — this transcript is ' +
        'whisper-only and will be noticeably worse. Reason: ' + accurateError
    );
  }

  /* ── Pass 2: gap filling (captions that are MISSING) ───────────────────── */

  let gapRequests = 0;

  try {
    for (let round = 0; round < GAP_ROUNDS; round++) {
      const gaps = captionGaps(captions, totalDur, MIN_GAP);
      if (!gaps.length) break;

      const budget = Math.max(0, MAX_GAP_REQUESTS - gapRequests);
      const windows = spansToWindows(gaps, totalDur, {
        join: JOIN_GAPS, pad: GAP_PAD, min: MIN_GAP_WINDOW, max: MAX_GAP_WINDOW,
      }).slice(0, budget);
      if (!windows.length) break;

      let done = 0;
      const results = await pool(
        windows,
        3,
        async ([from, to], i) => {
          const before = captions.filter((c) => c.end <= from).slice(-4);
          const blob = await encodePcmRange(pcm, from, to);
          const r = await transcribeBlob(
            blob,
            `${base}-fill-${round}-${i}.mp3`,
            pinnedLanguage,
            windowSpeech(from, to),
            tail(capsText(before), 250)
          );
          return { from, to, r };
        },
        () => { done++; onProgress?.(`Filling missing captions ${done}/${windows.length}…`); }
      );
      gapRequests += windows.length;
      requests += windows.length;

      let added = 0;
      for (const res of results) {
        if (!res.ok) { console.warn('[transcribe] gap window failed:', res.error?.message || res.error); continue; }
        const { from, to, r } = res.value;
        noteAccurate(r);
        const shifted = r.segments.map((s) => ({
          start: s.start + from, end: s.end + from, text: s.text, anchored: s.anchored,
        }));
        const kept: Caption[] = [];
        for (const [a, b] of gaps) {
          if (b <= from || a >= to) continue;
          kept.push(...clipToWindow(shifted, a - 0.2, b + 0.2));
        }
        const before = captions.length;
        captions = mergeCaptions(captions, kept);
        added += captions.length - before;
      }

      captions = sanitizeCaptions(captions);
      if (!added) break;
    }
  } catch (e) {
    console.warn('[transcribe] gap pass skipped:', e);
  }

  /* ── Pass 3: re-sync (captions present but WRONGLY TIMED) ──────────────── */

  let resyncRequests = 0;
  let resynced = 0;

  try {
    const suspects = suspectSpans(captions, { minSpan: RESYNC_MIN_SPAN });
    if (suspects.length) {
      const windows = spansToWindows(suspects, totalDur, {
        join: 1.5, pad: RESYNC_PAD, min: RESYNC_MIN_WINDOW, max: RESYNC_MAX_WINDOW,
      }).slice(0, MAX_RESYNC_REQUESTS);

      let done = 0;
      const results = await pool(
        windows,
        3,
        async ([from, to], i) => {
          const before = captions.filter((c) => c.end <= from).slice(-4);
          const blob = await encodePcmRange(pcm, from, to);
          const r = await transcribeBlob(
            blob,
            `${base}-sync-${i}.mp3`,
            pinnedLanguage,
            windowSpeech(from, to),
            tail(capsText(before), 250)
          );
          return { from, to, r };
        },
        () => { done++; onProgress?.(`Re-syncing captions ${done}/${windows.length}…`); }
      );
      resyncRequests = windows.length;
      requests += windows.length;

      for (const res of results) {
        if (!res.ok) { console.warn('[transcribe] re-sync window failed:', res.error?.message || res.error); continue; }
        const { from, to, r } = res.value;
        noteAccurate(r);
        if (r.anchoredRatio < RESYNC_MIN_ANCHORED || !r.segments.length) continue;

        const shifted = r.segments.map((s) => ({
          start: s.start + from, end: s.end + from, text: s.text, anchored: s.anchored,
        }));
        for (const [a, b] of suspects) {
          if (b <= from || a >= to) continue;
          const incoming = clipToWindow(shifted, a - 0.1, b + 0.1);
          if (!incoming.length) continue;
          const outgoing = captions.filter((c) => {
            const mid = (c.start + c.end) / 2;
            return mid >= a - 0.1 && mid <= b + 0.1;
          });
          // Only accept a replacement that says the same thing — this pass
          // exists to correct TIMING, never to rewrite words that were right.
          if (similarity(capsText(outgoing), capsText(incoming)) < RESYNC_MIN_SIMILARITY) continue;
          captions = replaceSpan(captions, a - 0.1, b + 0.1, incoming);
          resynced++;
        }
      }
      captions = sanitizeCaptions(captions);
    }
  } catch (e) {
    console.warn('[transcribe] re-sync pass skipped:', e);
  }

  /* ── Report ────────────────────────────────────────────────────────────── */

  captions = sanitizeCaptions(captions);
  const report = coverageReport(speech, captions);
  const anchoredCount = captions.filter((c) => c.anchored).length;
  const anchoredRatio = captions.length ? anchoredCount / captions.length : 1;
  const looseSpans = suspectSpans(captions, { minSpan: RESYNC_MIN_SPAN });
  const remainingGaps = captionGaps(captions, totalDur, 2.0);

  console.info(
    `[transcribe] ${captions.length} captions · language=${detectedLang} · window=${windowSeconds}s · ` +
      `mode=${sequential ? 'sequential+context' : 'parallel'} · requests=${requests} ` +
      `(gap-fill ${gapRequests}, re-sync ${resyncRequests}/${resynced} applied)\n` +
      `[transcribe] accurate model: ${accurateOk ? 'OK' : 'FAILED — ' + accurateError}\n` +
      `[transcribe] speech ${report.speechSeconds.toFixed(1)}s · captioned ${report.coveredSeconds.toFixed(1)}s ` +
      `(${Math.round(report.ratio * 100)}%) · measured timing on ${Math.round(anchoredRatio * 100)}% of captions`
  );
  if (remainingGaps.length) {
    console.warn(
      '[transcribe] GAPS ≥2s WITH NO CAPTION:',
      remainingGaps.map(([a, b]) => `${a.toFixed(1)}s→${b.toFixed(1)}s`).join(', ')
    );
  }
  if (looseSpans.length) {
    console.warn(
      '[transcribe] TIMING INTERPOLATED (may drift slightly):',
      looseSpans.map(([a, b]) => `${a.toFixed(1)}s→${b.toFixed(1)}s`).join(', ')
    );
  }

  /* ── Optional: convert the finished captions to Roman script ──────────── */
  if (wantRoman && captions.length) {
    try {
      onProgress?.('Converting to Roman script…');
      const res = await fetch('/api/romanize', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ lines: captions.map((c) => c.text) }),
      });
      const data = await parseJson(res);
      if (res.ok && Array.isArray(data.roman) && data.roman.length === captions.length) {
        captions = captions.map((c, i) => ({
          ...c,
          text: String(data.roman[i] || c.text).trim() || c.text,
        }));
        detectedLang = `${askLanguage}-latn`;
      } else {
        console.warn('[transcribe] romanize skipped:', data?.error || 'bad response');
      }
    } catch (e) {
      console.warn('[transcribe] romanize failed:', e);
    }
  }

  return {
    segments: captions,
    language: detectedLang,
    duration: totalDur,
    coverage: {
      ratio: report.ratio,
      anchoredRatio,
      speechSeconds: report.speechSeconds,
      coveredSeconds: report.coveredSeconds,
      holes: report.holes,
      looseSpans,
      requests,
      accurateOk,
      ...(accurateError ? { accurateError } : {}),
    },
  };
}
