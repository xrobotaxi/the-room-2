// Heroes (private theme): a colourless room. Four original stick-figure heroes stand in the middle, ringed by giant robots (you only see their legs and feet).
// Whenever someone speaks, one hero's power lights up in colour for a moment, then goes back to grey. Nothing here is a licensed character.
let scene = null, timers = [], seen = new Map();

const leg = (x, y, s, op = 1) => `<g transform="translate(${x} ${y}) scale(${s})" opacity="${op}">
  <polygon points="-110,0 110,0 96,-46 -70,-58" fill="#2b2c33" stroke="#555763" stroke-width="3"/>
  <rect x="-34" y="-150" width="68" height="100" fill="#1f2026" stroke="#555763" stroke-width="3"/>
  <rect x="-20" y="-140" width="10" height="80" fill="#3a3b44"/><rect x="10" y="-140" width="10" height="80" fill="#3a3b44"/>
  <polygon points="-44,-150 44,-150 60,-470 -60,-470" fill="#2b2c33" stroke="#555763" stroke-width="3"/>
  <line x1="-30" y1="-250" x2="30" y2="-250" stroke="#555763" stroke-width="3"/><line x1="-34" y1="-340" x2="34" y2="-340" stroke="#555763" stroke-width="3"/>
  <circle cx="0" cy="-486" r="54" fill="#23242a" stroke="#555763" stroke-width="4"/><circle cx="0" cy="-486" r="20" fill="#14141a" stroke="#555763" stroke-width="3"/>
  <rect x="-52" y="-1100" width="104" height="570" fill="#2b2c33" stroke="#555763" stroke-width="3"/>
</g>`;

const hero = (x, y, pose) => {
  const arms = pose === 'up' ? `M${x} ${y - 150} L${x - 34} ${y - 112} M${x} ${y - 150} L${x + 38} ${y - 214}`
    : pose === 'fwd' ? `M${x} ${y - 150} L${x + 52} ${y - 138} M${x} ${y - 150} L${x + 50} ${y - 118}`
    : pose === 'hip' ? `M${x} ${y - 150} L${x - 40} ${y - 112} L${x - 22} ${y - 90} M${x} ${y - 150} L${x + 40} ${y - 112} L${x + 22} ${y - 90}`
    : `M${x} ${y - 150} L${x - 44} ${y - 128} M${x} ${y - 150} L${x + 40} ${y - 168}`;
  return `<g stroke="#e6e6ea" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <circle cx="${x}" cy="${y - 186}" r="17" fill="#15161a"/><path d="M${x} ${y - 168} L${x} ${y - 82} M${x} ${y - 82} L${x - 26} ${y} M${x} ${y - 82} L${x + 26} ${y} ${arms}"/></g>`;
};

const SVG = `<svg class="hsvg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="hbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b1c22"/><stop offset="1" stop-color="#08080a"/></linearGradient>
  <radialGradient id="hhaze" cx="50%" cy="88%" r="60%"><stop offset="0" stop-color="#3a3b44" stop-opacity=".55"/><stop offset="1" stop-color="#3a3b44" stop-opacity="0"/></radialGradient>
  <filter id="hglow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="9"/></filter>
</defs>
<rect width="1600" height="900" fill="url(#hbg)"/><rect width="1600" height="900" fill="url(#hhaze)"/>
${leg(430, 800, .62, .35)}${leg(640, 790, .5, .3)}${leg(960, 790, .5, .3)}${leg(1170, 800, .62, .35)}
<rect y="800" width="1600" height="100" fill="#0b0b0e"/><line x1="0" y1="800" x2="1600" y2="800" stroke="#3a3b44" stroke-width="2"/>
${hero(650, 800, 'side')}${hero(770, 800, 'up')}${hero(890, 800, 'fwd')}${hero(1010, 800, 'hip')}
<!-- the four powers: each is grey/invisible until its hero's turn, then lights up in colour -->
<g class="pw pw0"><path d="M660 614 L-200 614" stroke="#ff2b2b" stroke-width="22" opacity=".55" filter="url(#hglow)"/><path d="M660 614 L-200 614" stroke="#ff6a5a" stroke-width="7"/><circle cx="660" cy="614" r="14" fill="#ff2b2b" filter="url(#hglow)"/></g>
<g class="pw pw1"><path d="M808 586 L790 520 L826 480 L800 420 L840 360 L818 290 L850 220 L832 120 L860 0" stroke="#ffd23f" stroke-width="14" fill="none" opacity=".5" filter="url(#hglow)"/><path d="M808 586 L790 520 L826 480 L800 420 L840 360 L818 290 L850 220 L832 120 L860 0 M826 480 L880 450 L900 400 M818 290 L770 260 L780 200" stroke="#fff3b0" stroke-width="4" fill="none" stroke-linejoin="round"/></g>
<g class="pw pw2"><g fill="#5ad8ff" opacity=".85"><polygon points="944,662 1060,610 1040,664"/><polygon points="944,672 1100,676 1060,708"/><polygon points="944,682 1050,740 1020,712"/><polygon points="944,652 1090,560 1076,620"/></g><g fill="#d8f6ff"><polygon points="960,664 1030,636 1022,664"/><polygon points="960,676 1060,680 1040,696"/></g><circle cx="944" cy="676" r="30" fill="#5ad8ff" opacity=".4" filter="url(#hglow)"/></g>
<g class="pw pw3"><g fill="#b57bff"><circle cx="1010" cy="780" r="46" opacity=".5" filter="url(#hglow)"/><circle cx="984" cy="760" r="22" opacity=".7"/><circle cx="1040" cy="754" r="18" opacity=".7"/><circle cx="1014" cy="730" r="14" opacity=".8"/><circle cx="1000" cy="700" r="10" opacity=".8"/></g><g stroke="#e0c8ff" stroke-width="4" fill="none" opacity=".7"><path d="M960 800 Q1010 700 1060 800"/></g></g>
${leg(90, 905, 2.1)}${leg(1510, 905, 2.1)}${leg(-120, 905, 2.6)}${leg(1720, 905, 2.6)}
</svg>`;

export function start() {
  if (scene) return;
  scene = document.createElement('div'); scene.className = 'heroesscene'; scene.setAttribute('aria-hidden', 'true');
  scene.innerHTML = SVG; document.body.prepend(scene);
}
export function stop() {
  timers.forEach(clearTimeout); timers = [];
  scene?.remove(); scene = null; seen = new Map();
}
// Someone spoke: the same speaker always gets the same hero (people and assistants take turns in the order they first talk).
export function speak(key) {
  if (!scene) return;
  if (!seen.has(key)) seen.set(key, seen.size % 4);
  const i = seen.get(key), el = scene.querySelector('.pw' + i); if (!el) return;
  el.classList.add('on'); clearTimeout(timers[i]);
  timers[i] = setTimeout(() => el.classList.remove('on'), 1800);
}
