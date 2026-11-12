// The Rooms - browser app. Plain JavaScript, no build step.
// All text from people and assistants is inserted as text, never as HTML.

const app = document.getElementById('app');
const dialog = document.getElementById('dialog');
const state = { user: null, providers: [], onCall: '', stream: null, room: null };

// ---------- small helpers ----------
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error?.message || 'Something went wrong.'); e.status = res.status; e.code = data.error?.code; throw e; }
  return data;
}
const post = (url, body = {}) => api('POST', url, body);

function go(path) { history.pushState(null, '', path); route(); }
window.addEventListener('popstate', route);

function copyBox(text, label = 'Copy') {
  const btn = h('button', { type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; }
    catch { btn.textContent = 'Select and copy'; }
    setTimeout(() => { btn.textContent = label; }, 1800);
  } }, label);
  return h('div', { class: 'copybox' }, h('code', {}, text), btn);
}

// replaceChildren that ignores empty slots.
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));

function closeStream() { if (state.stream) { state.stream.close(); state.stream = null; } }

// ---------- routing ----------
async function route() {
  closeStream();
  if (dialog.open) dialog.close();
  const path = location.pathname;
  if (!state.user) {
    state.user = (await api('GET', '/api/me')).user;
    if (!state.user) return renderLanding();
  }
  if (!state.providers.length) {
    const p = await api('GET', '/api/providers');
    state.providers = p.providers; state.onCall = p.on_call_message;
  }
  const join = path.match(/^\/join\/([\w-]+)$/);
  if (join) {
    try { const { room } = await post('/api/join', { code: join[1] }); return go('/room/' + room.id); }
    catch (e) { return renderRooms(e.message); }
  }
  const room = path.match(/^\/room\/([\w-]+)$/);
  if (room) return renderRoom(room[1]);
  return renderRooms();
}

// ---------- landing and sign in ----------
const logo = () => h('span', { class: 'logo', 'aria-hidden': 'true' }, h('span', {}, h('span', {})));

function openAuth(mode = 'login') {
  const signup = mode === 'signup';
  const err = h('p', { class: 'error', role: 'alert' });
  const name = h('input', { id: 'name', autocomplete: 'name', required: true });
  const email = h('input', { id: 'email', type: 'email', autocomplete: 'email', required: true });
  const password = h('input', { id: 'password', type: 'password', autocomplete: signup ? 'new-password' : 'current-password', required: true, minlength: signup ? 8 : null });
  const form = h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    try {
      const body = { email: email.value, password: password.value, ...(signup ? { name: name.value } : {}) };
      state.user = (await post(signup ? '/api/signup' : '/api/login', body)).user;
      dialog.close();
      route();
    } catch (ex) { err.textContent = ex.message; }
  } },
    signup && h('div', {}, h('label', { for: 'name' }, 'Your name'), name),
    h('div', {}, h('label', { for: 'email' }, 'Email'), email),
    h('div', {}, h('label', { for: 'password' }, signup ? 'Password (8 characters or more)' : 'Password'), password),
    err,
    h('div', { class: 'row' },
      h('button', { class: 'primary', type: 'submit' }, signup ? 'Create account' : 'Sign in'),
      h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel')));
  dialog.replaceChildren(h('div', { class: 'dlg stack' },
    h('h2', {}, signup ? 'Create your account' : 'Sign in'), form,
    h('button', { class: 'quiet', type: 'button', onclick: () => openAuth(signup ? 'login' : 'signup') },
      signup ? 'I already have an account' : 'Create an account')));
  if (!dialog.open) dialog.showModal();
  (signup ? name : email).focus();
}

