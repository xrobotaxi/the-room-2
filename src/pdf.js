// Best-effort PDF text extraction with no dependencies. Handles compressed streams, object streams,
// literal and hex strings, and fonts that map codes to text through a ToUnicode table (most modern PDFs).
import zlib from 'node:zlib';

// One document may unpack to MAX_UNPACKED bytes in all; past that, further compressed parts are skipped.
const MAX_UNPACKED = 60_000_000; let unpacked = 0;
const inflate = (b) => { const left = MAX_UNPACKED - unpacked; if (left <= 0) return null; let out = null; try { out = zlib.inflateSync(b, { maxOutputLength: Math.min(30_000_000, left) }); } catch { try { out = zlib.inflateRawSync(b.subarray(2), { maxOutputLength: Math.min(30_000_000, left) }); } catch { out = null; } } if (out) unpacked += out.length; return out; };
const a85 = (b) => { // ASCII85 decode
  const s = b.toString('latin1').replace(/\s+/g, '').replace(/^<~/, '').replace(/~>.*$/s, ''), out = []; let g = [];
  for (const ch of s) { if (ch === 'z' && !g.length) { out.push(0, 0, 0, 0); continue; } g.push(ch.charCodeAt(0) - 33); if (g.length === 5) { let n = 0; for (const x of g) n = n * 85 + x; out.push(n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255); g = []; } }
  if (g.length > 1) { const k = g.length; while (g.length < 5) g.push(84); let n = 0; for (const x of g) n = n * 85 + x; const o = [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255]; out.push(...o.slice(0, k - 1)); }
  return Buffer.from(out);
};
const unesc = (t) => t.replace(/\\(\r\n|\n|\r|[nrtbf()\\]|[0-7]{1,3})/g, (_, c) => ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\r\n': '', '\n': '', '\r': '' })[c] ?? (/^[0-7]+$/.test(c) ? String.fromCharCode(parseInt(c, 8) & 255) : c));
const hexBytes = (h) => { h = h.replace(/\s+/g, ''); if (h.length % 2) h += '0'; return Buffer.from(h, 'hex'); };
const u16 = (hex) => { const b = hexBytes(hex); let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b.readUInt16BE(i)); return s; };

function parseObjects(raw) {
  unpacked = 0;
  const objs = new Map();
  const add = (num, dict, stream) => { if (!objs.has(num)) objs.set(num, { dict, stream }); };
  // Each object runs from "N G obj" to the next "endobj"; found by position, so a file of unfinished objects cannot make this slow.
  const head = /(?<!\d)(\d{1,10})\s{1,20}\d{1,10}\s{1,20}obj\b/g;
  for (let m; (m = head.exec(raw));) {
    const end = raw.indexOf('endobj', head.lastIndex);
    if (end < 0) break;
    const body = raw.slice(head.lastIndex, end); head.lastIndex = end + 6;
    const si = body.search(/stream\r?\n/);
    let dict = body, stream = null;
    if (si >= 0) {
      dict = body.slice(0, si);
      let data = Buffer.from(body.slice(si).replace(/^stream\r?\n/, '').replace(/\r?\n?endstream\s*$/, ''), 'latin1');
      if (/ASCII85Decode/.test(dict)) data = a85(data);
      if (/FlateDecode/.test(dict)) data = inflate(data) || Buffer.alloc(0);
      stream = data;
    }
    add(Number(m[1]), dict, stream);
  }
  for (const [, o] of [...objs]) { // objects packed inside object streams
    if (!o.stream || !/\/ObjStm/.test(o.dict)) continue;
    const n = Number(/\/N\s+(\d+)/.exec(o.dict)?.[1]), first = Number(/\/First\s+(\d+)/.exec(o.dict)?.[1]);
    const s = o.stream.toString('latin1'), nums = s.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n && i * 2 + 1 < nums.length; i++) {
      const start = first + nums[i * 2 + 1], end = i + 1 < n ? first + nums[i * 2 + 3] : s.length;
      add(nums[i * 2], s.slice(start, end), null);
    }
  }
  return objs;
}

function parseCMap(text) {
  const map = new Map(); let width = 1;
  const cs = /begincodespacerange\s*<([0-9A-Fa-f]+)>/.exec(text); if (cs) width = Math.max(1, cs[1].length / 2);
  for (const b of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const m of b[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g)) map.set(parseInt(m[1], 16), u16(m[2]));
  for (const b of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
    for (const m of b[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]*)>|\[([^\]]*)\])/g)) {
      const lo = parseInt(m[1], 16), hi = Math.min(parseInt(m[2], 16), lo + 70000);
      if (m[3] !== undefined) { const base = u16(m[3]); for (let c = lo; c <= hi; c++) map.set(c, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + (c - lo))); }
      else { const list = [...m[4].matchAll(/<([0-9A-Fa-f]*)>/g)].map((x) => u16(x[1])); for (let c = lo; c <= hi && c - lo < list.length; c++) map.set(c, list[c - lo]); }
    }
  return { map, width };
}

