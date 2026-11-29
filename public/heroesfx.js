// Heroes (private theme): the supplied black-and-white battle picture fills the room. When someone speaks, one hero's colour power
// (a transparent layer of the same size) fades in over it for a moment and then goes away.
const NAMES = ['cyclops', 'rogue', 'iceman', 'nightcrawler', 'wolverine'];
let scene = null, timers = [], seen = new Map();

export function start() {
  if (scene) return;
  scene = document.createElement('div'); scene.className = 'heroesscene'; scene.setAttribute('aria-hidden', 'true');
  const frame = document.createElement('div'); frame.className = 'hframe';
  const base = document.createElement('img'); base.src = '/theme/heroes/idle.webp'; base.alt = ''; frame.append(base);
  for (const n of NAMES) { const i = document.createElement('img'); i.className = 'pw pw-' + n; i.src = `/theme/heroes/${n}.png`; i.alt = ''; frame.append(i); }
  scene.append(frame); document.body.prepend(scene);
}
export function stop() {
  timers.forEach(clearTimeout); timers = [];
  scene?.remove(); scene = null; seen = new Map();
}
// Someone spoke: the same speaker always gets the same hero (people and assistants take turns in the order they first talk).
export function speak(key) {
  if (!scene) return;
  if (!seen.has(key)) seen.set(key, seen.size % NAMES.length);
  const i = seen.get(key), el = scene.querySelector('.pw-' + NAMES[i]); if (!el) return;
  el.classList.add('on'); clearTimeout(timers[i]);
  timers[i] = setTimeout(() => el.classList.remove('on'), 1200);
}