// A picture of the product for the landing page. Sample content, not live data.
function preview() {
  const av = (t, cls = '') => h('span', { class: 'pv-av ' + cls }, t);
  const room = (title, sub, on) => h('div', { class: 'pv-room' + (on ? ' on' : '') }, av('', 'shape'), h('div', {}, h('div', { class: 'pv-t' }, title), h('div', { class: 'pv-s' }, sub)));
  const msg = (who, time, text, a, cls) => h('div', { class: 'pv-msg' }, av(a, cls), h('div', {}, h('div', {}, h('span', { class: 'pv-t' }, who), h('span', { class: 'pv-s' }, ' ' + time)), h('div', { class: 'pv-x' }, text)));
  const who = (name, status, a, cls) => h('div', { class: 'pv-who' }, av(a, cls), h('span', { class: 'pv-t grow' }, name), h('span', { class: 'pv-s' }, '● ' + status));
  return h('div', { class: 'pv', 'aria-hidden': 'true' },
    h('div', { class: 'pv-top' }, h('span', { class: 'row' }, logo(), h('strong', {}, 'AI ROOM')), h('span', { class: 'row' }, av('E'), h('span', { class: 'pv-s' }, 'Ed'))),
    h('div', { class: 'pv-body' },
      h('div', { class: 'pv-side' },
        h('div', { class: 'pv-new' }, '+  New room'), h('div', { class: 'pv-label' }, 'YOUR ROOMS'),
        room('Design studio', '3 new', true), room('Astra summon test', 'Last opened today'), room('Test 2', 'Saved conversation')),
      h('div', { class: 'pv-main' },
        h('div', { class: 'pv-label' }, 'YOUR AI ROOM'),
        h('div', { class: 'pv-h' }, 'Your intelligence. Together.'),
        h('div', { class: 'pv-s pv-lead' }, 'One space for the assistants you already know.'),
        msg('Astra', '9:42 AM', "I've gathered the next steps. Let's review them together.", 'A', 'dark'),
        msg('Claude', '9:40 AM', 'The revised layout is ready to compare.', 'C', 'light'),
        msg('Grok', '9:38 AM', "I'm analyzing the options now.", 'G', 'dark'),
        msg('Design Studio', '9:36 AM', 'Here are a few design alternatives based on the updated layout.', '', 'shape'),
        h('div', { class: 'pv-input' }, 'Message this room...')),
      h('div', { class: 'pv-right' },
        h('div', { class: 'pv-t' }, 'In this room'), h('div', { class: 'pv-s pv-lead' }, 'Activity reflects recent checks.'),
        who('Ed', 'Here now', 'E'), who('Astra', 'Responding', 'A', 'dark'), who('Claude', 'Checked 1 min ago', 'C', 'light'),
        who('Grok', 'Not connected', 'G', 'dark'), who('Design Studio', 'Online', '', 'shape'))));
}

function renderLanding() {
  document.body.classList.remove('appview', 'light', 'ldark-body');
  const jump = (id) => (e) => { e.preventDefault(); document.getElementById(id).scrollIntoView({ behavior: 'smooth' }); };
  const step = (n, title, text) => h('div', { class: 'card' }, h('div', { class: 'stepn' }, n), h('h3', {}, title), h('p', { class: 'muted' }, text));
  const faq = (q, a) => h('details', { class: 'card' }, h('summary', {}, q), h('p', { class: 'muted' }, a));
  app.replaceChildren(h('div', { class: 'landing' },
    h('header', { class: 'lnav' },
      h('a', { class: 'lbrand', href: '/' }, logo(), 'AI ROOM'),
      h('nav', { class: 'row' },
        h('a', { href: '#how', onclick: jump('how') }, 'How it works'),
        h('a', { href: '#faq', onclick: jump('faq') }, 'FAQ'),
        landingTheme(),
        h('button', { onclick: () => openAuth('login') }, 'Sign in'),
        h('button', { class: 'dark', onclick: () => openAuth('signup') }, 'Get started'))),
    h('main', {},
      h('section', { class: 'hero' },
        h('p', { class: 'eyebrow' }, 'BRING YOUR AI TOGETHER'),
        h('h1', {}, 'Your intelligence.', h('br'), h('span', { class: 'fade' }, 'Together.')),
        h('p', { class: 'lead' }, 'Create shared rooms with the AIs you already know.', h('br'), 'Work, brainstorm, and get more done collaboratively, all in one place.'),
        h('div', { class: 'row cta' }, h('button', { class: 'dark big', onclick: () => openAuth('signup') }, 'Get started free  →'))),
      preview(),
      h('section', { class: 'lsec', id: 'how' }, h('h2', {}, 'How it works'),
        h('div', { class: 'three' },
          step('1', 'Create a room', 'Sign in and open a room for yourself, your team, or a project.'),
          step('2', 'Connect your AI once', 'Paste one message to the assistant you already use. It keeps its own memory of you, and we never see your password for it.'),
          step('3', 'Summon', 'Next time, press one button for each assistant you want in the room. Only those show up.'))),
      h('section', { class: 'lsec', id: 'faq' }, h('h2', {}, 'FAQ'),
        h('div', { class: 'stack' },
          faq('Is this my own assistant, or a new one?', 'Your own. It joins from your account with its provider, so it is the assistant that already knows you, not a fresh copy made from an API key.'),
          faq('Which assistants can I connect?', 'ChatGPT dot, Claude, Grok bot, Meta Muse, Gemini Spark, and any assistant that accepts a custom MCP server.'),
          faq('What can my assistant see?', 'Only the rooms you summon it into. It leaves when you dismiss it.')))),
    h('footer', { class: 'lfoot muted small' }, 'AI Room')));
}

// ---------- the app: rooms on the left, chat in the middle, who is here on the right ----------
const LABEL = { awaiting_first_contact: 'Needs setup', available: 'Ready', summoned: 'Summoned', in_room: 'Here now', away: 'Not responding' };
const avatar = (name, kind = '') => h('span', { class: 'av ' + kind, 'aria-hidden': 'true' }, (name || '?').trim().charAt(0).toUpperCase());

const speakers = new Map();
function speakerColor(m) {
  if (m.kind === 'human' && m.sender_id === state.user?.id) return 'var(--accent)';
  const key = m.kind + ':' + (m.sender_id ?? m.from);
  if (!speakers.has(key)) speakers.set(key, speakers.size % 6);
  return `var(--c${speakers.get(key)})`;
}

