import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/session';
import { getOpenAI } from '@/lib/openai';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Model used for transliteration. gpt-4o is materially better than -mini at
 *  natural Roman-Hindi/Indic spelling ("क्यों" -> "kyun", not "kyon"). */
const ROMANIZE_MODEL = process.env.OPENAI_ROMANIZE_MODEL || 'gpt-4o';

const SYSTEM = [
  'You transliterate text from any script into the Roman (Latin) alphabet.',
  'RULES:',
  '1. Keep the SAME words and meaning — only change the script. Never translate.',
  '   Hindi "नमस्ते दोस्तों, आज हम सीखेंगे" -> "Namaste doston, aaj hum seekhenge".',
  '2. Use natural, widely-used romanization the way Indian creators actually write',
  '   (Hinglish): "क्यों"->"kyun", "है"->"hai", "और"->"aur", "मैं"->"main".',
  '3. Keep any text that is ALREADY in Latin script exactly as-is (English words,',
  '   brand names, numbers, emojis, punctuation all unchanged).',
  '4. Preserve punctuation and capitalisation of sentence starts.',
].join(' ');

const isLatin = (s: string) => !/[^\u0000-ɏ -⁯℀-⅏\s\p{Emoji}]/u.test(s || '');

/**
 * Transliterate caption lines from their native script into Roman (Latin)
 * letters — same words, different script. Returns { roman: string[] } aligned
 * 1:1 with the input lines.
 *
 * Robustness: lines are sent as {id,text} pairs and matched back BY ID, so a
 * model that drops, reorders or merges a line can never silently shift every
 * caption. Only the specific lines the model failed to return fall back to their
 * native text; everything else is transliterated.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { lines } = (await req.json()) as { lines: string[] };
    if (!Array.isArray(lines) || lines.length === 0) {
      return NextResponse.json({ error: 'lines[] required' }, { status: 400 });
    }

    const openai = getOpenAI();
    const roman: string[] = new Array(lines.length);

    // Lines already in Latin need no model call — fill them in directly.
    const todo: Array<{ id: number; text: string }> = [];
    lines.forEach((text, id) => {
      const t = String(text ?? '');
      if (!t.trim() || isLatin(t)) roman[id] = t;
      else todo.push({ id, text: t });
    });

    const CHUNK = 30;
    for (let i = 0; i < todo.length; i += CHUNK) {
      const chunk = todo.slice(i, i + CHUNK);

      const run = async () => {
        const resp = await openai.chat.completions.create({
          model: ROMANIZE_MODEL,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: SYSTEM },
            {
              role: 'user',
              content:
                'Transliterate each item\'s "text" to Roman script. Return ONLY ' +
                '{"items":[{"id":number,"roman":string}]} covering every id below, same ids:\n' +
                JSON.stringify(chunk),
            },
          ],
        });
        const parsed = JSON.parse(resp.choices[0].message.content || '{}');
        const items: Array<{ id: number; roman: string }> = parsed.items || [];
        const map = new Map<number, string>();
        for (const it of items) if (it && typeof it.id === 'number') map.set(it.id, String(it.roman ?? ''));
        return map;
      };

      let map = new Map<number, string>();
      for (let attempt = 0; attempt < 2; attempt++) {
        try { map = await run(); if (map.size) break; }
        catch (e) { if (attempt === 1) console.error('[romanize] chunk failed:', (e as any)?.message); }
      }

      // Fill from the model where we got it; fall back to native ONLY per-line.
      for (const { id, text } of chunk) {
        const r = map.get(id);
        roman[id] = r && r.trim() ? r : text;
      }
    }

    // Safety: no undefined holes.
    for (let i = 0; i < roman.length; i++) if (roman[i] == null) roman[i] = String(lines[i] ?? '');

    return NextResponse.json({ roman });
  } catch (e: any) {
    console.error('[romanize] error:', e?.message);
    return NextResponse.json({ error: e?.message || 'Romanize failed' }, { status: 500 });
  }
}
