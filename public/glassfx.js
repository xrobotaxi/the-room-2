// Cracked glass for the Haunted theme. A crack is not a white line: it is a thin bright edge with a dark seam beside it, and the picture behind it is bent
// (every piece of glass shows the room slightly shifted). The edge pictures and the displacement maps in /haunt/glass_*_{edge,map} were made from real
// glass cracks. The bending uses an SVG filter on backdrop-filter, which Chrome and Edge do; other browsers show the edges alone.
const NS = 'http://www.w3.org/2000/svg';
let host = null;
export function ensure(id, w, h, scale = 16) { // id: a | b | c; w, h: the size in pixels of the glass it will be put on
  if (!host || !host.isConnected) { host = document.createElementNS(NS, 'svg'); host.setAttribute('class', 'hgdefs'); host.setAttribute('aria-hidden', 'true'); host.setAttribute('width', '0'); host.setAttribute('height', '0'); document.body.append(host); }
  let f = host.querySelector('#hg' + id);
  if (!f) {
    f = document.createElementNS(NS, 'filter'); f.setAttribute('id', 'hg' + id); f.setAttribute('color-interpolation-filters', 'sRGB'); f.setAttribute('filterUnits', 'userSpaceOnUse');
    const im = document.createElementNS(NS, 'feImage'); im.setAttribute('href', `/haunt/glass_${id}_map.webp`); im.setAttribute('preserveAspectRatio', 'none'); im.setAttribute('result', 'map');
    const dp = document.createElementNS(NS, 'feDisplacementMap'); dp.setAttribute('in', 'SourceGraphic'); dp.setAttribute('in2', 'map'); dp.setAttribute('xChannelSelector', 'R'); dp.setAttribute('yChannelSelector', 'G'); dp.setAttribute('scale', String(scale));
    f.append(im, dp); host.append(f);
  }
  const W = Math.max(8, Math.round(w)), H = Math.max(8, Math.round(h));
  for (const [e, a] of [[f, ['x', 'y']], [f.firstChild, ['x', 'y']]]) { e.setAttribute(a[0], '0'); e.setAttribute(a[1], '0'); }
  for (const e of [f, f.firstChild]) { e.setAttribute('width', String(W)); e.setAttribute('height', String(H)); }
}
export function remove() { host?.remove(); host = null; }