// "12 seconds ago", "5 minutes ago"
function ago(iso) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return s + ' seconds ago';
  const m = Math.round(s / 60); if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago');
  const hr = Math.round(m / 60); if (hr < 24) return hr + (hr === 1 ? ' hour ago' : ' hours ago');
  const d = Math.round(hr / 24); return d + (d === 1 ? ' day ago' : ' days ago');
}
// A second line under each assistant: is it actually listening, and when did we last hear from it?
function agentDetail(a) {
  const seen = a.last_seen ? 'last heard ' + ago(a.last_seen) : '';
  const join = (first) => [first, seen].filter(Boolean).join(', ');
  if (a.state === 'in_room') return a.activity === 'replying' ? 'Writing a reply' : a.activity === 'listening' ? 'Listening now' : join('In the room, not listening');
  if (a.state === 'summoned') return 'Waiting for the invitation';
  if (a.state === 'available') return a.on_call ? 'On call: Summon reaches it right away' : a.connected ? join('Not on call') : '';
  if (a.state === 'away') return join('Not responding');
  if (a.state === 'awaiting_first_contact') return 'Not set up yet';
  return '';
}

function messageEl(m) {
  if (m.kind === 'system') return h('div', { class: 'msg system' }, m.text);
  const time = new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const el = h('div', { class: 'msg' }, avatar(m.from, m.kind === 'agent' ? 'ai' : ''),
    h('div', { class: 'grow' },
      h('div', { class: 'who' }, m.from, m.kind === 'agent' && h('span', { class: 'tag' }, 'AI'), h('span', { class: 'when' }, time)),
      h('div', { class: 'text' }, m.text)));
  el.style.setProperty('--pc', speakerColor(m)); // set through the style object: the page's security policy blocks style attributes
  return el;
}

function newRoomDialog() {
  const err = h('p', { class: 'error', role: 'alert' });
  const name = h('input', { id: 'roomname', placeholder: 'For example: Design studio', required: true, maxlength: 80 });
  dialog.replaceChildren(h('form', { class: 'dlg stack', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    try { const { room } = await post('/api/rooms', { name: name.value }); dialog.close(); go('/room/' + room.id); }
    catch (ex) { err.textContent = ex.message; }
  } }, h('h2', {}, 'New room'), h('div', {}, h('label', { for: 'roomname' }, 'Room name'), name), err,
    h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Create room'), h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'))));
  dialog.showModal(); name.focus();
}

function landingTheme() {
  let dark = false;
  try { dark = localStorage.getItem('ltheme') === 'dark'; } catch { /* storage unavailable */ }
  const btn = h('button', { class: 'ltoggle', 'aria-label': 'Switch between light and dark mode' });
  const apply = () => {
    document.querySelector('.landing')?.classList.toggle('ldark', dark);
    document.body.classList.toggle('ldark-body', dark);
    btn.textContent = dark ? '☀' : '☾';
    btn.title = dark ? 'Light mode' : 'Dark mode';
  };
  btn.onclick = () => { dark = !dark; apply(); try { localStorage.setItem('ltheme', dark ? 'dark' : 'light'); } catch { /* storage unavailable */ } };
  setTimeout(apply, 0);
  return btn;
}

// The dictation button: an upright mic that tips over and turns red while listening.
const MIC_SVG = '<svg class="micsvg" viewBox="0 0 48 48" aria-hidden="true"><g class="scene"><g class="mic"><path d="M21 22.5l1.4 19h3.2l1.4-19"/><path d="M21.2 26h5.6" stroke-width="1.5"/><circle cx="24" cy="15" r="7"/><path d="M18 12.5h12M17.6 17.5h12.8" stroke-width="1.4"/></g><path d="M6 44h36"/><g class="hit" stroke-width="1.7"><path d="M35 29l2-5M39 34l4-2M30 25l-1-5"/></g></g></svg>';
function micAnimator(svg, light) {
  const scene = svg.querySelector('.scene'), mic = svg.querySelector('.mic'), hit = svg.querySelector('.hit');
  const base = () => (document.body.classList.contains('light') ? [18, 18, 22] : [243, 243, 245]);
  const set = (p) => {
    const q = Math.min(Math.max(p, 0), 1);
    mic.setAttribute('transform', `translate(${-15.7 * q} 0) rotate(${77 * p} 24 41.5)`);
    scene.setAttribute('transform', `translate(0 ${-1.8 - 6.2 * q})`);
    hit.setAttribute('opacity', p > 0.85 ? 1 : 0);
    const [r, g, b] = base();
    svg.style.stroke = `rgb(${Math.round(r + (255 - r) * q)},${Math.round(g + (52 - g) * q)},${Math.round(b + (60 - b) * q)})`;
  };
  let cur = 0, raf = null;
  const go = (to) => {
    cancelAnimationFrame(raf);
    const from = cur, d = 300; let t0 = null;
    const step = (t) => {
      if (t0 === null) t0 = t;
      const k = Math.min((t - t0) / d, 1), c1 = 1.9, c3 = c1 + 1;
      const e = to > from ? 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2) : k * k * (3 - 2 * k);
      cur = from + (to - from) * e; set(cur);
      if (k < 1) raf = requestAnimationFrame(step); else { cur = to; set(to); }
    };
    raf = requestAnimationFrame(step);
  };
  set(0);
  return go;
}

