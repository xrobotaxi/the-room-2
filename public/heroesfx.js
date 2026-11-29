// Heroes (private theme): the supplied black-and-white battle picture fills the room. When someone speaks, one hero's colour power
// (a transparent layer of the same size) fades in over it for a moment and then goes away.
const NAMES = ['cyclops', 'rogue', 'nightcrawler', 'iceman', 'wolverine'];
let scene = null, timers = [], turn = 0, base = null, cy = null;

export function start() {
  if (scene) return;
  scene = document.createElement('div'); scene.className = 'heroesscene'; scene.setAttribute('aria-hidden', 'true');
  const frame = document.createElement('div'); frame.className = 'hframe';
  base = document.createElement('img'); base.src = '/theme/heroes/idle.webp'; base.alt = ''; frame.append(base);
  for (const n of NAMES) { const i = document.createElement('img'); i.className = 'pw pw-' + n; i.src = n === 'cyclops' ? '/theme/heroes/cyclops-behind.png' : `/theme/heroes/${n}.png`; i.alt = ''; frame.append(i); }
  cy = frame.querySelector('.pw-cyclops');
  for (const f of ['idle-nc-off.webp', 'cyclops.png']) new Image().src = '/theme/heroes/' + f; // ready for when Nightcrawler leaves the frame
  scene.append(frame); document.body.prepend(scene);
}
export function stop() {
  timers.forEach(clearTimeout); timers = [];
  scene?.remove(); scene = null; base = null; cy = null; turn = 0;
}
// Every message sets off the next hero in the loop: Cyclops, Rogue, Nightcrawler, Iceman, Wolverine, then Cyclops again.
export function speak() {
  if (!scene) return;
  const i = turn++ % NAMES.length, el = scene.querySelector('.pw-' + NAMES[i]); if (!el) return;
  // Nightcrawler's power takes him out of the picture (the idle art without him), and Cyclops's beam is drawn without him in front of it.
  if (NAMES[i] === 'nightcrawler') { base.src = '/theme/heroes/idle-nc-off.webp'; cy.src = '/theme/heroes/cyclops.png'; }
  el.classList.add('on'); clearTimeout(timers[i]);
  timers[i] = setTimeout(() => {
    el.classList.remove('on');
    if (NAMES[i] === 'nightcrawler') { base.src = '/theme/heroes/idle.webp'; cy.src = '/theme/heroes/cyclops-behind.png'; }
  }, 1200);
}
