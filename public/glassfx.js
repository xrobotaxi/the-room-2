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
// The cracks of the arriving chat mend where they are: every piece of glass slides back into place at once (the bending shrinks to nothing after a small shudder), and the
// cracks themselves close patch by patch, scattered across the whole board, each with a short bright flash at the moment it knits shut. delay: seconds from now.
export function heal(delay, dur = 3.4) {
  ensure('a', 8, 8); const A = (el, attr, vals, extra = {}) => { const a = document.createElementNS(NS, 'animate'); a.setAttribute('attributeName', attr); a.setAttribute('values', vals); a.setAttribute('dur', dur + 's'); a.setAttribute('begin', (host.getCurrentTime() + delay).toFixed(2) + 's'); a.setAttribute('fill', 'freeze'); for (const k in extra) a.setAttribute(k, extra[k]); el.append(a); return a; };
  const da = host.querySelector('#hga feDisplacementMap'); da?.querySelectorAll('animate').forEach((n) => n.remove()); if (da) A(da, 'scale', '16;44;0', { keyTimes: '0;.14;1', calcMode: 'spline', keySplines: '.3 0 .5 1;.45 0 .3 1' });
  host.querySelector('#hgh')?.remove();
  const f = document.createElementNS(NS, 'filter'); f.setAttribute('id', 'hgh'); f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', '100%'); f.setAttribute('height', '100%'); f.setAttribute('color-interpolation-filters', 'sRGB');
  const sl = 14, i0 = -sl * 0.18, i1 = -sl * 0.84, dl = 0.9; // the noise threshold climbs, so the cracks vanish in scattered patches; the second copy is stricter: where they differ is the knitting edge
  f.innerHTML = `<feTurbulence type="fractalNoise" baseFrequency=".018" numOctaves="2" seed="${1 + Math.floor(Math.random() * 90)}" result="n"/>` +
    `<feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0" result="na"/>` +
    `<feComponentTransfer in="na" result="ma"><feFuncA type="linear" slope="${sl}" intercept="${i0}"/></feComponentTransfer>` +
    `<feComponentTransfer in="na" result="mc"><feFuncA type="linear" slope="${sl}" intercept="${i0 - dl}"/></feComponentTransfer>` +
    `<feComposite in="SourceGraphic" in2="ma" operator="in" result="kept"/>` +
    `<feComposite in="ma" in2="mc" operator="arithmetic" k1="-1" k2="1" k3="0" k4="0" result="band"/>` +
    `<feComposite in="SourceGraphic" in2="band" operator="in" result="hot"/>` +
    `<feGaussianBlur in="hot" stdDeviation="1.1" result="hb"/>` +
    `<feColorMatrix in="hb" type="matrix" values="1.3 0 0 0 .05  0 1.35 0 0 .08  0 0 1.5 0 .14  0 0 0 .9 0" result="glow"/>` +
    `<feMerge><feMergeNode in="kept"/><feMergeNode in="glow"/></feMerge>`;
  host.append(f);
  const fa = f.querySelectorAll('feFuncA'); A(fa[0], 'intercept', `${i0};${i1}`); A(fa[1], 'intercept', `${i0 - dl};${i1 - dl}`);
}
export function remove() { host?.remove(); host = null; }