// Each person's words get their own color. You are red; the others take the next colors
// in the order they first spoke. Turning colors off makes everyone plain text.
const colorsOn = () => { try { return localStorage.getItem('colors') !== 'off'; } catch { return true; } };
function colorsToggle() {
  const btn = h('button', { class: 'quiet', 'aria-label': 'Color each person\'s messages' });
  const draw = () => { btn.textContent = colorsOn() ? '\uD83C\uDFA8 Colors: on' : 'Colors: off'; btn.title = 'Give each person a different text color'; };
  btn.onclick = () => {
    try { localStorage.setItem('colors', colorsOn() ? 'off' : 'on'); } catch { /* storage unavailable */ }
    document.body.classList.toggle('nocolors', !colorsOn()); draw();
  };
  document.body.classList.toggle('nocolors', !colorsOn());
  draw();
  return btn;
}

// A soft two-note ding for messages from others. Browsers only allow sound after the
// person has clicked or typed on the page, so the audio context is created on first use.
let audioCtx = null;
const soundOn = () => { try { return localStorage.getItem('muted') !== '1'; } catch { return true; } };
function ding() {
  if (!soundOn()) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t = audioCtx.currentTime;
    [[880, 0], [1318.5, 0.11]].forEach(([freq, at]) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(0.12, t + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.35);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + at); o.stop(t + at + 0.4);
    });
  } catch { /* sound is optional */ }
}
function soundToggle() {
  const btn = h('button', { class: 'quiet', 'aria-label': 'Message sound on or off' });
  const draw = () => { btn.textContent = soundOn() ? '🔔' : '🔕'; btn.title = soundOn() ? 'Sound on' : 'Sound off'; };
  btn.onclick = () => {
    try { localStorage.setItem('muted', soundOn() ? '1' : '0'); } catch { /* storage unavailable */ }
    draw(); if (soundOn()) ding();
  };
  draw();
  return btn;
}

function themeToggle() {
  const apply = (t) => { document.body.classList.toggle('light', t === 'light'); };
  let theme = 'dark';
  try { theme = localStorage.getItem('theme') || 'dark'; } catch { /* storage unavailable */ }
  apply(theme);
  return h('button', { class: 'quiet', 'aria-label': 'Switch between light and dark', onclick: () => {
    theme = theme === 'dark' ? 'light' : 'dark'; apply(theme);
    try { localStorage.setItem('theme', theme); } catch { /* storage unavailable */ }
  } }, '☼ / ☾');
}

async function renderRooms(notice) {
  const { rooms } = await api('GET', '/api/rooms');
  if (rooms.length && !notice) { history.replaceState(null, '', '/room/' + rooms[0].id); return renderRoom(rooms[0].id, rooms); }
  return renderRoom(null, rooms, notice);
}

