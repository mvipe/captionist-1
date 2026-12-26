/**
 * Small text jobs: Roman script and translation.
 *
 * gpt-4o (used before) costs far more per word and is switched off on
 * 14 Jan 2027. gpt-6-luna is OpenAI's named replacement. Only text that needs
 * work is sent, and as compact numbered lists rather than repeated JSON keys.
 */
import { scriptOf, transliterate } from './translit';

const MODEL = process.env.OPENAI_TEXT_MODEL || 'gpt-6-luna';

/** `fatal`: asking again cannot help (bad key, no credit, no access to the model). */
export class TextModelError extends Error {
  constructor(message: string, readonly fatal = false) { super(message); this.name = 'TextModelError'; }
}

/** What went wrong, in words the site owner can act on. */
function explain(status: number, code: string, message: string): TextModelError {
  if (status === 401) return new TextModelError('The OpenAI key was rejected. Check OPENAI_API_KEY.', true);
  if (code === 'insufficient_quota' || /quota|billing/i.test(message)) return new TextModelError('The OpenAI account is out of credit. Add credit in OpenAI billing.', true);
  if (status === 403 || status === 404) return new TextModelError(`This OpenAI key cannot use ${MODEL}. Allow it in the OpenAI project, or set OPENAI_TEXT_MODEL.`, true);
  if (status === 400) return new TextModelError(`OpenAI refused the request: ${message.slice(0, 140)}`, true);
  if (status === 429) return new TextModelError('OpenAI is limiting requests right now. Try again in a minute.');
  return new TextModelError(`OpenAI error ${status}. Try again in a minute.`);
}

async function askList(system: string, items: string[], plain = false): Promise<Array<string | undefined>> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new TextModelError('OPENAI_API_KEY is not set.', true);
  const res = await fetch(`${(process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '')}/chat/completions`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(25_000),
    body: JSON.stringify({
      model: MODEL,
      // Copying words into another script needs no reasoning. Left at the
      // model's default (medium) it is several times slower and costs more.
      ...(plain ? {} : { reasoning_effort: 'none' }),
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: `${system}\nThe input is a JSON object of numbered items. Return a JSON object with exactly the same keys, each mapped to its result string.` },
        { role: 'user', content: JSON.stringify(Object.fromEntries(items.map((t, i) => [i + 1, t]))) },
      ],
    }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    // A model set through OPENAI_TEXT_MODEL may not know this option.
    if (!plain && res.status === 400 && /reasoning/i.test(`${data?.error?.param} ${data?.error?.message}`)) return askList(system, items, true);
    throw explain(res.status, String(data?.error?.code || ''), String(data?.error?.message || ''));
  }
  const parsed = JSON.parse(data.choices?.[0]?.message?.content || '{}');
  // Matched by number, so a dropped or reordered item can never shift the rest.
  return items.map((_, i) => {
    const v = parsed[String(i + 1)];
    return typeof v === 'string' && v.trim() ? v.trim() : undefined;
  });
}

async function mapInBatches(system: string, items: string[], maxChars: number): Promise<Array<string | undefined>> {
  const batches: number[][] = [];
  let cur: number[] = []; let size = 0;
  items.forEach((t, i) => {
    if (cur.length && (size + t.length > maxChars || cur.length >= 60)) { batches.push(cur); cur = []; size = 0; }
    cur.push(i); size += t.length;
  });
  if (cur.length) batches.push(cur);

  const out: Array<string | undefined> = new Array(items.length);
  let firstError: unknown, dead = false;
  let next = 0;
  const worker = async () => {
    while (!dead && next < batches.length) {
      const ids = batches[next++];
      for (let attempt = 0; attempt < 2 && !dead; attempt++) {
        const todo = ids.filter((i) => out[i] === undefined);
        if (!todo.length) break;
        try { (await askList(system, todo.map((i) => items[i]))).forEach((v, k) => { out[todo[k]] = v; }); }
        catch (e) {
          firstError = firstError || (e instanceof TextModelError ? e : new TextModelError((e as any)?.name === 'TimeoutError' ? 'OpenAI took too long to answer. Try again.' : 'OpenAI could not be reached. Try again.'));
          if (e instanceof TextModelError && e.fatal) dead = true;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, batches.length) }, worker));
  if (firstError && out.every((v) => v === undefined)) throw firstError;
  return out;
}

/** Latin letters, digits, punctuation and emoji only. */
export const isLatin = (s: string) => !/[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F\u20A0-\u20CF\u2100-\u214F\s\p{Emoji}\u200D\uFE0F]/u.test(s || '');

const ROMAN = [
  'Write each item in Roman (Latin) letters. Change the script only: never translate, add or drop a word.',
  'Spell the way Indian creators type Hinglish: क्यों→kyun, है→hai, मैं→main, नहीं→nahi, और→aur.',
  'English words that were written in another script go back to normal English spelling: वीडियो→video, मार्केटिंग→marketing.',
  'Keep the same number of space-separated words in every item. Keep punctuation, numbers and emoji.',
].join(' ');