const refsIn = (s) => [...s.matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => Number(m[1]));
const dictAfter = (s, key) => { // text of the << >> dictionary that follows /Key, balanced
  const i = s.search(new RegExp('/' + key + '\\b')); if (i < 0) return null;
  let j = s.indexOf('<<', i); const k = s.slice(i + key.length + 1, j < 0 ? i + key.length + 40 : j); if (j < 0 || /[^\s]/.test(k)) return null;
  let depth = 0, e = j; for (; e < s.length - 1; e++) { if (s[e] === '<' && s[e + 1] === '<') { depth++; e++; } else if (s[e] === '>' && s[e + 1] === '>') { depth--; e++; if (!depth) break; } }
  return s.slice(j + 2, e - 1);
};

export function pdfText(buf) {
  const raw = buf.toString('latin1'), objs = parseObjects(raw), out = [];
  const cmaps = new Map();
  const fontInfo = (num) => {
    if (cmaps.has(num)) return cmaps.get(num);
    const o = objs.get(num); let info = null;
    const tu = o && /\/ToUnicode\s+(\d+)\s+\d+\s+R/.exec(o.dict);
    if (tu) { const c = objs.get(Number(tu[1])); if (c?.stream) info = parseCMap(c.stream.toString('latin1')); }
    cmaps.set(num, info); return info;
  };
  const fontMapOf = (resDict) => { // resource dictionary text -> { name: fontObjNum }
    const res = {}; if (!resDict) return res;
    let fd = dictAfter(resDict, 'Font');
    if (fd === null) { const r = /\/Font\s+(\d+)\s+\d+\s+R/.exec(resDict); if (r) fd = objs.get(Number(r[1]))?.dict ?? ''; }
    for (const m of (fd ?? '').matchAll(/\/([^\s/<>\[\]()]+)\s+(\d+)\s+\d+\s+R/g)) res[m[1]] = Number(m[2]);
    return res;
  };
  const resourcesOf = (o) => { // a page's resources, walking up through its parents
    for (let n = 0; o && n < 10; n++) {
      const inline = dictAfter(o.dict, 'Resources'); if (inline !== null) return inline;
      const r = /\/Resources\s+(\d+)\s+\d+\s+R/.exec(o.dict); if (r) return objs.get(Number(r[1]))?.dict ?? '';
      const p = /\/Parent\s+(\d+)\s+\d+\s+R/.exec(o.dict); o = p ? objs.get(Number(p[1])) : null;
    }
    return '';
  };

  const run = (content, fonts) => {
    let cur = null, lastY = null, line = '';
    const stack = [];
    const decode = (bytes) => {
      if (cur?.map) { let s = ''; const w = cur.width; for (let i = 0; i + w <= bytes.length; i += w) { let c = 0; for (let k = 0; k < w; k++) c = c * 256 + bytes[i + k]; s += cur.map.get(c) ?? ''; } return s; }
      return bytes.toString('latin1');
    };
    const str = (t) => t[0] === '(' ? decode(Buffer.from(unesc(t.slice(1, -1)), 'latin1')) : decode(hexBytes(t.slice(1, -1)));
    const nl = () => { if (line.trim()) out.push(line); line = ''; };
    for (const m of content.matchAll(/\((?:\\[\s\S]|[^\\)])*\)|<[0-9A-Fa-f\s]*>|\[|\]|\/[^\s/<>\[\]()]+|-?\d*\.?\d+|[A-Za-z'"*]+/g)) {
      const t = m[0];
      if (t === '[' || t === ']' || t[0] === '(' || t[0] === '<' || t[0] === '/' || /^-?\d/.test(t) || t[0] === '.') { stack.push(t); continue; }
      if (t === 'Tf') { const nm = stack[stack.length - 2]; if (nm?.[0] === '/') { const num = fonts[nm.slice(1)]; cur = num ? fontInfo(num) : null; } }
      else if (t === 'Tj' || t === "'" || t === '"') { if (t !== 'Tj') nl(); const s = stack[stack.length - 1]; if (s && (s[0] === '(' || s[0] === '<')) line += str(s); }
      else if (t === 'TJ') {
        let i = stack.lastIndexOf('['); if (i >= 0) for (const x of stack.slice(i + 1)) { if (x === ']') break; if (x[0] === '(' || x[0] === '<') line += str(x); else if (Number(x) < -200) line += ' '; }
      } else if (t === 'Td' || t === 'TD') { const y = Number(stack[stack.length - 1]); if (y) nl(); else line += ' '; }
      else if (t === 'Tm') { const y = Number(stack[stack.length - 1]); if (lastY !== null && Math.abs(y - lastY) > 1) nl(); else if (line && !/\s$/.test(line)) line += ' '; lastY = y; }
      else if (t === 'T*') nl();
      else if (t === 'ET') { nl(); }
      stack.length = 0;
    }
    nl();
  };

  const pages = [...objs.values()].filter((o) => /\/Type\s*\/Page\b(?!s)/.test(o.dict));
  let any = false;
  for (const p of pages) {
    const fonts = fontMapOf(resourcesOf(p));
    const cm = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(p.dict); if (!cm) continue;
    for (const n of refsIn(cm[1])) { const c = objs.get(n); if (c?.stream) { run(c.stream.toString('latin1'), fonts); any = true; } }
    out.push('');
  }
  if (!any || !out.join('').trim()) { // no page tree found: try every stream with every font name we know
    const all = {}; for (const [, o] of objs) Object.assign(all, fontMapOf(o.dict));
    for (const [, o] of objs) if (o.stream && /\bBT\b/.test(o.stream.toString('latin1', 0, 200000))) run(o.stream.toString('latin1'), all);
  }
  return out.join('\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