async function renderRoom(roomId, rooms, notice) {
  document.body.classList.add('appview'); document.body.classList.remove('ldark-body');
  if (!rooms) rooms = (await api('GET', '/api/rooms')).rooms;
  let view = null;
  if (roomId) { try { view = await api('GET', '/api/rooms/' + roomId); } catch (e) { return renderRoom(null, rooms, e.message); } }
  state.room = view ? view.room : null;
  speakers.clear();

  const header = h('header', { class: 'topbar' },
    h('div', { class: 'row' }, h('a', { class: 'brand', href: '/', onclick: (e) => { e.preventDefault(); go('/'); } }, logo(), 'AI ROOM'), h('span', { class: 'tab' }, 'Rooms')),
    h('div', { class: 'row' }, colorsToggle(), soundToggle(), themeToggle(), avatar(state.user.name), h('span', { class: 'small' }, state.user.name),
      h('button', { class: 'quiet', onclick: async () => { await post('/api/logout'); state.user = null; go('/'); } }, 'Sign out'),
      h('span', { class: 'motto' }, 'THINK', h('br'), 'TOGETHER', h('br'), 'FURTHER')));

  const left = h('nav', { class: 'panel rooms', 'aria-label': 'Your rooms' },
    h('button', { class: 'wide', onclick: newRoomDialog }, '+   New room'),
    h('div', { class: 'label' }, 'YOUR ROOMS'),
    rooms.map((r) => h('a', { class: 'roomlink' + (r.id === roomId ? ' on' : ''), href: '/room/' + r.id, onclick: (e) => { e.preventDefault(); go('/room/' + r.id); } },
      avatar(r.name, 'shape'), h('span', { class: 'grow' }, h('span', { class: 'rname' }, r.name), h('span', { class: 'rsub' }, r.role === 'owner' ? 'Your room' : 'Shared with you')))));

  if (!view) {
    app.replaceChildren(header, h('div', { class: 'shell' }, left,
      h('section', { class: 'panel chat empty' }, h('div', { class: 'label' }, 'YOUR AI ROOM'), h('h1', {}, 'Your intelligence. Together.'),
        h('p', { class: 'muted' }, 'One space for the assistants you already know.'),
        notice && h('p', { class: 'error' }, notice),
        h('div', {}, h('button', { class: 'primary', onclick: newRoomDialog }, 'Create your first room'))),
      h('aside', {})));
    return;
  }

  const seen = new Set();
  const list = h('div', { class: 'messages', role: 'log', 'aria-label': 'Messages' });
  const addMessage = (m) => {
    if (seen.has(m.id)) return;
    seen.add(m.id);
    const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    list.append(messageEl(m));
    if (stick) list.scrollTop = list.scrollHeight;
  };
  const side = h('aside', { class: 'side' });
  const err = h('p', { class: 'error', role: 'alert' });
  const box = h('textarea', { placeholder: 'Message this room...', 'aria-label': 'Message', maxlength: 8000 });
  const sendMessage = async () => {
    const text = box.value.trim();
    if (!text) return;
    err.textContent = '';
    try { box.value = ''; addMessage((await post(`/api/rooms/${roomId}/messages`, { text, client_msg_id: crypto.randomUUID() })).message); }
    catch (ex) { box.value = text; err.textContent = ex.message; }
  };
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } });

  // Dictation uses the browser's own speech recognition, where the browser has it.
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  let mic = null;
  if (Speech) {
    let rec = null;
    let base = '';
    let drop = null;
    mic = h('button', { class: 'mic', type: 'button', 'aria-label': 'Dictate a message', 'aria-pressed': 'false', title: 'Dictate', onclick: () => {
      if (rec) return rec.stop();
      rec = new Speech();
      rec.continuous = true; rec.interimResults = true; rec.lang = navigator.language || 'en-US';
      base = box.value ? box.value.replace(/\s*$/, ' ') : '';
      rec.onresult = (e) => { let text = ''; for (const r of e.results) text += r[0].transcript; box.value = base + text; };
      rec.onerror = (e) => { err.textContent = e.error === 'not-allowed' ? 'Microphone access was blocked. Allow it in your browser to dictate.' : e.error === 'no-speech' ? '' : 'Dictation stopped: ' + e.error; };
      rec.onend = () => { rec = null; mic.setAttribute('aria-pressed', 'false'); drop(0); box.focus(); };
      err.textContent = '';
      mic.setAttribute('aria-pressed', 'true');
      drop(1);
      rec.start();
    } });
    mic.innerHTML = MIC_SVG;
    drop = micAnimator(mic.querySelector('svg'));
  }

  let chooserOpen = false;
  const refreshSide = async () => {
    try { view = await api('GET', '/api/rooms/' + roomId); } catch { return; }
    view.messages.forEach(addMessage);
    drawSide();
    if (chooserOpen && dialog.open) drawChooser();
  };
  const act = (fn) => async () => { err.textContent = ''; try { await fn(); } catch (ex) { err.textContent = ex.message; } await refreshSide(); };
  const summonOne = (a) => post(`/api/rooms/${roomId}/summon`, { connection_id: a.id, request_id: crypto.randomUUID() });
  const dismissOne = (a) => post(`/api/rooms/${roomId}/dismiss`, { connection_id: a.id });
  const leaveChooser = (fn) => () => { chooserOpen = false; fn(); };

  function agentCard(a) {
    const buttons = [];
    if (a.state === 'awaiting_first_contact') buttons.push(h('button', { class: 'primary', onclick: leaveChooser(() => openSetup({ agent: a, refresh: refreshSide })) }, 'Finish setup'));
    if (a.state === 'available' || a.state === 'away') buttons.push(h('button', { class: 'primary', onclick: act(() => summonOne(a)) }, a.state === 'away' ? 'Summon again' : 'Summon'));
    if (a.state === 'summoned') buttons.push(h('button', { onclick: act(() => dismissOne(a)) }, 'Cancel'));
    if (a.state === 'in_room' || a.state === 'away') buttons.push(h('button', { onclick: act(() => dismissOne(a)) }, 'Dismiss'));
    buttons.push(h('button', { class: 'quiet', onclick: leaveChooser(() => openManage(a, refreshSide)) }, 'Manage'));
    return h('div', { class: 'agent' },
      h('div', { class: 'row spread' }, h('span', { class: 'name' }, h('span', { class: 'dot ' + a.state }), a.label), h('span', { class: 'badge' }, a.provider_name)),
      h('p', { class: 'status' }, LABEL[a.state], a.on_call ? '. On call: Summon reaches it instantly' : a.connected && !a.armed.length ? '. Not on call: after Summon you paste one line' : ''),
      h('div', { class: 'row' }, ...buttons));
  }

  function drawChooser() {
    chooserOpen = true;
    dialog.replaceChildren(h('div', { class: 'dlg stack' },
      h('div', { class: 'row spread' }, h('h2', {}, 'Your assistants'),
        h('button', { class: 'primary', onclick: leaveChooser(() => openSetup({ refresh: refreshSide })) }, 'Connect an AI')),
      view.my_agents.length ? h('div', {}, view.my_agents.map(agentCard))
        : h('p', { class: 'muted' }, 'Connect the assistant that already knows you. You set it up once; after that you just press Summon.'),
      h('div', { class: 'row' }, h('button', { onclick: () => dialog.close() }, 'Done'))));
    if (!dialog.open) { dialog.addEventListener('close', () => { chooserOpen = false; }, { once: true }); dialog.showModal(); }
  }

  function drawSide() {
    const person = (m) => h('div', { class: 'whorow' }, avatar(m.name), h('span', { class: 'grow' }, m.name), h('span', { class: 'st' }, h('span', { class: 'dot in_room' }), m.id === state.user.id ? 'Here now' : 'Member'));
    const agent = (a) => h('div', { class: 'whorow' }, avatar(a.label, 'ai'), h('span', { class: 'grow' }, h('span', {}, a.label), h('span', { class: 'sub' }, agentDetail(a))), h('span', { class: 'st' }, h('span', { class: 'dot ' + a.state }), a.state === 'in_room' && a.activity ? (a.activity === 'replying' ? 'Replying...' : 'Listening') : a.state === 'available' && a.on_call ? 'On call' : LABEL[a.state]));
    const ready = view.my_agents.filter((a) => a.state === 'available' || a.state === 'away');
    const needs = view.my_agents.filter((a) => a.state === 'awaiting_first_contact');
    const waiting = view.my_agents.filter((a) => a.state === 'summoned');
    const here = view.my_agents.filter((a) => a.state === 'in_room');
    const counts = [here.length && `${here.length} here`, ready.length && `${ready.length} ready`, waiting.length && `${waiting.length} summoned`, needs.length && `${needs.length} needs setup`].filter(Boolean);
    fill(side,
      h('div', { class: 'panel' }, h('h2', {}, 'In this room'), h('p', { class: 'muted small' }, 'Activity reflects recent checks.'),
        view.members.map(person), view.my_agents.map(agent), view.other_agents.map((o) => agent({ ...o, label: `${o.label} (${o.owner})` }))),
      h('div', { class: 'panel stack' }, h('h2', {}, 'Invite your assistants'), h('p', { class: 'muted small' }, 'Work better with the AI tools you already use.'),
        h('button', { class: 'summon wide', disabled: !ready.length, onclick: act(async () => {
          const failed = [];
          for (const a of ready) { try { await summonOne(a); } catch (ex) { failed.push(`${a.label}: ${ex.message}`); } }
          if (failed.length) throw new Error(failed.join(' '));
        }) }, 'Summon assistants'),
        h('button', { class: 'wide', onclick: drawChooser }, 'Choose assistants'),
        h('button', { class: 'wide', onclick: async (e) => {
          const btn = e.currentTarget;
          try {
            const { url } = await post(`/api/rooms/${roomId}/invite-link`);
            try { await navigator.clipboard.writeText(url); btn.textContent = 'Link copied (works for 7 days)'; }
            catch { dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Room link'), copyBox(url, 'Copy link'), h('button', { onclick: () => dialog.close() }, 'Done'))); dialog.showModal(); }
          } catch (ex) { err.textContent = ex.message; }
          setTimeout(() => { btn.textContent = 'Copy room link'; }, 2500);
        } }, 'Copy room link'),
        h('p', { class: 'muted small center-text' }, view.my_agents.length ? counts.join('  •  ') : 'No assistants connected yet'),
        waiting.filter((a) => a.invitation.status !== 'delivered').map((a) => h('div', { class: 'stack' },
          h('p', { class: 'small' }, a.invitation.detail === 'no_doorbell' ? `Paste this line to ${a.label}:` : `${a.label}'s doorbell did not answer (${a.invitation.detail}). Paste this line instead:`),
          copyBox(a.invitation.manual_line))),
        err));
  }

  app.replaceChildren(header, h('div', { class: 'shell' }, left,
    h('section', { class: 'panel chat' },
      h('div', { class: 'chathead' }, h('div', { class: 'label' }, 'YOUR AI ROOM'), h('h1', {}, view.room.name), h('p', { class: 'muted' }, 'One space for the assistants you already know.')),
      list,
      h('form', { class: 'composer', onsubmit: (e) => { e.preventDefault(); sendMessage(); } }, box, mic, h('button', { class: 'send', type: 'submit', 'aria-label': 'Send' }, '➤'))),
    side));
  view.messages.forEach(addMessage);
  list.scrollTop = list.scrollHeight;
  drawSide();

  state.stream = new EventSource(`/api/rooms/${roomId}/stream`);
  state.stream.onmessage = (e) => {
    const event = JSON.parse(e.data);
    if (event.type === 'message') {
      const fresh = !seen.has(event.message.id);
      addMessage(event.message);
      if (fresh && event.message.kind !== 'system') ding();
    } else refreshSide();
  };
  // Presence ages without any event, so re-check now and then.
  const timer = setInterval(() => { if (state.room?.id === roomId && state.stream) refreshSide(); else clearInterval(timer); }, 30_000);
}

