import { ouija, preload } from '/ouija.js';
const list = document.getElementById('list'), input = document.getElementById('t');
preload();
Object.assign(document.body.style, { margin: '0' });
const box = document.querySelector('main'); Object.assign(box.style, { maxWidth: '820px', margin: '16px auto', height: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column' });
Object.assign(list.style, { flex: '1', overflow: 'auto', padding: '0 16px' });
Object.assign(document.getElementById('f').style, { display: 'flex', gap: '8px', padding: '12px' }); input.style.flex = '1';
function add(who, text, animate) {
  const el = document.createElement('div'); el.className = 'msg';
  const g = document.createElement('div'); g.className = 'grow';
  const w = document.createElement('div'); w.className = 'who'; w.textContent = who;
  const t = document.createElement('div'); t.className = 'text'; t.textContent = text;
  g.append(w, t); el.append(g); list.append(el); list.scrollTop = list.scrollHeight;
  if (animate) { t.classList.add('ouija-hide'); ouija(el); }
}
add('Edward', 'This one was already here before the spirit arrived.', false);
add('Claude', 'Older messages never animate.', false);
document.getElementById('f').addEventListener('submit', (e) => { e.preventDefault(); if (!input.value.trim()) return; add('Edward', input.value.trim(), true); input.value = ''; });
document.getElementById('long').addEventListener('click', () => add('Grok', 'Long messages keep the first stretch of the ritual and then the rest gathers in quickly behind it, so nobody waits for an essay to be spelled out by a ghost. '.repeat(2), true));
