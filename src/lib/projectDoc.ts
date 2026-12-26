/**
 * How a project is stored.
 *
 * Captions, styles and per-word styles are saved together as one JSON string.
 * Firestore cannot store lists inside lists (word timings) and refuses a
 * document with more than 40 000 indexed fields, which per-word styles on a
 * long video would reach. Projects saved in the old layout still open.
 */
export interface EditorState { segments: any[]; style?: any; wordStyles?: any }

const MAX = 950_000; // Firestore's document limit is 1 MiB

export function packEditor(e: EditorState): { editor: string } {
  const editor = JSON.stringify({ v: 2, segments: e.segments, style: e.style, wordStyles: e.wordStyles });
  if (Buffer.byteLength(editor) > MAX) throw Object.assign(new Error('This project has too many captions to save. Split the video into two projects.'), { status: 413 });
  return { editor };
}

export function unpackProject(id: string, d: any) {
  const { editor, ...rest } = d;
  if (typeof editor !== 'string') return { id, ...rest };
  try {
    const e = JSON.parse(editor);
    return { id, ...rest, transcript: { text: '', segments: e.segments || [] }, style: e.style, wordStyles: e.wordStyles };
  } catch { return { id, ...rest }; }
}

export function cleanSegments(raw: any): any[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 20000).map((s, i) => {
    const out: any = { id: Number.isFinite(s?.id) ? s.id : i + 1, start: Math.max(0, Number(s?.start) || 0), end: Math.max(0, Number(s?.end) || 0), text: String(s?.text ?? '').slice(0, 1000) };
    if (Array.isArray(s?.wt) && s.wt.every((w: any) => Array.isArray(w) && w.length === 2 && w.every(Number.isFinite))) out.wt = s.wt;
    if (s?.style && typeof s.style === 'object') out.style = s.style;
    if (s?.lines > 1) out.lines = Math.min(6, Math.floor(s.lines));
    return out;
  }).filter((s) => s.text.trim() && s.end > s.start);
}