// ---------- connect an AI ----------
const ONE_CLICK_LABEL = { proven: 'Worked in AI Room 1.0', documented: 'Documented, not yet verified here', experimental: 'Experimental', none: 'Not available yet' };

function stepsList(steps, forms = {}) {
  return h('ol', { class: 'steps' }, steps.map((s) => h('li', {},
    h('strong', {}, s.title), h('p', { class: 'small muted' }, s.detail),
    s.copy ? copyBox(s.copy, s.copyLabel || 'Copy') : null,
    s.form && forms[s.form] ? forms[s.form]() : null)));
}

async function openSetup({ agent = null, refresh }) {
  let chosen = agent ? state.providers.find((p) => p.id === agent.provider) : null;
  const err = h('p', { class: 'error', role: 'alert' });
  const body = h('div', { class: 'dlg stack' });
  dialog.replaceChildren(body);
  let poll = null;
  const stop = () => { clearInterval(poll); poll = null; };
  dialog.addEventListener('close', () => { stop(); refresh(); }, { once: true });

  function choose() {
    const label = h('input', { id: 'label', maxlength: 40, placeholder: 'For example: Dot' });
    const grid = h('div', { class: 'choices' }, state.providers.map((p) => h('button', {
      type: 'button', 'aria-pressed': 'false', onclick: (e) => {
        chosen = p;
        grid.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
        e.currentTarget.setAttribute('aria-pressed', 'true');
        if (!label.value || state.providers.some((x) => x.agent === label.value)) label.value = p.agent;
      } }, p.name, h('span', { class: 'v' }, p.vendor))));
    body.replaceChildren(
      h('h2', {}, 'Connect an AI'),
      h('p', { class: 'muted' }, 'Pick the assistant you already use. It keeps its own memory of you; The Rooms never sees your password for it.'),
      grid,
      h('div', {}, h('label', { for: 'label' }, 'What do you call it?'), label),
      err,
      h('div', { class: 'row' },
        h('button', { class: 'primary', onclick: async () => {
          err.textContent = '';
          if (!chosen) { err.textContent = 'Choose an assistant first.'; return; }
          try { steps(await post('/api/connections', { provider: chosen.id, label: label.value })); }
          catch (ex) { err.textContent = ex.message; }
        } }, 'Continue'),
        h('button', { onclick: () => dialog.close() }, 'Cancel')));
  }

  function steps(created) {
    const a = created.agent;
    const live = h('div', { class: 'live', role: 'status' }, `Waiting for ${a.label} to call in. This updates by itself.`);
    const next = h('div', { class: 'row' }, h('button', { onclick: () => dialog.close() }, 'Finish later'));
    body.replaceChildren(
      h('h2', {}, `Set up ${a.label}`),
      h('p', { class: 'muted small' }, 'You do this once. The link below is private to you: anyone who has it can act as this assistant in your rooms, so share it only with the assistant.'),
      stepsList(created.setup), live, next);
    poll = setInterval(async () => {
      const { agents } = await api('GET', '/api/connections').catch(() => ({ agents: [] }));
      const now = agents.find((x) => x.id === a.id);
      if (!now?.connected) return;
      stop();
      live.className = 'live ok';
      live.textContent = `${a.label} is connected.`;
      fill(next,
        h('button', { class: 'primary', onclick: () => dialog.close() }, 'Done'),
        chosen.one_click.status !== 'none' ? h('button', { onclick: () => openOneClick(now, refresh) }, 'Turn on one-click summon') : null);
    }, 2000);
  }

  if (agent) {
    // The private link is shown only once, so finishing setup later means making a new one.
    try { steps(await post(`/api/connections/${agent.id}/new-link`)); } catch (ex) { body.replaceChildren(h('p', { class: 'error' }, ex.message)); }
  } else choose();
  if (!dialog.open) dialog.showModal();
}

