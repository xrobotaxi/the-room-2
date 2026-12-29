// Builds real Word (.docx), PDF, Excel (.xlsx), CSV, Markdown and text files from plain content, with no outside libraries.
// An AI that cannot run code sends the content; the site writes the file. Word and Excel files are zip packages of XML,
// so a small zip writer lives here too. Everything is built in memory and returned as a Buffer.
import zlib from 'node:zlib';

export class MakeError extends Error { constructor(message) { super(message); this.name = 'MakeError'; } }
const bad = (m) => { throw new MakeError(m); };

// ---------- zip ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(entries) {
  const parts = [], central = []; let offset = 0;
  for (const [name, content] of entries) {
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8'), data = zlib.deflateRawSync(raw), n = Buffer.from(name, 'utf8'), crc = crc32(raw);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8); h.writeUInt32LE(0x21, 10); // 1980-01-01
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    parts.push(h, n, data);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10); c.writeUInt32LE(0x21, 12);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, n); offset += h.length + n.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

// ---------- text to blocks (a light Markdown) ----------
// Blocks: {t:'h', level 1-3, runs} {t:'p', runs} {t:'li', n (number or 0), runs} {t:'table', rows:[[runs]]} {t:'hr'}. Runs: [{s, b, i}].
export function runsOf(text) {
  const out = []; const re = /\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|`([^`]+)`/g; let last = 0, m;
  const s = String(text);
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ s: s.slice(last, m.index) });
    if (m[1] != null || m[2] != null) out.push({ s: m[1] ?? m[2], b: true }); else if (m[3] != null) out.push({ s: m[3], i: true }); else out.push({ s: m[4] });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ s: s.slice(last) });
  return out.length ? out : [{ s: '' }];
}
export function blocksOf(content) {
  const lines = String(content).replace(/\r\n?/g, '\n').split('\n'), blocks = []; let para = [];
  const flush = () => { if (para.length) blocks.push({ t: 'p', runs: runsOf(para.join(' ')) }); para = []; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], line = l.trim();
    if (!line) { flush(); continue; }
    let m;
    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) { flush(); blocks.push({ t: 'h', level: Math.min(3, m[1].length), runs: runsOf(m[2].replace(/\s*#+\s*$/, '')) }); continue; }
    if (/^([-*_])\1{2,}$/.test(line)) { flush(); blocks.push({ t: 'hr' }); continue; }
    if ((m = line.match(/^[-*+•]\s+(.*)$/))) { flush(); blocks.push({ t: 'li', n: 0, runs: runsOf(m[1]) }); continue; }
    if ((m = line.match(/^(\d{1,3})[.)]\s+(.*)$/))) { flush(); blocks.push({ t: 'li', n: Number(m[1]), runs: runsOf(m[2]) }); continue; }
    if (line.startsWith('|') && line.endsWith('|') && line.length > 2) {
      flush(); const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (cells.length > 40 || rows.length >= 500) bad('A table can have 40 columns and 500 rows at most.');
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells.map(runsOf));
        i++;
      }
      i--; if (rows.length) blocks.push({ t: 'table', rows }); continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
}
const plain = (runs) => runs.map((r) => r.s).join('');

// ---------- Word ----------
const wRuns = (runs, base = '') => runs.map((r) => `<w:r><w:rPr>${base}${r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(r.s)}</w:t></w:r>`).join('');
export function docx({ title, content }) {
  const body = [];
  if (title) body.push(`<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>${wRuns([{ s: title }])}</w:p>`);
  for (const b of blocksOf(content)) {
    if (b.t === 'h') body.push(`<w:p><w:pPr><w:pStyle w:val="Heading${b.level}"/></w:pPr>${wRuns(b.runs)}</w:p>`);
    else if (b.t === 'p') body.push(`<w:p>${wRuns(b.runs)}</w:p>`);
    else if (b.t === 'li') body.push(`<w:p><w:pPr><w:spacing w:after="60"/><w:ind w:left="540" w:hanging="300"/></w:pPr>${wRuns([{ s: b.n ? b.n + '.\t' : '•\t' }])}${wRuns(b.runs)}</w:p>`);
    else if (b.t === 'hr') body.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr></w:pPr></w:p>');
    else if (b.t === 'table') {
      const cols = Math.max(...b.rows.map((r) => r.length)), w = Math.floor(9360 / cols);
      body.push(`<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="999999"/>`).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${'<w:gridCol w:w="' + w + '"/>'.repeat(cols)}</w:tblGrid>${b.rows.map((r, ri) => `<w:tr>${Array.from({ length: cols }, (_, ci) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${ri === 0 ? '<w:shd w:val="clear" w:color="auto" w:fill="E8EAF0"/>' : ''}</w:tcPr><w:p>${wRuns(r[ci] || [{ s: '' }], ri === 0 ? '<w:b/>' : '')}</w:p></w:tc>`).join('')}</w:tr>`).join('')}</w:tbl><w:p/>`);
    }
  }
  if (!body.length) bad('There is no content to put in the file.');
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const style = (id, name, size, extra = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/>${extra}</w:rPr></w:style>`;
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['word/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${ns}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${style('Title', 'Title', 44)}${style('Heading1', 'heading 1', 32)}${style('Heading2', 'heading 2', 26)}${style('Heading3', 'heading 3', 23)}</w:styles>`],
    ['word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${ns}><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`],
  ]);
}

