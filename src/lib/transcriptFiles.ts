import { strToU8, zipSync } from 'fflate';
import { paragraphs, type Seg } from './segments';

const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const transcriptTxt = (s: Seg[]) => paragraphs(s).map((p) => p.text).join('\n\n');
export const transcriptMd = (title: string, s: Seg[]) => `# ${title}\n\n${paragraphs(s).map((p) => `**${clock(p.start)}**  \n${p.text}`).join('\n\n')}\n`;

const x = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

/** A real .docx (Word, Google Docs, Pages) without pulling in a 20 MB library. */
export function transcriptDocx(title: string, s: Seg[]): Blob {
  const rtl = /[\u0590-\u08FF]/.test(s[0]?.text || '');
  const p = (runs: string, extra = '') => `<w:p><w:pPr>${extra}${rtl ? '<w:bidi/>' : ''}</w:pPr>${runs}</w:p>`;
  const body = [
    p(`<w:r><w:rPr><w:b/><w:bCs/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr><w:t>${x(title)}</w:t></w:r>`, '<w:spacing w:after="240"/>'),
    ...paragraphs(s).map((q) => p(
      `<w:r><w:rPr><w:color w:val="808080"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">${clock(q.start)}  </w:t></w:r>` +
      `<w:r><w:rPr>${rtl ? '<w:rtl/>' : ''}<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t xml:space="preserve">${x(q.text)}</w:t></w:r>`, '<w:spacing w:after="160" w:line="300" w:lineRule="auto"/>')),
  ].join('');
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const zip = zipSync({
    '[Content_Types].xml': strToU8(`${H}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
    '_rels/.rels': strToU8(`${H}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`${H}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1200" w:right="1200" w:bottom="1200" w:left="1200" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr></w:body></w:document>`),
  });
  return new Blob([zip as any], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