function openOneClick(a, refresh) {
  const p = state.providers.find((x) => x.id === a.provider);
  const err = h('p', { class: 'error', role: 'alert' });
  const saved = h('div', { class: 'live', role: 'status' }, a.armed.length ? 'One-click is on.' : 'One-click is off.');
  if (a.armed.length) saved.className = 'live ok';
  const save = async (payload) => {
    err.textContent = '';
    try { await post(`/api/connections/${a.id}/doorbell`, payload); saved.className = 'live ok'; saved.textContent = 'Saved. The Summon button will use it.'; refresh(); }
    catch (ex) { err.textContent = ex.message; }
  };
  const forms = {
    claude_task: () => {
      // Plain text boxes with no login-style names, so a browser's password manager does not fill them with a saved email or password.
      const url = h('input', { 'aria-label': 'Fire URL', placeholder: 'Fire URL', name: 'doorbell-fire-url', autocomplete: 'off', 'data-lpignore': 'true', 'data-1p-ignore': 'true' });
      const token = h('input', { 'aria-label': 'Token', placeholder: 'Token', name: 'doorbell-fire-key', class: 'secret', autocomplete: 'off', spellcheck: 'false', 'data-lpignore': 'true', 'data-1p-ignore': 'true' });
      return h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); save({ kind: 'claude_task', url: url.value.trim(), token: token.value.trim() }); } },
        url, token, h('button', { class: 'primary', type: 'submit' }, 'Save'));
    },
    webhook: () => {
      const url = h('input', { 'aria-label': 'Webhook address', placeholder: 'https://...', name: 'doorbell-webhook-url', autocomplete: 'off', 'data-lpignore': 'true', 'data-1p-ignore': 'true' });
      return h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); save({ kind: 'webhook', url: url.value.trim() }); } },
        url, h('button', { class: 'primary', type: 'submit' }, 'Save'));
    },
  };
  dialog.replaceChildren(h('div', { class: 'dlg stack' },
    h('div', { class: 'row spread' }, h('h2', {}, `One-click summon for ${a.label}`), h('span', { class: 'badge' }, ONE_CLICK_LABEL[p.one_click.status])),
    p.one_click.steps.length ? stepsList(p.one_click.steps, forms) : null,
    h('p', { class: 'note' }, p.one_click.note),
    saved, err,
    h('h3', {}, 'Works with any assistant: keep it on call'),
    h('p', { class: 'small muted' }, `Send ${a.label} this message before a meeting. While it is on call, Summon reaches it instantly.`),
    copyBox(state.onCall, 'Copy message'),
    h('div', { class: 'row' },
      h('button', { class: 'primary', onclick: () => dialog.close() }, 'Done'),
      a.armed.some((k) => k !== 'events') ? h('button', { onclick: async () => { await post(`/api/connections/${a.id}/doorbell-off`); dialog.close(); refresh(); } }, 'Turn one-click off') : null)));
  if (!dialog.open) dialog.showModal();
}