/** Sarvam's transliteration, for Indian scripts it supports. Undefined where it could not help. */
async function sarvamLines(items: string[]): Promise<Array<string | undefined>> {
  const key = process.env.SARVAM_API_KEY?.trim();
  const out: Array<string | undefined> = new Array(items.length);
  if (!key) return out;
  const ask = async (text: string, from: string) => {
    const res = await fetch('https://api.sarvam.ai/transliterate', {
      method: 'POST', headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({ input: text, source_language_code: from, target_language_code: 'en-IN' }),
    });
    const d: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Sarvam ${res.status}: ${d?.error?.message || 'request failed'}`);
    return String(d.transliterated_text || '').trim();
  };
  // Whole captions are packed into requests of up to 900 characters (limit 1000).
  const packs: Array<{ from: string; ids: number[]; size: number }> = [];
  items.forEach((t, i) => {
    const from = scriptOf(t); if (!from || t.length > 900) return;
    const last = packs[packs.length - 1];
    if (last && last.from === from && last.size + t.length + 1 <= 900) { last.ids.push(i); last.size += t.length + 1; }
    else packs.push({ from, ids: [i], size: t.length });
  });
  let next = 0, dead = false;
  const worker = async () => {
    while (!dead && next < packs.length) {
      const p = packs[next++];
      try {
        const parts = (await ask(p.ids.map((i) => items[i].replace(/\n/g, ' ')).join('\n'), p.from)).split('\n').map((x) => x.trim()).filter(Boolean);
        // Only trusted when every caption came back on its own line.
        if (parts.length === p.ids.length) p.ids.forEach((i, k) => { if (isLatin(parts[k])) out[i] = parts[k]; });
      } catch (e: any) { dead = true; console.error('[roman] sarvam:', e?.message || e); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, packs.length) }, worker));
  return out;
}

export interface RomanResult { lines: string[]; /** how the words were converted */ via: 'model' | 'sarvam' | 'rules' | 'none'; /** why the first choice was not used */ why?: string }

/**
 * Transliterate lines: OpenAI, then Sarvam, then built-in spelling rules. Each
 * step only gets the lines the one before could not do, so nothing is paid for
 * twice and there is always a result for Indian scripts.
 */
export async function romanizeLinesVia(lines: string[]): Promise<RomanResult> {
  const out = lines.map((l) => String(l ?? ''));
  const left = () => out.map((_, i) => i).filter((i) => out[i].trim() && !isLatin(out[i]));
  let todo = left(), via: RomanResult['via'] = 'none', why: string | undefined;
  if (!todo.length) return { lines: out, via };
  try {
    const res = await mapInBatches(ROMAN, todo.map((i) => out[i]), 2400);
    todo.forEach((i, k) => { if (res[k] && isLatin(res[k]!)) { out[i] = res[k]!; via = 'model'; } });
  } catch (e: any) { why = e?.message || 'OpenAI failed'; console.error('[roman] openai:', why); }
  todo = left();
  if (todo.length) {
    const res = await sarvamLines(todo.map((i) => out[i]));
    todo.forEach((i, k) => { if (res[k]) { out[i] = res[k]!; if (via === 'none') via = 'sarvam'; } });
    todo = left();
  }
  if (todo.length) {
    todo.forEach((i) => { out[i] = transliterate(out[i]); });
    if (via === 'none' && left().length < todo.length) via = 'rules';
  }
  // Urdu-type scripts leave vowels out, so no rule can spell them.
  if (via === 'none') throw new TextModelError(why || 'These captions could not be converted.', true);
  return { lines: out, via, why };
}

export const romanizeLines = async (lines: string[]) => (await romanizeLinesVia(lines)).lines;

/** Transliterate a word list, guaranteed to return one entry per word so that
 *  every word keeps its own timestamp. */
export async function romanizeWords(words: string[]): Promise<string[]> {
  const GROUP = 12;
  const groups: string[][] = [];
  for (let i = 0; i < words.length; i += GROUP) groups.push(words.slice(i, i + GROUP));
  const lines = await romanizeLines(groups.map((g) => g.join(' ')));
  const out: string[] = [];
  const retry: number[] = [];
  groups.forEach((g, gi) => {
    const parts = lines[gi].split(/\s+/).filter(Boolean);
    if (parts.length === g.length) out.push(...parts);
    else { g.forEach((w) => { if (!isLatin(w)) retry.push(out.length); out.push(w); }); }
  });
  if (retry.length) {
    const fixed = await romanizeLines(retry.map((i) => out[i]));
    retry.forEach((i, k) => { out[i] = fixed[k].replace(/\s+/g, '-'); });
  }
  return out;
}

/** Translate whole sentences (never 2-word fragments, which translate badly). */
export async function translateSentences(sentences: string[], target: string): Promise<string[]> {
  const res = await mapInBatches(
    `Translate each item into ${target}. The items are consecutive sentences from one spoken video, so use the others as context. ` +
    'Write natural spoken language for on-screen captions, not a literal version. Keep names, brands, numbers and emoji. No notes.',
    sentences, 3000,
  );
  return sentences.map((s, i) => res[i] || s);
}