// ---------- Excel ----------
const colName = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
export function sheetsOf(input) {
  const sheets = Array.isArray(input) ? input : [];
  if (!sheets.length) bad('Give at least one sheet: {name, rows}, where rows is a list of rows and each row is a list of cells.');
  if (sheets.length > 20) bad('At most 20 sheets.');
  return sheets.map((s, i) => {
    const rows = Array.isArray(s?.rows) ? s.rows : bad(`Sheet ${i + 1} needs rows: a list of rows, each a list of cells.`);
    if (rows.length > 20000) bad('At most 20,000 rows per sheet.');
    const name = String(s?.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || `Sheet${i + 1}`;
    return { name, rows: rows.map((r) => (Array.isArray(r) ? r : [r]).slice(0, 200).map((c) => (c == null ? '' : typeof c === 'number' || typeof c === 'boolean' ? c : String(c).slice(0, 32000)))) };
  });
}
export function xlsx({ sheets }) {
  const sh = sheetsOf(sheets), used = new Set();
  sh.forEach((s) => { let n = s.name, k = 2; while (used.has(n.toLowerCase())) n = s.name.slice(0, 28) + ' ' + k++; s.name = n; used.add(n.toLowerCase()); });
  const sheetXml = (s) => {
    const widths = []; s.rows.slice(0, 200).forEach((r) => r.forEach((c, ci) => { widths[ci] = Math.max(widths[ci] || 8, Math.min(60, String(c).length + 2)); }));
    const rows = s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
      const ref = colName(ci) + (ri + 1), st = ri === 0 ? ' s="1"' : '';
      if (c === '') return '';
      if (typeof c === 'number') return Number.isFinite(c) ? `<c r="${ref}"${st}><v>${c}</v></c>` : '';
      if (typeof c === 'boolean') return `<c r="${ref}"${st} t="b"><v>${c ? 1 : 0}</v></c>`;
      if (c.startsWith('=') && c.length > 1) return `<c r="${ref}"${st}><f>${esc(c.slice(1))}</f></c>`;
      if (/^-?\d+(\.\d+)?$/.test(c) && c.length < 16 && !/^0\d/.test(c)) return `<c r="${ref}"${st}><v>${c}</v></c>`;
      return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${esc(c)}</t></is></c>`;
    }).join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData></worksheet>`;
  };
  return zip([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sh.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sh.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sh.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sh.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EAF0"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ...sh.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]);
}
export const csv = ({ sheets }) => Buffer.from('﻿' + sheetsOf(sheets)[0].rows.map((r) => r.map((c) => { const s = String(c); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n') + '\r\n', 'utf8');

// ---------- PDF ----------
// Standard Helvetica fonts (built into every PDF reader), so nothing is embedded. Widths are in 1/1000 em for ASCII 32-126.
const HW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const BW = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const CP1252 = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
const WIDE = { 0x85: 1000, 0x91: 222, 0x92: 222, 0x93: 333, 0x94: 333, 0x95: 350, 0x96: 556, 0x97: 1000, 0x99: 1000, 0x80: 556 };
const toCode = (ch) => { const c = ch.codePointAt(0); if (c === 9) return 32; if (c >= 32 && c < 127) return c; if (c >= 160 && c <= 255) return c; return CP1252[ch] ?? 63; };
const widthOf = (code, bold) => (code >= 32 && code < 127 ? (bold ? BW : HW)[code - 32] : WIDE[code] ?? 556);
export function pdf({ title, content }) {
  const W = 612, H = 792, M = 64, TW = W - 2 * M, pages = [[]];
  let y = H - M, page = pages[0];
  const fonts = ['/F1', '/F2', '/F3', '/F4']; // regular, bold, italic, bold italic
  const fontOf = (r) => (r.b && r.i ? 3 : r.b ? 1 : r.i ? 2 : 0);
  const ensure = (h) => { if (y - h < M) { page = []; pages.push(page); y = H - M; } };
  // Cut runs into words with a width each, then fill lines.
  const wordsOf = (runs, size, forceBold) => {
    const out = [];
    for (const r of runs) for (const part of r.s.split(/(\s+)/)) {
      if (!part) continue;
      const bold = forceBold || r.b, font = forceBold ? (r.i ? 3 : 1) : fontOf(r), codes = [...part].map(toCode);
      out.push({ codes, font, bold, space: /^\s+$/.test(part), w: codes.reduce((n, c) => n + widthOf(c, bold), 0) * size / 1000 });
    }
    return out;
  };
  const lineBreak = (words, width, size) => {
    const lines = []; let cur = [], w = 0;
    for (const wd of words) {
      if (wd.space) { if (cur.length) { cur.push(wd); w += wd.w; } continue; }
      if (cur.length && w + wd.w > width) { while (cur.length && cur[cur.length - 1].space) cur.pop(); lines.push(cur); cur = []; w = 0; }
      if (wd.w > width) { // a very long word is cut where it overflows
        let piece = [], pw = 0;
        for (const c of wd.codes) { const cw = widthOf(c, wd.bold) * size / 1000; if (pw + cw > width && piece.length) { if (cur.length) { lines.push(cur); cur = []; } lines.push([{ ...wd, codes: piece, w: pw }]); piece = []; pw = 0; } piece.push(c); pw += cw; }
        cur = [{ ...wd, codes: piece, w: pw }]; w = pw; continue;
      }
      cur.push(wd); w += wd.w;
    }
    while (cur.length && cur[cur.length - 1].space) cur.pop();
    if (cur.length) lines.push(cur);
    return lines;
  };
  const bytes = (codes) => Buffer.from(codes).toString('latin1').replace(/[\\()]/g, (c) => '\\' + c);
  const drawLine = (line, x, yy, size, gray = 0) => {
    let cx = x; const ops = [];
    for (const wd of line) { if (!wd.space) ops.push(`BT ${gray} g ${fonts[wd.font]} ${size} Tf ${cx.toFixed(2)} ${yy.toFixed(2)} Td (${bytes(wd.codes)}) Tj ET`); cx += wd.w; }
    page.push(ops.join('\n'));
  };
  const para = (runs, { size = 11, bold = false, indent = 0, lead = 1.35, before = 0, after = 6, firstPrefix = null } = {}) => {
    const lines = lineBreak(wordsOf(runs, size, bold), TW - indent, size), lh = size * lead;
    y -= before;
    lines.forEach((ln, i) => { ensure(lh); y -= lh; if (i === 0 && firstPrefix) drawLine(wordsOf([{ s: firstPrefix }], size, false), M + indent - firstPrefix.length * size * 0.55 - 4, y + size * 0.28, size); drawLine(ln, M + indent, y + size * 0.28, size); });
    y -= after;
  };
  if (title) para([{ s: title }], { size: 24, bold: true, lead: 1.25, after: 14 });
  const blocks = blocksOf(content);
  if (!blocks.length && !title) bad('There is no content to put in the file.');
  for (const b of blocks) {
    if (b.t === 'h') para(b.runs, { size: [0, 17, 14, 12][b.level], bold: true, before: 8, after: 6 });
    else if (b.t === 'p') para(b.runs);
    else if (b.t === 'li') para(b.runs, { indent: 20, after: 3, firstPrefix: b.n ? b.n + '.' : '•' });
    else if (b.t === 'hr') { ensure(14); y -= 7; page.push(`0.6 G 0.5 w ${M} ${y.toFixed(2)} m ${W - M} ${y.toFixed(2)} l S`); y -= 7; }
    else if (b.t === 'table') {
      const cols = Math.max(...b.rows.map((r) => r.length)), cw = TW / cols, size = 9.5, lh = size * 1.3, pad = 4;
      b.rows.forEach((row, ri) => {
        const cells = Array.from({ length: cols }, (_, ci) => lineBreak(wordsOf(row[ci] || [{ s: '' }], size, ri === 0), cw - 2 * pad, size));
        const rh = Math.max(...cells.map((c) => Math.max(1, c.length))) * lh + 2 * pad;
        ensure(rh);
        if (ri === 0) page.push(`0.91 0.92 0.94 rg ${M} ${(y - rh).toFixed(2)} ${TW} ${rh.toFixed(2)} re f`);
        page.push(`0.6 G 0.5 w ${M} ${(y - rh).toFixed(2)} ${TW} ${rh.toFixed(2)} re S`);
        for (let ci = 1; ci < cols; ci++) page.push(`${(M + ci * cw).toFixed(2)} ${(y - rh).toFixed(2)} m ${(M + ci * cw).toFixed(2)} ${y.toFixed(2)} l S`);
        cells.forEach((lines, ci) => lines.forEach((ln, li) => drawLine(ln, M + ci * cw + pad, y - pad - (li + 1) * lh + size * 0.3 + 1, size)));
        y -= rh;
      });
      y -= 10;
    }
  }
  // Objects: 1 catalog, 2 pages, 3-6 fonts, then a page and its content stream for each page.
  const objs = [null, '<< /Type /Catalog /Pages 2 0 R >>', null];
  ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'].forEach((f) => objs.push(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`));
  const kids = [];
  pages.forEach((ops, pi) => {
    const foot = `BT 0.45 g /F1 8.5 Tf ${W / 2 - 24} ${M / 2 - 4} Td (Page ${pi + 1} of ${pages.length}) Tj ET`;
    const stream = zlib.deflateSync(Buffer.from([...ops, foot].join('\n'), 'latin1'));
    const sid = objs.length + 1, pid = objs.length;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${sid} 0 R >>`);
    objs.push({ stream });
    kids.push(`${pid} 0 R`);
  });
  objs[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`;
  const info = objs.length; objs.push(`<< /Title (${bytes([...String(title || 'Document')].map(toCode))}) /Producer (2Bot2) >>`);
  const out = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')], offs = [];
  let pos = out[0].length;
  for (let i = 1; i < objs.length; i++) {
    offs[i] = pos; const o = objs[i];
    const buf = typeof o === 'string' ? Buffer.from(`${i} 0 obj\n${o}\nendobj\n`, 'latin1')
      : Buffer.concat([Buffer.from(`${i} 0 obj\n<< /Length ${o.stream.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), o.stream, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    out.push(buf); pos += buf.length;
  }
  const xref = [`xref\n0 ${objs.length}\n0000000000 65535 f \n`, ...offs.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n')].join('');
  out.push(Buffer.from(xref + `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${pos}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(out);
}

// ---------- entry point ----------
export const FORMATS = {
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', build: docx },
  pdf: { mime: 'application/pdf', build: pdf },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', build: xlsx },
  csv: { mime: 'text/csv', build: csv },
  md: { mime: 'text/markdown', build: ({ title, content }) => Buffer.from((title ? `# ${title}\n\n` : '') + String(content ?? ''), 'utf8') },
  txt: { mime: 'text/plain', build: ({ title, content }) => Buffer.from((title ? `${title}\n\n` : '') + String(content ?? ''), 'utf8') },
};
export function makeFile({ format, title, content, sheets }) {
  const f = FORMATS[format]; if (!f) bad('format must be docx, pdf, xlsx, csv, md or txt.');
  if (['docx', 'pdf', 'md', 'txt'].includes(format) && !String(content ?? '').trim()) bad('Give the content to put in the file.');
  if (String(content ?? '').length > 400_000) bad('That is too much text for one file (400,000 characters at most).');
  const data = f.build({ title: String(title ?? '').trim().slice(0, 200), content: String(content ?? ''), sheets });
  return { data, mime: f.mime };
}