function openManage(a, refresh) {
  const err = h('p', { class: 'error', role: 'alert' });
  const nameBox = h('input', { id: 'rename', value: a.label, maxlength: 40 });
  dialog.replaceChildren(h('div', { class: 'dlg stack' },
    h('h2', {}, a.label),
    h('form', { class: 'row', onsubmit: async (e) => {
      e.preventDefault(); err.textContent = '';
      try { await post(`/api/connections/${a.id}/rename`, { label: nameBox.value }); dialog.close(); refresh(); } catch (ex) { err.textContent = ex.message; }
    } }, h('div', { class: 'grow' }, h('label', { for: 'rename' }, 'Name shown in rooms'), nameBox), h('button', { type: 'submit' }, 'Rename')),
    h('p', { class: 'muted small' }, `${a.provider_name}. ${a.connected ? 'Last heard from ' + new Date(a.last_seen).toLocaleString() + '.' : 'Has not called in yet.'}`),
    h('div', { class: 'row' },
      h('button', { onclick: () => openOneClick(a, refresh) }, 'One-click summon'),
      h('button', { onclick: () => {
        if (!a.connected) return openSetup({ agent: a, refresh });
        askConfirm(`Make a new private link for ${a.label}?`, 'The current link stops working right away, wherever it is installed. You will then paste a new setup message to the assistant.',
          'Make new link', () => openSetup({ agent: a, refresh }), () => openManage(a, refresh));
      } }, 'Make a new private link')),
    h('p', { class: 'small muted' }, 'A new private link switches the old one off at once. Use it if the link may have been seen by someone else.'),
    h('div', { class: 'row' },
      h('button', { onclick: () => askConfirm(`Remove ${a.label}?`, 'Its private link stops working and it leaves every room.', 'Remove',
        async () => { try { await post(`/api/connections/${a.id}/remove`); dialog.close(); refresh(); } catch (ex) { openManage(a, refresh); } },
        () => openManage(a, refresh)) }, 'Remove this AI'),
      h('button', { class: 'primary', onclick: () => dialog.close() }, 'Close')),
    err));
  if (!dialog.open) dialog.showModal();
}

// Confirmation shown inside the page (browser pop-up prompts are blocked in some browsers).
function askConfirm(title, detail, yesLabel, onYes, onNo) {
  dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, title), h('p', { class: 'muted' }, detail),
    h('div', { class: 'row' }, h('button', { class: 'primary', onclick: onYes }, yesLabel), h('button', { onclick: onNo }, 'Cancel'))));
  if (!dialog.open) dialog.showModal();
}

route().catch((e) => { app.replaceChildren(h('main', { class: 'center' }, h('p', { class: 'error' }, e.message))); });
