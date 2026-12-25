// Turns an AI's answer (written in Markdown) into simple pieces the app can draw: headings, list items, code and plain lines,
// with bold words and `code` words marked.
// shortcut: bold, inline code, headings, bullets, numbered lists and fenced code only; tables, links and italics stay as typed. Move to a Markdown library if those start to matter.
export const spans = (s) => s.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).filter(Boolean).map((x) => (
  x.startsWith('**') && x.length > 4 ? { t: x.slice(2, -2), b: true } : x.startsWith('`') && x.length > 2 ? { t: x.slice(1, -1), c: true } : { t: x }));

export function blocks(text) {
  const out = []; let code = null;
  for (const line of String(text || '').split('\n')) {
    if (/^\s*```/.test(line)) { if (code) { out.push({ type: 'code', t: code.join('\n') }); code = null; } else code = []; continue; }
    if (code) { code.push(line); continue; }
    const h = line.match(/^#{1,6}\s+(.*)$/); const li = line.match(/^\s*([-*•]|\d+[.)])\s+(.*)$/);
    if (h) out.push({ type: 'h', spans: spans(h[1]) });
    else if (li) out.push({ type: 'li', mark: /\d/.test(li[1]) ? li[1].replace(')', '.') : '•', spans: spans(li[2]) });
    else out.push({ type: 'p', spans: spans(line) });
  }
  if (code) out.push({ type: 'code', t: code.join('\n') }); // a code block that was never closed still shows
  return out;
}
