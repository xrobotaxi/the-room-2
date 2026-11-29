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
  // Wolverine's claws come out of each fist: the same layer twice, each revealed outward from its own fist.
  const w = frame.querySelector('.pw-wolverine'); w.classList.add('wl'); const w2 = w.cloneNode(); w2.classList.replace('wl', 'wr'); w.after(w2);
  // Eyes (centre x, centre y, width, height, tilt in degrees, on a 2560 x 1440 picture): glow over the eyes in the art.
  const EYES = { nightcrawler: [[1738, 201, 64, 44, 0], [1783, 200, 50, 40, -25]], wolverine: [[1432, 732, 84, 44, 28], [1496, 740, 70, 36, -22]] };
  for (const [who, list] of Object.entries(EYES)) for (const [x, y, ew, eh, r] of list) {
    const e = document.createElement('div'); e.className = 'eye eye-' + who;
    e.style.cssText = `left:${x / 25.6}%;top:${y / 14.4}%;width:${ew / 25.6}%;height:${eh / 14.4}%;transform:translate(-50%,-50%) rotate(${r}deg)`; frame.append(e);
  }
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
  const i = turn++ % NAMES.length, name = NAMES[i], els = [...scene.querySelectorAll('.pw-' + name)]; if (!els.length) return;
  const eyes = [...scene.querySelectorAll('.eye-' + name)];
  clearTimeout(timers[i]);
  const fire = (ms, after) => { els.forEach((el) => { el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }); timers[i] = setTimeout(() => { els.forEach((el) => el.classList.remove('on')); after?.(); }, ms); };
  if (name === 'nightcrawler') {
    // His eyes flicker yellow, and only then does he vanish in a puff of smoke.
    eyes.forEach((e) => { e.classList.remove('flick'); void e.offsetWidth; e.classList.add('flick'); });
    timers[i] = setTimeout(() => {
      eyes.forEach((e) => e.classList.remove('flick'));
      base.src = '/theme/heroes/idle-nc-off.webp'; cy.src = '/theme/heroes/cyclops.png';
      fire(1200, () => { base.src = '/theme/heroes/idle.webp'; cy.src = '/theme/heroes/cyclops-behind.png'; });
    }, 600);
  } else if (name === 'wolverine') {
    // Eyes burn white, claws slide out slowly and then snap the rest of the way.
    eyes.forEach((e) => { e.classList.remove('glow'); void e.offsetWidth; e.classList.add('glow'); });
    fire(2400, () => eyes.forEach((e) => e.classList.remove('glow')));
  } else fire(1200);
}
