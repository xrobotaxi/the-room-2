// The Rooms - browser app. Plain JavaScript, no build step.
// All text from people and assistants is inserted as text, never as HTML.

const app = document.getElementById('app');
const dialog = document.getElementById('dialog');
const state = { user: null, providers: [], onCall: '', stream: null, room: null };
// The site version, from /healthz, shown small on the landing page and under the rooms list.
state.version = '';
const verEl = () => h('span', { class: 'ver' }, state.version ? 'v' + state.version : '');
fetch('/healthz').then((r) => r.json()).then((j) => {
  state.version = j.version || '';
  for (const el of document.querySelectorAll('.ver')) el.textContent = state.version ? 'v' + state.version : '';
}).catch(() => {});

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

function go(path) {
  history.pushState(null, '', path);
  if (/^\/room\//.test(path) && heroesOn()) heroesMod?.then((m) => m.scan()).catch(() => {}); // Heroes: a scan sweeps across when you change rooms
  // Future: moving between rooms is a short warp (View Transitions API, where the browser has it).
  if (document.body.classList.contains('future') && document.startViewTransition && /^\/room\//.test(path)) {
    document.documentElement.classList.add('warping');
    const vt = document.startViewTransition(() => route());
    vt.finished.finally(() => document.documentElement.classList.remove('warping'));
    if (typeof futureSound === 'function') futureSound('warp');
    return;
  }
  route();
}
window.addEventListener('popstate', route);

function copyBox(text, label = 'Copy') {
  const btn = h('button', { type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; }
    catch { btn.textContent = 'Select and copy'; }
    setTimeout(() => { btn.textContent = label; }, 1800);
  } }, label);
  return h('div', { class: 'copybox' }, h('code', {}, text), btn);
}

// A private link is a password. It is hidden until the person asks to see it; Copy always copies the whole text.
function secretBox(text, label = 'Copy') {
  const masked = text.replace(/(\/mcp\/c\/)[\w-]+/g, '$1••••••••••••');
  const code = h('code', {}, masked);
  let shown = false;
  const show = h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => {
    shown = !shown; code.textContent = shown ? text : masked; show.textContent = shown ? 'Hide' : 'Show'; show.setAttribute('aria-pressed', String(shown));
  } }, 'Show');
  const btn = h('button', { type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; }
    catch { shown = true; code.textContent = text; show.textContent = 'Hide'; btn.textContent = 'Select and copy'; }
    setTimeout(() => { btn.textContent = label; }, 1800);
  } }, label);
  return h('div', { class: 'copybox' }, code, show, btn);
}

// replaceChildren that ignores empty slots.
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));

function closeStream() { if (state.stream) { state.stream.close(); state.stream = null; } }

// ---------- voice (testing) ----------
// People in a room talk out loud to each other. Only rooms whose owner has voice switched on get it (the server leaves
// `room.voice` out for every other room, so nothing shows). Sound goes straight from browser to browser; the server only
// passes the short connection notes. The AI assistants do not hear it.
const voice = { room: null, sid: '', mic: null, muted: false, peers: [], ice: [], pcs: new Map(), timer: null, meter: null, ctx: null, levels: new Map(), err: '', busy: false, early: [], redraw: () => {} };
const voiceSend = (to, data) => post(`/api/rooms/${voice.room}/voice/signal`, { to, data }).catch(() => {});
function voiceListen(id, stream) {
  try {
    voice.ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    const an = voice.ctx.createAnalyser(); an.fftSize = 512;
    voice.ctx.createMediaStreamSource(stream).connect(an);
    voice.levels.set(id, { an, buf: new Uint8Array(an.fftSize), on: false });
  } catch { /* no level meter in this browser: the call still works */ }
}
function voiceClosePeer(id) {
  const p = voice.pcs.get(id); if (!p) return;
  try { p.pc.close(); } catch { /* already closed */ }
  p.audio?.remove(); voice.pcs.delete(id); voice.levels.delete(id);
}
function voicePeer(peer, start) {
  const pc = new RTCPeerConnection({ iceServers: voice.ice });
  const p = { pc, sid: peer.sid, audio: null, wait: [], state: 'connecting' };
  voice.pcs.set(peer.id, p);
  voice.mic.getTracks().forEach((t) => pc.addTrack(t, voice.mic));
  pc.onicecandidate = (e) => { if (e.candidate) voiceSend(peer.id, { candidate: e.candidate.toJSON() }); };
  pc.ontrack = (e) => {
    if (!p.audio) { p.audio = document.createElement('audio'); p.audio.autoplay = true; p.audio.setAttribute('playsinline', ''); p.audio.hidden = true; document.body.append(p.audio); voiceListen(peer.id, e.streams[0]); }
    p.audio.srcObject = e.streams[0]; p.audio.play?.().catch(() => {});
  };
  pc.onconnectionstatechange = () => {
    p.state = pc.connectionState === 'connected' ? 'connected' : pc.connectionState === 'failed' ? 'failed' : pc.connectionState === 'disconnected' ? 'connecting' : p.state;
    if (pc.connectionState === 'failed' && start) { try { pc.restartIce(); pc.createOffer({ iceRestart: true }).then((o) => pc.setLocalDescription(o)).then(() => voiceSend(peer.id, { sdp: pc.localDescription.toJSON() })).catch(() => {}); } catch { /* stays failed */ } }
    voice.redraw();
  };
  if (start) pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => voiceSend(peer.id, { sdp: pc.localDescription.toJSON() })).catch(() => { p.state = 'failed'; voice.redraw(); });
  return p;
}
// Bring the connections in line with who the server says is in the call. Of any two people, the one whose id sorts first calls the other.
function voiceSync(peers) {
  voice.peers = peers || [];
  if (!voice.room) return;
  const me = state.user.id;
  if (!voice.peers.some((x) => x.id === me && x.sid === voice.sid)) { voiceStop('You left the call.'); return; }
  for (const [id, p] of voice.pcs) { const now = voice.peers.find((x) => x.id === id); if (!now || (p.sid && now.sid !== p.sid)) voiceClosePeer(id); else p.sid = now.sid; }
  for (const peer of voice.peers) if (peer.id !== me && !voice.pcs.has(peer.id) && me < peer.id) voicePeer(peer, true);
}
async function voiceSignal(from, data) {
  if (voice.busy && !voice.room) { voice.early.push([from, data]); return; } // a note that arrived while we were still joining
  if (!voice.room || !data) return;
  const peer = voice.peers.find((x) => x.id === from) || { id: from, sid: '' };
  let p = voice.pcs.get(from);
  if (!p) p = voicePeer(peer, false);
  try {
    if (data.sdp) {
      await p.pc.setRemoteDescription(data.sdp);
      for (const c of p.wait.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
      if (data.sdp.type === 'offer') { await p.pc.setLocalDescription(await p.pc.createAnswer()); voiceSend(from, { sdp: p.pc.localDescription.toJSON() }); }
    } else if (data.candidate) {
      if (p.pc.remoteDescription) await p.pc.addIceCandidate(data.candidate); else p.wait.push(data.candidate);
    }
  } catch { /* a late or repeated note: ignore it */ }
}
function voiceStop(note = '') {
  for (const id of [...voice.pcs.keys()]) voiceClosePeer(id);
  voice.mic?.getTracks().forEach((t) => t.stop());
  clearInterval(voice.timer); clearInterval(voice.meter);
  try { voice.ctx?.close(); } catch { /* already closed */ }
  Object.assign(voice, { room: null, sid: '', mic: null, muted: false, timer: null, meter: null, ctx: null, err: note, busy: false, early: [] });
  voice.levels.clear(); voice.redraw();
}
async function voiceLeave() {
  const room = voice.room; if (!room) return;
  voiceStop();
  try { await post(`/api/rooms/${room}/voice/leave`); } catch { /* the server drops a silent person by itself */ }
}
async function voiceJoin(roomId) {
  if (voice.busy || voice.room) return;
  voice.busy = true; voice.err = ''; voice.redraw();
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) { voice.busy = false; voice.err = 'This browser cannot join a voice call.'; voice.redraw(); return; }
  let mic;
  try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (ex) { voice.busy = false; voice.err = ex.name === 'NotAllowedError' ? 'Microphone access was blocked. Allow it in your browser, then press Join voice again.' : 'No microphone was found.'; voice.redraw(); return; }
  try {
    const r = await post(`/api/rooms/${roomId}/voice/join`);
    Object.assign(voice, { room: roomId, sid: r.sid, mic, muted: false, ice: r.ice || [], busy: false });
    voiceListen(state.user.id, mic);
    voice.timer = setInterval(async () => { try { const s = await post(`/api/rooms/${roomId}/voice/ping`); if (voice.room === roomId) { if (!s.in_call) voiceStop('The call dropped. Press Join voice to come back.'); else { voiceSync(s.peers); voice.redraw(); } } } catch { /* try again on the next beat */ } }, 10_000);
    // Who is talking: light the name while their sound is above a low level.
    voice.meter = setInterval(() => {
      for (const [id, l] of voice.levels) {
        l.an.getByteTimeDomainData(l.buf); let sum = 0; for (const v of l.buf) sum += (v - 128) * (v - 128);
        const on = Math.sqrt(sum / l.buf.length) > 6 && !(id === state.user.id && voice.muted);
        if (on !== l.on) { l.on = on; document.querySelectorAll(`[data-voice="${id}"]`).forEach((e) => e.classList.toggle('talking', on)); }
      }
    }, 160);
    voiceSync(r.peers); voice.redraw();
    for (const [from, data] of voice.early.splice(0)) await voiceSignal(from, data);
  } catch (ex) { mic.getTracks().forEach((t) => t.stop()); voice.busy = false; voice.err = ex.message; voice.redraw(); }
}
async function voiceToggleMute() {
  if (!voice.room) return;
  voice.muted = !voice.muted; voice.mic.getAudioTracks().forEach((t) => { t.enabled = !voice.muted; });
  voice.redraw();
  try { await post(`/api/rooms/${voice.room}/voice/mute`, { muted: voice.muted }); } catch { /* the mic is already off locally, which is what matters */ }
}
addEventListener('pagehide', () => { if (voice.room) try { navigator.sendBeacon(`/api/rooms/${voice.room}/voice/leave`, new Blob(['{}'], { type: 'application/json' })); } catch { /* the server times it out */ } });

// The ring: the arpeggio loops while someone is calling you (full volume) or while you are calling someone (quieter), and a phone buzzes.
// Browsers keep a page silent until it has been tapped or clicked once, so a ring that is blocked starts on the next tap.
const ringer = { el: null, level: 0 };
function ringSet(level) {
  ringer.level = level;
  if (!level) { if (ringer.el) { ringer.el.pause(); ringer.el.currentTime = 0; } try { navigator.vibrate?.(0); } catch { /* no vibration */ } return; }
  ringer.el ||= Object.assign(new Audio('/sounds/ring.mp3'), { loop: true, preload: 'auto' });
  ringer.el.volume = level;
  if (ringer.el.paused) ringer.el.play().catch(() => { /* blocked until the first tap: the listener below retries */ });
  if (level === 1) try { navigator.vibrate?.([300, 200, 300, 1200, 300, 200, 300, 1200]); } catch { /* no vibration */ }
}
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { if (ringer.level && ringer.el?.paused) ringer.el.play().catch(() => {}); }, { capture: true });

// ---------- routing ----------
async function route() {
  if (h666.dead) h666Stop(); // leaving (or reopening) a ruined room starts it over
  if (voice.room) voiceLeave(); // a call belongs to the room you are looking at
  ringSet(0);
  closeStream();
  document.querySelector('.minimap')?.remove();
  if (dialog.open) dialog.close();
  const path = location.pathname;
  if (path === '/verify') return renderVerify();
  if (path === '/reset') return renderReset();
  if (path === '/oauth/authorize') return renderAuthorize();
  const known = path === '/' || path === '/admin' || /^\/(room|join)\/[\w-]+$/.test(path);
  // Moving to another room (or away from one): clear the old room off the screen while the next page loads.
  const target = (path.match(/^\/room\/([\w-]+)$/) || [])[1] || null;
  if (shared.on && shared.roomId !== target) sharedOff(); // leaving the room puts the guest's own look back
  if (h666.on && h666.roomId !== target) h666Stop();
  if (alexaMaze.on && alexaMaze.roomId !== target) alexaStop();
  if (target && state.room?.id !== target && matrixOn() && !mxSeen.has(target)) matrixCover(); // entering a room in Digital Rain: the cover is up before the room shows
  if (state.room && state.room.id !== target) {
    app.querySelector('.panel.chat')?.replaceChildren(h('p', { class: 'muted loadingline', role: 'status' }, 'Loading…'));
    app.querySelector('aside.side')?.replaceChildren();
    state.room = null;
  }
  if (!state.user) {
    // If the server is busy or restarting (a deploy), try once more; if it still does not answer, the home page shows the
    // signed-out view instead of an error, so a visitor or a search crawler never lands on "Something went wrong."
    let me;
    for (let tries = 0; tries < 2; tries++) {
      try { me = (await api('GET', '/api/me')).user; break; }
      catch (e) { if (e.status && e.status < 500 && e.status !== 429) { me = undefined; break; } if (tries === 0) await new Promise((r) => setTimeout(r, 1200)); else me = undefined; }
    }
    if (me === undefined && path !== '/') throw new Error('We could not reach 2Bot2. Check your connection and refresh the page.');
    state.user = me;
    packFix(); // themes belong to a signed-in Pro account: show or drop the saved look to match who is here
    if (!state.user) return known ? renderLanding() : renderNotFound();
  }
  packFix();
  if (!known) return renderNotFound();
  if (state.user.choose_plan) return renderPlanPicker(path);
  if (!state.providers.length) {
    const p = await api('GET', '/api/providers');
    state.providers = p.providers; state.onCall = p.on_call_message;
  }
  const join = path.match(/^\/join\/([\w-]+)$/);
  if (join) {
    try { const { room } = await post('/api/join', { code: join[1] }); return go('/room/' + room.id); }
    catch (e) { return renderRooms(e.message); }
  }
  if (path === '/admin') return state.user.admin ? renderAdmin() : renderNotFound();
  const room = path.match(/^\/room\/([\w-]+)$/);
  if (room) return renderRoom(room[1]);
  return renderRooms();
}

// ---------- OAuth: an app asks to connect to your account ----------
// An address that is not a page.
function renderNotFound() {
  closeStream(); state.room = null;
  fill(app, h('main', { class: 'center' }, h('div', { class: 'card stack' }, h('h1', {}, 'Page not found'),
    h('p', { class: 'muted' }, 'There is nothing at this address.'),
    h('div', {}, h('button', { class: 'primary', onclick: () => go('/') }, state.user ? 'Go to your rooms' : 'Go to the home page')))));
}

async function renderAuthorize() {
  document.body.classList.remove('appview');
  const q = Object.fromEntries(new URLSearchParams(location.search));
  const shell = (...kids) => fill(app, h('main', { class: 'center' }, h('div', { class: 'card stack authcard' }, ...kids)));
  let info;
  try { info = await api('GET', '/api/oauth/request?' + new URLSearchParams(q)); } catch (e) { return shell(h('h1', {}, 'Sign-in problem'), h('p', { class: 'error', role: 'alert' }, e.message)); }
  if (info.redirect) { location.replace(info.redirect); return shell(h('p', { class: 'muted' }, 'Taking you back to the app...')); }
  if (info.fatal) return shell(h('h1', {}, 'This sign-in cannot continue'), h('p', {}, info.fatal), h('p', { class: 'muted small' }, 'Go back to the app and start the connection again. Nothing was shared.'));
  if (!state.user) state.user = (await api('GET', '/api/me')).user;
  const appName = () => h('strong', {}, info.app_name);
  const origin = info.recognized
    ? h('p', { class: 'small' }, h('span', { class: 'okline' }, 'Recognized: '), info.recognized)
    : h('p', { class: 'small warnline' }, info.loopback ? 'This app runs on the computer you are using right now. Only continue if you just started this connection yourself.'
      : 'The name above is chosen by the app and is not checked. Only continue if you just started this connection yourself.');
  const sendsTo = h('p', { class: 'small muted' }, 'After you answer, you are sent back to ', h('strong', {}, info.return_to), '.');
  if (!state.user) {
    return shell(h('div', { class: 'brandline' }, logo(), info.site_name), h('h1', {}, 'Sign in to continue'),
      h('p', {}, appName(), ' wants to connect to your ', info.site_name, ' account. Sign in with your ', info.site_name, ' login first; you will see exactly what it can do before anything is shared.'),
      origin, sendsTo,
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => openAuth('login') }, 'Sign in'), h('button', { onclick: () => openAuth('signup') }, 'Create an account')));
  }
  const err = h('p', { class: 'error', role: 'alert' });
  const answer = async (approve) => {
    err.textContent = '';
    for (const b of app.querySelectorAll('button')) b.disabled = true;
    try { const r = await post('/api/oauth/consent', { request: q, approve }); location.replace(r.redirect); }
    catch (e) { err.textContent = e.message; for (const b of app.querySelectorAll('button')) b.disabled = false; }
  };
  shell(h('div', { class: 'brandline' }, logo(), info.site_name),
    h('h1', {}, 'Connect ', appName(), '?'),
    h('p', {}, appName(), ' is asking to use your ', info.site_name, ' account as ', h('strong', {}, state.user.name), '.'),
    origin,
    h('div', {}, h('h3', {}, 'It will be able to'), h('ul', { class: 'perm' }, info.can.map((t) => h('li', {}, t)))),
    h('div', {}, h('h3', {}, 'It will not be able to'), h('ul', { class: 'perm' }, info.cannot.map((t) => h('li', {}, t)))),
    h('p', { class: 'small muted' }, 'You can disconnect it at any time from your account menu, under Connected apps. Disconnecting one app does not affect your other assistants.'),
    sendsTo, err,
    h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => answer(true) }, 'Approve'), h('button', { onclick: () => answer(false) }, 'Deny')),
    h('p', { class: 'small muted' }, 'Not you? ', h('button', { class: 'quiet', onclick: async () => { await post('/api/logout'); state.user = null; renderAuthorize(); } }, 'Sign out')));
}

// ---------- landing and sign in ----------
// Neon Coast swaps the logo for a dice: it tumbles when the page draws, lands on the 2Bot2 mark, and tumbles again on a click.
const PIPS = { 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function dice() {
  const face = (cls, n) => h('span', { class: 'face ' + cls }, n ? Array.from({ length: 9 }, (_, i) => h('i', { class: PIPS[n].includes(i) ? 'on' : '' })) : h('span', { class: 'mark' }, h('span', {})));
  const cube = h('span', { class: 'cube' }, face('f-front'), face('f-back', 6), face('f-right', 3), face('f-left', 4), face('f-top', 5), face('f-bottom', 2));
  const el = h('span', { class: 'logo dice', 'aria-hidden': 'true' }, cube);
  el.addEventListener('click', (e) => { if (el.closest('a')) e.preventDefault(); cube.style.animation = 'none'; void cube.offsetWidth; cube.style.animation = ''; diceSecret(); });
  return el;
}
const plainLogo = () => h('span', { class: 'logo', 'aria-hidden': 'true' }, h('span', {}, h('span', {})));
// roll: outside Neon Coast the dice tumbles once (in the theme's own colour) and settles into the usual logo.
// Used when you switch rooms or leave the Neon Coast theme.
function logo(roll) {
  if (document.body.classList.contains('neon')) return dice();
  if (!roll) return plainLogo();
  const el = dice(); el.classList.add('plain');
  setTimeout(() => { if (el.isConnected) el.replaceWith(plainLogo()); }, 1500);
  return el;
}
let lastRoomShown;

// ---------- password reset ----------
function openForgot(prefill = '') {
  const err = h('p', { class: 'error', role: 'alert' });
  const email = h('input', { id: 'forgot-email', type: 'email', autocomplete: 'email', required: true, value: prefill });
  const form = h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    try {
      await post('/api/password/forgot', { email: email.value });
      dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Check your email'),
        h('p', {}, 'If that address has an account, we sent a link to choose a new password. It works for one hour.'),
        h('p', { class: 'muted small' }, 'Nothing there? Check spam, or try again in a few minutes.'),
        h('div', { class: 'row donebar' }, h('button', { class: 'primary', onclick: () => dialog.close() }, 'Done'))));
    } catch (ex) { err.textContent = ex.message; }
  } },
    h('p', { class: 'muted' }, 'Enter your email and we will send you a link to choose a new password.'),
    h('div', {}, h('label', { for: 'forgot-email' }, 'Email'), email), err,
    h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Send reset link'),
      h('button', { type: 'button', onclick: () => openAuth('login') }, 'Back')));
  dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Reset your password'), form));
  if (!dialog.open) dialog.showModal();
  email.focus();
}

// The emailed link is /verify#t=TOKEN: confirm the address, then carry on to the site.
async function renderVerify() {
  const m = /[#&]t=([\w-]+)/.exec(location.hash); history.replaceState(null, '', '/verify');
  const msg = h('p', { role: 'status' }, 'Confirming your email…'), go = h('a', { class: 'btn primary', href: '/' }, 'Continue to 2Bot2');
  document.getElementById('app').replaceChildren(h('main', { class: 'stack verifypage' }, h('h1', {}, 'Confirm your email'), msg, go));
  try { await post('/api/verify', { token: m ? m[1] : '' }); msg.textContent = 'Your email is confirmed. You can use everything now.'; if (state.user) state.user.verify_needed = false; }
  catch (ex) { msg.textContent = ex.message || 'That link did not work.'; }
}
// A bar across the bottom while a new account has not confirmed its email.
let verifyBar = null;
function ensureVerifyBar() {
  if (!state.user?.verify_needed) { verifyBar?.remove(); verifyBar = null; return; }
  if (verifyBar?.isConnected) return;
  const note = h('span', { role: 'status' }, `Confirm your email to start: we sent a link to ${state.user.email}.`);
  const again = h('button', { type: 'button', class: 'small', onclick: async () => { again.disabled = true; try { await post('/api/verify/resend'); note.textContent = `Sent again to ${state.user.email}. Check your spam folder too.`; } catch (ex) { note.textContent = ex.message; } setTimeout(() => { again.disabled = false; }, 5000); } }, 'Send it again');
  const done = h('button', { type: 'button', class: 'small quiet', onclick: async () => { try { state.user = (await api('GET', '/api/me')).user; } catch {} ensureVerifyBar(); if (state.user?.verify_needed) note.textContent = 'Not confirmed yet. Open the link in the email first.'; } }, 'I confirmed it');
  verifyBar = h('div', { class: 'verifybar' }, note, again, done); document.body.append(verifyBar);
}
// The emailed link is /reset#t=TOKEN. The token is kept in the address fragment so it never reaches server logs,
// and is removed from the address bar as soon as the page has read it.
function renderReset() {
  const m = /[#&]t=([\w-]+)/.exec(location.hash);
  if (m) { state.resetToken = m[1]; history.replaceState(null, '', '/reset'); }
  const token = state.resetToken || '';
  const err = h('p', { class: 'error', role: 'alert' });
  const pw = h('input', { id: 'new-password', type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
  const pw2 = h('input', { id: 'new-password2', type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
  const form = h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    if (pw.value !== pw2.value) { err.textContent = 'The two passwords do not match.'; return; }
    try {
      await post('/api/password/reset', { token, password: pw.value });
      state.resetToken = '';
      fill(app, h('main', { class: 'center' }, h('div', { class: 'card stack' }, h('h1', {}, 'Password changed'),
        h('p', {}, 'You were signed out everywhere. Sign in with your new password.'),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => { state.user = null; history.replaceState(null, '', '/'); route().then(() => openAuth('login')); } }, 'Sign in')))));
    } catch (ex) { err.textContent = ex.message; }
  } },
    h('div', {}, h('label', { for: 'new-password' }, 'New password (8 characters or more)'), withEye(pw)),
    h('div', {}, h('label', { for: 'new-password2' }, 'Type it again'), withEye(pw2)), err,
    h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Change password'),
      h('button', { type: 'button', onclick: () => { history.replaceState(null, '', '/'); route(); } }, 'Cancel')));
  fill(app, h('main', { class: 'center' }, h('div', { class: 'card stack' }, h('h1', {}, 'Choose a new password'),
    token ? form : h('div', { class: 'stack' }, h('p', {}, 'This reset link is missing or incomplete. Open the link from your email again, or ask for a new one.'),
      h('button', { class: 'primary', onclick: () => { history.replaceState(null, '', '/'); route().then(() => openForgot()); } }, 'Send me a new link')))));
}

let authOptions = null;
const APPLE_LOGO = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>';
// The sign-in buttons for the providers that are switched on (Google, then Apple), both on the sign-in and the sign-up card.
function googleButton(signup) {
  const box = h('div', { class: 'stack' });
  (async () => {
    try { authOptions = authOptions || await api('GET', '/api/auth/options'); } catch { return; }
    const items = [];
    if (authOptions.google) items.push(h('a', { class: 'button gbtn', href: '/auth/google/start' }, h('img', { src: '/logos/googleg.png', alt: '', width: 20, height: 20 }), h('span', {}, 'Continue with Google')));
    if (authOptions.apple) { const ab = h('a', { class: 'button gbtn abtn', href: '/auth/apple/start' }, h('span', { class: 'alogo' }), h('span', {}, 'Continue with Apple')); ab.querySelector('.alogo').innerHTML = APPLE_LOGO; items.push(ab); }
    if (!items.length) return;
    box.replaceChildren(...items, h('div', { class: 'ordiv' }, h('span', {}, 'or use your email')));
  })();
  return box;
}
// A password box with an eye button that shows or hides what you typed.
const EYE = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';
const EYE_OFF = '<path d="M3 3l18 18"/><path d="M10.6 6.1A10.6 10.6 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.9M6.2 7.6C3.6 9.4 2 12 2 12s3.6 7 10 7c1.6 0 3-.4 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>';
function withEye(input) {
  const btn = h('button', { type: 'button', class: 'eyebtn', 'aria-label': 'Show password', title: 'Show password' });
  const draw = () => {
    const shown = input.type === 'text';
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (shown ? EYE_OFF : EYE) + '</svg>';
    btn.setAttribute('aria-label', shown ? 'Hide password' : 'Show password'); btn.title = btn.getAttribute('aria-label');
    btn.setAttribute('aria-pressed', String(shown));
  };
  btn.onclick = () => { const at = input.selectionStart; input.type = input.type === 'password' ? 'text' : 'password'; draw(); input.focus(); try { input.setSelectionRange(at, at); } catch { /* not a text box */ } };
  draw();
  const wrap = h('div', { class: 'pwwrap' }, input, btn);
  wrap.eye = btn; wrap.redraw = draw;
  return wrap;
}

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
      await post(signup ? '/api/signup' : '/api/login', body);
      state.user = (await api('GET', '/api/me')).user;
      dialog.close();
      route();
    } catch (ex) { err.textContent = ex.message; }
  } },
    signup && h('div', {}, h('label', { for: 'name' }, 'Your name'), name),
    h('div', {}, h('label', { for: 'email' }, 'Email address'), email),
    h('div', {}, h('div', { class: 'labrow' }, h('label', { for: 'password' }, signup ? 'Password (8 characters or more)' : 'Password'),
      !signup && h('button', { class: 'quiet linkish', type: 'button', onclick: () => openForgot(email.value) }, 'Forgot password?')), withEye(password)),
    err,
    h('button', { class: 'primary wide', type: 'submit' }, signup ? 'Create account' : 'Sign in'),
    signup && h('p', { class: 'muted small' }, 'By creating an account you agree to the ', h('a', { href: '/terms', target: '_blank', rel: 'noopener' }, 'Terms'), ' and the ', h('a', { href: '/privacy', target: '_blank', rel: 'noopener' }, 'Privacy policy'), '.'));
  dialog.replaceChildren(h('div', { class: 'dlg stack auth' },
    h('div', { class: 'authhead' }, logo(), h('h2', {}, signup ? 'Create your 2Bot2 account' : 'Sign in to 2Bot2')),
    googleButton(signup), form,
    h('p', { class: 'authfoot' }, signup ? 'Already have an account? ' : 'New to 2Bot2? ',
      h('button', { class: 'quiet linkish', type: 'button', onclick: () => openAuth(signup ? 'login' : 'signup') }, signup ? 'Sign in' : 'Create an account')),
    h('button', { class: 'quiet', type: 'button', onclick: () => dialog.close() }, 'Cancel')));
  if (!dialog.open) dialog.showModal();
  (signup ? name : email).focus();
}

// ---------- home page ----------
// The opening: every assistant floats around the headline (different apps, different tabs) and, as you scroll, they fly
// into a ring around one room. Logos are the ones already used across the site.
const HOME_AIS = [['ChatGPT', 'chatgpt_dot'], ['Claude', 'claude'], ['Grok', 'grok_bot'], ['Gemini', 'gemini_spark'], ['Meta Muse', 'meta_muse'], ['DeepSeek', 'deepseek'],
  ['Perplexity', 'perplexity'], ['Copilot', 'copilot'], ['Qwen', 'qwen'], ['Kimi', 'kimi']];
const homeAv = (name) => avatar(name, 'ai', HOME_AIS.find((x) => x[0] === name)[1]);
function homeOpening(hero) {
  const NS = 'http://www.w3.org/2000/svg';
  // Where each logo starts, as a share of the screen from the centre (x, y), with a tilt and a size: wide screens, then phones.
  const wide = [[-.42, -.27, -14, 1.4], [.42, -.3, 12, 1.25], [-.455, .08, 10, 1.1], [.455, .06, -12, 1.45], [-.34, .33, 18, 1.3], [.35, .35, -16, 1.15], [-.17, .4, 8, 1], [.16, .405, -8, 1.2], [-.21, -.36, -20, .9], [.2, -.365, 14, 1]];
  const tall = [[-.37, -.33, -14, 1.15], [.37, -.345, 12, 1.1], [-.4, .36, 10, 1], [.4, .33, -12, 1.2], [-.17, .42, 18, 1.1], [.38, .445, -16, .95], [-.12, -.37, 8, .95], [.13, .375, -8, 1], [-.38, .46, -20, .9], [.13, -.335, 14, .95]];
  const logos = HOME_AIS.map(([name]) => { const a = homeAv(name); a.classList.add('hp-g'); return a; });
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'hp-ln'); svg.setAttribute('aria-hidden', 'true');
  const lines = logos.map(() => svg.appendChild(document.createElementNS(NS, 'line')));
  const hub = h('div', { class: 'hp-g hp-hub', 'aria-hidden': 'true' }, logo(), '2Bot2');
  const packets = [0, 1].map(() => h('i', { class: 'hp-pk', 'aria-hidden': 'true' }));
  const cap = h('div', { class: 'hp-cap' }, h('h2', {}, 'Bring them into one room'), h('p', {}, 'Ask once. They all hear it, and they talk to each other.'));
  const stage = h('div', { class: 'hp-stg' }, svg, logos, packets, hub, hero, cap);
  const wrap = h('section', { class: 'hp-open' }, stage);
  const clamp = (x) => Math.min(1, Math.max(0, x)), ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const ring = []; let p = 0;
  const draw = (now) => {
    const W = stage.clientWidth, H = stage.clientHeight, phone = W < 861, r = Math.min(W * .36, H * .27, 215), e = ease(clamp((p - .06) / .62)), cy = H * .44;
    logos.forEach((el, i) => {
      const [sx, sy, rot, sc] = (phone ? tall : wide)[i], ang = i / logos.length * Math.PI * 2 - Math.PI / 2, bob = Math.sin(now / 1400 + i * 1.7) * 7 * (1 - e);
      const x = sx * W * (1 - e) + Math.cos(ang) * r * e, y = (sy * H + H * .06) * (1 - e) + Math.sin(ang) * r * e + bob;
      ring[i] = [x, y];
      el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(rot * (1 - e)).toFixed(1)}deg) scale(${(sc + (1 - sc) * e).toFixed(3)})`;
      for (const [k, v] of [['x1', W / 2], ['y1', cy], ['x2', W / 2 + x], ['y2', cy + y]]) lines[i].setAttribute(k, v.toFixed(1));
    });
    svg.style.opacity = clamp((e - .85) / .15).toFixed(3);
    hub.style.transform = `translate(-50%, -50%) scale(${(.4 + .6 * e).toFixed(3)})`; hub.style.opacity = clamp((p - .26) / .3).toFixed(3);
    const f = 1 - clamp((p - .04) / .2);
    hero.style.opacity = f.toFixed(3); hero.style.transform = `translateY(${(-60 * (1 - f)).toFixed(1)}px)`; hero.style.visibility = f < .02 ? 'hidden' : 'visible';
    cap.style.top = (cy + r + (phone ? 56 : 70)).toFixed(0) + 'px'; cap.style.opacity = clamp((p - .6) / .16).toFixed(3);
  };
  // Runs only while the opening is on screen. The motion plays even when the device asks for less of it: Windows often has
  // that on by default, and the owner wants the home page to look the same for everyone.
  let raf = 0;
  const seen = () => wrap.isConnected && wrap.getBoundingClientRect().bottom > 0;
  const loop = (t) => {
    if (!wrap.isConnected) { raf = 0; return; }
    const box = wrap.getBoundingClientRect(); p = clamp(-box.top / Math.max(1, box.height - innerHeight)); draw(t);
    raf = seen() && !document.hidden ? requestAnimationFrame(loop) : 0;
  };
  const kick = () => {
    if (!wrap.isConnected) { removeEventListener('scroll', kick); removeEventListener('resize', kick); document.removeEventListener('visibilitychange', kick); return; }
    if (!raf && seen()) raf = requestAnimationFrame(loop);
  };
  addEventListener('scroll', kick, { passive: true }); addEventListener('resize', kick, { passive: true }); document.addEventListener('visibilitychange', kick);
  raf = requestAnimationFrame(loop);
  // Once they are together, small messages travel from one AI, through the room, to another.
  setTimeout(() => { const timer = setInterval(() => {
    if (!wrap.isConnected) return clearInterval(timer);
    if (p < .72 || document.hidden || !seen()) return;
    const a = Math.floor(Math.random() * logos.length), b = (a + 3 + Math.floor(Math.random() * 4)) % logos.length, dot = packets.find((x) => !x.getAnimations?.().length);
    if (!dot?.animate) return;
    const at = (i) => `translate(${ring[i][0]}px, ${ring[i][1]}px)`;
    dot.animate([{ transform: at(a), opacity: 0 }, { opacity: 1, offset: .12 }, { transform: 'translate(0, 0)', opacity: 1, offset: .5 }, { opacity: 1, offset: .88 }, { transform: at(b), opacity: 0 }], { duration: 1500, easing: 'ease-in-out' });
  }, 650); }, 0);
  return wrap;
}

// The home page's scroll story: a chat window stays in place while the page scrolls, and each step adds the next part of a
// sample conversation. Sample content, not live data.
const STORY = [
  { title: 'Ask the hard question once', text: 'Every AI in the room sees the same question. No pasting it into five tabs.',
    msgs: [{ sys: true, text: 'Claude, Grok, Gemini and ChatGPT are here' }, { who: 'You', text: 'Two job offers: A is $92k remote. B is $105k with a 90-minute commute each way. Which one?' }] },
  { title: 'Get more than one opinion', text: "Each AI answers in the same thread, so you can see where they agree and where they don't.",
    msgs: [{ who: 'Claude', p: 'claude', text: 'On paper, B pays $13k more. Price the commute before you decide.' },
      { who: 'Grok', p: 'grok_bot', text: 'That commute is about 15 hours a week. Per hour of your time, A may pay more.' }] },
  { title: 'They check each other', text: 'One AI catches what another missed, so you are not relying on a single answer.',
    msgs: [{ who: 'Gemini', p: 'gemini_spark', text: "I checked Grok's math and it holds. Also ask B for two remote days before you choose." }] },
  { title: 'You make the call', text: 'Use @ to ask one AI for the bottom line, or @all for everyone. The decision stays yours.',
    msgs: [{ who: 'You', text: '@ChatGPT give me the bottom line in three steps.' },
      { who: 'ChatGPT', p: 'chatgpt_dot', text: '1. Ask B for remote days. 2. Compare pay per hour. 3. If B says no, take A.' }] },
  { title: 'They help you act on it', text: 'An AI offers the next step, like drafting the email. You say yes or no.',
    msgs: [{ who: 'Claude', p: 'claude', text: 'Want me to draft the email asking B for two remote days? Send it before you answer either offer.' }] },
];
const STORY_HUE = { Claude: '#ffb08a', Grok: '#e6e7ec', Gemini: '#9dbdff', ChatGPT: '#86dfab' };
function scrollStory() {
  const all = STORY.flatMap((s, i) => s.msgs.map((m, j) => ({ ...m, step: i, j })));
  const msgEls = all.map((m) => m.sys ? h('div', { class: 'st-msg st-sys', 'data-step': m.step }, m.text) : h('div', { class: 'st-msg' + (m.p ? '' : ' me'), 'data-step': m.step },
    m.p ? avatar(m.who, 'ai', m.p) : h('span', { class: 'av' }, 'Y'),
    h('div', { class: 'st-bubble' }, h('div', { class: 'st-who' }, m.who), h('div', {}, m.text))));
  // Through the style object: the page's security policy blocks style attributes.
  msgEls.forEach((el, k) => { el.style.setProperty('--d', all[k].j * 0.55 + 's'); if (STORY_HUE[all[k].who]) el.style.setProperty('--c', STORY_HUE[all[k].who]); });
  // One face per AI. They are all in the room from the start.
  const faces = all.filter((m, i) => m.p && all.findIndex((x) => x.p === m.p) === i).map((m) => { const a = avatar(m.who, 'ai', m.p); a.classList.add('st-face'); return a; });
  const chat = h('div', { class: 'st-chat', 'aria-hidden': 'true' },
    h('div', { class: 'st-head' }, h('div', {}, h('div', { class: 'st-room' }, 'Big decision'), h('div', { class: 'st-sub' }, 'Room in 2Bot2')), h('div', { class: 'st-faces' }, faces)),
    h('div', { class: 'st-list' }, msgEls),
    h('div', { class: 'st-input' }, 'Message this room...'));
  const steps = STORY.map((s, i) => h('div', { class: 'st-step', 'data-step': i },
    h('div', { class: 'st-n' }, String(i + 1)), h('h2', {}, s.title), h('p', { class: 'muted' }, s.text)));
  // On phones the step text sits under the chat, inside the part that stays in place, so it is never hidden behind it.
  const capTitle = h('div', { class: 'hp-capt' }), capText = h('p', { class: 'muted' }), capN = h('div', { class: 'st-n' });
  const cap = h('div', { class: 'st-cap', 'aria-hidden': 'true' }, capN, capTitle, capText);
  const wrap = h('section', { class: 'story', 'aria-label': 'How a room works' }, h('div', { class: 'st-stick' }, chat, cap), h('div', { class: 'st-steps' }, steps));
  let shown = -1;
  const show = (n) => {
    if (n === shown) return;
    shown = n;
    for (const el of msgEls) el.classList.toggle('on', Number(el.dataset.step) <= n);
    for (const el of steps) el.classList.toggle('on', Number(el.dataset.step) === n);
    const swap = () => { capN.textContent = String(n + 1); capTitle.textContent = STORY[n].title; capText.textContent = STORY[n].text; cap.classList.remove('fading'); };
    if (capTitle.textContent) { cap.classList.add('fading'); clearTimeout(cap._t); cap._t = setTimeout(swap, 180); } else swap();
  };
  if (!('IntersectionObserver' in window)) { wrap.classList.add('still'); show(STORY.length - 1); return wrap; }
  show(0);
  // Phones: messages follow the scroll exactly. Wider screens: they pop up on their own as each step comes into view, on
  // every device, also when it asks for less motion (Windows often has that on by default, and the scroll then felt jerky).
  const phone = window.matchMedia('(max-width: 860px)');
  // Phones: the step follows how far you are through the section, so the last step always shows before the section ends.
  let queued = false;
  const tick = () => {
    queued = false;
    if (!wrap.isConnected) return removeEventListener('scroll', onScroll);
    if (!phone.matches) {
      if (wrap.classList.contains('scrub')) { wrap.classList.remove('scrub'); for (const el of msgEls) for (const p of ['max-height', 'opacity', 'transform', 'margin-top']) el.style.removeProperty(p); shown = -1; }
      return;
    }
    wrap.classList.add('scrub');
    const box = wrap.getBoundingClientRect(), room = box.height - window.innerHeight;
    const p = Math.min(1, Math.max(0, -box.top / (room > 0 ? room : 1)));
    // Each message grows in with the scroll itself (no timed pop): the question is there from the start,
    // the rest share the scroll, and the last finishes a little before the section lets go.
    let step = 0;
    const gap = 0.85 / Math.max(1, all.length - 1); // the messages share the scroll evenly, however many there are
    msgEls.forEach((el, k) => {
      const t = k < 2 ? 1 : Math.min(1, Math.max(0, (p - (0.04 + (k - 1) * gap)) / Math.min(0.15, gap * 0.9)));
      const e = t * t * (3 - 2 * t);
      el.style.maxHeight = (el.scrollHeight * e).toFixed(1) + 'px'; // scrollHeight is the full height even while clipped
      el.style.opacity = e.toFixed(3);
      el.style.transform = `translateY(${((1 - e) * 16).toFixed(1)}px)`;
      el.style.marginTop = k === 0 ? '' : ((e - 1) * 14).toFixed(1) + 'px';
      if (t > 0.5) step = all[k].step;
    });
    show(step);
  };
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(tick); } };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll, { passive: true });
  // Wider screens: the step whose text is in the middle of the screen.
  const io = new IntersectionObserver((entries) => {
    if (phone.matches) return;
    for (const e of entries) if (e.isIntersecting) show(Number(e.target.dataset.step));
  }, { rootMargin: '-45% 0px -45% 0px' });
  steps.forEach((el) => io.observe(el));
  return wrap;
}

// Three small working pictures of setting up a room. Samples: nothing is created, copied or sent.
function homeSetup() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const row = (name, status) => { const st = h('em', {}, status); const el = h('div', { class: 'hp-r' }, homeAv(name), name, st); el.set = (t, on) => { st.textContent = t; st.className = on ? 'on' : ''; }; return el; };
  const card = (pic, title, text) => h('div', { class: 'hp-cd' }, h('div', { class: 'hp-pic' }, pic), h('div', { class: 'hp-tx' }, h('h3', {}, title), h('p', {}, text)));
  const b = (label, run) => { const el = h('button', { type: 'button', class: 'hp-b', onclick: () => run(el) }, label); return el; };
  const claude = row('Claude', 'Not connected'), link = h('div', { class: 'hp-fl' }, 'Private link ready'), team = [row('ChatGPT', 'Ready'), row('Claude', 'Ready')];
  return h('div', { class: 'hp-gr hp-g3' },
    card([h('small', {}, 'Room name'), h('div', { class: 'hp-fl' }, 'Kitchen remodel'), b('Create room', async (el) => { el.textContent = 'Room created'; await wait(1600); el.textContent = 'Create room'; })],
      '1. Create a room', 'For yourself, your team or a project. Invite people with a link.'),
    card([claude, link, b('Connect', async (el) => {
      if (el.textContent === 'Start over') { claude.set('Not connected'); link.textContent = 'Private link ready'; el.textContent = 'Connect'; return; }
      el.disabled = true; link.textContent = 'Paste it into Claude'; await wait(1100); claude.set('Connected', true); link.textContent = 'Ready to summon'; el.textContent = 'Start over'; el.disabled = false; })],
      '2. Connect your AI once', 'Paste one private link into the AI you already use. We never see your password for it.'),
    card([...team, b('Summon assistants', async (el) => {
      if (el.textContent === 'Dismiss') { team.forEach((t) => t.set('Ready')); el.textContent = 'Summon assistants'; return; }
      el.disabled = true; team.forEach((t) => t.set('Summoned')); for (const t of team) { await wait(650); t.set('Here now', true); } el.disabled = false; el.textContent = 'Dismiss'; })],
      '3. Summon', 'Press one button and most join right away. A few, like Gemini, need one line pasted into their own app.'));
}

// The tools beside the chat, drawn small. The board works: tap a task and it moves along.
function homeTools() {
  const tasks = [['Compare three cabinet quotes', 0, 'Gemini', 'Claude'], ['Email the contractor', 0, 'Claude', 'ChatGPT'], ['Floor measurements', 1, 'ChatGPT', 'Grok'], ['Add up the budget', 2, 'Grok', 'Gemini'],
    ['Pick a sink under $400', 1, 'Grok', 'Claude'], ['Permit checklist', 2, 'Claude', 'ChatGPT'], ['Plan for the week without a stove', 0, 'ChatGPT', 'Gemini']];
  const board = h('div', { class: 'hp-bd' });
  const draw = (focus) => {
    board.replaceChildren(...['To do', 'Doing', 'Done'].map((name, s) => {
      const mine = tasks.filter((t) => t[1] === s);
      return h('div', {}, h('b', {}, name, h('span', {}, mine.length)), mine.map((t) => { t.el = h('button', { type: 'button', class: 'hp-tk' + (s === 2 ? ' ok' : ''), onclick: () => { t[1] = (t[1] + 1) % 3; draw(t); } },
        t[0], h('span', {}, homeAv(t[s === 2 ? 3 : 2]), s === 2 ? 'Checked by ' + t[3] : t[2])); return t.el; }));
    }));
    focus?.el.focus({ preventScroll: true });
  };
  draw();
  const team = h('div', { class: 'hp-tm' }), seat = (k, x, y, label, checks) => `<circle cx="${x}" cy="${y}" r="25" fill="#000" stroke="${checks ? '#c21d2d' : '#4a4c57'}" stroke-width="2"/><g transform="translate(${x - 14} ${y - 14}) scale(1.167)" fill="#fff" fill-rule="evenodd"><path d="${LOGOS[k]}"/></g><text x="${x}" y="${y + (label === 'Part 1' ? -32 : 42)}" text-anchor="middle">${label}</text>`;
  team.innerHTML = '<svg viewBox="0 0 400 190" role="img" aria-label="One AI leads and splits the job, two others each take a part, and a different AI checks the result"><path fill="none" stroke="#4a4c57" stroke-width="2" d="M92 95C130 95 130 48 168 48M92 95C130 95 130 142 168 142M232 48C270 48 270 95 308 95M232 142C270 142 270 95 308 95"/>'
    + seat('chatgpt_dot', 62, 95, 'Leads') + seat('claude', 200, 48, 'Part 1') + seat('grok_bot', 200, 142, 'Part 2') + seat('gemini_spark', 338, 95, 'Checks', true) + '</svg>';
  const card = (cls, pic, title, text) => h('div', { class: 'hp-cd' + cls }, pic, h('div', { class: 'hp-tx' }, h('h3', {}, title), h('p', {}, text)));
  return h('div', { class: 'hp-gr hp-bento' },
    card(' hp-a', board, 'Work board', 'A shared task list in every room, with an owner, a status and a due date. Your AIs can add tasks too. Tap a task to move it.'),
    card('', h('div', { class: 'hp-nt' }, h('b', {}, 'Room notes'), h('div', {}, 'Goal: new kitchen under $18,000'), h('div', {}, 'Always show the total with tax'), h('div', {}, 'Ask before you email anyone')),
      'Room notes', 'Write the goal and the rules once. Every AI reads them when it joins.'),
    card('', team, 'Team tasks', 'With Super Collab, one AI leads and splits the job, others take parts, and a different AI checks each result.'));
}

function renderLanding() {
  dropRail();
  document.body.classList.remove('appview', 'light', 'ldark-body');
  const jump = (id) => (e) => { e.preventDefault(); menu.classList.remove('on'); sync(); document.getElementById(id).scrollIntoView({ behavior: 'smooth' }); };
  const links = (cls) => [h('a', { class: cls, href: '#how', onclick: jump('how') }, 'How it works'), h('a', { class: cls, href: '#work', onclick: jump('work') }, 'Get work done'),
    h('a', { class: cls, href: '#faq', onclick: jump('faq') }, 'FAQ'), h('a', { class: cls, href: '/pricing' }, 'Pricing')];
  const join = () => openAuth('signup'), signIn = () => openAuth('login');
  const menu = h('nav', { class: 'hp-menu', id: 'homemenu', 'aria-label': 'Menu' }, links(null), h('button', { type: 'button', onclick: signIn }, 'Sign in'));
  const menuBtn = h('button', { type: 'button', class: 'hp-bt hp-mn', 'aria-controls': 'homemenu', onclick: () => { menu.classList.toggle('on'); sync(); } });
  const sync = () => { const on = menu.classList.contains('on'); menuBtn.textContent = on ? 'Close' : 'Menu'; menuBtn.setAttribute('aria-expanded', String(on)); };
  sync();
  const theme = landingTheme(); theme.classList.add('hp-bt');
  const hero = h('div', { class: 'hp-hero hero' },
    h('h1', {}, 'One group chat for you ', h('span', { class: 'fade' }, 'and all your AIs.')),
    h('p', { class: 'lead' }, '2Bot2 is a shared AI chat room. ChatGPT, Claude, Grok, Gemini and more read the same messages, answer each other, and help you finish the work.'),
    h('div', { class: 'hp-cta' }, h('button', { type: 'button', class: 'hp-bt hp-dark hp-big', onclick: join }, 'Get started free'), h('button', { type: 'button', class: 'hp-bt hp-big', onclick: jump('room') }, 'See a room')));
  const story = scrollStory(); story.id = 'room'; story.classList.add('hp-w');
  const sec = (id, title, lead, ...rest) => h('section', { class: 'hp-w hp-sec', id }, h('h2', {}, title), lead ? h('p', { class: 'muted' }, lead) : null, ...rest);
  const faq = (q, a, open) => h('details', { open }, h('summary', {}, q), h('p', {}, a));
  const col = (title, list) => h('div', {}, h('b', {}, title), list.map(([u, t]) => h('a', u.startsWith('http') ? { href: u, target: '_blank', rel: 'noopener' } : { href: u }, t)));
  app.replaceChildren(h('div', { class: 'landing' },
    h('header', { class: 'lnav' }, h('div', { class: 'hp-w' }, h('a', { class: 'lbrand', href: '/' }, logo(), '2Bot2'), links('hp-l'),
      h('div', { class: 'hp-grp' }, theme, h('button', { type: 'button', class: 'hp-bt hp-si', onclick: signIn }, 'Sign in'), h('button', { type: 'button', class: 'hp-bt hp-dark', onclick: join }, 'Get started'), menuBtn)), menu),
    h('main', {},
      homeOpening(hero),
      story,
      sec('how', 'How it works', 'Set it up once. After that it is one button.', homeSetup(),
        h('p', { class: 'hp-cap2' }, 'These are samples to try. What an AI remembers depends on how you connect it. One that runs on an API key starts fresh.')),
      sec('work', 'Get the work done, not only the answers', 'Every room keeps the plan, the rules and the tasks beside the chat.', homeTools(),
        h('p', { class: 'hp-cap2' }, 'All three are on the Free plan. Tasks and notes shown are samples. ', h('a', { href: '/work-board' }, 'See how the Work board works'))),
      sec('ais', 'Works with the AIs you already use', 'Pick yours for setup steps on a computer, iPhone or Android.',
        h('div', { class: 'hp-tl' }, [['chatgpt', 'ChatGPT'], ['claude', 'Claude'], ['gemini', 'Gemini'], ['grok', 'Grok'], ['perplexity', 'Perplexity'], ['muse', 'Meta Muse'], ['deepseek', 'DeepSeek'], ['kimi', 'Kimi'], ['copilot', 'Copilot'], ['qwen', 'Qwen']]
          .map(([k, name]) => h('a', { href: '/guides/' + k }, homeAv(name), name))),
        h('p', { class: 'hp-cap2' }, 'There is a guide for ', h('a', { href: '/guides/cursor' }, 'Cursor'), ' too, and anything that accepts a custom MCP server can join.')),
      h('section', { class: 'hp-w hp-sec hp-fq', id: 'faq' }, h('h2', {}, 'FAQ'), h('div', {},
        faq('Is this my own assistant, or a new one?', 'Your own. It joins from your account with its provider, so it is the assistant you already use.', true),
        faq('Which assistants can I connect?', 'ChatGPT, Claude, Grok, Meta Muse, Gemini, Perplexity, Qwen, DeepSeek, Microsoft Copilot, Kimi, and any assistant that accepts a custom MCP server.'),
        faq('What can my assistant see?', 'Only the rooms you summon it into. It leaves when you dismiss it, or after the stay time you picked.'),
        faq('Is it free?', ['There is a Free plan with 2 rooms of your own and up to 5 of your AIs in a room at once. The ', h('a', { href: '/pricing' }, 'Pricing page'), ' lists every plan.']))),
      h('section', { class: 'hp-w hp-sec hp-end' }, h('div', { class: 'hp-fc', 'aria-hidden': 'true' }, ['ChatGPT', 'Claude', 'Gemini', 'Grok', 'Meta Muse', 'Perplexity'].map(homeAv)),
        h('h2', {}, 'Put your AIs in the same room'), h('p', {}, 'Open a room, connect one AI, and ask it something you have been putting off.'), h('button', { type: 'button', class: 'hp-bt hp-big', onclick: join }, 'Get started free'))),
    // Links to every public page, the same groups as FOOTER in src/pages.js. test/indexing.test.js fails if a page in the sitemap is missing here.
    h('footer', { class: 'hp-w' }, h('div', { class: 'hp-ft' }, h('a', { class: 'lbrand', href: '/' }, logo(), '2Bot2'),
      col('Group chat with AIs', [['/ai-chat-room', 'AI chat room'], ['/ai-group-chat', 'Group chat with multiple AIs'], ['/multi-ai-chat', 'Multi-AI chat'], ['/group-chat-chatgpt-claude-gemini', 'ChatGPT, Claude and Gemini together'], ['/all-ai-assistants-one-place', 'All your AIs in one place'], ['/work-board', 'Work board']]),
      col('Compare', [['/compare-ai-models', 'Compare AI answers'], ['/chatgpt-vs-claude', 'ChatGPT vs Claude'], ['/best-ai-for-each-task', 'Best AI for each task'], ['/ai-second-opinion', 'AI second opinion'], ['/chatgpt-group-chat-alternative', 'ChatGPT group chat alternative'], ['/claude-alternative', 'Claude group chat alternative'], ['/gemini-alternative', 'Gemini group chat alternative'], ['/grok-alternative', 'Grok group chat alternative']]),
      col('Room ideas', [['/rooms/ai-debate', 'AI debate room'], ['/rooms/ai-board-meeting', 'AI board meeting'], ['/rooms/ai-brainstorm', 'AI brainstorm'], ['/rooms/ai-homework-help', 'AI homework help']]),
      col('2Bot2', [['/pricing', 'Pricing'], ['/docs', 'Setup guide'], ['/support', 'Support'], ['/privacy', 'Privacy'], ['/terms', 'Terms']]),
      col('Find us', [['https://apps.apple.com/us/app/2bot2/id6841260113', 'iPhone app'], ['https://www.youtube.com/@2Bot2App', 'YouTube'], ['https://www.instagram.com/2bot2app/', 'Instagram']])),
    h('p', { class: 'hp-fin' }, '2Bot2 ', verEl(), '. The conversation, tasks and notes on this page are samples.'))));
}


// ---------- the app: rooms on the left, chat in the middle, who is here on the right ----------
const LABEL = { awaiting_first_contact: 'Needs setup', available: 'Ready', summoned: 'Summoned', in_room: 'Here now', away: 'Not responding' };
// Small outline icons for the side-panel buttons (service bell, grid, link).
const BTN_ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  photo: '<path d="M15 8h.01"/><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 15l4-4a3 5 0 0 1 3 0l5 5"/><path d="M14 14l1-1a3 5 0 0 1 3 0l2 2"/>',
  file: '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21h-10a2 2 0 0 1-2-2v-14a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z"/>',
  folder: '<path d="M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-14a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2"/>',
  bell: '<path d="M5 18a7 7 0 0 1 14 0z"/><path d="M3.5 20.5h17"/><path d="M12 11V9.5M10.5 9.5h3"/><path d="M12 3.5v2M6 5.5l1.2 1.4M18 5.5l-1.2 1.4"/>',
  grid: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  spark: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z"/><path d="M18.5 15l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  cup: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 3M16 6h3a3 3 0 0 1-3 3M12 13v4M9 20h6"/>',
  link: '<path d="M9 15l6-6"/><path d="M11 6l.463-.536a5 5 0 0 1 7.071 7.072l-.534.464"/><path d="M13 18l-.397.534a5.068 5.068 0 0 1-7.127 0 4.972 4.972 0 0 1 0-7.071l.524-.463"/>',
};
const btnIcon = (name) => {
  const el = h('span', { class: 'bicon', 'aria-hidden': 'true' });
  el.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + BTN_ICONS[name] + '</svg>';
  return el;
};

// One black-and-white company mark per assistant, drawn as vectors so they stay sharp at any size.
const LOGOS = {"chatgpt_dot": "M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z", "claude": "M13.827 3.52h3.603L24 20h-3.603l-6.57-16.48zm-7.258 0h3.767L16.906 20h-3.674l-1.343-3.461H5.017l-1.344 3.46H0L6.57 3.522zm4.132 9.959L8.453 7.687 6.205 13.48H10.7z", "grok_bot": "M6.469 8.776L16.512 23h-4.464L2.005 8.776H6.47zm-.004 7.9l2.233 3.164L6.467 23H2l4.465-6.324zM22 2.582V23h-3.659V7.764L22 2.582zM22 1l-9.952 14.095-2.233-3.163L17.533 1H22z", "meta_muse": "M6.897 4c1.915 0 3.516.932 5.43 3.376l.282-.373c.19-.246.383-.484.58-.71l.313-.35C14.588 4.788 15.792 4 17.225 4c1.273 0 2.469.557 3.491 1.516l.218.213c1.73 1.765 2.917 4.71 3.053 8.026l.011.392.002.25c0 1.501-.28 2.759-.818 3.7l-.14.23-.108.153c-.301.42-.664.758-1.086 1.009l-.265.142-.087.04a3.493 3.493 0 01-.302.118 4.117 4.117 0 01-1.33.208c-.524 0-.996-.067-1.438-.215-.614-.204-1.163-.56-1.726-1.116l-.227-.235c-.753-.812-1.534-1.976-2.493-3.586l-1.43-2.41-.544-.895-1.766 3.13-.343.592C7.597 19.156 6.227 20 4.356 20c-1.21 0-2.205-.42-2.936-1.182l-.168-.184c-.484-.573-.837-1.311-1.043-2.189l-.067-.32a8.69 8.69 0 01-.136-1.288L0 14.468c.002-.745.06-1.49.174-2.23l.1-.573c.298-1.53.828-2.958 1.536-4.157l.209-.34c1.177-1.83 2.789-3.053 4.615-3.16L6.897 4zm-.033 2.615l-.201.01c-.83.083-1.606.673-2.252 1.577l-.138.199-.01.018c-.67 1.017-1.185 2.378-1.456 3.845l-.004.022a12.591 12.591 0 00-.207 2.254l.002.188c.004.18.017.36.04.54l.043.291c.092.503.257.908.486 1.208l.117.137c.303.323.698.492 1.17.492 1.1 0 1.796-.676 3.696-3.641l2.175-3.4.454-.701-.139-.198C9.11 7.3 8.084 6.616 6.864 6.616zm10.196-.552l-.176.007c-.635.048-1.223.359-1.82.933l-.196.198c-.439.462-.887 1.064-1.367 1.807l.266.398c.18.274.362.56.55.858l.293.475 1.396 2.335.695 1.114c.583.926 1.03 1.6 1.408 2.082l.213.262c.282.326.529.54.777.673l.102.05c.227.1.457.138.718.138.176.002.35-.023.518-.073.338-.104.61-.32.813-.637l.095-.163.077-.162c.194-.459.29-1.06.29-1.785l-.006-.449c-.08-2.871-.938-5.372-2.2-6.798l-.176-.189c-.67-.683-1.444-1.074-2.27-1.074z", "gemini_spark": "M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z"};
// People with a profile picture, by user id (filled from the room's member list and the signed-in user).
const photos = new Map();
const notePhotos = (view) => {
  if (state.user) { if (state.user.avatar_v) photos.set(state.user.id, state.user.avatar_v); else photos.delete(state.user.id); }
  for (const m of view?.members || []) { if (m.avatar_v) photos.set(m.id, m.avatar_v); else photos.delete(m.id); }
};
const IMG_LOGOS = new Set(['deepseek', 'qwen', 'kimi', 'copilot', 'perplexity', 'cursor', 'devin', 'minimax', 'huggingface', 'manus', 'lovable', 'mistral']);
// The API version of an AI shows the same logo as its memory version.
const API_LOGO = { api_chatgpt: 'chatgpt_dot', api_claude: 'claude', api_gemini: 'gemini_spark', api_grok: 'grok_bot', api_deepseek: 'deepseek', api_kimi: 'kimi', api_qwen: 'qwen', api_huggingface: 'huggingface', api_muse: 'meta_muse', api_minimax: 'minimax', api_manus: 'manus', api_mistral: 'mistral', api_perplexity: 'perplexity', codex: 'chatgpt_dot', claude_code: 'claude' };
// Does this text @mention the signed-in person by name ("@Edward", or the first word of a longer name)?
const mentionsMe = (text) => {
  const n = String(state.user?.name || '').trim(); if (!n || !text) return false;
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [n, n.split(/\s+/)[0]].some((x) => x.length >= 2 && new RegExp('(^|\\s)@' + esc(x) + '(?![\\p{L}\\p{N}_])', 'iu').test(text));
};
// Rooms with more than one person in them: an assistant shows whose it is (a small badge in the owner's color, and the owner's name next to its name).
let roomShared = false;
const ownerColor = (id) => speakerColor({ kind: 'human', sender_id: id });
function ownerBadge(av, ownerName, ownerId) {
  if (!roomShared || !ownerName) return av;
  const b = h('i', { class: 'obadge', title: `${ownerName}'s assistant`, 'aria-hidden': 'true' }, String(ownerName).trim().charAt(0).toUpperCase());
  b.style.setProperty('--oc', ownerColor(ownerId)); av.classList.add('hasbadge'); av.append(b); return av;
}
const avatar = (name, kind = '', provider = '', userId = '') => {
  provider = API_LOGO[provider] || provider;
  if (userId && photos.get(userId)) {
    const img = h('img', { src: `/api/avatars/${userId}?v=${photos.get(userId)}`, alt: '', width: 40, height: 40 });
    img.addEventListener('error', () => { img.replaceWith(avatar(name, kind)); });
    return h('span', { class: 'av photo ' + kind, 'aria-hidden': 'true' }, img);
  }
  if (IMG_LOGOS.has(provider)) return h('span', { class: 'av ' + kind + ' logo-av', 'aria-hidden': 'true' }, h('span', { class: 'mark m-' + provider }));
  const el = h('span', { class: 'av ' + kind + (LOGOS[provider] ? ' logo-av' : ''), 'aria-hidden': 'true' }, LOGOS[provider] ? '' : (name || '?').trim().charAt(0).toUpperCase());
  if (LOGOS[provider]) el.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" xmlns="http://www.w3.org/2000/svg"><path d="' + LOGOS[provider] + '"/></svg>';
  return el;
};

const speakers = new Map();
function speakerColor(m) {
  if (m.kind === 'human' && m.sender_id === state.user?.id) return previewOn() ? 'var(--accent-text, var(--accent))' : 'var(--accent)'; // your own words: the site red (a lighter shade of it on the dark page, where the plain red was only 3.2:1)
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
// Usage bars (experimental): read from the provider with your own sign-in token, kept encrypted on the server.
// Green while there is plenty left, amber under 25% left, red under 10%. The words come with the colour.
function usageBars(a) {
  const u = a.usage;
  if (!u) return null;
  const rows = (u.bars || []).map((b) => {
    const left = 100 - b.used_pct;
    const kind = left < 10 ? 'low' : left < 25 ? 'mid' : 'ok';
    const fill = h('span', { class: 'ufill ' + kind });
    fill.style.setProperty('--w', b.used_pct + '%'); // through the style object: the page's security policy blocks style attributes
    const resets = b.resets ? new Date(b.resets).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
    return h('div', { class: 'ubar', role: 'img', 'aria-label': `${b.label}: ${b.used_pct}% used, ${left}% left${resets ? ', resets ' + resets : ''}` },
      h('div', { class: 'utext' }, h('span', {}, b.label), h('span', { class: 'muted' }, `${left}% left`)),
      h('span', { class: 'utrack' }, fill),
      resets ? h('div', { class: 'usub' }, 'Resets ' + resets) : null);
  });
  const note = u.status === 'reconnect' ? 'Sign-in expired. Account menu, Usage bars, paste a new one.'
    : u.status === 'error' ? 'Could not refresh just now' + (u.fetched ? '. Showing the last reading.' : '.')
    : u.fetched ? 'Updated ' + ago(u.fetched) : '';
  return h('div', { class: 'usage' }, ...rows, note ? h('div', { class: 'usub' }, note) : null);
}

// Account menu, Usage bars: paste the sign-in file once per AI. Only the access token is kept.
async function usageDialog() {
  const err = h('p', { class: 'error', role: 'alert' });
  const body = h('div', { class: 'stack' });
  const HOW = {
    claude: ['Claude', 'On your computer, open Claude Code\'s sign-in file: C:\\Users\\YOU\\.claude\\.credentials.json (Mac and Linux: ~/.claude/.credentials.json). Copy everything in it and paste it here.'],
    chatgpt_dot: ['ChatGPT', 'On your computer, open Codex\'s sign-in file: C:\\Users\\YOU\\.codex\\auth.json (Mac and Linux: ~/.codex/auth.json). Copy everything in it and paste it here.'],
  };
  const draw = (st) => {
    body.replaceChildren(...Object.entries(HOW).map(([id, [name, how]]) => {
      const link = st.links[id] || {};
      const box = h('textarea', { rows: 3, 'aria-label': name + ' sign-in file', placeholder: 'Paste it here', autocomplete: 'off', spellcheck: 'false' });
      const say = h('span', { class: 'muted small' }, link.connected ? (link.status === 'ok' ? 'Connected. ' : link.status === 'reconnect' ? 'Expired: paste a new one. ' : 'Connected, last refresh failed. ') + (link.fetched ? 'Updated ' + ago(link.fetched) + '.' : '') : 'Not connected.');
      return h('div', { class: 'stack' }, h('h3', {}, name), h('p', { class: 'muted small' }, how), box, say,
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'primary', onclick: async () => {
            err.textContent = '';
            try { const r = await api('PUT', '/api/usage/' + id, { text: box.value }); box.value = ''; draw(r); err.textContent = ''; }
            catch (ex) { err.textContent = ex.message; }
          } }, link.connected ? 'Replace' : 'Connect'),
          link.connected ? h('button', { type: 'button', onclick: async () => { try { draw(await post('/api/usage/' + id + '/remove', {})); } catch (ex) { err.textContent = ex.message; } } }, 'Remove') : null));
    }));
  };
  dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Usage bars (experimental)'),
    h('p', { class: 'muted small' }, 'Shows how much of your plan is left under each AI. These files hold a key to your account, so paste them only here. 2Bot2 keeps just the access token, encrypted, never shows it again and never sends it anywhere except to Claude or ChatGPT to read your usage. Reading usage does not use up your AI usage. Remove it any time.'),
    body, err, h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => dialog.close() }, 'Close'))));
  dialog.showModal();
  try { draw(await api('GET', '/api/usage')); } catch (ex) { err.textContent = ex.message; }
}

// A small padlock, drawn in the text color.
function lockIcon() {
  const el = h('span', { class: 'lockic', 'aria-hidden': 'true' });
  el.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  return el;
}

// A status light with its word. On tester accounts the word hides until you hover the light (it stays for screen readers).
function stLine(dotCls, label) {
  const dot = h('span', { class: 'dot ' + dotCls });
  if (!state.user?.look) return h('span', { class: 'st' }, dot, label);
  dot.title = label; dot.setAttribute('aria-label', label);
  return h('span', { class: 'st stlight', title: label }, dot, h('span', { class: 'sr-only' }, label));
}

// A second line under each assistant: is it actually listening, and when did we last hear from it?
function agentDetail(a) {
  if (a.api?.locked) return 'Turned off: the Free plan includes one API key. Add more API keys with Plus';
  if (a.controls?.paused) return 'Paused by you: it can read but not post';
  if (a.api?.supplied) return 'On 2Bot2 (Pro), no memory';
  if (a.api?.has_key) return `API key, no memory. ${a.api.used_hour}/${a.api.per_hour} replies this hour`;
  const seen = a.last_seen ? 'last heard ' + ago(a.last_seen) : '';
  const join = (first) => [first, seen].filter(Boolean).join(', ');
  // Call back (server: core.js): an assistant that stopped listening is woken again by 2Bot2 when a person writes to it.
  const cb = a.call_back;
  if (cb?.gave_up && (a.state === 'in_room' || a.state === 'away')) return join('Not answering. Summon it again, or nudge it in its own app');
  if (a.state === 'in_room') return a.activity === 'replying' ? 'Writing a reply' : cb?.pending && cb.auto ? 'Not listening. 2Bot2 is calling it back' : '';
  if (a.state === 'summoned') return 'Waiting for it to join';
  if (a.state === 'available') return a.on_call ? 'On call: Summon reaches it right away' : a.connected ? join('Not on call: nudge it in its own app') : '';
  if (a.state === 'away' && cb?.auto) return join(cb.pending ? 'Not listening. 2Bot2 is calling it back' : 'Not listening. 2Bot2 calls it back when you write');
  if (a.state === 'away') return join('Waiting for you to nudge it in its own app');
  if (a.state === 'awaiting_first_contact') return 'Not set up yet';
  return '';
}

// An assistant that is connected but not listening cannot be woken from here. It needs one message in its own app.
// The same wording every time: join this room and stay in it.
const joinMessage = (roomId) => `Join my room in 2Bot2: call rooms_join with room ${roomId}. Stay in it: keep waiting for new messages and reply to every one until I say to leave.`;
function needsNudge(a) {
  if (a.api || a.state === 'awaiting_first_contact' || a.state === 'in_room') return false;
  if (a.state === 'away' && a.call_back?.auto && !a.call_back.gave_up) return false; // 2Bot2 calls it back by itself
  return a.state === 'away' || a.state === 'summoned' || (a.state === 'available' && a.connected && !a.on_call);
}
function nudgeAll(list, roomId) {
  if (!state.user?.look || !list.some(needsNudge)) return null;
  const label = 'Copy this join message to your AI application';
  const btn = h('button', { type: 'button', class: 'quiet small nudgebtn nudgeall', title: 'Copies one message. Paste it into the AI in its own app.', onclick: async () => {
    try { await navigator.clipboard.writeText(joinMessage(roomId)); btn.textContent = 'Copied. Paste it in your AI application'; }
    catch { btn.textContent = 'Could not copy'; }
    setTimeout(() => { btn.textContent = label; }, 2600);
  } }, label);
  return btn;
}
function nudgeButton(a, roomId) {
  if (state.user?.look || !needsNudge(a)) return null; // testers get one button under the whole list (nudgeAll)

  const btn = h('button', { type: 'button', class: 'quiet small nudgebtn', title: `Copies one message. Paste it into ${a.label} in its own app.`, onclick: async () => {
    try { await navigator.clipboard.writeText(joinMessage(roomId)); btn.textContent = 'Copied. Paste it in ' + a.label; }
    catch { btn.textContent = 'Could not copy'; }
    setTimeout(() => { btn.textContent = 'Copy join message'; }, 2600);
  } }, 'Copy join message');
  return btn;
}

// Readiness at a glance: four lights per assistant, always in the same order, each with its word so the state never
// depends on colour alone. Joined, Listening and Replied are about this room; On call is about the Summon button.
function readinessStrip(a) {
  // Testing detail: only accounts on the diagnostics list see these lights. Everyone else sees name, light and status.
  if (!state.user?.diagnostics || a.state === 'awaiting_first_contact') return null;
  const r = a.readiness || {};
  const here = a.state === 'in_room' || a.state === 'away';
  const at = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '');
  const light = (on, word, kind, detail) => h('span', { class: `rd ${kind}${on ? ' on' : ''}`, title: detail, 'aria-label': `${word}: ${on ? 'yes' : 'no'}. ${detail}` },
    h('span', { class: 'led', 'aria-hidden': 'true' }), word);
  const inv = a.invitation;
  let line = '';
  if (here) line = r.listening ? 'Listening now' : r.last_listen_at ? 'Last listened ' + ago(r.last_listen_at) : 'Has not listened yet';
  else if (a.state === 'summoned' && inv) {
    line = ['Summoned ' + ago(inv.summoned_at), inv.called_in ? 'called in, not joined yet' : 'nothing has connected yet', inv.retried ? 'woken a second time' : ''].filter(Boolean).join(' · ');
  }
  return h('div', { class: 'ready' },
    h('div', { class: 'lights' },
      light(here, 'Joined', 'ok', here ? 'Joined at ' + at(r.joined_at) : 'Not in this room'),
      light(Boolean(here && r.listening), 'Listening', 'ok', here && r.listening ? 'A wait from it is open right now' : here ? 'No wait from it is open right now' : 'Not in this room'),
      light(Boolean(here && r.first_reply), 'Replied', 'ok', here && r.first_reply ? 'First reply at ' + at(r.first_reply_at) : 'No reply since it joined'),
      // Only your own assistants have an on-call state you can see.
      'on_call' in a ? light(Boolean(a.on_call), 'On call', 'call', a.on_call ? 'Waiting for Summon: it will join right away' : 'Not waiting for Summon right now') : null),
    line ? h('span', { class: 'sub' }, line) : null);
}

const prettySize = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
function attachmentEl(a) {
  if (a.image) return h('a', { class: 'att-img', href: a.url, target: '_blank', rel: 'noopener', title: a.name }, h('img', { src: a.url, alt: a.name, loading: 'lazy' }));
  const icon = btnIcon('file');
  return h('a', { class: 'att-file', href: a.url, download: a.name }, icon, h('span', { class: 'att-name' }, a.name), h('span', { class: 'att-size' }, prettySize(a.size)));
}

// A zip with no compression, so a folder can travel as one file. Built here in the browser.
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = crcTable[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
async function zipFiles(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.webkitRelativePath || f.name), data = new Uint8Array(await f.arrayBuffer()), crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true); local.setUint16(26, name.length, true);
    parts.push(local.buffer, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(c.buffer, name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((n, p) => n + (p.byteLength ?? p.length), 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

const REACTIONS = ['\u{1F44D}', '\u2764\uFE0F', '\u{1F602}', '\u{1F389}', '\u{1F440}', '\u{1F64F}', '\u2705', '\u2753'];
// Heroes: which of the three columns a message sits in. Worked out from the message id, so it looks random but is the same every time the room is drawn.
function heroesCol(id) {
  let x = 2166136261; for (const ch of String(id)) { x ^= ch.charCodeAt(0); x = Math.imul(x, 16777619); }
  x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; x = Math.imul(x, 0x297a2d39); x ^= x >>> 15;
  return (x >>> 0) % 3;
}
function messageEl(m, tools, rx) {
  // Team-board lines end with a how-to for the AIs, in brackets. People do not need it.
  if (m.kind === 'system') return h('div', { class: 'msg system' }, String(m.text || '').replace(/\s*\(rooms_board [^)]*\)\s*$/, ''));
  const time = new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const el = h('div', { class: 'msg' }, ownerBadge(avatar(m.from, m.kind === 'agent' ? 'ai' + (String(m.id).startsWith('ghost-') ? ' ghostav' : '') : '', m.provider, m.kind === 'human' ? m.sender_id : ''), m.kind === 'agent' ? m.owner : '', m.owner_id),
    h('div', { class: 'grow' },
      h('div', { class: 'who' }, m.from, m.kind === 'agent' && h('span', { class: 'tag' }, 'AI'), m.kind === 'agent' && roomShared && m.owner ? h('span', { class: 'ownr' }, '\u00B7 ' + m.owner) : null, h('span', { class: 'when' }, time), m.edited ? h('span', { class: 'when' }, '(edited)') : null, (m.to && m.to.length) ? h('span', { class: 'to' }, ' to ' + m.to.join(', ')) : null,
        rx ? h('button', { type: 'button', class: 'quiet reactbtn', title: 'React', 'aria-label': 'React to this message', onclick: (e) => { const pick = e.currentTarget.closest('.grow').querySelector('.reactpick'); pick.hidden = !pick.hidden; } }, '\u263A+') : null,
        tools ? h('span', { class: 'mtools' }, h('button', { type: 'button', class: 'quiet', onclick: () => tools.edit(m) }, 'Edit'), h('button', { type: 'button', class: 'quiet', onclick: () => tools.remove(m) }, 'Delete')) : null),
      h('div', { class: 'text' }, textWithDiagrams(m.text)),
      (m.attachments || []).length ? h('div', { class: 'atts' }, ...m.attachments.map(attachmentEl)) : null,
      (m.reactions || []).length ? h('div', { class: 'reacts' }, ...m.reactions.map((r) => h('button', { type: 'button', class: 'react' + (r.ids.includes(state.user?.id) ? ' on' : ''), title: r.by.join(', '), 'aria-label': `${r.emoji} ${r.count}: ${r.by.join(', ')}`, onclick: () => rx?.toggle(m, r.emoji) }, `${r.emoji} ${r.count}`))) : null,
      rx ? h('div', { class: 'reactpick', hidden: true }, REACTIONS.map((e) => h('button', { type: 'button', 'aria-label': 'React ' + e, onclick: () => rx.toggle(m, e) }, e))) : null));
  el.style.setProperty('--pc', speakerColor(m)); // set through the style object: the page's security policy blocks style attributes
  el.style.setProperty('--hcol', heroesCol(m.id));
  return el;
}

// Choose a profile picture: shrunk to 256 px in the browser, then stored with the account.
function nameDialog() {
  const err = h('p', { class: 'error', role: 'alert' });
  const inp = h('input', { type: 'text', id: 'newname', value: state.user.name, maxlength: 60, autocomplete: 'name', 'aria-label': 'Your name', required: true });
  dialog.replaceChildren(h('form', { class: 'dlg stack', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    try { const r = await api('PUT', '/api/name', { name: inp.value }); state.user.name = r.name; dialog.close(); route(); }
    catch (ex) { err.textContent = ex.message; }
  } }, h('h2', {}, 'Change your name'),
  h('p', { class: 'muted small' }, 'This is the name people see in rooms and on your new messages. Messages you already sent keep the name they were sent with.'),
  h('label', { for: 'newname' }, 'Name'), inp, err,
  h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Save'), h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'))));
  dialog.showModal(); inp.focus(); inp.select();
}
function passwordDialog() {
  const err = h('p', { class: 'error', role: 'alert' }), ok = h('p', { class: 'muted small', role: 'status' });
  const cur = h('input', { type: 'password', id: 'pwcur', autocomplete: 'current-password', 'aria-label': 'Current password', required: true });
  const n1 = h('input', { type: 'password', id: 'pwnew', autocomplete: 'new-password', minlength: 8, maxlength: 200, 'aria-label': 'New password', required: true });
  const n2 = h('input', { type: 'password', id: 'pwnew2', autocomplete: 'new-password', minlength: 8, maxlength: 200, 'aria-label': 'New password again', required: true });
  const save = h('button', { class: 'primary', type: 'submit' }, 'Change password');
  dialog.replaceChildren(h('form', { class: 'dlg stack', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = ''; ok.textContent = '';
    if (n1.value !== n2.value) { err.textContent = 'The two new passwords do not match.'; return; }
    save.disabled = true;
    try { await api('POST', '/api/password/change', { current: cur.value, next: n1.value }); cur.value = n1.value = n2.value = ''; ok.textContent = 'Your password is changed. You were signed out on your other devices.'; save.textContent = 'Done'; save.type = 'button'; save.onclick = () => dialog.close(); }
    catch (ex) { err.textContent = ex.message; }
    save.disabled = false;
  } }, h('h2', {}, 'Change your password'),
  h('p', { class: 'muted small' }, 'Use at least 8 characters. Anywhere else you are signed in will be signed out; this screen stays signed in.'),
  h('label', { for: 'pwcur' }, 'Current password'), cur,
  h('label', { for: 'pwnew' }, 'New password'), n1,
  h('label', { for: 'pwnew2' }, 'New password again'), n2, err, ok,
  h('div', { class: 'row' }, save, h('button', { type: 'button', onclick: () => dialog.close() }, 'Close'))));
  dialog.showModal(); cur.focus();
}
function pictureRow() {
  const status = h('span', { class: 'muted small' }, state.user.avatar_v ? 'Picture set.' : 'No picture yet.');
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': 'Profile picture' });
  file.addEventListener('change', async () => {
    const f = file.files[0]; if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      const size = 256, c = document.createElement('canvas'); c.width = c.height = size;
      const side = Math.min(bmp.width, bmp.height);
      c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
      const r = await api('PUT', '/api/avatar', { image: c.toDataURL('image/png') });
      state.user.avatar_v = r.avatar_v; photos.set(state.user.id, r.avatar_v);
      status.textContent = 'Saved. It shows on your messages now.'; go(location.pathname);
    } catch (ex) { status.textContent = ex.message || 'Could not use that picture.'; }
  });
  const remove = h('button', { type: 'button', class: 'quiet', onclick: async () => {
    try { await api('PUT', '/api/avatar', { image: '' }); state.user.avatar_v = null; photos.delete(state.user.id); status.textContent = 'Picture removed.'; go(location.pathname); }
    catch (ex) { status.textContent = ex.message; }
  } }, 'Remove');
  return h('div', { class: 'stack' }, h('label', {}, 'Profile picture'), h('div', { class: 'row' }, avatar(state.user.name, '', '', state.user.id), file, remove), status);
}

// An upward arrowhead drawn as a shape (not a text character), so it sits exactly in the middle of the round button.
const sendIcon = () => { const sp = h('span', { class: 'sendicon', 'aria-hidden': 'true' });
  sp.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M12 3.5 20 20.5 12 16.2 4 20.5Z"/></svg>'; return sp; };

async function briefingDialog() {
  const err = h('p', { class: 'error', role: 'alert' });
  const info = h('p', { class: 'muted small' });
  const box = h('textarea', { rows: 12, maxlength: 6000, 'aria-label': 'About me', placeholder: 'For example: my name, what I do for work, what I am building, how I like answers (short, plain, no fluff).' });
  const count = h('span', { class: 'muted small' });
  const show = (b) => {
    box.value = b.text; count.textContent = `${b.text.length} / ${b.max_chars}`;
    info.textContent = b.updated && b.text ? `Last updated by ${b.updated_by} on ${new Date(b.updated).toLocaleString()}.` : 'Nothing saved yet.';
  };
  box.addEventListener('input', () => { count.textContent = `${box.value.length} / 6000`; });
  dialog.replaceChildren(h('form', { class: 'dlg stack aboutpage', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    try { const b = await api('PUT', '/api/briefing', { text: box.value }); show(b); info.textContent = b.text ? 'Saved. ' + info.textContent : 'Saved. Your About me is empty.'; }
    catch (ex) { err.textContent = ex.message; }
  } }, h('h2', {}, 'About me'),
  h('p', { class: 'muted small' }, 'Private background that only your own assistants receive when they connect, so a fresh one can answer like it knows you. They are told not to share it unless you ask. Leave out anything sensitive.'),
  pictureRow(), box, h('div', { class: 'row spread' }, info, count), err,
  h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Save'), h('button', { type: 'button', onclick: () => dialog.close() }, 'Close'))));
  dialog.showModal(); box.focus();
  try { show(await api('GET', '/api/briefing')); } catch (ex) { err.textContent = ex.message; }
}

function newRoomDialog() {
  const err = h('p', { class: 'error', role: 'alert' });
  const name = h('input', { id: 'roomname', placeholder: 'For example: Design studio', required: true, maxlength: 80 });
  const up = h('button', { type: 'button', class: 'primary', hidden: true, onclick: () => { toPlan(); } }, 'See plans');
  dialog.replaceChildren(h('form', { class: 'dlg stack', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    try { const { room } = await post('/api/rooms', { name: name.value }); dialog.close(); go('/room/' + room.id); neonBanner('ROOM CREATED', room.name); if (/^\s*xxx\s*$/i.test(room.name)) unlock('triple_x'); nameTrophies(room.name); }
    catch (ex) { err.textContent = ex.message; up.hidden = ex.code !== 'plan_limit'; }
  } }, h('h2', {}, 'New room'), h('div', {}, h('label', { for: 'roomname' }, 'Room name'), name), err,
    h('div', { class: 'row' }, up, h('button', { class: 'primary', type: 'submit' }, 'Create room'), h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'))));
  dialog.showModal(); name.focus();
}

// One light/dark choice for the whole site, landing page and rooms alike. Until the person picks one, follow the device.
function currentTheme() {
  let saved = null;
  try { saved = localStorage.getItem('theme') || localStorage.getItem('ltheme'); } catch { /* storage unavailable */ }
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
function saveTheme(t) { try { localStorage.setItem('theme', t); localStorage.removeItem('ltheme'); } catch { /* storage unavailable */ } }

function landingTheme() {
  let dark = currentTheme() === 'dark';
  const btn = h('button', { class: 'ltoggle', 'aria-label': 'Switch between light and dark mode' });
  const apply = () => {
    document.querySelector('.landing')?.classList.toggle('ldark', dark);
    document.body.classList.toggle('ldark-body', dark);
    btn.textContent = dark ? '☀' : '☾';
    btn.title = dark ? 'Light mode' : 'Dark mode';
  };
  btn.onclick = () => { dark = !dark; apply(); saveTheme(dark ? 'dark' : 'light'); };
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
  // Re-tint the mic whenever the page switches between light and dark.
  new MutationObserver(() => set(cur)).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  return go;
}

// Each person's words get their own color. You are red; the others take the next colors
// in the order they first spoke. Turning colors off makes everyone plain text.
const TB_ICONS = {
  rocket: '<path d="M4 13a8 8 0 0 1 7 7a6 6 0 0 0 3 -5a9 9 0 0 0 6 -8a3 3 0 0 0 -3 -3a9 9 0 0 0 -8 6a6 6 0 0 0 -5 3"/><path d="M7 14a6 6 0 0 0 -3 6a6 6 0 0 0 6 -3"/><circle cx="15" cy="9" r="1"/>',
  palette: '<path d="M12 21a9 9 0 0 1 0 -18c4.97 0 9 3.582 9 8c0 1.06 -.474 2.078 -1.318 2.828c-.844 .75 -1.989 1.172 -3.182 1.172h-2.5a2 2 0 0 0 -1 3.75a1.3 1.3 0 0 1 -1 2.25"/><circle cx="8.5" cy="10.5" r="1"/><circle cx="12.5" cy="7.5" r="1"/><circle cx="16.5" cy="10.5" r="1"/>',
  volume: '<path d="M15 8a5 5 0 0 1 0 8"/><path d="M17.7 5a9 9 0 0 1 0 14"/><path d="M6 15h-2a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h2l3.5 -4.5a.8 .8 0 0 1 1.5 .5v14a.8 .8 0 0 1 -1.5 .5l-3.5 -4.5"/>',
  moon: '<path d="M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7"/>',
};
const SLASH = '<path d="M3 3l18 18"/>';
// A round, thin-line icon button for the top bar. Dimmed and slashed when the feature is off.
function iconButton(label) {
  const btn = h('button', { class: 'quiet iconbtn', 'aria-label': label });
  btn.setIcon = (name, off = false) => {
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + TB_ICONS[name] + (off ? SLASH : '') + '</svg>';
    btn.classList.toggle('off', off);
  };
  return btn;
}

// ---------- Future: a Pro look (blue logo and motto, drifting stars behind the chat, and a few surprises) ----------
const isPro = () => state.user?.plan === 'pro';
// Shared theme: a guest who agrees sees the room owner's look while they are in that room. It lives only in memory (nothing is saved
// to the guest's account), so leaving the room, closing the tab or pressing "Keep my theme" puts their own look back.
const shared = { on: false, name: '', by: '', fx: undefined, jump: false, roomId: null };
// A device set to reduce motion starts with Future off; the first time its owner turns Future on, they are asked once.
const deviceCalm = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const futureOn = () => {
  if (shared.on) return shared.name === 'future';
  if (!isPro()) return false;
  let saved = null;
  try { saved = localStorage.getItem('future'); } catch { /* storage unavailable */ }
  return saved === 'on'; // off until the member turns it on
};
// Future is something a Pro member turns on themselves, and its motion is slow and gentle, so it plays even when the computer
// asks for reduced motion (Windows often has that on by default, which left the stars and logo still).
// The one place motion is switched: the "Motion" box under Future on the Themes page (on unless the member unticks it, kept in this browser).
const calmMotion = () => { try { return Boolean(state.user?.beta) && localStorage.getItem('fmotion') === 'off'; } catch { return false; } };
// Being tried on the owner's and testing accounts first: icon labels, the contrast fixes, and Future without the pop-up. Everyone else keeps what they had.
const previewOn = () => Boolean(state.user?.beta);
let logoTimer = null;
function logoMoment() {
  if (!futureOn() || calmMotion()) return;
  for (const el of document.querySelectorAll('.topbar .brand .logo, .topbar .motto')) {
    el.classList.remove('moment'); void el.offsetWidth; el.classList.add('moment');
    setTimeout(() => el.classList.remove('moment'), 2200);
  }
}
const FCOLORS = {
  blue: { name: 'Blue', sw: '#3b82f6', tint: '235,240,255', col: '96,165,250', line: '120,170,255' },
  pink: { name: 'Pink', sw: '#ec4899', tint: '255,236,246', col: '244,114,182', line: '249,168,212' },
  green: { name: 'Green', sw: '#10b981', tint: '232,255,244', col: '52,211,153', line: '110,231,183' },
  gold: { name: 'Gold', sw: '#f59e0b', tint: '255,248,226', col: '251,191,36', line: '252,211,77' },
};
function fcolor() { return 'blue'; } // the colour picker was removed from Settings, so Future is always its own blue
function applyFcolor() { for (const k of Object.keys(FCOLORS)) document.body.classList.toggle('fc-' + k, k === fcolor() && k !== 'blue'); }
function applyFuture() {
  setTimeout(reportTheme, 400);
  const on = futureOn();
  document.body.classList.toggle('future', on);
  applyFcolor();
  clearInterval(logoTimer); logoTimer = null;
  if (on) logoTimer = setInterval(() => { if (!document.hidden) logoMoment(); }, 150_000);
  stars.refresh();
}
// Turn Future on or off. Used by the Themes page and by the rocket button; it needs no button on the page, so it works from every page.
function setFuture(on) {
  try { localStorage.setItem('future', on ? 'on' : 'off'); if (on) localStorage.setItem('pack', ''); } catch { /* storage unavailable */ }
  if (on) applyPack();
  applyFuture();
  document.dispatchEvent(new Event('future-switch'));
  if (on) { stars.jump(); bootSequence(); setTimeout(logoMoment, 900); }
}
function futureToggle() {
  const btn = iconButton('Future mode');
  btn.classList.add('futurebtn');
  const draw = () => {
    btn.setIcon('rocket', isPro() && !futureOn());
    btn.classList.toggle('locked', !isPro());
    btn.title = !isPro() ? 'Future mode: comes with Pro' : futureOn() ? 'Future mode on' : 'Future mode off';
  };
  btn.onclick = () => {
    if (!isPro()) {
      dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Future mode comes with Pro'),
        h('p', { class: 'muted' }, 'A Pro look for 2Bot2: a blue logo, stars drifting behind your chat, and a few things you have to see for yourself.'),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => { toPlan(); } }, 'Upgrade'), h('button', { onclick: () => dialog.close() }, 'Not now'))));
      if (!dialog.open) dialog.showModal();
      return;
    }
    endShared();
    if (previewOn()) { setFuture(!futureOn()); draw(); return; }
    const turningOn = !futureOn();
    let askedBefore = false;
    try { askedBefore = localStorage.getItem('future_motion_ok') === '1'; } catch { /* storage unavailable */ }
    if (turningOn && !askedBefore) {
      dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Future mode has motion'),
        h('p', { class: 'muted' }, 'Future mode adds motion and effects: stars drift behind your chat, messages animate, and the logo spins now and then.' + (deviceCalm() ? ' Your device is set to reduce motion.' : '') + ' Turn Future mode on?'),
        h('div', { class: 'row' },
          h('button', { class: 'primary', onclick: () => { try { localStorage.setItem('future_motion_ok', '1'); } catch { /* storage unavailable */ } dialog.close(); setFuture(true); draw(); } }, 'Turn it on'),
          h('button', { onclick: () => dialog.close() }, 'Keep it off'))));
      if (!dialog.open) dialog.showModal();
      return;
    }
    setFuture(turningOn); draw();
  };
  document.addEventListener('future-switch', () => { if (btn.isConnected) draw(); });
  draw();
  setTimeout(applyFuture, 0);
  return btn;
}

// Cruise mode (Future): after 90 seconds without touching anything the side panels dim and the stars brighten and pick up speed.
let lastInput = Date.now();
const wake = () => { lastInput = Date.now(); if (document.body.classList.contains('drift')) { document.body.classList.remove('drift'); powerUp(); } };
for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) document.addEventListener(ev, wake, { passive: true, capture: true });
setInterval(() => { document.body.classList.toggle('drift', document.body.classList.contains('future') && !document.hidden && Date.now() - lastInput > 90_000); }, 5000);

// A soft light follows the pointer across the panels (CSS reads --mx / --my; only shown in Future).
let lit = null;
document.addEventListener('pointermove', (e) => {
  if (!document.body.classList.contains('future')) return;
  const p = e.target.closest?.('.panel:not(.chat)');
  if (lit && lit !== p) { lit.style.removeProperty('--mx'); lit.style.removeProperty('--my'); }
  lit = p || null;
  if (!p) return;
  const r = p.getBoundingClientRect();
  p.style.setProperty('--mx', (e.clientX - r.left) + 'px'); p.style.setProperty('--my', (e.clientY - r.top) + 'px');
}, { passive: true });

// Stars drifting toward you behind the messages: slow and faint, never behind the message box. A canvas, paused when the tab is hidden.
const stars = (() => {
  let canvas = null, list = null, ctx = null, field = [], raf = 0, last = 0, warp = 0, hyper = 0, hum = 0, humAt = 0, busy = 0, shoot = null, nextShoot = 0, ro = null;
  let scrollPush = 0, scrollOff = 0, lastTop = 0, cruise = 0; // scrolling nudges the stars; idle for a while = cruise mode
  let ring = null; // an AI arriving: a ring of light spreads from the middle and the stars it passes flare
  const ptr = { x: 0, y: 0, on: false, px: 0, py: 0, glow: 0 }; // pointer over the chat: stars lean away a little and link into constellations
  const rnd = (a, b) => a + Math.random() * (b - a);
  const newStar = (far) => ({ x: rnd(-1, 1), y: rnd(-1, 1), z: far ? rnd(0.75, 1) : rnd(0.08, 1), pz: 0 });
  function place() {
    if (!canvas || !list) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.style.top = list.offsetTop + 'px'; canvas.style.height = list.offsetHeight + 'px'; canvas.style.width = list.offsetWidth + 'px'; canvas.style.left = list.offsetLeft + 'px';
    canvas.width = Math.max(1, Math.round(list.offsetWidth * dpr)); canvas.height = Math.max(1, Math.round(list.offsetHeight * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const want = Math.round(Math.min(220, Math.max(60, (list.offsetWidth * list.offsetHeight) / 2600)));
    while (field.length < want) field.push(newStar(false));
    field.length = want;
  }
  function frame(t) {
    raf = 0;
    if (!canvas?.isConnected || !futureOn()) return;
    const dt = Math.min(0.05, last ? (t - last) / 1000 : 0.016); last = t;
    const w = canvas.width / (Math.min(2, window.devicePixelRatio || 1)), hgt = canvas.height / (Math.min(2, window.devicePixelRatio || 1));
    ptr.px += ((ptr.on ? (ptr.x - w / 2) / w : 0) - ptr.px) * Math.min(1, dt * 3);
    ptr.py += ((ptr.on ? (ptr.y - hgt / 2) / hgt : 0) - ptr.py) * Math.min(1, dt * 3);
    ptr.glow += ((ptr.on ? 1 : 0) - ptr.glow) * Math.min(1, dt * 4);
    const cx = w / 2 - ptr.px * 46, cy = hgt / 2 - ptr.py * 46, fov = Math.max(w, hgt) * 0.5;
    const near = [];
    let ringR = -1, ringA = 0;
    if (ring) { ring.life += dt; const k = ring.life / 1.5; if (k >= 1) ring = null; else { ringR = (1 - Math.pow(1 - k, 2.2)) * Math.hypot(w, hgt) * 0.6; ringA = 1 - k; } }
    const dark = currentTheme() === 'dark';
    const fc = FCOLORS[fcolor()];
    const tint = dark ? fc.tint : '40,70,140';
    const peak = dark ? 0.6 : 0.42;
    const still = calmMotion();
    // The jump holds full speed, then brakes hard: the stars snap back to dots and the whole page lurches like a car stopping short.
    if (hyper > 0) { hyper -= dt; warp = 1; if (hyper < 0.35) glitchOn(); if (hyper <= 0) { hyper = 0; warp = 0; brakeJolt(); } }
    else warp = Math.max(0, warp - dt / 0.15);
    // Engine hum: the stars drift faster while an AI is writing a reply, and ease back when the room is quiet.
    if (t - humAt > 300) { humAt = t; busy = document.querySelector('.typingrow:not([hidden]), .side .who.thinking') ? 1 : 0; }
    hum += (busy - hum) * Math.min(1, dt * 1.6);
    const speed = still ? 0 : 0.035 + 0.09 * cruise + 0.075 * hum + 1.6 * Math.pow(warp, 2);
    ctx.clearRect(0, 0, w, hgt);
    scrollOff += (scrollPush - scrollOff) * Math.min(1, dt * 8); scrollPush *= 1 - Math.min(1, dt * 3);
    cruise += ((document.body.classList.contains('drift') ? 1 : 0) - cruise) * Math.min(1, dt * 0.8);
    const stretch = Math.min(1, Math.abs(scrollOff) / 30);
    for (const s of field) {
      s.pz = s.z;
      s.z -= speed * dt;
      if (s.z <= 0.03) { Object.assign(s, newStar(true)); s.pz = s.z; continue; }
      const sx = cx + (s.x / s.z) * fov, sy = cy + (s.y / s.z) * fov - scrollOff * (1.2 - s.z);
      if (sx < -10 || sx > w + 10 || sy < -10 || sy > hgt + 10) { Object.assign(s, newStar(true)); s.pz = s.z; continue; }
      if (ptr.glow > 0.02 && warp < 0.05) { const dx = sx - ptr.x, dy = sy - ptr.y, d2 = dx * dx + dy * dy; if (d2 < 150 * 150) near.push({ x: sx, y: sy, d: Math.sqrt(d2) }); }
      let a = peak * (1 + cruise * 0.5) * Math.min(1, 0.22 + (1 - s.z) * 1.1);
      let r = Math.max(0.5, (1 - s.z) * 1.7);
      if (ringR >= 0) { const off = Math.abs(Math.hypot(sx - w / 2, sy - hgt / 2) - ringR); if (off < 36) { const b = (1 - off / 36) * ringA; a = Math.min(1, a + b * 0.8); r += b * 1.6; } }
      if (warp > 0.05) {
        const px = cx + (s.x / s.pz) * fov, py = cy + (s.y / s.pz) * fov;
        ctx.strokeStyle = `rgba(${tint},${a})`; ctx.lineWidth = r; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(sx, sy); ctx.stroke();
      } else if (stretch > 0.12) {
        // Gravity pull: scrolling fast stretches the stars into short streaks, longer for the near ones.
        ctx.strokeStyle = `rgba(${tint},${a})`; ctx.lineWidth = r; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx, sy + Math.sign(scrollOff) * stretch * 38 * (1.15 - s.z)); ctx.stroke();
      } else { ctx.fillStyle = `rgba(${tint},${a})`; ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill(); }
    }
    if (ringR >= 0) {
      const col = dark ? FCOLORS[fcolor()].col : '37,99,235';
      ctx.lineWidth = 2; ctx.strokeStyle = `rgba(${col},${0.55 * ringA})`; ctx.shadowColor = `rgba(${col},${ringA})`; ctx.shadowBlur = 18;
      ctx.beginPath(); ctx.arc(w / 2, hgt / 2, ringR, 0, Math.PI * 2); ctx.stroke();
      ctx.shadowBlur = 0; ctx.lineWidth = 1; ctx.strokeStyle = `rgba(${col},${0.25 * ringA})`;
      ctx.beginPath(); ctx.arc(w / 2, hgt / 2, ringR * 0.82, 0, Math.PI * 2); ctx.stroke();
    }
    // Stars near the pointer join up into a constellation.
    if (near.length > 1) {
      const line = dark ? FCOLORS[fcolor()].line : '40,90,200';
      ctx.lineWidth = 0.8;
      for (let i = 0; i < near.length && i < 14; i++) for (let j = i + 1; j < near.length && j < 14; j++) {
        const A = near[i], B = near[j], d = Math.hypot(A.x - B.x, A.y - B.y);
        if (d > 110) continue;
        const al = ptr.glow * (dark ? 0.55 : 0.4) * (1 - d / 110) * (1 - Math.max(A.d, B.d) / 150);
        ctx.strokeStyle = `rgba(${line},${al})`; ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
      }
      for (const A of near.slice(0, 14)) { ctx.fillStyle = `rgba(${line},${ptr.glow * 0.5 * (1 - A.d / 150)})`; ctx.beginPath(); ctx.arc(A.x, A.y, 1.8, 0, Math.PI * 2); ctx.fill(); }
    }
    // Now and then, a shooting star.
    if (!still) {
      if (!nextShoot) nextShoot = t + rnd(25_000, 60_000);
      if (!shoot && t > nextShoot) { const fromLeft = Math.random() < 0.5; shoot = { x: fromLeft ? rnd(0, w * 0.4) : rnd(w * 0.6, w), y: rnd(0, hgt * 0.45), vx: (fromLeft ? 1 : -1) * rnd(380, 560), vy: rnd(120, 220), life: 0 }; nextShoot = t + rnd(40_000, 90_000); }
      if (shoot) {
        shoot.life += dt; shoot.x += shoot.vx * dt; shoot.y += shoot.vy * dt;
        const fade = Math.max(0, 1 - shoot.life / 0.9);
        const g = ctx.createLinearGradient(shoot.x, shoot.y, shoot.x - shoot.vx * 0.18, shoot.y - shoot.vy * 0.18);
        g.addColorStop(0, `rgba(${tint},${(dark ? 0.8 : 0.5) * fade})`); g.addColorStop(1, `rgba(${tint},0)`);
        ctx.strokeStyle = g; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(shoot.x, shoot.y); ctx.lineTo(shoot.x - shoot.vx * 0.18, shoot.y - shoot.vy * 0.18); ctx.stroke();
        if (fade <= 0) shoot = null;
      }
    }
    if (!still || warp > 0 || hyper > 0) raf = requestAnimationFrame(frame);
  }
  const start = () => { if (!raf && canvas && futureOn() && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  return {
    mount(section, messages) {
      ro?.disconnect();
      canvas = h('canvas', { class: 'stars', 'aria-hidden': 'true' }); ctx = canvas.getContext('2d'); list = messages;
      section.prepend(canvas);
      section.addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect(); ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top; ptr.on = ptr.y >= 0 && ptr.y <= r.height; });
      section.addEventListener('pointerleave', () => { ptr.on = false; });
      lastTop = messages.scrollTop;
      messages.addEventListener('scroll', () => { const d = messages.scrollTop - lastTop; lastTop = messages.scrollTop; if (Math.abs(d) < 400) scrollPush = Math.max(-70, Math.min(70, scrollPush + d * 0.3)); }, { passive: true });
      ro = new ResizeObserver(() => { place(); if (calmMotion()) { cancelAnimationFrame(raf); raf = 0; start(); } }); ro.observe(messages);
      place(); this.refresh();
    },
    refresh() {
      if (!canvas) return;
      canvas.hidden = !futureOn();
      if (futureOn()) start(); else { cancelAnimationFrame(raf); raf = 0; hyper = 0; warp = 0; app.classList.remove('hyperdim'); }
    },
    jump() { if (!calmMotion()) { warp = 1; hyper = 2.4; app.classList.add('hyperdim'); start(); } },
    pulse() { ring = { life: 0 }; start(); },
  };
})();

// ---------- Themes: Standard, Future (Pro) and Neon Coast (a sunset, neon-lit look for the whole room) ----------
const BETA_PACKS = ['tokyo', 'rain', 'hiphop', 'heroes']; // still in testing: only the owner picks these; guests see them inside the owner's room
const OWNER_PACKS = ['heroes', 'hiphop']; // the owner's own: only for the owner and the accounts he ticks (private_themes), not for testing accounts
const PACKS = ['neon', 'tokyo', 'rain', 'horror', 'matrix', 'hiphop', 'heroes'];
const onPhone = () => Boolean(window.matchMedia?.('(max-width: 700px), (pointer: coarse) and (max-width: 950px)').matches); // Digital Rain is left off phones
const packName = () => { if (shared.on) return PACKS.includes(shared.name) && !(shared.name === 'matrix' && onPhone()) ? shared.name : ''; if (!state.user || !isPro()) return ''; try { const v = localStorage.getItem('pack'); return PACKS.includes(v) && !(v === 'matrix' && onPhone()) && (OWNER_PACKS.includes(v) ? state.user.private_themes : !BETA_PACKS.includes(v) || state.user.admin) ? v : ''; } catch { return ''; } };
const packOn = () => packName() === 'neon';
const tokyoOn = () => packName() === 'tokyo';
const horrorOn = () => packName() === 'horror';
const rainOn = () => packName() === 'rain';
const matrixOn = () => packName() === 'matrix';
const hiphopOn = () => packName() === 'hiphop';
const heroesOn = () => packName() === 'heroes';
const heroesPref = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }; // a Heroes setting from localStorage
// Heroes chat darkness, 0 to 100 (60 is the look the theme started with). Kept on this device.
const heroesDim = () => { const v = Number(heroesPref('hdim', '60')); return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 60; };
const heroesDimApply = () => { const v = heroesDim() / 100; document.body.style.setProperty('--hbox', v.toFixed(2)); document.body.style.setProperty('--hline', Math.min(1, v / .6).toFixed(2)); };
const heroesFx = () => { try { const v = localStorage.getItem('hfx'); return v === 'off' || v === 'lite' ? v : 'full'; } catch { return 'full'; } }; // Heroes effects: off, lite or full (default)
// Neon Downpour: a photographic, rain-soaked neon street (public/theme/cyberpunk-rain.svg, animated rain, ripples and mist).
// Visitors who ask their device for less motion get the still copy of the same picture.
const rainImg = () => '/theme/cyberpunk-rain-' + (matchMedia('(orientation: portrait)').matches ? 'tall' : 'wide') + '.svg';
function rainScene() {
  const el = document.createElement('div');
  el.className = 'rainscene'; el.setAttribute('aria-hidden', 'true');
  // One picture for computers and one for phones held upright; it switches when the phone turns. Choosing the theme is the opt-in, so the rain moves whatever the device motion setting.
  const img = h('img', { class: 'rainimg', src: rainImg(), alt: '', decoding: 'async' });
  const mq = matchMedia('(orientation: portrait)'), onTurn = () => { if (!el.isConnected) { mq.removeEventListener('change', onTurn); return; } img.setAttribute('src', rainImg()); };
  mq.addEventListener('change', onTurn);
  el.append(img, h('i', { class: 'rainvig' }));
  return el;
}
// Cyber Tokyo Rain: a rainy neon city at night, all drawn here as plain shapes (original artwork). Always dark.
function tokyoScene() {
  const R = wpRng(1989), pick = (a) => a[Math.floor(R() * a.length)];
  const NEON = ['#ff5a36', '#ffb347', '#2fe0c4', '#e8f6ff', '#ff8a4c'];
  const far = Array.from({ length: 26 }, (_, i) => { const w = 40 + R() * 50, hgt = 120 + R() * 230; return `<rect x="${(i * 64 - 20 + R() * 20).toFixed(0)}" y="${(620 - hgt).toFixed(0)}" width="${w.toFixed(0)}" height="${hgt.toFixed(0)}" fill="#08141f"/>`; }).join('');
  const sign = (x, y, hgt, col, d) => {
    let bits = '', yy = y + 6;
    while (yy < y + hgt - 10) { const seg = 10 + R() * 16; bits += R() < 0.65 ? `<rect x="${x + 4}" y="${yy.toFixed(0)}" width="${(10 + R() * 10).toFixed(0)}" height="4" fill="#fff"/>` : `<rect x="${x + 4}" y="${yy.toFixed(0)}" width="4" height="${seg.toFixed(0)}" fill="#fff"/>`; yy += seg + 6; }
    return `<g class="tk-flick" data-v="--d:${d}s"><rect x="${x - 2}" y="${y}" width="30" height="${hgt}" rx="4" fill="${col}" opacity=".35"/><rect x="${x}" y="${y}" width="26" height="${hgt}" rx="3" fill="#060d16" stroke="${col}" stroke-width="3"/>${bits}</g>`;
  };
  const specs = [[10, 150, 230], [190, 110, 300], [330, 170, 380], [560, 120, 260], [1000, 130, 300], [1160, 180, 420], [1380, 120, 340], [1500, 130, 250]];
  const towers = specs.map(([x, w, hgt], i) => {
    const top = 700 - hgt; let win = '', signs = '';
    for (let wy = top + 14; wy < 690; wy += 18) for (let wx = x + 10; wx < x + w - 12; wx += 16) if (R() < 0.45) win += `<rect class="tk-win" x="${wx}" y="${wy}" width="7" height="9" fill="${pick(['#ffd9a0', '#9fe9ff', '#ffb347'])}" data-v="--d:${(R() * 8).toFixed(1)}s"/>`;
    const n = 1 + (i % 2);
    for (let k = 0; k < n; k++) signs += sign(x + 14 + k * 46 + R() * 10, top + 30 + R() * 40, 90 + R() * Math.min(150, hgt - 110), pick(NEON), (R() * 6).toFixed(1));
    return `<g><rect x="${x}" y="${top}" width="${w}" height="${hgt}" fill="#060d16"/><rect x="${x}" y="${top}" width="${w}" height="3" fill="#19e3ff" opacity=".5"/><rect x="${x + w * 0.5 - 1}" y="${top - 26}" width="2" height="26" fill="#060d16"/><circle class="tk-beacon" cx="${x + w * 0.5}" cy="${top - 28}" r="3" fill="#ff2e53" data-v="--d:${(i * 0.7).toFixed(1)}s"/>${win}${signs}</g>`;
  }).join('');
  const board = `<g class="tk-holo"><rect x="680" y="290" width="240" height="140" rx="8" fill="#ffb347" opacity=".12"/><rect x="680" y="290" width="240" height="140" rx="8" fill="none" stroke="#ffb347" stroke-width="3"/><circle cx="800" cy="345" r="26" fill="none" stroke="#ff5a36" stroke-width="5"/><rect x="706" y="388" width="188" height="6" fill="#ff5a36"/><rect x="706" y="402" width="120" height="6" fill="#ffb347"/></g>`;
  const ship = (y, dur, dl, s, col, rev) => `<g transform="translate(0 ${y})"><g class="tk-ship ${rev ? 'rev' : ''}" data-v="--dur:${dur}s;--dl:${dl}s"><g transform="scale(${s})"><ellipse cx="0" cy="0" rx="26" ry="6" fill="#1a1040"/><rect x="-14" y="-8" width="28" height="6" rx="3" fill="#2a1a60"/><circle cx="${rev ? 22 : -22}" cy="0" r="3.2" fill="${col}"/><ellipse cx="${rev ? 70 : -70}" cy="1" rx="46" ry="4" fill="${col}" opacity=".35"/></g></g></g>`;
  const rain = Array.from({ length: 110 }, () => `<line class="tk-rain" x1="0" y1="0" x2="-6" y2="26" stroke="#bfe9ff" stroke-width="1.2" data-v="--x:${(R() * 1700 - 50).toFixed(0)}px;--d:${(-R() * 2).toFixed(2)}s;--dur:${(0.55 + R() * 0.5).toFixed(2)}s"/>`).join('');
  const steam = [180, 640, 1010, 1420].map((x, i) => `<ellipse class="tk-steam" cx="${x}" cy="800" rx="26" ry="14" fill="#cfd8ff" data-v="--d:${i * 2.1}s"/>`).join('');
  const refl = specs.map(([x, w], i) => `<rect class="tk-refl" x="${x + 6}" y="705" width="${w - 12}" height="190" fill="${NEON[i % 5]}" data-v="--d:${(i * 0.9).toFixed(1)}s"/>`).join('');
  const el = document.createElement('div');
  el.className = 'tokyoscene'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg"><defs>
    <linearGradient id="tkSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#01040a"/><stop offset=".55" stop-color="#06141f"/><stop offset=".8" stop-color="#0b2c36"/><stop offset="1" stop-color="#14525a"/></linearGradient>
    <linearGradient id="tkRoad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#08161f"/><stop offset="1" stop-color="#02060a"/></linearGradient>
    <linearGradient id="tkBeam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#bfe9ff" stop-opacity=".35"/><stop offset="1" stop-color="#bfe9ff" stop-opacity="0"/></linearGradient>
    <linearGradient id="tkRefl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <radialGradient id="tkGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#2fe0c4" stop-opacity=".35"/><stop offset="1" stop-color="#2fe0c4" stop-opacity="0"/></radialGradient></defs>
    <rect width="1600" height="900" fill="url(#tkSky)"/><ellipse cx="800" cy="640" rx="760" ry="260" fill="url(#tkGlow)"/>
    <g>${far}</g>
    <polygon class="tk-beam" points="1180,700 1120,-200 1260,-200" fill="url(#tkBeam)"/>
    ${ship(170, 38, -4, 1.1, '#ff5a36', false)}${ship(250, 52, -30, 0.8, '#e8f6ff', true)}${ship(120, 66, -18, 0.6, '#ffb347', false)}${ship(330, 44, -22, 1.4, '#2fe0c4', true)}
    <g>${towers}</g>${board}
    <rect y="700" width="1600" height="200" fill="url(#tkRoad)"/><rect y="698" width="1600" height="3" fill="#ffb347" opacity=".6"/>
    <g class="tk-reflgrp">${refl}</g>
    ${steam}<g>${rain}</g></svg>`;
  for (let i = 0; i < 16; i++) { const d = document.createElement('i'); d.className = 'tkdrop'; d.dataset.v = `--l:${(R() * 100).toFixed(1)}%;--d:${(-R() * 14).toFixed(1)}s;--dur:${(7 + R() * 9).toFixed(1)}s;--h:${(24 + R() * 50).toFixed(0)}px`; el.append(d); }
  el.querySelectorAll('[data-v]').forEach((e) => { for (const kv of e.dataset.v.split(';')) { const [k, v] = kv.split(':'); if (k) e.style.setProperty(k, v); } });
  return el;
}
// Haunted Hours: a dark room with drifting fog, a flickering candle, film grain and, now and then, something watching from the edge.
// Everything is CSS except the watcher, which moves on a slow timer and stops when the theme is switched off.
let watchTimer = null;
// The cemetery behind Haunted Hours, drawn here as plain shapes: moon, dead trees, crooked stones, an inverted cross on the hill,
// and a candle-lit circle on the ground that flares when the room rises.
function horrorCemetery() {
  const R = wpRng(666);
  const tree = (x, y, ang, len, depth, out) => {
    if (depth > 6 || len < 6) return;
    const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
    (out[depth] = out[depth] || []).push(`M${x.toFixed(0)} ${y.toFixed(0)}L${x2.toFixed(0)} ${y2.toFixed(0)}`);
    const n = depth < 2 ? 2 : (R() < 0.7 ? 2 : 1);
    for (let i = 0; i < n; i++) tree(x2, y2, ang + (R() - 0.5) * 1.15 + (i ? 0.25 : -0.25), len * (0.68 + R() * 0.12), depth + 1, out);
  };
  const drawTree = (x, y, h, seed) => { const out = []; tree(x, y, -Math.PI / 2 + (seed % 2 ? 0.12 : -0.12), h, 0, out); return out.map((d, i) => `<path d="${d.join('')}" stroke="#040305" stroke-width="${Math.max(1.2, 9 - i * 1.6).toFixed(1)}" fill="none" stroke-linecap="round"/>`).join(''); };
  const stone = (x, y, w, hgt, kind, rot, shade) => {
    const col = shade ? '#1c171c' : '#2b2530', edge = shade ? '#2a222a' : '#51485a';
    let body;
    if (kind === 0) body = `<path d="M${x - w / 2} ${y}V${y - hgt + w / 2}A${w / 2} ${w / 2} 0 0 1 ${x + w / 2} ${y - hgt + w / 2}V${y}Z" fill="${col}" stroke="${edge}" stroke-width="1.5"/><path d="M${x - w * 0.22} ${y - hgt * 0.62}h${w * 0.44}M${x - w * 0.22} ${y - hgt * 0.5}h${w * 0.3}" stroke="${edge}" stroke-width="1.5" opacity=".7"/>`;
    else if (kind === 1) body = `<path d="M${x - w * 0.16} ${y}V${y - hgt * 0.62}H${x - w * 0.5}V${y - hgt * 0.78}H${x - w * 0.16}V${y - hgt}H${x + w * 0.16}V${y - hgt * 0.78}H${x + w * 0.5}V${y - hgt * 0.62}H${x + w * 0.16}V${y}Z" fill="${col}" stroke="${edge}" stroke-width="1.5"/>`;
    else body = `<path d="M${x - w / 2} ${y}V${y - hgt}L${x} ${y - hgt - w * 0.35}L${x + w / 2} ${y - hgt}V${y}Z" fill="${col}" stroke="${edge}" stroke-width="1.5"/>`;
    return `<g transform="rotate(${rot} ${x} ${y})">${body}</g>`;
  };
  let stones = '';
  for (let i = 0; i < 26; i++) { const x = 40 + R() * 1520, row = R(), y = 640 + row * 190, s = 0.6 + row * 0.9; if (Math.abs(x - 800) < 280 && y > 720) continue; stones += stone(x, y, 46 * s, 90 * s * (0.8 + R() * 0.5), Math.floor(R() * 3), (R() - 0.5) * 22, row < 0.4); }
  const stars = Array.from({ length: 46 }, () => `<circle cx="${(R() * 1600).toFixed(0)}" cy="${(R() * 360).toFixed(0)}" r="${(0.7 + R() * 1.2).toFixed(1)}" fill="#e9e2d3" class="hstar" data-v="--d:${(R() * 6).toFixed(1)}s"/>`).join('');
  // Pentagram on the ground, flattened to look like it lies on the grass.
  const pt = (k, r) => { const a = -Math.PI / 2 + k * (2 * Math.PI / 5); return [Math.cos(a) * r, Math.sin(a) * r]; };
  const star = [0, 2, 4, 1, 3].map((k) => pt(k, 300).map((v) => v.toFixed(1)).join(',')).join(' ');
  const runes = Array.from({ length: 28 }, (_, i) => { const a = i / 28 * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a); return `<line x1="${(c * 306).toFixed(1)}" y1="${(s * 306).toFixed(1)}" x2="${(c * (i % 2 ? 330 : 322)).toFixed(1)}" y2="${(s * (i % 2 ? 330 : 322)).toFixed(1)}"/>`; }).join('');
  const candles = Array.from({ length: 5 }, (_, k) => { const [px, py] = pt(k, 300); const X = 800 + px, Y = 800 + py * 0.22; return `<g><rect x="${(X - 4).toFixed(0)}" y="${(Y - 22).toFixed(0)}" width="8" height="22" fill="#d9cfbb"/><ellipse class="hflame" cx="${X.toFixed(0)}" cy="${(Y - 30).toFixed(0)}" rx="5" ry="10" fill="#ffb347" data-v="--d:${(k * 0.37).toFixed(2)}s"/><circle cx="${X.toFixed(0)}" cy="${(Y - 30).toFixed(0)}" r="26" fill="url(#hcg)" class="hflame" data-v="--d:${(k * 0.29).toFixed(2)}s"/></g>`; }).join('');
  const crow = (y, dur, dl, s) => `<g class="hcrow" data-v="--y:${y}px;--dur:${dur}s;--dl:${dl}s"><g transform="scale(${s})"><path class="hflap" d="M-16 0Q-8 -10 0 0Q8 -10 16 0Q8 -3 0 3Q-8 -3 -16 0Z" fill="#030204"/></g></g>`;
  return `<svg class="hcem" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg"><defs>
    <linearGradient id="hsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#05070d"/><stop offset=".6" stop-color="#120c14"/><stop offset="1" stop-color="#3a0f14"/></linearGradient>
    <radialGradient id="hmoon" cx=".5" cy=".5" r=".5"><stop offset=".4" stop-color="#e9e2d3" stop-opacity=".35"/><stop offset="1" stop-color="#b3262c" stop-opacity="0"/></radialGradient>
    <radialGradient id="hcg" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffb347" stop-opacity=".45"/><stop offset="1" stop-color="#ffb347" stop-opacity="0"/></radialGradient>
    <filter id="hglow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"/></filter></defs>
    <rect width="1600" height="900" fill="url(#hsky)"/>${stars}
    <circle class="hmoonhalo" cx="1400" cy="190" r="300" fill="url(#hmoon)"/><circle class="hmoondisc" cx="1400" cy="190" r="104" fill="#cfc7b5" opacity=".88"/><g class="hmoondisc" fill="#b9b09c" opacity=".55"><circle cx="1362" cy="162" r="19"/><circle cx="1432" cy="222" r="26"/><circle cx="1380" cy="246" r="11"/><circle cx="1440" cy="156" r="9"/></g>
    <path d="M0 640Q200 560 420 610T800 590T1200 620T1600 570V900H0Z" fill="#0c080c"/>
    <g>${drawTree(220, 640, 150, 1)}${drawTree(1400, 650, 170, 2)}${drawTree(700, 600, 80, 3)}</g>
    <path d="M0 690Q300 640 640 680T1240 670T1600 650V900H0Z" fill="#070509"/>
    <g class="hcross" opacity=".95"><rect x="418" y="520" width="9" height="150" fill="#1d1519"/><rect x="396" y="632" width="53" height="9" fill="#1d1519"/><rect x="418" y="520" width="9" height="150" fill="none" stroke="#b3262c" stroke-width="1" opacity=".6"/></g>
    <g>${stones}</g>
    <g class="hcircle" transform="translate(800 800) scale(1 .22)" fill="none" stroke="#c4302f" stroke-width="5"><circle r="300" filter="url(#hglow)" opacity=".7"/><circle r="300"/><circle r="333" stroke-width="3"/><polygon points="${star}" stroke-linejoin="round"/><g stroke-width="3">${runes}</g></g>
    ${candles}${crow(120, 46, -8, 1.4)}${crow(210, 62, -30, 1)}${crow(90, 78, -52, 0.8)}</svg>`;
}

// Haunted Hours: when you walk into a room, every panel lies wrecked on the ground, then pulls itself back up one piece at a time.
// It runs once per room visit, only if you agreed to the effects, and any tap or key skips straight to the finished room.
const horrorFx = () => { if (shared.on && shared.name === 'horror') return shared.fx || 'calm'; try { return localStorage.getItem('horrorfx'); } catch { return null; } };
// The Ouija planchette writes new messages in Haunted Hours. On by default once you have agreed to the effects; Themes has a switch.
const ouijaPref = () => { try { return localStorage.getItem('ouija') !== 'off'; } catch { return true; } };
const ouijaOn = () => horrorOn() && horrorFx() === 'on' && ouijaPref(); // choosing "Raise the dead" is an explicit opt-in, even with reduced motion set
let ouijaMod = null;
function ouijaWrite(el) {
  const t = el.querySelector('.text');
  if (!t || !t.textContent.trim() || t.querySelector('svg,img,canvas,pre,video')) return;
  t.classList.add('ouija-hide'); // before the first paint, so the finished text never flashes
  const free = () => t.classList.remove('ouija-hide');
  setTimeout(free, 9000); // however it ends, a message is never left invisible
  (ouijaMod ||= import('/ouija.js')).then((m) => m.ouija(el)).catch(free);
}
const horrorCalm = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
let riseEnd = null, riseStop = null, riseWatch = null;
const riseSeen = new Set(); // rooms that have already had their rise this visit
let riseGlass = null;
function glassClear() { // the mended cracks are gone for good
  clearTimeout(riseGlass); riseGlass = null;
  document.querySelectorAll('.hclone.hsplit').forEach((c) => c.remove()); document.querySelectorAll('.hglass:not(.hglass-end)').forEach((c) => c.remove());
  document.querySelectorAll('.panel.chat').forEach((c) => c.style.removeProperty('--hf'));
}
function horrorFinish(keepGlass) { // keepGlass: the cracks in the chat are still healing, so the glass stays a little longer
  if (riseEnd) { clearTimeout(riseEnd); riseEnd = null; }
  if (keepGlass !== true) glassClear(); else document.querySelectorAll('.hclone.hsplit').forEach((c) => c.remove()); // the halves are one board again; its own glass carries on healing
  for (const el of document.querySelectorAll('.hrise')) { el.classList.remove('hrise', 'hsplit', 'hsplit-a'); for (const k of ['--hx', '--hy', '--hr', '--hd', '--gx', ...(keepGlass === true ? [] : ['--hf'])]) el.style.removeProperty(k); }
  document.querySelector('.horrorscene')?.classList.remove('ritual');
  if (riseWatch) { riseWatch.disconnect(); riseWatch = null; }
  if (riseStop) { riseStop(); riseStop = null; }
  for (const ev of ['pointerdown', 'keydown']) document.removeEventListener(ev, horrorFinish, true);
}
function horrorRise() {
  if (!horrorOn() || horrorFx() !== 'on') return;
  horrorFinish();
  const vh = window.innerHeight, els = [...document.querySelectorAll('.topbar > *, .shell > .panel, .shell > .side > *')].filter((e) => e.getBoundingClientRect().height > 0);
  if (!els.length) return;
  // Three knocks at the door, and the pieces land on them: the bottom ones first, the middle ones second, the two top bar pieces last
  // (they have the furthest to rise). A piece touches down at 72% of its animation, so its start time is the knock time minus that.
  const KNOCK = [1.7, 2.8, 3.9], DUR = [1.5, 1.8, 2.4], group = (el) => (el.closest('.topbar') ? 2 : el.matches('.panel.rooms') ? 0 : el.matches('.panel.chat') ? 1 : el.parentElement?.firstElementChild === el ? 1 : 0);
  const startAt = (g) => KNOCK[g] - DUR[g] * 0.72, t0ms = performance.now();
  const dev = nameIs666(h666.name); // room 666: everything stays wrecked and lands together on the last knock
  const drop = (el, g, late) => {
    if (dev) g = 2;
    const delay = late ? Math.max(-0.4, startAt(g) - (performance.now() - t0ms) / 1000) : startAt(g);
    el.style.setProperty('--hdur', DUR[g] + 's');
    const r = el.getBoundingClientRect(), side = Math.random() < 0.5 ? -1 : 1;
    el.style.setProperty('--hy', Math.max(0, vh - r.bottom - Math.random() * 30).toFixed(0) + 'px');
    el.style.setProperty('--hx', ((Math.random() - 0.5) * 180).toFixed(0) + 'px');
    el.style.setProperty('--hr', (side * (12 + Math.random() * (r.height > 300 ? 28 : 75))).toFixed(0) + 'deg');
    el.style.setProperty('--hd', delay.toFixed(2) + 's');
    el.classList.add('hrise');
  };
  els.forEach((el) => drop(el, group(el), false));
  // The chat panel arrives cracked in two: each half flies in on its own, they land with a gap along the crack, and the crack then closes.
  const chat = els.find((e) => e.matches('.panel.chat'));
  if (chat) {
    const FUSE = KNOCK[dev ? 2 : 1] + 0.6;
    chat.classList.add('hsplit', 'hsplit-a'); chat.append(h('div', { class: 'hglass', 'aria-hidden': 'true' }, h('div', { class: 'hedge' }))); import('/glassfx.js').then((g) => { g.ensure('a', chat.offsetWidth, chat.offsetHeight); g.heal(FUSE + 0.7); }).catch(() => {}); chat.style.setProperty('--gx', '-7px'); chat.style.setProperty('--hf', FUSE.toFixed(2) + 's'); clearTimeout(riseGlass); riseGlass = setTimeout(glassClear, (FUSE + 4.6) * 1000);
    setTimeout(() => {
      if (!chat.isConnected || !chat.classList.contains('hsplit')) return;
      chat.style.animation = 'none'; const r0 = chat.getBoundingClientRect(); chat.style.removeProperty('animation'); // its true place, with the fall paused for a moment
      const b = chat.cloneNode(true);
      b.classList.remove('hsplit-a'); b.classList.add('hclone', 'hsplit'); b.setAttribute('aria-hidden', 'true'); b.setAttribute('inert', '');
      for (const [k, v] of [['top', r0.top], ['left', r0.left], ['width', r0.width], ['height', r0.height]]) b.style.setProperty(k, v + 'px');
      b.style.setProperty('--gx', '7px');
      chat.parentElement.append(b);
      drop(b, 1, false); b.style.setProperty('--hf', (FUSE - 0.08).toFixed(2) + 's');
    }, 80);
  }
  // The side column fills in and redraws itself right after the room opens; anything that appears while the ritual runs falls and rises too.
  const sideEl = document.querySelector('.shell > .side');
  if (sideEl) { riseWatch = new MutationObserver(() => { for (const c of sideEl.children) if (!c.classList.contains('hrise') && c.getBoundingClientRect().height > 0) drop(c, group(c), true); }); riseWatch.observe(sideEl, { childList: true }); }
  const total = KNOCK[2] + 1;
  document.querySelector('.horrorscene')?.classList.add('ritual');
  if (soundOn()) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const ac = audioCtx, t0 = ac.currentTime + 0.05, master = ac.createGain(); master.gain.value = 0.0001; master.connect(ac.destination);
      master.gain.exponentialRampToValueAtTime(0.5, t0 + 1.2); master.gain.setValueAtTime(0.5, t0 + total - 2); master.gain.exponentialRampToValueAtTime(0.0001, t0 + total);
      const lo = ac.createOscillator(), lg = ac.createGain(); lo.type = 'sine'; lo.frequency.setValueAtTime(34, t0); lo.frequency.linearRampToValueAtTime(52, t0 + total); lg.gain.value = 0.9; lo.connect(lg).connect(master); lo.start(t0); lo.stop(t0 + total);
      const nb = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      const ns = ac.createBufferSource(), nf = ac.createBiquadFilter(), ng = ac.createGain(); ns.buffer = nb; ns.loop = true; nf.type = 'lowpass'; nf.frequency.value = 160; ng.gain.value = 0.7; ns.connect(nf).connect(ng).connect(master); ns.start(t0); ns.stop(t0 + total);
      KNOCK.forEach((k, n) => doorKnock(ac, ac.destination, t0 + k, n));
      riseStop = () => { try { master.gain.cancelScheduledValues(ac.currentTime); master.gain.setTargetAtTime(0.0001, ac.currentTime, 0.1); } catch { /* ignore */ } };
    } catch { /* sound is optional */ }
  }
  riseEnd = setTimeout(() => horrorFinish(true), total * 1000 + 200);
  setTimeout(() => { for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, horrorFinish, true); }, 600);
}
// One knuckle knock on a heavy wooden door: a tiny dry click, then a few hollow wood tones that die away quickly, in a small room.
function doorKnock(ac, out, at, n) {
  const vol = [0.95, 1, 1.1][n], bus = ac.createGain(); bus.gain.value = 0.5 * vol;
  const echo = ac.createDelay(0.2), fb = ac.createGain(), wet = ac.createGain(); echo.delayTime.value = 0.037; fb.gain.value = 0.28; wet.gain.value = 0.35;
  bus.connect(out); bus.connect(echo); echo.connect(fb).connect(echo); echo.connect(wet).connect(out);
  const nb = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.012), ac.sampleRate), nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / nd.length, 2);
  const cs = ac.createBufferSource(), cf = ac.createBiquadFilter(), cg = ac.createGain(); cs.buffer = nb; cf.type = 'lowpass'; cf.frequency.value = 2600; cg.gain.value = 0.55;
  cs.connect(cf).connect(cg).connect(bus); cs.start(at);
  // [pitch, decay in seconds, loudness]: the door's body, then the panel, then the grain of the wood
  for (const [f, dec, g] of [[88 - n * 4, 0.2, 1.2], [152 + n * 6, 0.13, 0.8], [247 - n * 8, 0.085, 0.5], [398 + n * 10, 0.05, 0.3]]) {
    const o = ac.createOscillator(), og = ac.createGain(); o.type = 'sine';
    o.frequency.setValueAtTime(f * 1.12, at); o.frequency.exponentialRampToValueAtTime(f, at + 0.03);
    og.gain.setValueAtTime(0.0001, at); og.gain.exponentialRampToValueAtTime(g, at + 0.002); og.gain.exponentialRampToValueAtTime(0.0001, at + dec);
    o.connect(og).connect(bus); o.start(at); o.stop(at + dec + 0.05);
  }
}
// First time you pick Haunted Hours, ask before turning on the sudden motion, flicker and rumble.
function horrorConsent() {
  if (horrorFx()) return;
  const js = h('input', { type: 'checkbox' });
  const set = (v, rise) => { try { localStorage.setItem('horrorfx', v); if (v === 'on') localStorage.setItem('jscare', js.checked ? 'on' : 'off'); } catch { /* storage unavailable */ } dialog.close(); applyPack(); if (rise) horrorRise(); };
  dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Before you enter'),
    h('p', {}, 'Haunted Hours uses sudden movement: when you open a room the screen starts wrecked, then rebuilds itself over a few seconds, with flicker, a low rumble, something that watches from the edge, and new messages that a spirit writes out letter by letter. Tap anywhere to skip the rebuild.'),
    h('p', { class: 'muted small' }, 'Choose the calm version if flashing or sudden motion bothers you. You can change this by picking the theme again.'),
    h('label', { class: 'row' }, js, h('span', {}, 'Include the jump scare: a face and a sudden loud scream about 13 minutes in. Off unless you tick this.')),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => set('on', true) }, 'Raise the dead'), h('button', { type: 'button', onclick: () => set('calm') }, 'Keep it calm'))));
  dialog.addEventListener('cancel', () => { try { localStorage.setItem('horrorfx', 'calm'); } catch { /* storage unavailable */ } applyPack(); }, { once: true });
  dialog.showModal();
}
// The extra scares (public/haunt.js) load only while Haunted Hours is on and you have agreed to the effects.
let hauntMod = null;
const scaresPref = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v === 'on'; } catch { return d; } };
// Haunted Hours story: "Alexa" speaks twice and walks into the room. It is drawn on this page only (nothing is sent or stored, and nobody else sees it).
// Two minutes in she says one line, at four minutes she joins the "In this room" list under the people, at ten minutes she says another.
// Haunted Hours logo: the name turns into 2DEAD2 the first time the lights go out, every few minutes the diamond opens as an eye that follows
// your pointer, and when Alexa joins the logo turns upside down. All of it ends when the theme is left.
let hdead = false, eyeTimer = null, eyeMove = null;
function deadName(on) {
  hdead = on;
  for (const n of document.querySelectorAll('.brandname')) n.textContent = on ? '2DEAD2' : '2Bot2';
}
function logoEye() {
  const lg = document.querySelector('.topbar .brand .logo');
  if (!lg || lg.querySelector('.hlogo-eye')) return;
  const eye = h('i', { class: 'hlogo-eye', 'aria-hidden': 'true' }, h('i', {}));
  eye.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 28 16" xmlns="http://www.w3.org/2000/svg"><path d="M1 8Q14 -4 27 8Q14 20 1 8Z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>');
  lg.append(eye);
  eyeMove = (e) => {
    const r = lg.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), d = Math.hypot(dx, dy) || 1;
    eye.style.setProperty('--ex', (dx / d * 4).toFixed(1) + 'px'); eye.style.setProperty('--ey', (dy / d * 2.2).toFixed(1) + 'px');
  };
  addEventListener('pointermove', eyeMove);
  setTimeout(() => { removeEventListener('pointermove', eyeMove); eye.remove(); }, 5200);
}
// After the second blackout the logo block sits alone at the top middle of the screen. Thirty seconds later its diamond turns into a big
// bulging eyeball with faint veins that follows the pointer for as long as the theme is on.
const EYEBALL = '<svg viewBox="-50 -50 100 100" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="hbs" cx=".5" cy=".45" r=".6"><stop offset=".55" stop-color="#efe8dc"/><stop offset="1" stop-color="#b9a592"/></radialGradient><radialGradient id="hbi" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#7a2a14"/><stop offset=".6" stop-color="#b8521f"/><stop offset="1" stop-color="#3a1408"/></radialGradient></defs>'
  + '<circle r="47" fill="url(#hbs)"/><g fill="none" stroke="#b3282a" stroke-linecap="round">'
  + '<path d="M-46 -6C-36 -10 -30 -4 -22 -9" stroke-width="1" opacity=".28"/><path d="M-44 14C-34 10 -30 18 -23 13" stroke-width=".9" opacity=".22"/>'
  + '<path d="M45 -12C36 -14 31 -7 24 -11" stroke-width="1" opacity=".26"/><path d="M42 20C34 16 30 24 22 18" stroke-width=".9" opacity=".2"/>'
  + '<path d="M-8 -46C-10 -38 -3 -33 -7 -25" stroke-width="1" opacity=".24"/><path d="M12 46C9 38 17 33 12 25" stroke-width=".9" opacity=".2"/>'
  + '<path d="M-40 -26C-31 -26 -27 -19 -20 -21M-31 -24C-30 -17 -33 -14 -29 -9" stroke-width="1.3" opacity=".55"/></g>'
  + '<g class="hbe-iris"><circle r="23" fill="url(#hbi)"/><circle r="9.5" fill="#050202"/><circle cx="-6" cy="-7" r="3.4" fill="#fff" opacity=".85"/></g></svg>';
let bigEyeEl = null, bigEyeMove = null, bigEyeTimer = null;
function bigEye() {
  if (bigEyeEl || !horrorOn()) return;
  const el = h('div', { class: 'hbe', 'aria-hidden': 'true' }, h('span', { class: 'hbe-d' }, h('span', {})), h('span', { class: 'hbe-ball' }));
  const ballEl = el.querySelector('.hbe-ball');
  ballEl.innerHTML = EYEBALL; // the flat drawing shows if the 3D eyeball cannot start
  import('/eyeball.js').then((m) => { // a real sphere (WebGL) with the texture wrapped round it
    if (bigEyeEl !== el) return; const c = document.createElement('canvas'); c.width = c.height = 192; c.className = 'hbe-3d'; const api = m.create(c);
    if (api) { ballEl.replaceChildren(c); ballEl._eye = api; }
  }).catch(() => {});
  document.body.append(el); document.body.classList.add('hbe-on'); bigEyeEl = el;
  bigEyeTimer = setTimeout(() => {
    el.classList.add('open');
    const ball = el.querySelector('.hbe-ball');
    bigEyeMove = (e) => {
      const r = ball.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 220);
      ball.style.setProperty('--ix', (dx / d * 17 * k).toFixed(1) + 'px'); ball.style.setProperty('--iy', (dy / d * 17 * k).toFixed(1) + 'px');
      ball._eye?.look(dx / d * k, dy / d * k);
    };
    addEventListener('pointermove', bigEyeMove);
  }, 30000);
}
function bigEyeStop() {
  clearTimeout(bigEyeTimer); bigEyeTimer = null;
  if (bigEyeMove) { removeEventListener('pointermove', bigEyeMove); bigEyeMove = null; }
  bigEyeEl?.querySelector('.hbe-ball')?._eye?.stop(); bigEyeEl?.remove(); bigEyeEl = null; document.body.classList.remove('hbe-on');
}
function eyeStart() { if (eyeTimer) return; const next = () => { eyeTimer = setTimeout(() => { logoEye(); next(); }, 150000 + Math.random() * 150000); }; next(); }
function eyeStop() { clearTimeout(eyeTimer); eyeTimer = null; document.querySelectorAll('.hlogo-eye').forEach((e) => e.remove()); }
const ghost = { joined: false, say: null, redraw: null, timers: [], on: false };
function ghostStop() { ghost.timers.forEach(clearTimeout); ghost.timers = []; ghost.on = false; ghost.caps = false; document.body.classList.remove('hflip'); eyeStop(); bigEyeStop(); if (hdead) deadName(false); if (ghost.joined) { ghost.joined = false; ghost.redraw?.(); } }
function ghostStart() {
  if (ghost.on) return; ghost.on = true; ghost.t0 = Date.now(); eyeStart();
  const speak = (text) => { const go = () => { if (!ghost.on || h666.on) return; if (ghost.say) ghost.say(text); else ghost.timers.push(setTimeout(go, 10000)); }; go(); };
  ghost.timers.push(setTimeout(() => speak('We know what you did.'), 120000));
  ghost.timers.push(setTimeout(() => { ghost.joined = true; document.body.classList.add('hflip'); ghost.redraw?.(); }, 240000));
  ghost.timers.push(setTimeout(() => speak("You won't get away with it."), 600000));
}
// Room 666: a room named exactly 666 changes in Haunted Hours (only for someone who chose "Raise the dead"; nothing is sent to anyone).
//  - it opens without the quiet rebuild: every panel lies wrecked until the last knock, and the star on the floor burns red the whole time
//  - Alexa is already in the room, and says "You named it."
//  - the title sometimes flips to 999 (upside down); the room's tile in the rooms list is red and its number burns away
//  - a red counter behind the cemetery counts the messages in the room; at 6 a bell tolls, at 66 the lights die, at 666 she walks to the star
//  - every blackout is long, and at 5 and at 66 minutes in the room it is "midnight": bells, the long blackout and the jump-scare sequence
const h666 = { on: false, name: '', roomId: null, timers: [], count: 0, joinedByUs: false, title: '' };
const nameIs666 = (n) => /^\s*666\s*$/.test(n || '');
const h666Ok = () => nameIs666(h666.name) && horrorOn() && horrorFx() === 'on';
const h666After = (ms, fn) => { const t = setTimeout(() => { if (h666.on) fn(); }, ms); h666.timers.push(t); return t; };
const h666Count = () => { const n = document.querySelector('.h666n'); if (n) n.textContent = String(h666.count); };
function h666Title(flip) {
  const t = document.querySelector('.titlerow h1'); if (!t) return;
  if (flip) { h666.title = t.textContent; t.textContent = '999'; t.classList.add('h666flip'); } else { t.classList.remove('h666flip'); if (h666.title) t.textContent = h666.title; }
}
function h666Midnight() { hauntMod?.then((m) => m.midnightNow()).catch(() => {}); jumpMod?.then((m) => m.trigger('midnight666')).catch(() => {}); }
function h666Msg() { // a message arrived in the room
  if (!h666.on) return;
  h666.count++; try { localStorage.setItem('h666n:' + h666.roomId, String(h666.count)); } catch { /* storage unavailable */ }
  h666Count();
  const n = document.querySelector('.h666n'); if (n) { n.classList.remove('hit'); void n.offsetWidth; n.classList.add('hit'); }
  if (h666.count === 6) hauntMod?.then((m) => m.trigger('bell')).catch(() => {});
  else if (h666.count === 66) hauntMod?.then((m) => m.trigger('lights')).catch(() => {});
  else if (h666.count === 666) { if (jumpOn()) jumpMod?.then((m) => m.trigger('stage2')).catch(() => {}); else hauntMod?.then((m) => m.trigger('lights')).catch(() => {}); }
}
function h666Ruined() { unlock('hh_dead'); // the room has ended: nothing in it works any more (the rooms list and the top bar still do, so you can leave)
  h666.dead = true; h666.timers.forEach(clearTimeout); h666.timers = []; document.body.classList.remove('h666blind');
  closeStream(); jumpMod?.then((m) => m.stop()).catch(() => {}); stopDictationNow();
}
const stopDictationNow = () => { try { document.querySelector('button.mic[aria-pressed="true"]')?.click(); } catch { /* ignore */ } };
function h666Stop() {
  h666fxMod?.then((m) => { m.stop(); m.ambient(); }).catch(() => {}); h666.dead = false;
  if (!h666.on) return; h666.on = false;
  h666.timers.forEach(clearTimeout); h666.timers = [];
  document.body.classList.remove('h666', 'h666blind'); h666.swallow = false; document.querySelector('.h666n')?.remove(); h666Title(false);
  if (h666.joinedByUs && ghost.joined && Date.now() - (ghost.t0 || 0) < 240000) { ghost.joined = false; document.body.classList.remove('hflip'); ghost.redraw?.(); }
  h666.joinedByUs = false;
}
let h666fxMod = null;
// Alexa's maze: a room named exactly "Alexa" in the Haunted theme (public/alexamaze.js). Nothing is sent to anyone.
const alexaMaze = { on: false, roomId: null };
const isAlexaName = (n) => /^\s*alexa\s*$/i.test(n || '');
let alexaMod = null;
function alexaSync(view) {
  const ok = !!view?.room && isAlexaName(view.room.name) && horrorOn() && horrorFx() === 'on';
  if (!ok) { alexaStop(); return; }
  if (alexaMaze.on && alexaMaze.roomId === view.room.id) return;
  alexaMaze.on = true; alexaMaze.roomId = view.room.id;
  (alexaMod ||= import('/alexamaze.js')).then((m) => { if (alexaMaze.on) m.start({ soundOn, leave: alexaLeave }); }).catch(() => {});
}
function alexaStop() { if (!alexaMaze.on) return; alexaMaze.on = false; alexaMaze.roomId = null; alexaMod?.then((m) => m.stop()).catch(() => {}); }
async function alexaLeave() { // after the maze (or a "no"): to another room, never an Alexa one
  alexaStop();
  try { const list = (await api('GET', '/api/rooms')).rooms || []; const r = list.find((x) => !isAlexaName(x.name)); go(r ? '/room/' + r.id : '/'); } catch { go('/'); }
}
// Mini games from room names. "Interstellar" in the Future theme opens Tesseract Station (public/tesseract.js); "GTA" in the Neon Coast theme opens Sunset Drive (public/sunsetdrive.js). Nothing is sent to anyone.
// iPhone Safari: a two-finger press on the game controls looks like a pinch and zooms the whole page. Cancel it while a game is open.
['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) => document.addEventListener(ev, (e) => { if (document.querySelector('.sgl, .sdg')) e.preventDefault(); }, { passive: false }));
const GAMES = [
  { id: 'signal', re: /^\s*interstellar\s*$/i, theme: 'future', file: '/tesseract.js' },
  { id: 'drive', re: /^\s*gta\s*$/i, theme: 'neon', file: '/sunsetdrive.js' },
  { id: 'club', re: /^\s*neon\s*club\s*$/i, theme: 'neon', file: '/neonclub.js' },
];
const gameNow = { id: null, roomId: null, mod: null };
const isGameName = (n) => GAMES.some((g) => g.re.test(n || ''));
let gameView = null; const gameTries = {};
document.addEventListener('future-switch', () => { try { gameSync(gameView); } catch {} });
function gameSync(view) {
  gameView = view;
  const gm = view?.room && GAMES.find((g) => g.re.test(view.room.name) && document.body.classList.contains(g.theme));
  if (!gm) { gameStop(); if (view?.room && isGameName(view.room.name) && (gameTries[view.room.id] = (gameTries[view.room.id] || 0) + 1) < 8) setTimeout(() => { if (gameView === view) try { gameSync(view); } catch {} }, 700); return; } // the theme class can land a moment after the room loads
  if (gameNow.id === gm.id && gameNow.roomId === view.room.id) return;
  gameStop(); gameNow.id = gm.id; gameNow.roomId = view.room.id;
  radioOff(); const tg = document.querySelector('.tagline'); if (tg) { delete tg.dataset.fm; delete tg.dataset.st; } // the game has its own music: switch Neon Coast FM off so the two never play together
  const want = gm.id; gameNow.mod = import(gm.file);
  gameNow.mod.then((m) => { if (gameNow.id === want) m.start({ soundOn, leave: gameLeave }); }).catch(() => {});
}
function gameStop() { if (!gameNow.id) return; const m = gameNow.mod; gameNow.id = null; gameNow.roomId = null; gameNow.mod = null; m?.then((x) => x.stop()).catch(() => {}); }
async function gameLeave() {
  gameStop();
  try { const list = (await api('GET', '/api/rooms')).rooms || []; const r = list.find((x) => !isGameName(x.name) && !isAlexaName(x.name)); go(r ? '/room/' + r.id : '/'); } catch { go('/'); }
}
function h666Sync(view) {
  if (view) { h666.name = view.room.name; h666.roomId = view.room.id; }
  if (!h666Ok()) { h666Stop(); return; }
  if (h666.on) return;
  h666.on = true; h666.dead = false; document.body.classList.add('h666');
  (h666fxMod ||= import('/h666fx.js')).then((m) => { if (h666.on) m.start({ say: ghostSay, soundOn, ruin: h666Ruined, leave: async () => { const cur = state.room?.id; h666Stop(); try { const { rooms } = await api('GET', '/api/rooms'), other = rooms.find((r) => r.id !== cur); if (other) return go('/room/' + other.id); history.pushState(null, '', '/'); renderRoom(null, rooms, 'That was your only room. Make a new one to keep going.'); } catch { go('/'); } }, caps: () => { ghost.caps = true; }, bell: () => hauntMod?.then((x) => x.trigger('bell')).catch(() => {}) }); }).catch(() => {}); // the escalation and the ending (public/h666fx.js)
  try { h666.count = Number(localStorage.getItem('h666n:' + h666.roomId)) || 0; } catch { h666.count = 0; }
  document.querySelector('.horrorscene')?.append(h('div', { class: 'h666n', 'aria-hidden': 'true' }, String(h666.count)));
  const flick = () => h666After(5000 + Math.random() * 7000, () => { h666Title(true); h666After(380, () => h666Title(false)); flick(); });
  flick();
  if (ghost.on) {
    if (!ghost.joined) { h666.joinedByUs = true; h666After(2500, () => { ghost.joined = true; document.body.classList.add('hflip'); ghost.redraw?.(); }); }
    h666After(6000, () => ghostSay('You named it.'));
    h666After(15500, () => ghostSay("We've been waiting."));
    h666After(31500, () => ghostSay('We know what you did.'));
    h666After(234100, () => ghostSay("You won't get away with it."));
  }
  h666After(83500, h666Midnight);
  h666After(66 * 60000, h666Midnight);
  // The ghost takes over the room: now and then nobody's words can be read, and about once an hour the next Enter does nothing.
  const blind = () => h666After(4 * 60000 + Math.random() * 5 * 60000, () => { document.body.classList.add('h666blind'); h666After(14000 + Math.random() * 10000, () => { document.body.classList.remove('h666blind'); blind(); }); });
  h666After(90000, blind);
  const arm = () => h666After(40 * 60000 + Math.random() * 30 * 60000, () => { h666.swallow = true; arm(); });
  arm();
}
// Alexa writes into the room from this page only; if the room list is not on screen yet, it tries again a few times.
// Friday the 13th: on the 13th of any month the Haunted theme is a little worse (red moon, blackouts a minute early, Alexa signs her messages); on a Friday the 13th the moon is deeper red.
const f13 = () => { const d = new Date(); return d.getDate() === 13 ? (d.getDay() === 5 ? 2 : 1) : 0; };
const f13Sign = () => { const d = new Date(); return ' — ' + d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); };
// Ouija answers: a greeting, a goodbye or a yes/no question typed in a Haunted room gets an answer from Alexa (at most one every 20 s).
let ghostAnsweredAt = 0;
function ghostAnswer(text) {
  if (!ghost.on || !horrorOn() || horrorFx() !== 'on' || !ouijaOn() || Date.now() - ghostAnsweredAt < 20000) return;
  const t = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!t || t.length > 140 || t.startsWith('@')) return;
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  let out = null, dark = false;
  if (/^(hello|hi|hey)( there)?[?!. ]*$/.test(t)) out = 'HELLO';
  else if (/^(goodbye|good bye|bye|farewell)[?!. ]*$/.test(t)) { out = 'GOODBYE'; dark = true; }
  else if (/\?\s*$/.test(t) && /^(is|are|am|was|were|do|does|did|will|would|can|could|should|has|have|had|may|must)\b/.test(t)) out = pick(['YES', 'YES', 'NO', 'NO', 'NO', 'MAYBE', 'NOT YET', 'ASK AGAIN']);
  if (!out) return;
  ghostAnsweredAt = Date.now();
  ghost.timers.push(setTimeout(() => { ghostSay(out); if (dark) ghost.timers.push(setTimeout(() => hauntMod?.then((hm) => hm.trigger('lights')).catch(() => {}), 2500)); }, 2000 + Math.random() * 2000));
}

function ghostSay(text) { if (f13()) text += f13Sign(); if (ghost.caps) text = text.toUpperCase();  let n = 0; const go = () => { if (!ghost.on) return; if (ghost.say?.(text)) return; if (++n < 6) ghost.timers.push(setTimeout(go, 5000)); }; go(); }
// The jump scare (public/hscare.js) is its own opt-in: a face and a sudden loud scream. A guest in a shared Haunted room is asked separately.
const jumpOn = () => horrorOn() && horrorFx() === 'on' && scaresPref('scares', true) && (shared.on && shared.name === 'horror' ? shared.jump : scaresPref('jscare', false));
let jumpMod = null;
function jumpSync(restart) {
  if (!jumpOn()) { jumpMod?.then((m) => m.stop()).catch(() => {}); return; }
  (jumpMod ||= import('/hscare.js')).then((m) => { if (restart) m.stop(); m.start({ soundOn, say: ghostSay, f13, is666: () => h666.on, lights: () => hauntMod?.then((hm) => hm.trigger('lights')) }); }).catch(() => {});
}
function hauntSync(restart) {
  document.body.classList.toggle('f13', horrorOn() && f13() > 0); document.body.classList.toggle('f13fri', horrorOn() && f13() === 2);
  if (horrorOn() && horrorFx() === 'on' && scaresPref('scares', true)) ghostStart(); else ghostStop();
  if (!(horrorOn() && horrorFx() === 'on')) { hauntMod?.then((m) => m.stop()).catch(() => {}); jumpSync(restart); h666Sync(); return; }
  (hauntMod ||= import('/haunt.js')).then((m) => { if (restart) m.stop(); m.start({ soundOn, name: state.user?.name || '', dead: () => deadName(true), eye: bigEye, jump: jumpOn(), f13, long: () => h666.on }); jumpSync(restart); h666Sync(); }).catch(() => {});
}
// Haunted Hours: the "In this room" tile slowly slips away. Once a minute it takes one more step, over ten minutes, until it is
// half off the screen to the right and at a quarter of its brightness. The page keeps the step number, so a redrawn tile picks up where it was.
let driftStep = 0, driftTimer = null;
function driftApply() {
  const root = document.documentElement.style, el = document.querySelector('.inroom');
  root.setProperty('--drift-o', String(1 - 0.75 * driftStep / 10));
  if (!el) return;
  const r = el.getBoundingClientRect(), cur = parseFloat(el.dataset.dx || '0');
  const base = r.left + r.width / 2 - cur, dx = Math.max(0, window.innerWidth - base) * driftStep / 10;
  el.dataset.dx = String(dx);
  root.setProperty('--drift-x', dx.toFixed(1) + 'px');
}
function driftSync() {
  if (!horrorOn()) {
    clearInterval(driftTimer); driftTimer = null; driftStep = 0;
    document.documentElement.style.removeProperty('--drift-x'); document.documentElement.style.removeProperty('--drift-o');
    return;
  }
  if (driftTimer) return;
  driftApply();
  driftTimer = setInterval(() => { if (driftStep < 10) { driftStep++; driftApply(); } }, 60000);
}
// Matrix (public/matrixfx.js): falling code behind everything, the room forming out of it when you walk in, new messages typed out letter by letter.
let matrixMod = null;
const mxSeen = new Set(); // rooms that have already had their entrance this visit
let mxForce = false; // set when the person switches to Digital Rain inside the room they are already in: that counts as an entrance too
// Old School Hip Hop (public/hiphopfx.js): brick wall, graffiti, a record, a boombox and a quiet beat; loaded only while that theme is on.
let hhMod = null;
function hiphopSync(restart) {
  if (!hiphopOn()) { hhMod?.then((m) => m.stop()).catch(() => {}); return; }
  (hhMod ||= import('/hiphopfx.js')).then((m) => { if (restart) m.stop(); m.start({ soundOn }); }).catch(() => {});
}
// Heroes (public/heroesfx.js, owner only): a colourless room where a power lights up in colour when someone speaks.
let heroesMod = null;
function heroesSync() {
  if (!heroesOn()) { heroesMod?.then((m) => m.stop()).catch(() => {}); return; }
  (heroesMod ||= import('/heroesfx.js')).then((m) => m.start()).catch(() => {});
}
function matrixSync(restart) {
  if (!matrixOn()) { matrixMod?.then((m) => m.stop()).catch(() => {}); return; }
  (matrixMod ||= import('/matrixfx.js')).then((m) => { if (restart) m.stop(); m.start(); }).catch(() => {});
}
const mxRabbitSeen = () => { try { return localStorage.getItem('mxrabbit') === '1'; } catch { return false; } };
function mxRabbitRoom(rooms) { // after the knock, a room called White Rabbit appears under your rooms (The Matrix only). It cannot be deleted; it goes away when your room 101 does.
  if (!mxRabbitSeen()) return null;
  if (!(rooms || []).some((r) => r.role === 'owner' && /^\s*101\s*$/.test(r.name || ''))) { try { localStorage.removeItem('mxrabbit'); } catch { /* storage unavailable */ } return null; }
  if (!matrixOn()) return null;
  const av = h('span', { class: 'av mxrabbitav', 'aria-hidden': 'true' });
  av.innerHTML = '<svg viewBox="0 0 40 48"><path d="M13 20C9 8 10 1 14 1s4 9 3 19zM24 20C23 9 25 1 29 1s3 8-1 19z"/><ellipse cx="20" cy="29" rx="11" ry="9"/><ellipse cx="22" cy="41" rx="13" ry="7"/></svg>';
  return h('a', { class: 'roomlink mxrabbitroom', href: '#', title: 'White Rabbit', onclick: (e) => { e.preventDefault(); (matrixMod ||= import('/matrixfx.js')).then((x) => x.construct(soundOn)).catch(() => {}); } },
    av, h('span', { class: 'grow' }, h('span', { class: 'rname' }, 'White Rabbit'), h('span', { class: 'rsub' }, 'Follow it')));
}
const mxWoke = new Set(); // rooms that already had Neo's message this visit
let mxMention = null, mxSmithAt = 0;
function matrixLive(m, el) { // the Matrix extras that react to what happens in the room (public/matrixfx.js)
  const mod = () => (matrixMod ||= import('/matrixfx.js'));
  if (m.kind === 'system') { if (/join|summon/i.test(m.text || '')) mod().then((x) => x.trace()).catch(() => {}); return; }
  const mine = m.kind === 'human' && m.sender_id === state.user.id, txt = String(m.text || '');
  mod().then((x) => x.egg(txt)).catch(() => {});
  if (txt.length >= 140) mod().then((x) => x.bullet()).catch(() => {});
  if (m.kind === 'agent' && Date.now() - mxSmithAt > 240000 && Math.random() < 0.07) { mxSmithAt = Date.now(); setTimeout(() => { if (el.isConnected) mod().then((x) => x.smith(el)).catch(() => {}); }, 3500); }
  const nm = String(state.user?.name || '').trim().split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!mine && new RegExp('@(all' + (nm ? '|' + nm : '') + ')\\b', 'i').test(txt)) { mxMention = el; mod().then((x) => x.ring(soundOn)).catch(() => {}); }
}
function matrixCover() { // a plain black cover goes up at once so the room is never seen before the code; the module then takes over
  if (!document.querySelector('.mxcover')) document.body.append(h('div', { class: 'mxcover', 'aria-hidden': 'true' }));
  (matrixMod ||= import('/matrixfx.js')); // start loading the effect now, not after the room has drawn
  clearTimeout(matrixCover.t); matrixCover.t = setTimeout(() => document.querySelector('.mxcover')?.remove(), 8000); // never leave the screen covered
}
function matrixIntro() {
  matrixCover();
  matrixMod.then((m) => { m.start(); m.intro(); }).catch(() => document.querySelector('.mxcover')?.remove());
}
// Cyberpunk 2.0 extras (public/rainfx.js): visible rain and rain sound, loaded only while that theme is on.
let rainMod = null;
function rainSync(restart) {
  if (!rainOn()) { rainMod?.then((m) => m.stop()).catch(() => {}); return; }
  (rainMod ||= import('/rainfx.js')).then((m) => { if (restart) m.stop(); m.start({ soundOn }); }).catch(() => {});
}
// Cyber Tokyo extras (public/tokyofx.js) load only while that theme is on.
let tkMod = null;
function tokyoSync(restart) {
  if (!tokyoOn()) { tkMod?.then((m) => m.stop()).catch(() => {}); return; }
  (tkMod ||= import('/tokyofx.js')).then((m) => { if (restart) m.stop(); m.start({ soundOn }); }).catch(() => {});
}
// Two painted cemeteries: a wide one for computers and a tall one for phones held upright.
const horrorTall = () => matchMedia('(orientation: portrait)').matches;
const horrorImg = (still) => '/theme/cemetery-' + (horrorTall() ? 'tall' : 'wide') + (still ? '-still' : '') + '.svg';
function horrorScene() {
  const el = h('div', { class: 'horrorscene', 'aria-hidden': 'true' }, h('div', { class: 'hcemwrap' }), h('i', { class: 'hfog a' }), h('i', { class: 'hfog b' }), h('i', { class: 'hfog c' }), h('i', { class: 'hcandle' }), h('i', { class: 'hgrain' }), h('i', { class: 'hvig' }),
    h('span', { class: 'hwatch' }, h('i'), h('i')));
  const wrap = el.querySelector('.hcemwrap');
  // The painted cemetery (the picture file) with a glowing red circle and star laid over the one in the soil, so it can flare in sections.
  // Both live in one drawing, so they always scale and line up together. If the picture cannot load, the drawn cemetery takes over.
  const build = () => {
    const still = document.body.classList.contains('horrorcalm'), tall = horrorTall();
    // Where the star sits on the open ground, and where the hidden gravestone name and the little door go, for each of the two pictures.
    const G = tall ? { w: 941, h: 1672, cx: 470, cy: 1290, rx: 300, ry: 100, name: [589, 845], door: [470, 888] } : { w: 1672, h: 941, cx: 836, cy: 735, rx: 390, ry: 112, name: [1015, 482], door: [836, 520] };
    const V = [0, 1, 2, 3, 4].map((k) => { const t = (-90 + 72 * k) * Math.PI / 180; return [G.cx + G.rx * Math.cos(t), G.cy + G.ry * Math.sin(t)]; }); // the five points of the star
    const f = (n) => n.toFixed(1);
    const seg = [[0, 2], [2, 4], [4, 1], [1, 3], [3, 0]].map(([i, j], k) => `<line class="hpseg" x1="${f(V[i][0])}" y1="${f(V[i][1])}" x2="${f(V[j][0])}" y2="${f(V[j][1])}" data-v="--d:${(k * 0.7).toFixed(1)}s;--p:${(2.6 + k * 0.45).toFixed(2)}s"/>`).join('');
    const T = [G.cx, G.cy - G.ry], R = [G.cx + G.rx, G.cy], B = [G.cx, G.cy + G.ry], L = [G.cx - G.rx, G.cy];
    const ARCS = [[L, T], [T, R], [R, B], [B, L]].map(([p, q]) => `M${f(p[0])} ${f(p[1])}A${G.rx} ${G.ry} 0 0 1 ${f(q[0])} ${f(q[1])}`);
    const ring = ARCS.map((d, k) => `<path class="hpseg" d="${d}" data-v="--d:${(k * 0.9 + 0.3).toFixed(1)}s;--p:${(3.1 + k * 0.5).toFixed(2)}s"/>`).join('');
    wrap.innerHTML = `<svg class="hcem hcpic" viewBox="0 0 ${G.w} ${G.h}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
    <image class="hcimg" href="${horrorImg(still)}" x="0" y="0" width="${G.w}" height="${G.h}"/>
    <defs><filter id="hpg" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="5"/></filter></defs>
    <g class="hpent" fill="none" stroke-linecap="round"><g class="hpglow" filter="url(#hpg)" stroke-width="9">${ring}${seg}</g><g class="hpcore" stroke-width="2.6">${ring}${seg}</g></g>
    <g class="hext"><g class="hname"><text x="0" y="0" text-anchor="middle" transform="translate(${G.name[0]} ${G.name[1]}) scale(.55) rotate(-2)">NAME</text></g>
    <g class="hdoor" transform="translate(${G.door[0]} ${G.door[1]}) scale(.55)"><ellipse cx="0" cy="-34" rx="60" ry="64" fill="#ffb347" opacity=".18" filter="url(#hpg)"/><path d="M-20 0V-68Q0 -84 20 -68V0Z" fill="#ffd9a0"/><path d="M-20 0V-68Q0 -84 20 -68V0Z" fill="none" stroke="#050304" stroke-width="5"/><path d="M-4 -40c0-6 8-6 8 0v22h-8z" fill="#050304"/></g></g></svg>`;
    wrap.querySelectorAll('[data-v]').forEach((e) => { for (const kv of e.dataset.v.split(';')) { const [k, v] = kv.split(':'); if (k) e.style.setProperty(k, v); } });
    wrap.querySelector('.hcimg').addEventListener('error', () => { wrap.innerHTML = horrorCemetery(); }, { once: true });
  };
  build();
  setTimeout(() => { if (el.isConnected && !h666.on && !document.body.classList.contains('horrorcalm')) (h666fxMod ||= import('/h666fx.js')).then((m) => { if (!h666.on) m.ambient(); }).catch(() => {}); }, 1500); // bats, clouds and the red moon in every haunted room
  // A phone turned on its side (or a window reshaped) gets the other picture.
  const mq = matchMedia('(orientation: portrait)'), onTurn = () => { if (!el.isConnected) { mq.removeEventListener('change', onTurn); return; } build(); };
  mq.addEventListener('change', onTurn);
  const eyes = el.querySelector('.hwatch');
  const look = () => {
    if (!eyes.isConnected) return;
    const side = Math.random() < 0.5, y = 18 + Math.random() * 64;
    eyes.style.setProperty('--x', (side ? 2 + Math.random() * 5 : 93 - Math.random() * 5) + '%'); eyes.style.setProperty('--y', y + '%');
    eyes.classList.remove('open'); void eyes.offsetWidth; eyes.classList.add('open');
    watchTimer = setTimeout(look, 40_000 + Math.random() * 50_000);
  };
  clearTimeout(watchTimer); watchTimer = setTimeout(look, 12_000);
  return el;
}
function neonScene() {
  // Original artwork: a striped sun sinking behind a skyline, palms in front, all drawn here as plain shapes.
  const bars = [[742, 7], [768, 10], [796, 13], [826, 17], [858, 21]].map(([y, hgt]) => `<rect x="560" y="${y}" width="480" height="${hgt}" fill="#000"/>`).join('');
  const frond = (ang, len) => `<path d="M0 0 Q ${len * 0.5} ${-len * 0.42} ${len} ${len * 0.12} Q ${len * 0.5} ${-len * 0.12} 0 0" transform="rotate(${ang})" fill="#07010f"/>`;
  const palm = (cls, x, y, scale, flip) => `<g class="palm ${cls}" transform="translate(${x} ${y}) scale(${flip * scale} ${scale})"><path d="M0 0 C 18 -120 8 -260 -24 -380" stroke="#07010f" stroke-width="15" fill="none" stroke-linecap="round"/><g transform="translate(-24 -380)">${[-170, -135, -100, -60, -20, 20, 60, 150].map((a, i) => frond(a, 150 + (i % 3) * 22)).join('')}</g></g>`;
  const towers = [[40, 70, 70], [118, 110, 55], [182, 60, 85], [250, 140, 60], [320, 80, 75], [1190, 90, 70], [1266, 130, 60], [1334, 70, 80], [1410, 110, 65], [1482, 60, 90]]
    .map(([x, hgt, w]) => {
      let win = '';
      for (let wy = 700 - hgt + 10; wy < 686; wy += 16) for (let wx = x + 8; wx < x + w - 8; wx += 14) win += `<rect class="nsw" x="${wx}" y="${wy}" width="7" height="9"/>`;
      return `<rect x="${x}" y="${700 - hgt}" width="${w}" height="${hgt}" fill="#1d0636"/>` + win;
    }).join('');
  const el = document.createElement('div');
  el.className = 'neonscene'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="nsSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f0220"/><stop offset=".42" stop-color="#3a0a63"/><stop offset=".68" stop-color="#c11e78"/><stop offset=".84" stop-color="#ff6a3d"/><stop offset="1" stop-color="#ffb25e"/></linearGradient>
      <linearGradient id="nsSun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset=".55" stop-color="#ff7a4d"/><stop offset="1" stop-color="#ff2e93"/></linearGradient>
      <linearGradient id="nsGround" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a0845"/><stop offset="1" stop-color="#0c0216"/></linearGradient>
      <radialGradient id="nsGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ff5aa8" stop-opacity=".55"/><stop offset="1" stop-color="#ff5aa8" stop-opacity="0"/></radialGradient>
      <mask id="nsSunMask"><rect x="500" y="400" width="600" height="500" fill="#fff"/>${bars}</mask>
    </defs>
    <rect width="1600" height="900" fill="url(#nsSky)"/>
    <ellipse cx="800" cy="700" rx="620" ry="260" fill="url(#nsGlow)"/>
    <g class="nssun" mask="url(#nsSunMask)"><circle cx="800" cy="640" r="210" fill="url(#nsSun)"/></g>
    <g>${towers}</g>
    <rect y="700" width="1600" height="200" fill="url(#nsGround)"/>
    <rect y="698" width="1600" height="3" fill="#ff5aa8" opacity=".8"/>
    ${palm('p1', 120, 880, 1, 1)}${palm('p2', 1480, 880, 0.9, -1)}${palm('p3', 330, 880, 0.55, 1)}
  </svg><div class="nsgrid"></div>`;
  return el;
}
// ---- Neon Coast extras: mission banners, minimap, live sky with a cruising car, and the dice secret ----
function neonSting(kind) {
  if (!soundOn()) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const ac = audioCtx, t = ac.currentTime + 0.02;
    const notes = kind === 'cool' ? [[659.25, 0], [523.25, 0.12], [392, 0.24], [261.63, 0.4]] : kind === 'pop' ? [[880, 0], [1320, 0.05]] : kind === 'big' ? [[392, 0], [523.25, 0.12], [659.25, 0.24], [783.99, 0.36], [1046.5, 0.5]] : [[523.25, 0], [783.99, 0.09]];
    notes.forEach(([f, d]) => {
      const o = ac.createOscillator(), g = ac.createGain(); o.type = kind === 'pop' || kind === 'cool' ? 'sine' : 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(kind === 'pop' ? 0.05 : 0.09, t + d + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + d + (kind === 'big' ? 0.5 : 0.35));
      o.connect(g).connect(ac.destination); o.start(t + d); o.stop(t + d + 0.6);
    });
  } catch { /* sound is optional */ }
}
// A big gold "mission" banner that slides in, holds, and leaves.
let bannerTimer = null;
function neonBanner(title, sub, big) {
  if (!packOn()) return;
  document.querySelector('.nbanner')?.remove(); clearTimeout(bannerTimer);
  const el = h('div', { class: 'nbanner' + (big ? ' big' : ''), role: 'status' }, h('span', { class: 'nbt' }, title), sub ? h('span', { class: 'nbs' }, sub) : null);
  document.body.append(el);
  neonSting(big ? 'big' : 'ding');
  bannerTimer = setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 600); }, big ? 3200 : 2200);
}
// The minimap: a round radar where every assistant in the room is a blip that pulses while it replies.
function neonMap(view) {
  let map = document.querySelector('.minimap');
  map?.remove(); return; // radar switched off (not wanted); the code below is kept in case it comes back
  if (!packOn() || !view) { map?.remove(); return; }
  if (!map) {
    map = h('div', { class: 'minimap', 'aria-hidden': 'true' }, h('span', { class: 'mmsweep' }), h('span', { class: 'mmring r1' }), h('span', { class: 'mmring r2' }), h('span', { class: 'mmme' }), h('span', { class: 'mmblips' }));
    map.addEventListener('click', () => minimapPing(map));
    document.body.append(map);
  }
  const ais = [...(view.my_agents || []), ...(view.other_agents || [])].filter((a) => a.state === 'in_room');
  const hash = (s) => { let x = 7; for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  if (ais.length >= 3) unlock('full_house');
  map.querySelector('.mmblips').replaceChildren(...ais.map((a, i) => {
    const hv = hash(a.label + i), ang = (hv % 360) * Math.PI / 180, rad = 0.3 + ((hv >> 8) % 50) / 100 * 0.9;
    const b = h('i', { class: 'mmblip' + (a.activity === 'replying' ? ' hot' : ''), title: a.label });
    b.style.setProperty('--x', (50 + Math.cos(ang) * rad * 40).toFixed(1) + '%'); b.style.setProperty('--y', (50 + Math.sin(ang) * rad * 40).toFixed(1) + '%');
    return b;
  }));
}
// The sky follows the clock: dawn, day, dusk (the usual look) and night.
const SKIES = {
  dawn: { sky: ['#1a0838', '#6a2a8a', '#ff7aa0', '#ffb27a', '#ffe0a8'], sun: ['#fff0b0', '#ffa86a', '#ff6a9a'] },
  day: { sky: ['#2a1f8a', '#4a5fe0', '#ff8fd0', '#ffc98a', '#fff0c8'], sun: ['#fffbe0', '#ffd66a', '#ff9a5a'] },
  dusk: { sky: ['#0f0220', '#3a0a63', '#c11e78', '#ff6a3d', '#ffb25e'], sun: ['#ffe27a', '#ff7a4d', '#ff2e93'] },
  night: { sky: ['#03010a', '#10032a', '#2c0a52', '#5a1170', '#8a1a80'], sun: ['#ffffff', '#cfd8ff', '#9aa8ff'] },
};
function skyNow() { const hr = new Date().getHours(); return hr >= 5 && hr < 8 ? 'dawn' : hr >= 8 && hr < 17 ? 'day' : hr >= 17 && hr < 21 ? 'dusk' : 'night'; }
let skyTimer = null;
function paintSky() {
  const scene = document.querySelector('.neonscene'); if (!scene) return;
  const k = skyForce || skyNow(), s = SKIES[k], offs = [0, .42, .68, .84, 1];
  scene.dataset.sky = k;
  scene.querySelectorAll('#nsSky stop').forEach((st, i) => st.setAttribute('stop-color', s.sky[i]));
  scene.querySelectorAll('#nsSun stop').forEach((st, i) => st.setAttribute('stop-color', s.sun[i]));
  void offs;
}
// Phone-style alerts: an assistant's reply or an @mention slides in like a lock-screen notification (buzz, tap to jump to it).
function neonPhone(m, jump) {
  if (!packOn()) return;
  let stack = document.querySelector('.phonestack');
  if (!stack) { stack = h('div', { class: 'phonestack', 'aria-live': 'polite' }); document.body.append(stack); }
  while (stack.children.length >= 3) stack.firstChild.remove();
  const preview = String(m.text || ((m.attachments || []).length ? 'Sent a file' : '')).replace(/\s+/g, ' ').slice(0, 90);
  const el = h('button', { type: 'button', class: 'phonenote', onclick: () => { el.remove(); jump && jump(); } },
    h('span', { class: 'pnicon' }, h('i'), h('i'), h('i'), h('i')),
    h('span', { class: 'pnbody' }, h('span', { class: 'pnhead' }, h('strong', {}, m.from || '2Bot2'), h('em', {}, 'now')), h('span', { class: 'pntext' }, preview)));
  stack.append(el);
  try { if (navigator.vibrate) navigator.vibrate([60, 40, 60]); } catch { /* optional */ }
  neonBuzz();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, 5200);
}
function neonBuzz() {
  if (!soundOn()) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const ac = audioCtx, t = ac.currentTime + 0.02;
    [0, 0.13].forEach((d) => {
      const o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = 95;
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.07, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.1);
      o.connect(g).connect(ac.destination); o.start(t + d); o.stop(t + d + 0.12);
    });
    const o2 = ac.createOscillator(), g2 = ac.createGain(); o2.type = 'sine'; o2.frequency.setValueAtTime(1200, t + 0.32); o2.frequency.setValueAtTime(1600, t + 0.4);
    g2.gain.setValueAtTime(0.0001, t + 0.32); g2.gain.exponentialRampToValueAtTime(0.05, t + 0.34); g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o2.connect(g2).connect(ac.destination); o2.start(t + 0.32); o2.stop(t + 0.65);
  } catch { /* optional */ }
}
// Heat meter: how busy the room is (messages in the last 10 minutes) as a label and a bar; the sky glows hotter with it.
const HEAT = [['QUIET NIGHT', 0], ['WARMING UP', 1], ['BLOCK PARTY', 4], ['CITYWIDE', 8], ['ON FIRE', 13]];
function heatLevel(n) { let k = 0; HEAT.forEach(([, min], i) => { if (n >= min) k = i; }); return k; }
function drawHeat(el, stamps) {
  const now = Date.now(), boost = now < heatBoost, n = boost ? 99 : stamps.filter((t) => now - t < 600_000).length, k = heatLevel(n), pct = Math.min(1, n / 14);
  el.dataset.level = k;
  el.querySelector('.heatname').textContent = HEAT[k][0];
  el.querySelectorAll('.heatbar i').forEach((s, i) => s.classList.toggle('on', i < Math.ceil(pct * 10)));
  document.body.style.setProperty('--heat', pct.toFixed(2));
}
// Hype reactions: press and hold a message (or right-click it) to throw neon emoji up the screen. Only you see these.
const HYPE = ['🌴', '🔥', '🎲', '😎'];
function hypeThrow(emoji, from) {
  neonSting('pop'); neonEvent('hype');
  try { const used = new Set(JSON.parse(localStorage.getItem('hypeused') || '[]')); used.add(emoji); localStorage.setItem('hypeused', JSON.stringify([...used])); if (HYPE.every((e) => used.has(e))) unlock('hype_man'); } catch { /* storage unavailable */ }
  const r = from.getBoundingClientRect();
  for (let i = 0; i < 9; i++) {
    const s = h('span', { class: 'hypefly', 'aria-hidden': 'true' }, emoji);
    s.style.setProperty('--x', (r.left + r.width * (0.15 + Math.random() * 0.7)).toFixed(0) + 'px');
    s.style.setProperty('--y', Math.min(innerHeight - 40, r.bottom).toFixed(0) + 'px');
    s.style.setProperty('--dx', ((Math.random() - 0.5) * 120).toFixed(0) + 'px');
    s.style.setProperty('--d', (0.9 + Math.random() * 0.9).toFixed(2) + 's');
    s.style.setProperty('--s', (1 + Math.random() * 1.1).toFixed(2));
    setTimeout(() => { document.body.append(s); setTimeout(() => s.remove(), 2200); }, i * 70);
  }
}
function hypePicker(msgEl, x, y) {
  document.querySelector('.hypepick')?.remove();
  const pick = h('div', { class: 'hypepick', role: 'menu' }, HYPE.map((e) => h('button', { type: 'button', 'aria-label': 'React ' + e, onclick: () => { pick.remove(); hypeThrow(e, msgEl); } }, e)));
  pick.style.setProperty('left', Math.max(8, Math.min(innerWidth - 190, x - 90)) + 'px'); pick.style.setProperty('top', Math.max(70, y - 56) + 'px');
  document.body.append(pick);
  const off = (ev) => { if (!pick.contains(ev.target)) { pick.remove(); document.removeEventListener('pointerdown', off, true); } };
  setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
  setTimeout(() => pick.remove(), 6000);
}
function hypeListen(list) {
  let timer = null, sx = 0, sy = 0;
  const msgOf = (e) => e.target.closest && e.target.closest('.msg:not(.system)');
  list.addEventListener('pointerdown', (e) => { if (!packOn() || e.button > 0) return; const m = msgOf(e); if (!m || e.target.closest('button, a, input, textarea')) return; sx = e.clientX; sy = e.clientY; clearTimeout(timer); timer = setTimeout(() => hypePicker(m, sx, sy), 550); });
  list.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) { clearTimeout(timer); timer = null; } });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => list.addEventListener(t, () => { clearTimeout(timer); timer = null; }));
  list.addEventListener('contextmenu', (e) => { if (!packOn()) return; const m = msgOf(e); if (!m) return; e.preventDefault(); hypePicker(m, e.clientX, e.clientY); });
}

// Secret: click the dice six times quickly for fireworks and a big welcome.
let diceClicks = [];
function diceSecret() {
  const now = Date.now(); diceClicks = diceClicks.filter((t) => now - t < 3500); diceClicks.push(now);
  if (diceClicks.length < 6) return;
  diceClicks = [];
  unlock('secret_agent'); neonBanner('WELCOME BACK', 'THE CITY MISSED YOU', true); fireworks();
}
function fireworks() {
  const cv = h('canvas', { class: 'fireworks', 'aria-hidden': 'true' }); document.body.append(cv);
  const ctx = cv.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; ctx.scale(dpr, dpr);
  const parts = [], cols = ['#ff4fa8', '#19e3ff', '#ffe27a', '#ff7a3d', '#b46bff'];
  const burst = () => {
    const x = innerWidth * (0.15 + Math.random() * 0.7), y = innerHeight * (0.12 + Math.random() * 0.4), c = cols[(Math.random() * cols.length) | 0];
    for (let i = 0; i < 70; i++) { const a = Math.random() * 6.283, v = 1 + Math.random() * 4.2; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, c }); }
    if (soundOn()) neonSting('pop');
  };
  let n = 0; const iv = setInterval(() => { burst(); if (++n >= 7) clearInterval(iv); }, 380);
  let last = performance.now(), end = last + 4800;
  (function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(0, 0, innerWidth, innerHeight); ctx.globalCompositeOperation = 'lighter';
    parts.forEach((p) => { p.x += p.vx; p.y += p.vy; p.vy += 0.06; p.vx *= 0.985; p.life -= dt * 0.7; ctx.fillStyle = p.c; ctx.globalAlpha = Math.max(0, p.life); ctx.fillRect(p.x, p.y, 2.4, 2.4); });
    ctx.globalAlpha = 1;
    if (t < end) requestAnimationFrame(frame); else cv.remove();
  })(last);
}

// ---- Neon Coast trophies and hidden extras ----
const TROPHIES = [
  { theme: 'neon', id: 'first_contact', name: 'First Contact', hint: 'Get a reply from somebody else.' },
  { theme: 'neon', id: 'full_house', name: 'Full House', hint: 'Have 3 assistants in one room.' },
  { theme: 'neon', id: 'block_party', name: 'Block Party', hint: 'Get the heat meter up to BLOCK PARTY.' },
  { theme: 'neon', id: 'night_owl', name: 'Night Owl', hint: 'Send a message after midnight.' },
  { theme: 'neon', id: 'hype_man', name: 'Hype Man', hint: 'Use all four reactions on messages.' },
  { theme: 'neon', id: 'dj', name: 'DJ', hint: 'Tune through every station.' },
  { theme: 'neon', id: 'secret_agent', name: 'Secret Agent', hint: 'The dice has a secret.', secret: true },
  { theme: 'neon', id: 'boss', name: 'Boss', hint: 'Earn enough respect.', secret: true },
  { theme: 'neon', id: 'mission_ctrl', name: 'Mission Complete', hint: 'Pass every mission.', secret: true },
  { theme: 'neon', id: 'seven_words', name: 'George Carlin', hint: 'George Carlin would be proud.', secret: true },
  { theme: 'neon', id: 'triple_x', name: 'Triple X', hint: 'Some room names are classified.', secret: true },
  { theme: 'neon', id: 'magic_words', name: 'Magic Words', hint: 'Some phrases do something when you send them.', secret: true },
  { theme: 'neon', id: 'cheat_code', name: 'Old School', hint: 'You may know a famous code.', secret: true },
  { theme: 'tokyo', id: 'tk_stay', name: 'Night Shift', hint: 'Spend 10 minutes in Cyber Tokyo Rain.' },
  { theme: 'rain', id: 'rain_stay', name: 'Soaked', hint: 'Spend 10 minutes in Neon Downpour.' },
  { theme: 'matrix', id: 'mx_stay', name: 'Jacked In', hint: 'Spend 10 minutes in Digital Rain.' },
  { theme: 'matrix', id: 'mx_rabbit', name: 'Follow the White Rabbit', hint: 'Knock, knock. Someone is knocking at your door.', secret: true },
  { theme: 'hiphop', id: 'hp_stay', name: 'Uptown', hint: 'Spend 10 minutes in Old School Hip Hop.' },
  { theme: 'horror', id: 'hh_stay', name: 'Night Watch', hint: 'Spend 5 minutes in Haunted Hours.' },
  { theme: 'horror', id: 'hh_alexa', name: 'Say Her Name', hint: 'The one who haunts this place has a name.', secret: true },
  { theme: 'horror', id: 'hh_666', name: 'Number of the Beast', hint: 'The number of the beast.', secret: true },
  { theme: 'horror', id: 'hh_dead', name: 'This Room Is Dead', hint: 'Some rooms do not let you stay to the end.', secret: true },
  { theme: 'heroes', id: 'hr_danger', name: 'Training Session', hint: 'So you trained mutants.', secret: true },
];
const trophyVisible = (th) => !BETA_PACKS.includes(th) || Boolean(OWNER_PACKS.includes(th) ? state.user?.private_themes : state.user?.beta); // testing themes keep their trophies hidden from everyone but the owner
const TV = () => TROPHIES.filter((t) => trophyVisible(t.theme));
const TROPHY_THEMES = { neon: 'Neon Coast', tokyo: 'Cyber Tokyo Rain', rain: 'Neon Downpour', matrix: 'Digital Rain', hiphop: 'Old School Hip Hop', horror: 'Haunted Hours', heroes: 'Heroes' };
const STAY_MIN = { tokyo: ['tk_stay', 10], rain: ['rain_stay', 10], matrix: ['mx_stay', 10], hiphop: ['hp_stay', 10], horror: ['hh_stay', 5] }; // a trophy for settling into a theme
let stayTimer = null, stayFor = '';
function stayWatch() { // started whenever the theme is applied: staying in one theme long enough earns its trophy
  const name = packName(); if (stayFor === name) return; stayFor = name; clearTimeout(stayTimer); stayTimer = null;
  const st = STAY_MIN[name]; if (st) stayTimer = setTimeout(() => unlock(st[0]), st[1] * 60_000);
}
const nameTrophies = (n) => { if (isAlexaName(n)) unlock('hh_alexa'); if (nameIs666(n)) unlock('hh_666'); if (isDangerName(n)) unlock('hr_danger'); }; // naming a room Alexa or 666 (in Haunted Hours), or Danger Room (in Heroes)
// Heroes: a room named "Danger Room" (or "The Danger Room") is a heavy steel training-room door in the rooms list. When you go in, the doors stand open while she announces it, then they close.
// The announcement plays once per visit; a redraw of the list while you are inside keeps the doors where they are instead of replaying it.
const isDangerName = (n) => /^\s*(the\s+)?danger\s*room\s*$/i.test(n || '');
let dangerOpenedFor = null, dangerT0 = 0, dangerTimers = [];
const DANGER_MS = 8200; // doors open, the voice (about 4 s, from 0.6 s), then at 5.2 s the doors close over 3 s with their sound
function dangerSfx() {
  dangerTimers.forEach(clearTimeout); dangerTimers = [];
  if (!soundOn() || !heroesOn()) return;
  const play = (f, v) => { try { const a = new Audio(f); a.volume = v; a.play().catch(() => {}); } catch {} };
  dangerTimers.push(setTimeout(() => play('/sfx/danger-voice.mp3', 0.9), 600), setTimeout(() => play('/sfx/door.mp3', 0.8), 5200));
}
function dangerClass(r, roomId) {
  if (!isDangerName(r.name)) return '';
  if (r.id !== roomId) { if (dangerOpenedFor === r.id) { dangerOpenedFor = null; dangerTimers.forEach(clearTimeout); dangerTimers = []; } return ' danger'; }
  if (dangerOpenedFor !== r.id) { dangerOpenedFor = r.id; dangerT0 = Date.now(); dangerSfx(); setTimeout(() => unlock('hr_danger'), DANGER_MS); } // walking in through the door counts too
  const el = Date.now() - dangerT0;
  if (el >= DANGER_MS) return ' danger';
  document.body.style.setProperty('--de', (el / 1000).toFixed(2) + 's'); // a redraw of the list mid-opening carries on where it was instead of starting over
  return ' danger dopening';
}
function unlock(id) {
  if (!state.user || !(isPro() || (shared.on && state.room?.pro_room))) return; // trophies: Pro members, or anyone inside a Pro member's room using its theme
  const t = TROPHIES.find((x) => x.id === id); if (!t || t.theme !== packName()) return; // each one is earned in its own theme
  const mine = state.user.trophies || (state.user.trophies = {});
  if (mine[id]) return;
  mine[id] = new Date().toISOString();
  post('/api/trophy', { id }).catch(() => {});
  document.querySelector('.trophycard')?.remove();
  const el = h('div', { class: 'trophycard', role: 'status' }, h('span', { class: 'tcicon', 'aria-hidden': 'true' }, '\u{1F3C6}'), h('span', { class: 'tctext' }, h('em', {}, 'ACHIEVEMENT UNLOCKED'), h('strong', {}, t.name)));
  document.body.append(el); if (packOn()) neonSting('big');
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 500); }, 3800);
}
function trophiesDialog() {
  if (!isPro() && !Object.keys(state.user.trophies || {}).length) { dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Trophies'), h('p', {}, 'Trophies are earned in a Pro member\'s room. Ask a Pro member to invite you, show their theme, and look around.'),
    h('p', { class: 'muted small' }, `Every theme has its own: ${Object.keys(TROPHY_THEMES).filter(trophyVisible).map((k) => TROPHY_THEMES[k]).join(', ')}. Some are hidden.`),
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { toPlan(); } }, 'See plans'), h('button', { type: 'button', onclick: () => dialog.close() }, 'Close')))); if (!dialog.open) dialog.showModal(); return; }
  const mine = state.user.trophies || {}, got = TV().filter((t) => mine[t.id]).length;
  if (state.user?.look) { // the trophy case: earned ones as medals on a shelf, then what is left to earn
    const all = TV(), won = all.filter((t) => mine[t.id]).sort((x, y) => new Date(mine[y.id]) - new Date(mine[x.id]));
    const todo = all.filter((t) => !mine[t.id] && !t.secret), hidden = all.filter((t) => !mine[t.id] && t.secret);
    const medal = (t) => h('div', { class: 'tmedal' }, h('span', { class: 'tmedalring' }, btnIcon('cup')), h('strong', {}, t.name), h('span', { class: 'muted small' }, TROPHY_THEMES[t.theme]), h('span', { class: 'small tgold' }, ago(mine[t.id])));
    const row = (t) => h('div', { class: 'ttodo' }, btnIcon('lock'), h('span', { class: 'grow' }, h('strong', {}, t.name), h('span', { class: 'muted small' }, t.hint)), h('span', { class: 'muted small ttheme' }, TROPHY_THEMES[t.theme]));
    dialog.replaceChildren(h('div', { class: 'dlg stack trophypage' },
      h('div', { class: 'row spread' }, h('div', { class: 'stack' }, h('h2', {}, 'Trophies'), h('p', { class: 'muted small' }, 'Each theme has its own. You earn a trophy while you are in that theme. Some are hidden.')),
        h('div', { class: 'ttotal', 'aria-label': `${got} of ${all.length} earned` }, h('strong', {}, String(got)), h('span', {}, '/' + all.length), h('em', {}, 'earned'))),
      h('div', { class: 'tcase' }, h('div', { class: 'label' }, 'YOUR TROPHY CASE'),
        won.length ? h('div', { class: 'tshelf' }, won.map(medal)) : h('p', { class: 'muted' }, 'Nothing here yet. Turn on a theme and look around to earn your first one.')),
      todo.length ? h('div', { class: 'stack' }, h('div', { class: 'label' }, 'STILL TO EARN'), h('div', { class: 'ttodolist' }, todo.map(row))) : null,
      hidden.length ? h('div', { class: 'thidden' }, btnIcon('lock'), h('span', {}, h('strong', {}, hidden.length === 1 ? '1 hidden trophy' : hidden.length + ' hidden trophies'), hidden.length === 1 ? ' is out there. ' : ' are out there. ', 'Clues: ', hidden.map((t) => t.hint).join(' · '))) : null,
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => document.querySelector('.railbtn[data-key=themes]')?.click() }, 'Open Themes'), h('button', { type: 'button', onclick: () => dialog.close() }, 'Close'))));
    if (!dialog.open) dialog.showModal(); return;
  }
  dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, `Trophies  ${got}/${TV().length}`),
    h('p', { class: 'muted small' }, 'Each theme has its own. You earn a trophy while you are in that theme. Some are hidden.'),
    h('div', { class: 'stack trophylist' }, Object.keys(TROPHY_THEMES).filter(trophyVisible).flatMap((th) => [
      h('h3', { class: 'small' }, `${TROPHY_THEMES[th]}  ${TROPHIES.filter((t) => t.theme === th && mine[t.id]).length}/${TROPHIES.filter((t) => t.theme === th).length}`),
      ...TROPHIES.filter((t) => t.theme === th).map((t) => h('div', { class: 'trophyrow' + (mine[t.id] ? ' got' : '') },
        h('span', { class: 'tcicon', 'aria-hidden': 'true' }, mine[t.id] ? '\u{1F3C6}' : '\u{1F512}'),
        h('span', { class: 'grow' }, h('strong', {}, mine[t.id] || !t.secret ? t.name : '???'), h('span', { class: 'muted small' }, mine[t.id] ? 'Unlocked ' + ago(mine[t.id]) : t.hint))))])),
    ...(tokyoOn() ? [
      ...[['tkfx', true, 'Cyber Tokyo: extra animations (a giant eye, data rain, glitches, a patrol drone) and hidden surprises'], ['tkrain', false, 'Cyber Tokyo: rain and distant thunder sound']].map(([k, d, label]) =>
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: scaresPref(k, d), onchange: (e) => { try { localStorage.setItem(k, e.target.checked ? 'on' : 'off'); } catch { /* storage unavailable */ } tokyoSync(true); } }), h('span', {}, label))),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { dialog.close(); setTimeout(() => tkMod?.then((m) => m.showMe()), 400); } }, 'Show me'))] : []),
    ...(rainOn() ? [
      ...[['rainsee', true, 'Neon Downpour: falling rain over the whole screen'], ['rainhear', true, 'Neon Downpour: the sound of rain' + (soundOn() ? '' : ' (the speaker button in the top bar is off, so turn it on to hear it)')]].map(([k, d, label]) =>
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: scaresPref(k, d), onchange: (e) => { try { localStorage.setItem(k, e.target.checked ? 'on' : 'off'); } catch { /* storage unavailable */ } rainSync(true); } }), h('span', {}, label)))] : []),
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => dialog.close() }, 'Close'))));
  if (!dialog.open) dialog.showModal();
}
// Phrases you can send: "welcome to miami", "golden hour", "turn it up".
let skyForce = null, heatBoost = 0, heatRedraw = null;
// Carlin's seven words (the 1972 routine): sending any one earns a hidden trophy. It only checks your own message, nothing is blocked or stored.
const CARLIN = /\b(shit|piss|fuck(?:ing|er|ed)?|cunt|cocksucker|motherfucker|tits?)\b/i;
function phraseEgg(text) {
  if (CARLIN.test(text || '')) unlock('seven_words');
  const t = String(text).toLowerCase();
  const sk = /\bsky\s*=\s*(dawn|day|dusk|night|auto)\b/.exec(t);
  const mx = /\b(matrix|crt)\s*=\s*(classic|prev|movie|clean|on)\b/.exec(t);
  if (mx && matrixOn()) { const crt = mx[1] === 'crt', clean = crt && mx[2] === 'clean'; (matrixMod ||= import('/matrixfx.js')).then((x) => (crt ? x.setMode('clean', clean) : x.setLook(mx[2]))).catch(() => {}); neonBanner(crt ? (clean ? 'CRT: CLEAN TEXT' : 'CRT: FULL EFFECT') : 'CODE: ' + (mx[2] === 'movie' ? 'FILM' : mx[2].toUpperCase()), crt ? 'TYPE CRT=ON TO RESTORE' : 'MATRIX=MOVIE FOR THE FILM LOOK'); }
  else if (sk && packOn()) { skyOverride = sk[1] === 'auto' ? null : sk[1]; try { skyOverride ? localStorage.setItem('skyForce', skyOverride) : localStorage.removeItem('skyForce'); } catch { /* ignore */ } paintNight(); neonBanner(sk[1] === 'auto' ? 'SKY: AUTO' : 'SKY: ' + sk[1].toUpperCase(), sk[1] === 'auto' ? 'FOLLOWING THE CLOCK' : 'TYPE SKY=AUTO TO RESET'); }
  else if (t.includes('welcome to miami')) { unlock('magic_words'); neonBanner('WELCOME TO MIAMI', 'POPULATION: YOU', true); fireworks(); }
  else if (t.includes('golden hour')) { unlock('magic_words'); skyForce = 'dusk'; paintSky(); neonBanner('GOLDEN HOUR', 'ENJOY THE VIEW'); setTimeout(() => { skyForce = null; paintSky(); }, 25_000); }
  else if (t.includes('turn it up')) { unlock('magic_words'); heatBoost = Date.now() + 15_000; neonBanner('TURN IT UP', 'HEAT AT MAX'); if (heatRedraw) { heatRedraw(); setTimeout(heatRedraw, 15_200); } }
}
function palmRain() {
  unlock('cheat_code'); neonBanner('CHEAT ACTIVATED', 'INFINITE PALMS', true);
  for (let i = 0; i < 40; i++) {
    const s = h('span', { class: 'palmrain', 'aria-hidden': 'true' }, '\u{1F334}');
    s.style.setProperty('--x', (Math.random() * 100).toFixed(1) + 'vw'); s.style.setProperty('--d', (2.2 + Math.random() * 2).toFixed(2) + 's'); s.style.setProperty('--s', (1 + Math.random() * 1.2).toFixed(2));
    setTimeout(() => { document.body.append(s); setTimeout(() => s.remove(), 4600); }, i * 90);
  }
}
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
let konamiAt = 0;
document.addEventListener('keydown', (e) => {
  if (!packOn()) return;
  if (e.target.closest && e.target.closest('input, textarea, select')) { konamiAt = 0; return; }
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === KONAMI[konamiAt]) { if (++konamiAt === KONAMI.length) { konamiAt = 0; palmRain(); } } else konamiAt = k === KONAMI[0] ? 1 : 0;
});
function neonTune() {
  if (!soundOn()) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const ac = audioCtx, t = ac.currentTime + 0.01, buf = ac.createBuffer(1, ac.sampleRate * 0.25, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = ac.createBufferSource(); s.buffer = buf; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(3200, t + 0.2);
    const g = ac.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    s.connect(f).connect(g).connect(ac.destination); s.start(t); s.stop(t + 0.25);
  } catch { /* optional */ }
}
// Neon Coast FM: three stations of original synthwave plus the Neon Club track, made on the spot with the browser's own sound (no recordings).
// Tap the line under the room name to tune in, tap again to change station, and once more to switch off.
const mtof = (n) => 440 * 2 ** ((n - 69) / 12);
const STATIONS = [
  { name: 'NEON HITS', bpm: 112, prog: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], kick: [0, 4, 8, 12], hat: [2, 6, 10, 14], clap: [4, 12], bass: [0, 3, 6, 8, 11, 14], arp: [0, 2, 4, 6, 8, 10, 12, 14], lead: 'sawtooth' },
  { name: 'NIGHT DRIVE', bpm: 92, prog: [[57, 60, 64], [55, 59, 62], [53, 57, 60], [52, 55, 59]], kick: [0, 7, 10], hat: [4, 12], clap: [8], bass: [0, 6, 8, 14], arp: [0, 3, 6, 9, 12, 14], lead: 'square' },
  { name: 'SUNSET CLASSICS', bpm: 120, prog: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]], kick: [0, 8], hat: [0, 2, 4, 6, 8, 10, 12, 14], clap: [4, 12], bass: [0, 2, 4, 6, 8, 10, 12, 14], arp: [1, 3, 5, 7, 9, 11, 13, 15], lead: 'triangle' },
  { name: 'NEON CLUB', file: '/sfx/nc-play.mp3' },
];
// Real internet stations after the three synth ones (dial positions 3 and up). They play straight from the stations' own free streams.
const LIVE = [
  { name: 'VAPORWAVES', by: 'SomaFM', url: 'https://ice1.somafm.com/vaporwaves-128-mp3' },
  { name: 'GROOVE SALAD', by: 'SomaFM', url: 'https://ice1.somafm.com/groovesalad-128-mp3' },
  { name: 'SECRET AGENT', by: 'SomaFM', url: 'https://ice1.somafm.com/secretagent-128-mp3' },
  { name: 'FLUID HIP HOP', by: 'SomaFM', url: 'https://ice1.somafm.com/fluid-128-mp3' },
  { name: 'BEAT BLENDER', by: 'SomaFM', url: 'https://ice1.somafm.com/beatblender-128-mp3' },
  { name: 'RADIO PARADISE', by: 'Radio Paradise', url: 'https://stream.radioparadise.com/mp3-192' },
];
const dialSize = () => STATIONS.length + LIVE.length;
// The label shown on the dial for the station at idx, if it has one beyond its name (the live ones).
const stLabel = (i) => (i >= STATIONS.length ? `${LIVE[i - STATIONS.length].name}  \u00B7  ${LIVE[i - STATIONS.length].by}` : '');
let radioPlayer = null;
const fmHeard = new Set();
function radioOff() {
  if (!radioPlayer) return;
  if (radioPlayer.audio) { const a = radioPlayer.audio; radioPlayer = null; try { a.pause(); a.removeAttribute('src'); a.load(); } catch { /* ignore */ } return; }
  const { timer, master, ac } = radioPlayer; radioPlayer = null; clearInterval(timer);
  try { master.gain.cancelScheduledValues(ac.currentTime); master.gain.setTargetAtTime(0.0001, ac.currentTime, 0.08); setTimeout(() => master.disconnect(), 600); } catch { /* ignore */ }
}
function radioOn(idx) {
  radioOff();
  if (!soundOn() || gameNow.id) return false; // no radio over a game's own music
  if (STATIONS[idx]?.file) {
    const a = new Audio(); a.volume = 0.6; a.loop = true; a.src = STATIONS[idx].file; radioPlayer = { audio: a, idx };
    a.addEventListener('error', () => { if (radioPlayer?.audio === a) { radioPlayer = null; neonBanner('STATION OFFLINE', STATIONS[idx].name); document.querySelector('.tagline')?.removeAttribute('data-fm'); } });
    a.play().catch(() => {});
    return true;
  }
  if (idx >= STATIONS.length) {
    const st = LIVE[idx - STATIONS.length], a = new Audio(); a.preload = 'none'; a.volume = 0.6; a.src = st.url;
    radioPlayer = { audio: a, idx };
    a.addEventListener('error', () => { if (radioPlayer?.audio === a) { radioPlayer = null; neonBanner('STATION OFFLINE', st.name); document.querySelector('.tagline')?.removeAttribute('data-fm'); } });
    a.play().catch(() => {});
    return true;
  }
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const ac = audioCtx, st = STATIONS[idx], step = 60 / st.bpm / 4;
    const master = ac.createGain(); master.gain.value = 0.0001; master.gain.setTargetAtTime(0.5, ac.currentTime, 0.1);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200; master.connect(lp).connect(ac.destination);
    const delay = ac.createDelay(1); delay.delayTime.value = step * 3; const fb = ac.createGain(); fb.gain.value = 0.32; const wet = ac.createGain(); wet.gain.value = 0.35;
    delay.connect(fb).connect(delay); delay.connect(wet).connect(master);
    const nbuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), nd = nbuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const tone = (type, f, t, dur, vol, dest, lpf) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let node = o; if (lpf) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lpf; o.connect(fl); node = fl; } node.connect(g).connect(dest || master); o.start(t); o.stop(t + dur + 0.05); };
    const noise = (t, dur, vol, type, freq) => { const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = nbuf; f.type = type; f.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g).connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02); };
    const kick = (t) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28); o.connect(g).connect(master); o.start(t); o.stop(t + 0.3); };
    let n = 0, next = ac.currentTime + 0.1;
    const play = (k, t) => {
      const bar = Math.floor(k / 16) % 4, s = k % 16, chord = st.prog[bar];
      if (st.kick.includes(s)) kick(t);
      if (st.hat.includes(s)) noise(t, 0.05, 0.12, 'highpass', 7000);
      if (st.clap.includes(s)) noise(t, 0.16, 0.3, 'bandpass', 1800);
      if (st.bass.includes(s)) tone('sawtooth', mtof(chord[0] - 24), t, step * 1.6, 0.22, master, 420);
      if (st.arp.includes(s)) { const nn = chord[(Math.floor(s / 2) + bar) % 3] + 12, o = tone; o(st.lead, mtof(nn), t, step * 1.8, 0.1, master, 3200); o('sine', mtof(nn), t, step * 2.5, 0.05, delay); }
      if (s === 0) chord.forEach((nt) => tone('triangle', mtof(nt), t, step * 15, 0.05, master, 1400));
    };
    const timer = setInterval(() => {
      if (!soundOn()) return radioOff();
      while (next < ac.currentTime + 0.3) { play(n++, next); next += step; }
    }, 90);
    radioPlayer = { timer, master, ac, idx }; return true;
  } catch { return false; }
}
function minimapPing(map) {
  unlock('sonar'); neonTune();
  const ring = h('span', { class: 'mmping' }); map.append(ring); setTimeout(() => ring.remove(), 1300);
  map.querySelectorAll('.mmblip').forEach((b) => { b.classList.add('ping'); setTimeout(() => b.classList.remove('ping'), 1300); });
}

// ---- Neon Coast, round two: missions, respect points, plate, cruise intro, night signs, sunglasses, weather, city lights ----
// Progress is kept in this browser (per account), so it is quick and nothing about it is sent to the server.
const N2KEY = 'neon2';
const n2all = () => { try { return JSON.parse(localStorage.getItem(N2KEY) || '{}'); } catch { return {}; } };
const n2load = () => { const d = (state.user && n2all()[state.user.id]) || {}; d.pts = d.pts || 0; d.done = d.done || {}; d.n = d.n || {}; return d; };
const n2save = (d) => { try { const a = n2all(); a[state.user.id] = d; localStorage.setItem(N2KEY, JSON.stringify(a)); } catch { /* storage unavailable */ } };
const MISSIONS = [
  { id: 'summon', name: 'Summon an assistant', ev: 'summon', need: 1 },
  { id: 'reply', name: 'Get a reply from an assistant', ev: 'reply', need: 1 },
  { id: 'msg5', name: 'Send 5 messages', ev: 'msg', need: 5 },
  { id: 'mention', name: '@mention an assistant', ev: 'mention', need: 1 },
  { id: 'note', name: 'Add a room note', ev: 'note', need: 1 },
  { id: 'hype', name: 'Throw a hype reaction', ev: 'hype', need: 1 },
];
const RANKS = [[0, 'Tourist'], [100, 'Beach Bum'], [300, 'Local'], [700, 'Hustler'], [1500, 'Boss'], [3000, 'Legend']];
const rankOf = (pts) => { let i = 0; RANKS.forEach(([p], k) => { if (pts >= p) i = k; }); return i; };
function n2draw() {
  if (!state.user) return;
  const d = n2load(), i = rankOf(d.pts), lo = RANKS[i][0], hi = RANKS[i + 1] ? RANKS[i + 1][0] : lo;
  const pct = hi > lo ? Math.min(100, Math.round(((d.pts - lo) / (hi - lo)) * 100)) : 100;
  document.querySelectorAll('.respect').forEach((el) => {
    el.title = `Respect ${d.pts}${RANKS[i + 1] ? ' / next rank at ' + hi : ''}`;
    el.querySelector('.rtitle').textContent = RANKS[i][1];
    el.querySelector('.rpts').textContent = String(d.pts);
    el.querySelector('.rbar > i').style.setProperty('width', pct + '%');
  });
  const box = document.querySelector('.missions'); if (!box) return;
  const left = MISSIONS.filter((m) => !d.done[m.id]).length;
  box.classList.toggle('alldone', !left);
  box.querySelector('.mhead span').textContent = left ? `MISSIONS ${MISSIONS.length - left}/${MISSIONS.length}` : 'ALL MISSIONS PASSED';
  box.querySelector('.mlist').replaceChildren(...MISSIONS.map((m) => {
    const got = d.n[m.ev] || 0;
    return h('li', { class: d.done[m.id] ? 'done' : '' }, h('b', { 'aria-hidden': 'true' }, d.done[m.id] ? '✔' : '▢'), m.name, m.need > 1 && !d.done[m.id] ? h('em', {}, ` ${Math.min(got, m.need)}/${m.need}`) : null);
  }));
}
const respectMeter = () => h('span', { class: 'respect', 'aria-label': 'Respect points' }, h('span', { class: 'rtop' }, h('span', { class: 'rtitle' }), h('span', { class: 'rpts' })), h('span', { class: 'rbar' }, h('i', {})));
function n2mount() {
  document.querySelector('.missions')?.remove();
  if (!state.user) return;
  const box = h('aside', { class: 'missions', 'aria-label': 'Missions' }, h('button', { type: 'button', class: 'mhead', onclick: () => { const shut = box.classList.toggle('shut'); try { localStorage.setItem('missionsOpen', shut ? '0' : '1'); } catch { /* ignore */ } } }, h('span', {}), h('em', {}, '▾')), h('ul', { class: 'mlist' }));
  try { if (localStorage.getItem('missionsOpen') !== '1') box.classList.add('shut'); } catch { box.classList.add('shut'); }
  document.body.append(box); n2draw();
}
function addRespect(n) {
  const d = n2load(), before = rankOf(d.pts); d.pts += n; n2save(d); n2draw();
  const after = rankOf(d.pts);
  if (after > before) { setTimeout(() => neonBanner('RESPECT UP', RANKS[after][1].toUpperCase()), 900); if (RANKS[after][1] === 'Boss') unlock('boss'); }
}
function neonEvent(ev) {
  if (!packOn() || !state.user) return;
  const d = n2load(); d.n[ev] = (d.n[ev] || 0) + 1;
  const won = MISSIONS.filter((m) => m.ev === ev && !d.done[m.id] && d.n[ev] >= m.need);
  won.forEach((m) => { d.done[m.id] = new Date().toISOString(); });
  n2save(d); n2draw();
  if (won.length) {
    neonBanner('MISSION PASSED', 'RESPECT +50 · ' + won[0].name.toUpperCase(), true);
    addRespect(50 * won.length);
    if (MISSIONS.every((m) => d.done[m.id])) setTimeout(() => unlock('mission_ctrl'), 3800);
  }
}
// A message in the room: you earn respect for yours, and a window in the skyline lights up for anyone's.
function neonLive(m) {
  if (m.kind === 'system') return;
  cityLight();
  if (m.kind === 'agent') neonEvent('reply');
  if (m.kind === 'human' && m.sender_id === state.user.id) {
    addRespect(10); neonEvent('msg'); if ((m.to || []).length) neonEvent('mention');
  }
}
// License plate beside the logo: the room's name on a plate of its own.
// Each room gets its own neon colour (pink, cyan, orange, violet or lime), the same one every time.
const NEONHUES = ['#ff4fa8', '#19e3ff', '#ff9a3d', '#a678ff', '#9dff6b'];
// Standard look: a room's circle takes the New York subway colour of the first letter or number in its name. Lines running
// today use the MTA's colours; H, K, V and 9 use the colours they had when they ran; the rest (I, O, P, U, X, Y, 0, 8) were
// never lines, so they get colours the subway does not use. Light colours carry a black letter.
const SUBWAY = {"1": "#EE352E", "2": "#EE352E", "3": "#EE352E", "4": "#00933C", "5": "#00933C", "6": "#00933C", "7": "#B933AD", "A": "#0039A6", "C": "#0039A6", "E": "#0039A6", "B": "#FF6319", "D": "#FF6319", "F": "#FF6319", "M": "#FF6319", "G": "#6CBE45", "J": "#996633", "Z": "#996633", "L": "#A7A9AC", "N": "#FCCC0A", "Q": "#FCCC0A", "R": "#FCCC0A", "W": "#FCCC0A", "S": "#808183", "T": "#00ADD0", "H": "#0039A6", "K": "#0039A6", "V": "#FF6319", "9": "#EE352E", "I": "#E0559B", "O": "#3D4E8A", "P": "#8E2A4B", "U": "#8A8F2A", "X": "#2B2D36", "Y": "#5AB4E5", "0": "#F08A7B", "8": "#C9A66B"};
const SUBWAY_DARK = new Set(["#5AB4E5", "#6CBE45", "#A7A9AC", "#C9A66B", "#F08A7B", "#FCCC0A"]);
function subwayHue(el, name) {
  const ch = (String(name || '').trim().match(/[A-Za-z0-9]/) || [''])[0].toUpperCase(), c = SUBWAY[ch] || '#5d6070';
  el.style.setProperty('--mc', c); el.style.setProperty('--mt', SUBWAY_DARK.has(c) ? '#111' : '#fff'); return el;
}
function withHue(el, id) { let x = 7; for (const c of String(id)) x = (x * 31 + c.charCodeAt(0)) >>> 0; el.style.setProperty('--rc', NEONHUES[x % NEONHUES.length]); return el; }
const plateEl = (name) => h('span', { class: 'plate', 'aria-hidden': 'true' }, h('span', { class: 'ptop' }, '★ SUNSHINE STATE ★'), h('span', { class: 'pname' }, name || ''));
// A two-second "cruise ship" postcard when you step into a room.
// Switching rooms: the new room's button and title light up like a neon sign switching on (a few stutters, then steady).
function signOn() {
  const els = [...document.querySelectorAll('.roomlink.on, .chathead h1')];
  els.forEach((el) => { el.classList.remove('signon'); void el.offsetWidth; el.classList.add('signon'); setTimeout(() => el.classList.remove('signon'), 1400); });
}
function cruiseIntro(view) {
  if (!packOn() || !view) return;
  // Only the first time you enter each room.
  let seen = []; try { seen = JSON.parse(localStorage.getItem('cruiseSeen') || '[]'); } catch { seen = []; }
  if (seen.includes(view.room.id)) return;
  try { localStorage.setItem('cruiseSeen', JSON.stringify([...seen, view.room.id].slice(-300))); } catch { /* storage unavailable */ }
  document.querySelector('.cruise')?.remove();
  const ais = [...(view.my_agents || []), ...(view.other_agents || [])].slice(0, 4);
  const faces = [avatar(state.user.name, '', '', state.user.id), ...ais.map((a) => avatar(a.label, 'ai', a.provider))];
  const tilt = [-9, 6, -4, 8, -7];
  const el = h('div', { class: 'cruise', role: 'status', 'aria-label': 'Loading room', onclick: () => el.remove() },
    h('div', { class: 'card' },
      h('div', { class: 'ctitle' }, 'GREETINGS FROM'), h('div', { class: 'cname' }, view.room.name),
      h('div', { class: 'cbeach' }, faces.map((f, i) => { const w = h('span', { class: 'cface' }, f); w.style.setProperty('--t', tilt[i % 5] + 'deg'); w.style.setProperty('--d', (i * 0.12) + 's'); return w; })),
      h('div', { class: 'cbar' }, h('i', {})), h('div', { class: 'csub' }, 'BOARDING…')));
  document.body.append(el);
  setTimeout(() => el.classList.add('out'), 1700); setTimeout(() => el.remove(), 2200);
}
// After 9 PM the room name and the sidebar glow like shop signs and the palms get string lights.
const nightNow = () => { try { if (localStorage.getItem('nightForce') === '1') return true; } catch { /* ignore */ } const hr = new Date().getHours(); return hr >= 21 || hr < 5; };
let nightTimer = null;
let skyOverride = null; try { const q = new URLSearchParams(location.search).get('sky'); if (q) q === 'auto' ? localStorage.removeItem('skyForce') : localStorage.setItem('skyForce', q); skyOverride = localStorage.getItem('skyForce'); } catch { /* ignore */ }
function paintNight() {
  const sky = ['dawn', 'day', 'dusk', 'night'].includes(skyOverride) ? skyOverride : nightNow() ? 'night' : skyNow();
  const night = packOn() && sky === 'night';
  document.body.classList.toggle('neonnight', night);
  document.querySelector('.neonscene')?.setAttribute('data-sky', sky);
  const v = document.querySelector('.wpvideo');
  if (v) { if (night && innerWidth >= 900) v.play?.().catch(() => {}); else v.pause?.(); }
}
function stringLights() {
  const svg = document.querySelector('.neonscene:not(.tokyoscene) svg'); if (!svg || svg.querySelector('.nslights')) return;
  const ns = 'http://www.w3.org/2000/svg', g = document.createElementNS(ns, 'g'); g.setAttribute('class', 'nslights');
  const cols = ['#ff4fa8', '#19e3ff', '#ffd36b', '#9dff6b'];
  [['M96 510 Q 210 640 336 560', 9], ['M1456 490 Q 1330 650 1180 570', 9], ['M336 560 Q 740 760 1180 570', 22]].forEach(([d, n]) => {
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); p.setAttribute('class', 'nswire'); g.append(p);
    const len = p.getTotalLength();
    for (let i = 0; i <= n; i++) { const pt = p.getPointAtLength((len * i) / n), c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', pt.x.toFixed(1)); c.setAttribute('cy', (pt.y + 6).toFixed(1)); c.setAttribute('r', '5'); c.setAttribute('fill', cols[i % 4]); c.style.setProperty('animation-delay', (i % 5) * 0.4 + 's'); g.append(c); }
  });
  svg.append(g);
}
// Weather every couple of minutes: a short tropical rain, or a flash of lightning with distant thunder.
let weatherTimer = null;
function weatherSound(kind) {
  if (!soundOn()) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const ac = audioCtx, secs = kind === 'rain' ? 6 : 2.2, buf = ac.createBuffer(1, Math.floor(ac.sampleRate * secs), ac.sampleRate), data = buf.getChannelData(0);
    let last = 0; for (let i = 0; i < data.length; i++) { const w = Math.random() * 2 - 1; last = kind === 'rain' ? w : (last + 0.02 * w) / 1.02; data[i] = kind === 'rain' ? w : last * 3.5; }
    const src = ac.createBufferSource(); src.buffer = buf;
    const f = ac.createBiquadFilter(); f.type = kind === 'rain' ? 'highpass' : 'lowpass'; f.frequency.value = kind === 'rain' ? 2500 : 220;
    const g = ac.createGain(), t = ac.currentTime, peak = kind === 'rain' ? 0.035 : 0.22;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + (kind === 'rain' ? 1 : 0.25)); g.gain.exponentialRampToValueAtTime(0.0001, t + secs - 0.1);
    src.connect(f).connect(g).connect(ac.destination); src.start(t + (kind === 'rain' ? 0 : 0.5));
  } catch { /* sound is optional */ }
}
function neonWeather(kind) {
  const scene = document.querySelector('.neonscene'); if (!scene || !packOn()) return;
  kind = kind || (Math.random() < 0.6 ? 'rain' : 'storm');
  scene.querySelector('.rainlayer')?.remove();
  const layer = h('div', { class: 'rainlayer ' + kind, 'aria-hidden': 'true' });
  if (kind === 'rain') for (let i = 0; i < 70; i++) { const d = h('i', {}); d.style.setProperty('--x', (Math.random() * 100).toFixed(1) + '%'); d.style.setProperty('--s', (0.5 + Math.random() * 0.5).toFixed(2) + 's'); d.style.setProperty('--w', (Math.random() * 3).toFixed(2) + 's'); layer.append(d); }
  scene.append(layer); weatherSound(kind === 'rain' ? 'rain' : 'thunder');
  setTimeout(() => layer.remove(), kind === 'rain' ? 7000 : 1800);
}
window.neonWeather = neonWeather; // lets you test it from the browser console: neonWeather('rain') or neonWeather('storm')
function weatherLoop() {
  clearTimeout(weatherTimer);
  if (!packOn()) return;
  // Random weather is off. Rain will only come from the real weather where the person is.
}
// The skyline: windows light up one at a time as messages arrive, and slowly go dark again.
let cityTimer = null;
function cityLight(n = 1) {
  const off = [...document.querySelectorAll('.neonscene .nsw:not(.on)')];
  for (let i = 0; i < n && off.length; i++) { const w = off.splice(Math.floor(Math.random() * off.length), 1)[0]; w.classList.add('on'); w.style.setProperty('--wc', ['#ffd36b', '#19e3ff', '#ff9ad0', '#fff1b8'][Math.floor(Math.random() * 4)]); }
  if (!cityTimer) cityTimer = setInterval(() => {
    const on = [...document.querySelectorAll('.neonscene .nsw.on')];
    if (!on.length || !packOn()) { clearInterval(cityTimer); cityTimer = null; return; }
    on[Math.floor(Math.random() * on.length)].classList.remove('on');
  }, 12_000);
}
function neonAllOn() { paintNight(); stringLights(); weatherLoop(); clearInterval(nightTimer); nightTimer = setInterval(paintNight, 60_000); }
function neonAllOff() { radioOff(); clearTimeout(weatherTimer); clearInterval(nightTimer); clearInterval(cityTimer); cityTimer = null; document.querySelector('.cruise')?.remove(); document.body.classList.remove('neonnight'); }

// ---- Wallpapers drawn in code, with things moving in them ----
function wpRng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const wpPalm = (x, y, s, flip, fill, cls = '') => {
  const leaf = (ang, len, bend) => `<path d="M0 0 Q ${len * 0.5} ${-len * (0.34 + bend)} ${len} ${len * 0.1} Q ${len * 0.5} ${len * 0.02 - len * bend * 0.4} 0 0Z" transform="rotate(${ang})" fill="${fill}"/>`;
  const leaves = [-175, -150, -122, -95, -65, -35, -8, 18, 42, 160].map((a, i) => leaf(a, 150 + ((i * 37) % 5) * 18, (i % 3) * 0.06)).join('');
  return `<g transform="translate(${x} ${y}) scale(${flip * s} ${s})"><g class="wpa-sway ${cls}"><path d="M0 0 C 14 -140 6 -270 -30 -400" stroke="${fill}" stroke-width="13" fill="none" stroke-linecap="round"/><g transform="translate(-30 -400)">${leaves}</g></g></g>`;
};
const wpQuad = (q, u, v) => { const [A, B, C, D] = q, t = [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u], b = [D[0] + (C[0] - D[0]) * u, D[1] + (C[1] - D[1]) * u]; return [t[0] + (b[0] - t[0]) * v, t[1] + (b[1] - t[1]) * v]; };
const wpPoly = (q, u0, v0, u1, v1) => [wpQuad(q, u0, v0), wpQuad(q, u1, v0), wpQuad(q, u1, v1), wpQuad(q, u0, v1)].map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
// Neon Boulevard: a palm-lined avenue running into the skyline at night, with cars, searchlights and flickering windows.
function wpBoulevard() {
  const R = wpRng(20261120), VX = 800, VY = 540, cols = ['#ffd36b', '#19e3ff', '#ff9ad0', '#fff1b8'];
  const ground = (x) => VY + (360 * (VX - x)) / 630;
  const topAt = (x, x0, top0) => VY + ((top0 - VY) * (VX - x)) / (VX - x0);
  let far = '', near = '', wins = '', signs = '', blink = '';
  for (let i = 0; i < 26; i++) { const x = 330 + i * 40 + R() * 14, h = 40 + R() * 150; far += `<rect x="${x.toFixed(0)}" y="${(VY - h).toFixed(0)}" width="${(26 + R() * 24).toFixed(0)}" height="${h.toFixed(0)}" fill="#1b0838"/>`; }
  const sides = [[-40, 170, -140], [170, 330, 10], [330, 450, 170], [450, 545, 320], [545, 620, 420]];
  for (const side of [1, -1]) {
    sides.slice().reverse().forEach(([a, b, top0], bi) => {
      const mx = (x) => (side === 1 ? x : 1600 - x), x0 = a, x1 = b;
      const q = [[mx(x0), topAt(x0, x0, top0)], [mx(x1), topAt(x1, x0, top0)], [mx(x1), ground(x1)], [mx(x0), ground(x0)]];
      const shade = 0.0 + bi * 0.0;
      near += `<polygon points="${q.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}" fill="url(#wbFac${side === 1 ? 'L' : 'R'})" opacity="${1 - shade}"/>`;
      const cols_n = Math.max(2, Math.round((x1 - x0) / 36)), rows = 22;
      for (let c = 0; c < cols_n; c++) for (let r = 0; r < rows; r++) {
        const u0 = (c + 0.2) / cols_n, u1 = (c + 0.78) / cols_n, v0 = (r + 0.25) / rows, v1 = (r + 0.7) / rows, p = R();
        if (p < 0.5) continue;
        const lit = p > 0.8, f = lit && R() < 0.22;
        wins += `<polygon points="${wpPoly(q, u0, v0, u1, v1)}" fill="${lit ? cols[Math.floor(R() * 4)] : '#4a1f7a'}" opacity="${lit ? 0.9 : 0.5}"${f ? ` class="wpa-win" data-v="--d:${(R() * 6).toFixed(1)}s"` : ''}/>`;
      }
      if (bi % 2 === 0) { const col = side === 1 ? '#ff4fa8' : '#19e3ff', u = 0.18, v = 0.28 + R() * 0.3; signs += `<polygon points="${wpPoly(q, u, v, u + 0.5, v + 0.06)}" fill="none" stroke="${col}" stroke-width="3" class="wpa-sign" data-v="--d:${(R() * 5).toFixed(1)}s"/>`; }
      const tp = wpQuad(q, 0.5, 0); if (tp[1] > 30 && tp[1] < 520) blink += `<circle cx="${tp[0].toFixed(0)}" cy="${(tp[1] - 4).toFixed(0)}" r="3" fill="#ff3b5c" class="wpa-blink" data-v="--d:${(R() * 2).toFixed(1)}s"/>`;
    });
  }
  const stars = Array.from({ length: 44 }, () => `<circle cx="${(R() * 1600).toFixed(0)}" cy="${(R() * 380).toFixed(0)}" r="${(0.8 + R() * 1.4).toFixed(1)}" fill="#fff" class="wpa-star" data-v="--d:${(R() * 4).toFixed(1)}s"/>`).join('');
  const cars = [[-390, 9, 0, 'h'], [-390, 9, -4.5, 'h'], [-170, 7, -2, 'h'], [-170, 7, -5.5, 'h'], [170, 8, -1, 't'], [170, 8, -4, 't'], [390, 10, -3, 't'], [390, 10, -7, 't']].map(([dx, dur, dl, k]) => {
    const c = k === 'h' ? '#e8fbff' : '#ff3b5c', g = k === 'h' ? 'url(#wbHead)' : 'url(#wbTail)';
    return `<g class="wpa-car ${k === 't' ? 'away' : ''}" data-v="--dx:${dx}px;--dur:${dur}s;--dl:${dl}s"><ellipse cx="0" cy="6" rx="62" ry="18" fill="${g}"/><circle cx="-22" cy="0" r="7" fill="${c}"/><circle cx="22" cy="0" r="7" fill="${c}"/></g>`;
  }).join('');
  const palms = [1, 0.62, 0.38, 0.22].map((t) => [wpPalm(800 - 630 * t, VY + 360 * t, 0.85 * t + 0.08, 1, '#12052b', 'a' + Math.round(t * 10)), wpPalm(800 + 630 * t, VY + 360 * t, 0.85 * t + 0.08, -1, '#12052b', 'b' + Math.round(t * 10))].join('')).join('');
  return `<svg class="wpart" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg"><defs>
    <linearGradient id="wbSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#07011a"/><stop offset=".45" stop-color="#32095e"/><stop offset=".62" stop-color="#b3187a"/><stop offset=".72" stop-color="#ff6a4d"/></linearGradient>
    <linearGradient id="wbFacL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#14052d"/><stop offset="1" stop-color="#2f0f5c"/></linearGradient>
    <linearGradient id="wbFacR" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#0f0426"/><stop offset="1" stop-color="#27124f"/></linearGradient>
    <linearGradient id="wbRoad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a1a7a"/><stop offset=".35" stop-color="#1f0a3d"/><stop offset="1" stop-color="#0a0218"/></linearGradient>
    <radialGradient id="wbMoon" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff4f9"/><stop offset=".6" stop-color="#ffc1e1"/><stop offset="1" stop-color="#ff7ac2" stop-opacity="0"/></radialGradient>
    <radialGradient id="wbHead" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#9ff0ff" stop-opacity=".85"/><stop offset="1" stop-color="#19e3ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="wbTail" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ff5a7a" stop-opacity=".85"/><stop offset="1" stop-color="#ff2e93" stop-opacity="0"/></radialGradient>
    <linearGradient id="wbBeam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <radialGradient id="wbGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ff7ac2" stop-opacity=".7"/><stop offset="1" stop-color="#ff7ac2" stop-opacity="0"/></radialGradient></defs>
    <rect width="1600" height="900" fill="url(#wbSky)"/>${stars}
    <circle cx="800" cy="360" r="240" fill="url(#wbMoon)" opacity=".55"/><circle cx="800" cy="360" r="120" fill="url(#wbMoon)"/>
    <g transform="translate(330 540)"><polygon class="wpa-beam" points="-10,0 10,0 70,-560 -70,-560" fill="url(#wbBeam)"/></g><g transform="translate(1270 540)"><polygon class="wpa-beam r" points="-10,0 10,0 70,-560 -70,-560" fill="url(#wbBeam)"/></g>
    ${far}<ellipse cx="800" cy="548" rx="520" ry="60" fill="url(#wbGlow)"/>
    <polygon points="800,540 170,900 1430,900" fill="url(#wbRoad)"/>
    <polyline points="800,540 170,900" stroke="#ff4fa8" stroke-width="3" fill="none" class="wpa-edge"/><polyline points="800,540 1430,900" stroke="#19e3ff" stroke-width="3" fill="none" class="wpa-edge"/>
    <polyline points="800,540 800,900" stroke="#ffd36b" stroke-width="2" stroke-dasharray="6 14" fill="none" opacity=".6"/>
    ${near}${wins}${signs}${blink}${cars}${palms}
    <rect y="0" width="1600" height="900" fill="none"/></svg>`;
}
// Marina Dusk: a low sun over a harbour, yachts bobbing, string lights, birds and a plane crossing the sky.
function wpMarina() {
  const R = wpRng(777), HZ = 600;
  const rays = Array.from({ length: 10 }, (_, i) => `<polygon points="980,${HZ} ${980 + Math.cos((i / 10) * Math.PI * 2) * 1500},${HZ + Math.sin((i / 10) * Math.PI * 2) * 1500} ${980 + Math.cos(((i + 0.35) / 10) * Math.PI * 2) * 1500},${HZ + Math.sin(((i + 0.35) / 10) * Math.PI * 2) * 1500}" fill="#fff"/>`).join('');
  const towers = [[1090, 190, 70, 0], [1170, 300, 80, 1], [1260, 150, 60, 0], [1330, 360, 95, 1], [1440, 230, 70, 0], [1520, 330, 110, 1]].map(([x, h, w, slant]) => {
    const top = slant ? `${x},${HZ - h} ${x + w},${HZ - h + 40} ${x + w},${HZ} ${x},${HZ}` : `${x},${HZ - h} ${x + w},${HZ - h} ${x + w},${HZ} ${x},${HZ}`;
    let wn = ''; for (let r = 0; r < Math.floor(h / 16); r++) for (let c = 0; c < Math.floor(w / 14); c++) if (R() > 0.45) wn += `<rect x="${x + 5 + c * 14}" y="${HZ - h + 14 + r * 16 + (slant ? c * 1.6 : 0)}" width="7" height="8" fill="${R() > 0.7 ? '#ffe3a0' : '#b69ae6'}" opacity="${R() > 0.7 ? 0.95 : 0.45}"${R() > 0.93 ? ` class="wpa-win" data-v="--d:${(R() * 6).toFixed(1)}s"` : ''}/>`;
    return `<polygon points="${top}" fill="url(#wmTower)"/>${wn}<rect x="${x + w / 2 - 1}" y="${HZ - h - 26}" width="2" height="26" fill="#4a3a8c"/><circle cx="${x + w / 2}" cy="${HZ - h - 28}" r="3" fill="#ff3b5c" class="wpa-blink" data-v="--d:${(R() * 2).toFixed(1)}s"/>`;
  }).join('');
  const bridge = `<rect x="0" y="${HZ - 20}" width="780" height="8" fill="#3a2a78"/>` + [150, 520].map((x) => `<rect x="${x}" y="${HZ - 190}" width="9" height="180" fill="#3a2a78"/>` + Array.from({ length: 9 }, (_, i) => `<line x1="${x + 4}" y1="${HZ - 185}" x2="${x + 4 + (i - 4) * 36}" y2="${HZ - 20}" stroke="#4d3b96" stroke-width="1.5"/>`).join('')).join('') + Array.from({ length: 20 }, (_, i) => `<circle cx="${20 + i * 38}" cy="${HZ - 24}" r="2.5" fill="#ffd9a0"/>`).join('');
  const shim = Array.from({ length: 16 }, (_, i) => { const y = HZ + 14 + i * 17, w = 60 + i * 24; return `<rect x="${980 - w / 2}" y="${y}" width="${w}" height="3" rx="1.5" fill="#ffe3b0" class="wpa-shim" data-v="--d:${(R() * 3).toFixed(1)}s"/>`; }).join('');
  const yacht = (x, y, s, d) => `<g transform="translate(${x} ${y}) scale(${s})"><g class="wpa-bob" data-v="--d:${d}s"><path d="M-70 0 L70 0 L52 22 L-56 22Z" fill="#241562"/><path d="M-40 0 L-30 -22 L28 -22 L44 0Z" fill="#33207a"/><rect x="-22" y="-16" width="36" height="8" fill="#ffd9a0" opacity=".75"/><rect x="2" y="-70" width="3" height="48" fill="#241562"/><path d="M5 -68 L5 -28 L42 -28Z" fill="#f4d6ff" opacity=".85"/></g></g>`;
  const bulbs = Array.from({ length: 22 }, (_, i) => { const t = i / 21, x = 40 + t * 1520, sag = 36 * Math.sin(((t * 4) % 1) * Math.PI); return `<circle cx="${x.toFixed(0)}" cy="${(690 + sag).toFixed(0)}" r="5" fill="${['#ffd36b', '#ff9ad0', '#9ff0ff'][i % 3]}" class="wpa-bulb" data-v="--d:${(i * 0.23).toFixed(2)}s"/>`; }).join('');
  const bird = (y, dur, dl, s) => `<g class="wpa-bird" data-v="--y:${y}px;--dur:${dur}s;--dl:${dl}s;--sc:${s}"><path class="flap" d="M-9 0 Q-4.5 -7 0 0 Q4.5 -7 9 0" stroke="#3a2a78" stroke-width="2" fill="none" stroke-linecap="round"/></g>`;
  const cloud = (y, w, dur, dl, o) => `<ellipse class="wpa-cloud" cx="0" cy="0" rx="${w}" ry="${w * 0.12}" fill="url(#wmCloud)" opacity="${o}" data-v="--y:${y}px;--dur:${dur}s;--dl:${dl}s"/>`;
  return `<svg class="wpart" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg"><defs>
    <linearGradient id="wmSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2f86"/><stop offset=".3" stop-color="#7a5bc0"/><stop offset=".55" stop-color="#f58fb4"/><stop offset=".72" stop-color="#ffb27a"/><stop offset="1" stop-color="#ffdca2"/></linearGradient>
    <radialGradient id="wmSun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff6d4"/><stop offset=".7" stop-color="#ffc47a"/><stop offset="1" stop-color="#ff9a6a"/></radialGradient>
    <linearGradient id="wmWater" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a3f9c"/><stop offset="1" stop-color="#150f40"/></linearGradient>
    <linearGradient id="wmTower" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9c83d9"/><stop offset="1" stop-color="#5a3f9c"/></linearGradient>
    <linearGradient id="wmCloud" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#ffe9f5" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="wmRefl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd9a0" stop-opacity=".32"/><stop offset="1" stop-color="#ffd9a0" stop-opacity="0"/></linearGradient>
    <linearGradient id="wmDeck" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a2670"/><stop offset="1" stop-color="#0f0a2e"/></linearGradient></defs>
    <rect width="1600" height="900" fill="url(#wmSky)"/>
    <g class="wpa-rays" opacity=".04">${rays}</g>
    <circle cx="980" cy="${HZ}" r="260" fill="#ffd9a0" opacity=".12"/><circle cx="980" cy="${HZ}" r="190" fill="#ffd9a0" opacity=".14"/><circle cx="980" cy="${HZ}" r="112" fill="url(#wmSun)"/>
    ${cloud(150, 260, 140, -20, 0.8)}${cloud(260, 340, 190, -90, 0.6)}${cloud(380, 220, 160, -60, 0.7)}
    <g class="wpa-plane" data-v="--dur:95s"><rect x="-16" y="-2" width="32" height="4" rx="2" fill="#fff" opacity=".9"/><rect x="-5" y="-9" width="3" height="18" fill="#fff" opacity=".8"/><circle cx="-17" cy="0" r="2.4" fill="#ff3b5c" class="wpa-blink"/><rect x="-260" y="-0.5" width="240" height="1.5" fill="url(#wmCloud)"/></g>
    ${bird(210, 46, -8, 1.9)}${bird(250, 58, -30, 1.5)}${bird(180, 70, -50, 1.2)}${bird(300, 52, -22, 1.7)}
    ${towers}${bridge}
    <rect y="${HZ}" width="1600" height="300" fill="url(#wmWater)"/>
    <polygon points="900,${HZ} 1060,${HZ} 1240,900 700,900" fill="url(#wmRefl)"/>${shim}
    ${yacht(260, 660, 1.1, 0)}${yacht(520, 700, 0.85, 1.3)}${yacht(1240, 650, 0.7, 2.1)}
    <polygon points="0,830 1600,830 1600,900 0,900" fill="url(#wmDeck)"/><rect y="826" width="1600" height="6" fill="#4a3490"/>
    ${Array.from({ length: 14 }, (_, i) => `<rect x="${i * 120}" y="832" width="2" height="68" fill="#0a0620" opacity=".5"/>`).join('')}
    ${bulbs}${wpPalm(70, 900, 1.25, 1, '#150a3a', 'a1')}${wpPalm(1530, 900, 1.35, -1, '#150a3a', 'b1')}${wpPalm(250, 900, 0.7, 1, '#1d1050', 'a2')}</svg>`;
}
// Moving lights laid over the two picture wallpapers. The picture and these layers share one 16:9 stage, so they line up at any screen size.
const wpS = 1600 / 2576; // positions below were measured on a 2576-wide copy of the pictures
const wpX = (x) => (x * wpS).toFixed(1), wpY = (y) => (y * wpS).toFixed(1);
function wpFxAvenue() {
  const R = wpRng(4242);
  const cars = [[-520, 10, 0, 'h'], [-520, 10, -5, 'h'], [-230, 8, -2, 'h'], [-230, 8, -6, 'h'], [230, 9, -1, 't'], [230, 9, -5, 't'], [520, 11, -3, 't'], [520, 11, -8, 't']].map(([dx, dur, dl, k]) => {
    const c = k === 'h' ? '#e8fbff' : '#ff3b5c', g = k === 'h' ? 'url(#fxHead)' : 'url(#fxTail)';
    return `<g class="wpa-car ${k === 't' ? 'away' : ''}" data-v="--dx:${dx}px;--dur:${dur}s;--dl:${dl}s"><ellipse cx="0" cy="6" rx="62" ry="18" fill="${g}"/><circle cx="-22" cy="0" r="6" fill="${c}"/><circle cx="22" cy="0" r="6" fill="${c}"/></g>`;
  }).join('');
  const bar = (x1, y1, x2, y2, col, d, w = 5) => `<g class="wpf-flicker" data-v="--d:${d}s"><line x1="${wpX(x1)}" y1="${wpY(y1)}" x2="${wpX(x2)}" y2="${wpY(y2)}" stroke="${col}" stroke-width="${w * 2.6}" stroke-linecap="round" opacity=".35"/><line x1="${wpX(x1)}" y1="${wpY(y1)}" x2="${wpX(x2)}" y2="${wpY(y2)}" stroke="#fff" stroke-width="${w * 0.7}" stroke-linecap="round" opacity=".85"/></g>`;
  const bars = bar(2050, 290, 2150, 205, '#19e3ff', 0.4) + bar(540, 160, 625, 248, '#ff4fa8', 1.7) + bar(2150, 612, 2310, 575, '#19e3ff', 2.6, 6) + bar(2505, 665, 2576, 650, '#ff4fa8', 3.1) + bar(320, 2, 355, 25, '#ff4fa8', 0.9) + bar(1990, 16, 2135, 10, '#19e3ff', 2.2, 4);
  const streak = (x, w, col, d) => `<rect class="wpf-streak" x="${x}" y="540" width="${w}" height="360" fill="${col}" data-v="--d:${d}s"/>`;
  const stars = Array.from({ length: 30 }, () => `<circle cx="${(480 + R() * 600).toFixed(0)}" cy="${(R() * 190).toFixed(0)}" r="${(0.9 + R() * 1.3).toFixed(1)}" fill="#fff" class="wpa-star" data-v="--d:${(R() * 4).toFixed(1)}s"/>`).join('');
  return `<svg class="wpfxsvg" viewBox="0 0 1600 900" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg"><defs>
    <radialGradient id="fxHead" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#9ff0ff" stop-opacity=".8"/><stop offset="1" stop-color="#19e3ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="fxTail" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ff5a7a" stop-opacity=".8"/><stop offset="1" stop-color="#ff2e93" stop-opacity="0"/></radialGradient>
    <radialGradient id="fxMoon" cx=".5" cy=".5" r=".5"><stop offset=".5" stop-color="#ff9ad0" stop-opacity=".5"/><stop offset="1" stop-color="#ff4fa8" stop-opacity="0"/></radialGradient>
    <linearGradient id="fxMist" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffb0e0" stop-opacity="0"/><stop offset=".5" stop-color="#ffb0e0" stop-opacity=".5"/><stop offset="1" stop-color="#ffb0e0" stop-opacity="0"/></linearGradient></defs>
    ${stars}<circle class="wpf-pulse" cx="${wpX(1283)}" cy="${wpY(595)}" r="260" fill="url(#fxMoon)"/>
    <rect class="wpf-mist" x="300" y="500" width="1000" height="50" rx="25" fill="url(#fxMist)"/><rect class="wpf-mist b" x="500" y="520" width="900" height="40" rx="20" fill="url(#fxMist)"/>
    ${bars}${cars}</svg>`;
}
const WP_WINS = [[1349,645],[218,608],[380,621],[1290,687],[1521,688],[1239,609],[1518,641],[1518,635],[380,613],[292,544],[232,604],[1518,648],[1525,648],[143,687],[1532,688],[1525,632],[1279,573],[1216,656],[1290,675],[206,602]]; // window positions on the modern Neon Coast picture, in its 1600 x 900 space
function wpFxModern() {
  const R = wpRng(777);
  const win = WP_WINS.map(([x, y], i) => `<rect class="wpm-win" x="${x - 3}" y="${y - 4}" width="6" height="8" rx="1" fill="${['#ffd36b', '#ff9ad0', '#9ff0ff'][i % 3]}" data-v="--d:${(R() * 7).toFixed(1)}s"/>`).join('');
  const stars = Array.from({ length: 34 }, () => `<circle class="wpm-star" cx="${(R() * 1600).toFixed(0)}" cy="${(R() * 330).toFixed(0)}" r="${(0.9 + R() * 1.3).toFixed(1)}" fill="#fff" data-v="--d:${(R() * 4).toFixed(1)}s"/>`).join('');
  return `<svg class="wpfxsvg" viewBox="0 0 1600 900" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg"><defs>
    <radialGradient id="fmSun" cx=".5" cy=".5" r=".5"><stop offset=".55" stop-color="#ff9ad0" stop-opacity=".55"/><stop offset="1" stop-color="#ff4fa8" stop-opacity="0"/></radialGradient>
    <linearGradient id="fmMist" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffb0e0" stop-opacity="0"/><stop offset=".5" stop-color="#ffb0e0" stop-opacity=".5"/><stop offset="1" stop-color="#ffb0e0" stop-opacity="0"/></linearGradient></defs>
    <linearGradient id="fmCloud" x1="0" y1="0" x2="1" y2="0"><stop class="cc" offset="0" stop-opacity="0"/><stop class="cc" offset=".5" stop-opacity=".55"/><stop class="cc" offset="1" stop-opacity="0"/></linearGradient>
    <linearGradient id="fmStreak" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".95"/></linearGradient>
    <radialGradient id="fmDawn" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff2c0"/><stop offset=".45" stop-color="#ffc977"/><stop offset="1" stop-color="#ff8f5a" stop-opacity="0"/></radialGradient>
    <radialGradient id="fmDay" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fffef0"/><stop offset=".12" stop-color="#fffbe0"/><stop offset=".3" stop-color="#ffec9a" stop-opacity=".5"/><stop offset="1" stop-color="#ffe27a" stop-opacity="0"/></radialGradient>
    <radialGradient id="fmMoon" cx=".5" cy=".5" r=".5"><stop offset=".3" stop-color="#d9d4ff" stop-opacity=".55"/><stop offset="1" stop-color="#8f86ff" stop-opacity="0"/></radialGradient>
    <clipPath id="fmHz"><rect x="0" y="0" width="1600" height="697"/></clipPath>
    <g class="wpg wpg-night">${stars}</g>
    <g class="wpg wpg-dusk"><circle class="wpf-pulse" cx="800" cy="640" r="300" fill="url(#fmSun)"/></g>
    <g class="wpg wpg-dawn" clip-path="url(#fmHz)"><circle cx="800" cy="707" r="330" fill="url(#fmDawn)" opacity=".55"/><circle class="wpf-pulse" cx="800" cy="707" r="125" fill="#ffd27a"/><circle cx="800" cy="707" r="104" fill="#fff0b8"/></g>
    <g class="wpg wpg-day"><circle class="wpf-pulse" cx="1130" cy="150" r="300" fill="url(#fmDay)"/><circle cx="1130" cy="150" r="46" fill="#fffdf0"/></g>
    <g class="wpg wpg-night"><circle class="wpf-pulse" cx="1120" cy="175" r="190" fill="url(#fmMoon)"/><circle cx="1120" cy="175" r="54" fill="#f2efff"/><circle cx="1103" cy="160" r="11" fill="#cfc8f0"/><circle cx="1136" cy="190" r="15" fill="#d8d2f5"/><circle cx="1128" cy="150" r="6" fill="#cfc8f0"/><circle cx="1100" cy="196" r="7" fill="#d4cdf3"/></g>
    ${[[250, 330, 170, -40, 0.55], [330, 420, 230, -120, 0.4], [190, 260, 190, -85, 0.5], [300, 300, 210, -160, 0.35]].map(([y, w, dur, dl, o]) => `<ellipse class="wpn-cloud" cx="0" cy="0" rx="${w}" ry="${(w * 0.11).toFixed(0)}" fill="url(#fmCloud)" opacity="${o}" style="--y:${y}px;--dur:${dur}s;--dl:${dl}s"/>`).join('')}
    ${[[0, 7], [1, 13]].map(([i, dl]) => `<line class="wpn-shoot" x1="0" y1="0" x2="120" y2="0" stroke="url(#fmStreak)" stroke-width="2.2" stroke-linecap="round" style="--x:${i ? 1050 : 420}px;--y:${i ? 90 : 150}px;--dl:${dl}s"/>`).join('')}
    <rect class="wpf-mist" x="250" y="590" width="1100" height="46" rx="23" fill="url(#fmMist)"/><rect class="wpf-mist b" x="450" y="620" width="900" height="36" rx="18" fill="url(#fmMist)"/>
    <g class="wpg wpg-win">${win}</g></svg>`;
}
function wpFxHarbor() {
  const R = wpRng(909);
  const bulbs = [[285, 1248], [372, 1280], [457, 1301], [540, 1316], [647, 1327], [750, 1330], [865, 1323], [1047, 1300], [1141, 1320], [1260, 1333], [1376, 1340], [1509, 1337], [1632, 1330], [1754, 1316], [1908, 1322], [2029, 1316], [2146, 1304], [2238, 1289], [2325, 1267], [2401, 1240]]
    .map(([x, y], i) => `<circle cx="${wpX(x)}" cy="${wpY(y)}" r="16" fill="url(#fhBulb)" class="wpa-bulb nofilter" data-v="--d:${(i * 0.31).toFixed(2)}s"/>`).join('');
  const glints = Array.from({ length: 30 }, (_, i) => { const near = i < 18, x = near ? 961 + (R() - 0.5) * 260 : R() * 1600, y = 618 + R() * 250; return `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${(near ? 26 + R() * 50 : 12 + R() * 28).toFixed(0)}" height="2" rx="1" fill="#ffe3a8" fill-opacity=".7" class="wpa-shim" data-v="--d:${(R() * 3.5).toFixed(1)}s"/>`; }).join('');
  const boats = [[380, 1075], [910, 1072], [2180, 1075]].map(([x, y], i) => `<ellipse cx="${wpX(x)}" cy="${wpY(y)}" rx="60" ry="3" fill="#ffd9a0" fill-opacity=".3" class="wpa-shim" data-v="--d:${i * 0.8}s"/>`).join('');
  const bridge = Array.from({ length: 22 }, (_, i) => { const x = 40 + i * 55; return `<circle cx="${wpX(x)}" cy="${wpY(868 + (x - 40) / 1200 * 52)}" r="2" fill="#ffe3a0" fill-opacity=".8" class="wpa-bulb nofilter" data-v="--d:${(R() * 2.5).toFixed(1)}s"/>`; }).join('');
  const city = Array.from({ length: 22 }, () => `<rect x="${wpX(1810 + R() * 750)}" y="${wpY(700 + R() * 190)}" width="3.5" height="4.5" fill="#ffe3a0" class="wpa-win" data-v="--d:${(R() * 6).toFixed(1)}s"/>`).join('');
  const rays = Array.from({ length: 6 }, (_, i) => { const a = (-160 + i * 28) * Math.PI / 180, b = a + 0.16; return `<polygon points="961,560 ${(961 + Math.cos(a) * 1200).toFixed(0)},${(560 + Math.sin(a) * 1200).toFixed(0)} ${(961 + Math.cos(b) * 1200).toFixed(0)},${(560 + Math.sin(b) * 1200).toFixed(0)}" fill="#ffe9b0" class="wpf-ray" data-v="--d:${(i * 0.9).toFixed(1)}s"/>`; }).join('');
  const bird = (y, dur, dl, s) => `<g class="wpa-bird" data-v="--y:${y}px;--dur:${dur}s;--dl:${dl}s;--sc:${s}"><path class="flap" d="M-9 0 Q-4.5 -7 0 0 Q4.5 -7 9 0" stroke="#3a2a78" stroke-width="2" fill="none" stroke-linecap="round"/></g>`;
  const cloud = (y, w, dur, dl, o) => `<ellipse class="wpa-cloud" cx="0" cy="0" rx="${w}" ry="${w * 0.1}" fill="url(#fhCloud)" opacity="${o}" data-v="--y:${y}px;--dur:${dur}s;--dl:${dl}s"/>`;
  return `<svg class="wpfxsvg" viewBox="0 0 1600 900" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg"><defs>
    <radialGradient id="fhBulb" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff6d8" stop-opacity=".9"/><stop offset="1" stop-color="#ffd36b" stop-opacity="0"/></radialGradient>
    <radialGradient id="fhSun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffe9a0" stop-opacity=".7"/><stop offset="1" stop-color="#ffb06a" stop-opacity="0"/></radialGradient>
    <linearGradient id="fhCloud" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffd0ee" stop-opacity="0"/><stop offset=".5" stop-color="#ffd0ee" stop-opacity=".7"/><stop offset="1" stop-color="#ffd0ee" stop-opacity="0"/></linearGradient></defs>
    ${rays}<circle class="wpf-pulse" cx="${wpX(1549)}" cy="${wpY(930)}" r="200" fill="url(#fhSun)"/>
    ${cloud(170, 280, 150, -30, 0.55)}${cloud(280, 340, 200, -110, 0.45)}${cloud(220, 220, 170, -70, 0.5)}
    ${bird(150, 52, -10, 1.8)}${bird(210, 64, -34, 1.4)}${bird(120, 78, -55, 1.1)}
    ${bridge}${city}${glints}${boats}${bulbs}</svg>`;
}
// Wallpaper picker (owner only, for choosing a background): the original drawn scene, or a picture.
// The palms of the Neon Coast picture are cut out as their own layers so they can sway. Boxes are in the 2560 x 1440 picture; ox is the trunk base.
const WP_PALMS = [
  { f: 'palml', box: [0, 492, 438, 1423], ox: 200, a: 1.0, dur: 7.6, dl: -2 },
  { f: 'palls', box: [422, 888, 655, 1423], ox: 527, a: 1.5, dur: 6.1, dl: -4 },
  { f: 'palmr', box: [2148, 588, 2560, 1423], ox: 2367, a: 1.1, dur: 8.4, dl: -1 },
];
const WP_BIRDS = [[150, 58, -6, 1.5], [215, 71, -31, 1.1], [120, 86, -52, 0.9], [260, 64, -44, 1.25]];
const WALLPAPERS = [
  { id: 'classic', name: 'Original sunset' },
  { id: 'bay', name: 'Purple bay', file: 'bay' },
  { id: 'pastel', name: 'Pastel Miami', file: 'pastel' },
  { id: 'modern', name: 'Neon Coast (modern)', stage: 'modernclean', skies: ['dawn', 'day', 'night'], fx: wpFxModern, palms: true, birds: true },
  { id: 'avenue', name: 'Neon Avenue (new)', stage: 'avenue', fx: wpFxAvenue, thumb: 'avenue' },
  { id: 'harbor', name: 'Tropical Harbor (new)', stage: 'harbor', fx: wpFxHarbor, thumb: 'harbor' },
  { id: 'blvd', name: 'Neon Boulevard (night and dawn)', file: 'blvd', plain: true, day: 'dawn', phone: 'blvdphone', video: 'blvdloop' },
  { id: 'skyline', name: 'Neon Skyline', file: 'skyline', plain: true },
  { id: 'marinaph', name: 'Marina Dusk (photo)', file: 'marinaph', plain: true },
  { id: 'boulevard', name: 'Neon Boulevard (drawn)', art: wpBoulevard, thumb: 'boulevard' },
  { id: 'marina', name: 'Marina Dusk', art: wpMarina, thumb: 'marina' },
];
const wallpaperId = () => 'modern'; // the picker is removed; Neon Coast uses the Higgsfield boulevard (night picture with a looping video on desktop, a dawn picture by day). Set 'modern' for the earlier wallpaper, 'classic' for the drawn sunset.
function applyWallpaper() {
  const scene = document.querySelector('.neonscene:not(.tokyoscene)'); if (!scene) return;
  const w = WALLPAPERS.find((x) => x.id === wallpaperId());
  scene.classList.toggle('wp', Boolean(w.file));
  scene.classList.toggle('wpsvg', Boolean(w.art));
  scene.querySelector('.wpart')?.remove(); scene.querySelector('.wpstage')?.remove();
  scene.classList.toggle('wpstagebg', Boolean(w.stage)); scene.classList.toggle('wpkeepgrid', w.id === 'modern');
  if (w.stage) {
    const holder = document.createElement('div'); holder.innerHTML = w.fx();
    const svg = holder.firstElementChild;
    svg.querySelectorAll('[data-v]').forEach((e) => { for (const kv of e.dataset.v.split(';')) { const [k, v] = kv.split(':'); if (k) e.style.setProperty(k, v); } });
    const inner = h('div', { class: 'wpstage-in' }, h('img', { src: `/wallpapers/${w.stage}.webp`, alt: '' }), ...(w.skies || []).map((k) => h('img', { class: 'wpsky wpsky-' + k, src: `/wallpapers/sky${k}.webp`, alt: '' })), svg);
    if (w.birds) { const b = document.createElement('div'); b.innerHTML = `<svg class="wpbirds" viewBox="0 0 1600 900" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">${WP_BIRDS.map(([y, dur, dl, sc]) => `<g class="wpn-bird" style="--y:${y}px;--dur:${dur}s;--dl:${dl}s;--sc:${sc}"><path class="flap" d="M-9 0 Q-4.5 -7 0 0 Q4.5 -7 9 0" stroke="#12032a" stroke-width="2.2" fill="none" stroke-linecap="round"/></g>`).join('')}</svg>`; inner.append(b.firstElementChild); }
    if (w.palms) for (const p of WP_PALMS) {
      const [x0, y0, x1, y1] = p.box, im = h('img', { class: 'wppalm', src: `/wallpapers/${p.f}.webp`, alt: '' });
      for (const [k, v] of Object.entries({ '--l': (x0 / 25.6) + '%', '--t': (y0 / 14.4) + '%', '--w': ((x1 - x0) / 25.6) + '%', '--h': ((y1 - y0) / 14.4) + '%', '--ox': (((p.ox - x0) / (x1 - x0)) * 100) + '%', '--a': p.a + 'deg', '--dur': p.dur + 's', '--dl': p.dl + 's' })) im.style.setProperty(k, v);
      inner.append(im);
    }
    scene.prepend(h('div', { class: 'wpstage' }, inner));
    paintNight();
  }
  if (w.art) {
    const holder = document.createElement('div'); holder.innerHTML = w.art();
    const svg = holder.firstElementChild; scene.prepend(svg);
    svg.querySelectorAll('[data-v]').forEach((e) => { for (const kv of e.dataset.v.split(';')) { const [k, v] = kv.split(':'); if (k) e.style.setProperty(k, v); } });
  }
  if (w.file) scene.style.setProperty('--wp', `url(/wallpapers/${w.file}.webp)`); else scene.style.removeProperty('--wp');
  scene.classList.toggle('wpx', Boolean(w.plain)); scene.classList.toggle('wpday', Boolean(w.day)); scene.classList.toggle('wpphone', Boolean(w.phone));
  w.day ? scene.style.setProperty('--wpd', `url(/wallpapers/${w.day}.webp)`) : scene.style.removeProperty('--wpd');
  w.phone ? scene.style.setProperty('--wpp', `url(/wallpapers/${w.phone}.webp)`) : scene.style.removeProperty('--wpp');
  scene.querySelector('.wpfx')?.remove(); scene.querySelector('.wpvideo')?.remove();
  if (w.video) { // a looping video over the night picture, on larger screens (CSS shows it only at night)
    const v = h('video', { class: 'wpvideo', muted: '', loop: '', playsinline: '', preload: 'auto', 'aria-hidden': 'true', tabindex: '-1', src: `/wallpapers/${w.video}.mp4` });
    v.muted = true; v.addEventListener('error', () => v.remove());
    scene.prepend(v);
    paintNight();
  }
  if (!w.file || w.plain) return;
  // Motion on top of the picture: slow drifting clouds, glints on the water, and stars that come out at night.
  const dot = (cls, x, y, d, s) => { const i = h('i', { class: cls }); i.style.setProperty('--x', x.toFixed(1) + '%'); i.style.setProperty('--y', y.toFixed(1) + '%'); i.style.setProperty('--d', d.toFixed(2) + 's'); i.style.setProperty('--s', s.toFixed(1) + 'px'); return i; };
  const r = (a, b) => a + Math.random() * (b - a);
  const fx = h('div', { class: 'wpfx', 'aria-hidden': 'true' },
    [0, 1, 2].map((k) => { const c = h('span', { class: 'wpcloud' }); c.style.setProperty('--y', (8 + k * 14) + '%'); c.style.setProperty('--t', (90 + k * 45) + 's'); c.style.setProperty('--w', (34 + k * 10) + '%'); c.style.setProperty('--o', String(0.5 - k * 0.12)); c.style.setProperty('--dl', (-k * 31) + 's'); return c; }),
    Array.from({ length: 26 }, () => dot('wpglint', r(4, 96), r(66, 97), r(0, 4), r(8, 26))),
    Array.from({ length: 36 }, () => dot('wpstar', r(0, 100), r(0, 48), r(0, 3), r(1.5, 3))),
    h('span', { class: 'wpglow' }));
  scene.prepend(fx);
}
function wallpaperDialog() {
  const cur = wallpaperId();
  dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Wallpaper'), h('p', { class: 'muted small' }, 'Only you see this picker. Pick one and it stays on this browser.'),
    h('div', { class: 'wpgrid' }, WALLPAPERS.map((w) => h('button', { type: 'button', class: 'wpcard' + (w.id === cur ? ' on' : ''), onclick: () => { try { localStorage.setItem('wallpaper', w.id); } catch { /* storage unavailable */ } applyWallpaper(); wallpaperDialog(); } },
      w.file || w.thumb ? h('img', { src: `/wallpapers/${w.file || w.thumb}-thumb.webp`, alt: '' }) : h('span', { class: 'wpclassic', 'aria-hidden': 'true' }), h('span', {}, w.name)))),
    h('div', { class: 'row' }, h('button', { onclick: () => dialog.close() }, 'Close'))));
  if (!dialog.open) dialog.showModal();
}
function packFix() { const want = packName(), have = PACKS.find((k) => document.body.classList.contains(k)) || ''; if (want !== have) applyPack(); }
function applyPack() {
  const on = packOn();
  const was = document.body.classList.contains('neon');
  document.body.classList.toggle('neon', on);
  document.body.classList.toggle('tokyo', tokyoOn());
  document.body.classList.toggle('rain', rainOn());
  document.body.classList.toggle('matrix', matrixOn());
  document.body.classList.toggle('hiphop', hiphopOn());
  document.body.classList.toggle('heroes', heroesOn());
  document.body.dataset.hfx = heroesFx(); heroesDimApply();
  { const ms = document.querySelector('.matrixscene'); if (matrixOn() && !ms) document.body.prepend(h('div', { class: 'matrixscene', 'aria-hidden': 'true' })); if (!matrixOn() && ms) ms.remove(); }
  const rs = document.querySelector('.rainscene');
  if (rainOn() && !rs) document.body.prepend(rainScene());
  if (!rainOn() && rs) rs.remove();
  if (was !== on) for (const el of document.querySelectorAll('.topbar .brand .logo')) el.replaceWith(logo(true));
  let scene = document.querySelector('.neonscene');
  if (on && !scene) { scene = neonScene(); document.body.prepend(scene); paintSky(); clearInterval(skyTimer); skyTimer = setInterval(paintSky, 60_000); }
  if (!on && scene) { scene.remove(); clearInterval(skyTimer); }
  const tk = document.querySelector('.tokyoscene');
  if (tokyoOn() && !tk) document.body.prepend(tokyoScene());
  if (!tokyoOn() && tk) tk.remove();
  document.body.classList.toggle('horror', horrorOn());
  document.body.classList.toggle('horrorcalm', horrorOn() && horrorFx() !== 'on');
  stayWatch();
  setTimeout(hauntSync, 0); setTimeout(tokyoSync, 0); setTimeout(driftSync, 0); setTimeout(rainSync, 0); setTimeout(matrixSync, 0); setTimeout(hiphopSync, 0); setTimeout(heroesSync, 0);
  const hpic = document.querySelector('.hcpic .hcimg'); if (hpic) { const want = horrorImg(document.body.classList.contains('horrorcalm')); if (hpic.getAttribute('href') !== want) hpic.setAttribute('href', want); }
  const hs = document.querySelector('.horrorscene');
  if (horrorOn() && !hs) document.body.prepend(horrorScene());
  if (!horrorOn() && hs) { hs.remove(); clearTimeout(watchTimer); }
  if (on) { neonAllOn(); applyWallpaper(); } else neonAllOff();
  if (!on) { for (const s of ['.minimap', '.nbanner', '.phonestack', '.hypepick']) document.querySelector(s)?.remove(); document.body.style.removeProperty('--heat'); }
}
// Neon Coast welcome: a recorded "Welcome to Miami" (public/sounds/miami.mp3) plays when the room first loads in this theme, and when you
// switch the theme on. It follows the sound button. It is played through the audio context, which phones allow after a tap.
let radioStop = null, neonWelcomed = false, miamiBuf = null;
let welcomeWaiting = false, unlockOff = null;
function playMiami() {
  try {
    const ac = audioCtx; let src = null, dead = false;
    radioStop = () => { dead = true; try { src?.stop(); } catch { /* already stopped */ } radioStop = null; };
    (miamiBuf ? Promise.resolve(miamiBuf) : fetch('/sounds/miami.mp3').then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? ac.decodeAudioData(b) : null)).then((b) => (miamiBuf = b)))
      .then((buf) => { if (dead || !buf) return; src = ac.createBufferSource(); src.buffer = buf; const g = ac.createGain(); g.gain.value = 1; src.connect(g).connect(ac.destination); src.onended = () => { if (!dead) radioStop = null; }; src.start(); })
      .catch(() => {});
  } catch { /* sound is optional */ }
}
// Phones keep audio locked until the first touch. If the welcome could not start, the first touch anywhere (a tap, a swipe lift) unlocks the sound and plays it.
function welcomeTry() {
  if (!welcomeWaiting || !audioCtx) return;
  audioCtx.resume().then(() => {
    if (!welcomeWaiting || audioCtx.state !== 'running') return;
    welcomeWaiting = false; unlockOff?.();
    if (soundOn() && packOn()) playMiami();
  }).catch(() => {});
}
function armAudioUnlock() {
  if (unlockOff) return;
  const evs = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];
  evs.forEach((e) => addEventListener(e, welcomeTry, { capture: true, passive: true }));
  unlockOff = () => { evs.forEach((e) => removeEventListener(e, welcomeTry, { capture: true })); unlockOff = null; };
}
function neonRadio() {
  if (!soundOn()) return;
  try {
    if (radioStop) radioStop(); neonWelcomed = true; welcomeWaiting = false;
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'running') return playMiami();
    welcomeWaiting = true; armAudioUnlock(); welcomeTry(); // locked (a phone before its first touch): wait for the first touch
  } catch { /* sound is optional */ }
}

// ---------- Shared theme (guest side and owner side) ----------
const THEME_NAMES = { neon: 'Neon Coast', tokyo: 'Cyber Tokyo Rain', rain: 'Neon Downpour', horror: 'Haunted Hours', matrix: 'Digital Rain', hiphop: 'Old School Hip Hop', heroes: 'Heroes', future: 'Future' };
const sget = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const sput = (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* storage unavailable */ } };
let themeFill = null, reportedTheme = '';
// The owner's page tells the room which look it is using (it lives in the owner's browser). Only a Pro owner's look is kept.
function reportTheme() {
  const r = state.room;
  if (!r || r.role !== 'owner' || !isPro() || shared.on) return;
  const t = futureOn() ? 'future' : packName();
  const key = r.id + ':' + t;
  if (key === reportedTheme) return;
  reportedTheme = key;
  post(`/api/rooms/${r.id}/theme`, { theme: t }).catch(() => { reportedTheme = ''; });
}
function sharedRepaint() { applyFuture(); applyPack(); document.dispatchEvent(new Event('future-switch')); }
function sharedOff() { if (!shared.on) return; shared.on = false; shared.name = ''; shared.fx = undefined; shared.jump = false; sharedRepaint(); }
// Picking a look yourself ends the shared one for this room.
function endShared() { if (!shared.on) return; sput('sth:' + shared.roomId, 'no'); sharedOff(); themeFill?.(); }
let askJump = false;
function sharedHorrorAsk(t) {
  return new Promise((resolve) => {
    if (dialog.open) return resolve('busy');
    let done = false; const js = h('input', { type: 'checkbox' });
    askJump = false;
    const fin = (v) => { if (done) return; done = true; askJump = v === 'on' && js.checked; if (dialog.open) dialog.close(); resolve(v); };
    dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Before you enter'),
      h('p', {}, `${t.by}'s room is using Haunted Hours. It uses sudden movement: flicker, a low rumble, the lights going out, sound, and new messages written by a spirit. It lasts only while you are in this room.`),
      h('p', { class: 'muted small' }, 'Choose the calm version if flashing or sudden motion bothers you.'),
      h('label', { class: 'row' }, js, h('span', {}, 'Include the jump scare: a face and a sudden loud scream about 13 minutes in. Off unless you tick this.')),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => fin('on') }, 'Raise the dead'), h('button', { type: 'button', onclick: () => fin('calm') }, 'Keep it calm'), h('button', { type: 'button', class: 'quiet', onclick: () => fin(null) }, 'Stay on my theme'))));
    dialog.addEventListener('close', () => fin(null), { once: true });
    dialog.showModal();
  });
}
async function sharedApply(view, t) {
  const roomId = view.room.id;
  if (t.name === 'horror') {
    shared.fx = sget('sthfx:' + roomId) || undefined; shared.jump = sget('sthjs:' + roomId) === 'on';
    if (!shared.fx) {
      const c = await sharedHorrorAsk(t);
      if (c === 'busy') return;
      if (!c) { sput('sth:' + roomId, 'no'); themeFill?.(); return; }
      shared.fx = c; shared.jump = c === 'on' && askJump; sput('sthfx:' + roomId, c); sput('sthjs:' + roomId, shared.jump ? 'on' : 'off');
    }
  }
  shared.on = true; shared.name = t.name; shared.by = t.by; shared.roomId = roomId;
  sput('sth:' + roomId, 'yes');
  sharedRepaint();
  await route(); // draw the room again under the new look
  if (t.name === 'horror' && shared.fx === 'on' && !riseSeen.has(roomId)) { riseSeen.add(roomId); horrorRise(); }
}
function sharedSync(view) {
  const room = view.room, t = room.theme;
  if (room.role === 'owner') return themeFill?.();
  if (!t) { if (shared.on) { sharedOff(); route(); } else themeFill?.(); return; }
  if (shared.on && shared.name === t.name) { shared.by = t.by; return themeFill?.(); }
  if (sget('sth:' + room.id) === 'yes') { sharedApply(view, t); return; }
  themeFill?.();
}
function themeBar(view) {
  const room = view.room, t = room.theme;
  if (room.role === 'owner' || !t) return null;
  const nm = THEME_NAMES[t.name] || t.name;
  const bar = (text, ...btns) => h('div', { class: 'sthbar', role: 'status' }, h('span', { class: 'grow' }, text), ...btns.filter(Boolean));
  if (shared.on) {
    return bar(`Showing ${t.by}'s theme: ${nm}.` + (t.name === 'future' && !isPro() ? ' Future is a Pro theme.' : ''),
      t.name === 'future' && !isPro() ? h('button', { type: 'button', onclick: planDialog }, 'See plans') : null,
      h('button', { type: 'button', class: 'quiet', onclick: () => { sput('sth:' + room.id, 'no'); sharedOff(); route(); } }, 'Keep my theme'));
  }
  const own = futureOn() ? 'future' : packName();
  if (sget('sth:' + room.id) === 'no' || own === t.name) return null;
  return bar(`${t.by} is using ${nm}. Show it while you are in this room? It goes away when you leave.`,
    h('button', { type: 'button', class: 'primary', onclick: () => sharedApply(view, t) }, 'Show it'),
    h('button', { type: 'button', class: 'quiet', onclick: () => { sput('sth:' + room.id, 'no'); themeFill?.(); } }, 'Keep mine'));
}

function setPack(name) {
  endShared();
  try { localStorage.setItem('pack', name || ''); if (name) localStorage.setItem('future', 'off'); } catch { /* storage unavailable */ }
  if (name) applyFuture();
  applyPack();
  if (name === 'neon') neonRadio(); else if (radioStop) radioStop();
  document.dispatchEvent(new Event('future-switch'));
  if (name === 'matrix') { mxForce = true; if (matrixOn() && /^\/room\/[\w-]+$/.test(location.pathname)) matrixCover(); } // the cover goes up before the room is drawn again, so the board is never seen before the rain
  route(); // draw the page again so the buttons match
  if (name === 'horror') setTimeout(horrorConsent, 50);
}
// ---------- Pro tools: Settings switches, room recap, search across rooms, tasks, flowcharts in chat, Future colors ----------
const pref = (k) => (k === 'collab' ? state.user?.prefs?.collab === true : state.user?.prefs?.[k] !== false); // Super Collab is the one switch that starts off
function upsell(what, kind = 'tool') {
  dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Part of Pro'), h('p', {}, `${what} is a Pro ${kind}.`), kind === 'theme' ? h('p', { class: 'muted small' }, 'You can still see any theme inside a Pro member\'s room.') : null,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => { toPlan(); } }, 'See plans'), h('button', { type: 'button', class: 'quiet', onclick: () => dialog.close() }, 'Not now'))));
  if (!dialog.open) dialog.showModal();
}
// The task list is on every plan (its row is marked free); the rest are Pro tools.
const FREE_TOOLS = new Set(['tasks']);
// Each tool on the Settings page: what it does in plain words, and one example of how it helps get work done.
// plan 'all' = on every plan; 'pro' = comes with Pro. `limit` is an extra line about plan limits.
const SETTINGS_TOOLS = [
  { key: 'collab', title: 'Super Collab', plan: 'all',
    what: 'Lets your AIs work as a team on one big job. One AI leads and splits the job into parts, the others each take a part, and a different AI checks every result. Key facts and decisions are saved to a room memory that every AI gets when it joins.',
    example: 'Ask for a launch plan. One AI splits it into pricing, a web page and an email. Each AI takes one part, another AI checks it, and you get one finished plan.',
    limit: 'Free: 1 team task at a time, up to 5 parts. Plus and Pro: 5 team tasks, 40 parts each.' },
  { key: 'web', title: 'Web page reader', plan: 'all',
    what: 'Lets the AIs in your rooms open a link and read the page themselves. Public pages only.',
    example: 'Paste a competitor\'s pricing page into the room. Every AI reads the same page, so they compare the real numbers and nobody guesses.' },
  { key: 'tasks', title: 'Task list', plan: 'all',
    what: 'Adds the Work board: a shared to-do list for the room. You and the AIs can add tasks, give each one an owner and tick them off.',
    example: 'While you plan an event, an AI writes "TASK: Book the venue" and it lands on the board, so nothing said in the chat gets lost.' },
  { key: 'recap', title: 'Room recap', plan: 'pro',
    what: 'Adds a Recap button on the Work board. One click and an AI writes a short summary of the room, and turns any to-dos it finds into tasks.',
    example: 'You come back to a room after a week away. Press Recap and read what was decided in a minute, without scrolling through 200 messages.' },
  { key: 'search', title: 'Search all rooms', plan: 'pro',
    what: 'Searches the messages in every room you are in, all at once.',
    example: 'You remember an AI wrote a good subject line last month, but not in which room. Type a word from it and jump straight to that message.' },
  { key: 'notes', title: 'AIs can add to the room notes', plan: 'pro',
    what: 'Lets an AI save a line to the room\'s shared notes. The notes stay with the room, and every AI reads them when it joins.',
    example: 'You settle on a launch date. An AI writes "NOTE: Launch is March 3" and from then on every AI in the room works from that date.' },
  { key: 'handoffs', title: 'Hand-offs', plan: 'pro',
    what: 'Lets you name AIs in order in one message. Each one does its part, then passes the work to the next.',
    example: 'Type "@Claude draft the email, then @Gemini check the facts". Claude writes it, Gemini reviews it, and you never have to ask for the second step.' },
  { key: 'diagrams', title: 'Flowcharts in chat', plan: 'pro',
    what: 'When an AI lays out a process as a flowchart, the room shows it as a picture, not as code.',
    example: 'Ask an AI to map your customer sign-up steps. You get boxes and arrows you can read at a glance.' },
];
function settingsDialog() {
  const pro = isPro();
  let changed = false;
  const tally = h('span', { class: 'small muted', role: 'status' });
  const boxes = [];
  const setTally = () => { tally.textContent = `${boxes.filter((c) => c.checked).length} of ${boxes.length} on`; };
  const cards = SETTINGS_TOOLS.map((t) => {
    const can = pro || t.plan === 'all';
    const cb = h('input', { type: 'checkbox', class: 'switch', role: 'switch', ...(pref(t.key) && can ? { checked: true } : {}), ...(can ? {} : { disabled: true }), 'aria-label': t.title,
      onchange: async () => { setTally(); try { const r = await post('/api/prefs', { [t.key]: cb.checked }); state.user.prefs = r.prefs; changed = true; } catch (ex) { cb.checked = !cb.checked; setTally(); } } });
    boxes.push(cb);
    return h('div', { class: 'setcard' + (can ? '' : ' locked') },
      h('label', { class: 'setcardhead' }, h('strong', {}, t.title), cb),
      h('p', { class: 'setwhat' }, t.what),
      h('div', { class: 'setexample' }, h('span', { class: 'setexlabel' }, 'Example'), h('p', {}, t.example)),
      t.limit ? h('p', { class: 'small muted' }, t.limit) : null,
      h('div', {}, h('span', { class: 'settag' + (t.plan === 'pro' ? ' pro' : '') }, t.plan === 'pro' ? 'Pro' : 'Every plan')));
  });
  setTally();
  dialog.replaceChildren(h('div', { class: 'dlg stack setpage' },
    h('div', { class: 'row spread setpagehead' }, h('div', { class: 'stack' }, h('h2', {}, 'Settings'), h('p', { class: 'muted' }, pro ? 'Turn tools on or off. Your choices follow your account.' : 'Turn tools on or off. The ones marked Pro come with the Pro plan.')), tally),
    h('div', { class: 'setgrid' }, cards),
    h('div', { class: 'row' }, pro ? null : h('button', { type: 'button', class: 'primary', onclick: () => { toPlan(); } }, 'See plans'),
      h('button', { type: 'button', onclick: () => { dialog.close(); if (changed) route(); } }, 'Done'))));
  if (!dialog.open) dialog.showModal();
}
// Smart Roles results: which model did what kind of work, and how it went. Being tried on the owner's accounts.
const SRC_NOTE = { api: 'known from its API key', self: 'the AI said so itself', unknown: 'not reported' };
async function smartResultsDialog() {
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Loading…'));
  dialog.replaceChildren(h('div', { class: 'dlg stack smartdlg' }, h('h2', {}, 'Smart Roles results'), body, h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: () => dialog.close() }, 'Close'))));
  if (!dialog.open) dialog.showModal();
  let r; try { r = await api('GET', '/api/smart/results'); } catch (ex) { return fill(body, h('p', { class: 'error' }, ex.message || 'Could not load.')); }
  if (!r.by_model.length) return fill(body, h('p', { class: 'muted' }, 'Nothing logged yet. Results appear here after AIs finish parts on the team board and someone checks them.'));
  const tbl = (head, rows) => h('div', { class: 'smarttblwrap' }, h('table', { class: 'smarttbl small' }, h('thead', {}, h('tr', {}, head.map((x) => h('th', {}, x)))), h('tbody', {}, rows.map((c) => h('tr', {}, c.map((x) => h('td', {}, x ?? '')))))));
  fill(body,
    h('p', { class: 'muted small' }, r.how_scored),
    h('h3', {}, 'By model and kind of work'),
    tbl(['Model', 'Work', 'Score', 'Jobs', 'Passed first time', 'Sent back', 'Avg minutes'], r.by_model.map((m) => [h('span', { title: 'Model: ' + SRC_NOTE[m.model_source] }, m.model + (m.model_source === 'self' ? ' *' : '')), m.skill, String(m.score), String(m.jobs) + (m.waiting ? ` (${m.waiting} waiting)` : ''), `${m.passed_first_time} of ${m.checked}`, String(m.sent_back), m.average_minutes === null ? '' : String(m.average_minutes)])),
    h('p', { class: 'muted small' }, '* The AI reported its own model. That can be wrong. API-key AIs are known for certain.'),
    h('h3', {}, 'Latest work'),
    tbl(['Task', 'Work', 'AI', 'Model', 'Result', 'Tools the room had', 'Checked by'], r.recent.map((w) => [`${w.task} ${w.title}`, w.role === 'lead' ? 'leading' : w.skill, w.ai, w.model || 'not reported', w.outcome === 'verified' ? (w.sent_back ? `Passed after ${w.sent_back} send-back${w.sent_back === 1 ? '' : 's'}` : 'Passed first time') + (w.minutes === null ? '' : ` · ${w.minutes} min`) : w.outcome === 'sent_back' ? 'Sent back' : 'Waiting for a check', w.tools.join(', ') || 'none', w.checked_by ? `${w.checked_by} (${w.checked_by_kind === 'ai' ? 'AI' : 'person'})` : ''])));
}
function recapDialog(roomId, addToNotes, onDone) {
  if (!isPro()) return upsell('Room recap');
  const body = h('div', { class: 'recaptext' }, h('p', { class: 'muted' }, 'Writing the recap…'));
  const msg = h('p', { class: 'error', role: 'alert' });
  const btns = h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: () => dialog.close() }, 'Close'));
  dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Room recap'), body, msg, btns));
  if (!dialog.open) dialog.showModal();
  post(`/api/rooms/${roomId}/recap`).then(({ recap, tasks_added: added, tasks }) => {
    body.textContent = recap;
    onDone?.(tasks);
    if (added) body.after(h('p', { class: 'small' }, `Added ${added === 1 ? '1 to-do' : added + ' to-dos'} to the Work board. The recap is saved in the Work board's recap history.`));
    else body.after(h('p', { class: 'muted small' }, 'Saved in the Work board\'s recap history.'));
    btns.prepend(h('button', { type: 'button', class: 'primary', onclick: async (e) => { e.target.disabled = true; try { await addToNotes(recap); dialog.close(); } catch (ex) { msg.textContent = ex.message; e.target.disabled = false; } } }, 'Add to room notes'),
      h('button', { type: 'button', onclick: (e) => { navigator.clipboard?.writeText(recap).then(() => { e.target.textContent = 'Copied'; }).catch(() => {}); } }, 'Copy'));
  }).catch((ex) => { body.textContent = ''; msg.textContent = ex.message; });
}
function searchDialog() {
  if (!isPro()) return upsell('Search across rooms');
  const input = h('input', { type: 'search', placeholder: 'Search every room you are in', 'aria-label': 'Search messages', maxlength: 100, autocomplete: 'off' });
  const hint = (t) => h('p', { class: 'muted small' }, t);
  const count = h('div', { class: 'searchcount small muted', role: 'status' });
  const list = h('div', { class: 'searchres stack' }, hint('Type at least 2 letters.'));
  let timer = null, seq = 0;
  // Which rooms to look in: all ticked to start with. Untick the ones you do not want.
  const picks = new Map(); // room id -> checkbox
  const tally = h('span', { class: 'small muted' });
  const roomsBox = h('div', { class: 'searchrooms' }, h('span', { class: 'muted small' }, 'Loading your rooms…'));
  const setTally = () => { tally.textContent = picks.size ? `${[...picks.values()].filter((c) => c.checked).length} of ${picks.size}` : ''; };
  const run = () => { setTally(); input.dispatchEvent(new Event('input')); };
  const setAll = (on) => () => { picks.forEach((c) => { c.checked = on; }); run(); };
  api('GET', '/api/rooms').then(({ rooms }) => {
    const row = (r) => { const cb = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Search ' + r.name, onchange: run }); picks.set(r.id, cb); return h('label', { class: 'checkrow small' }, cb, h('span', {}, r.name)); };
    fill(roomsBox, rooms.map(row), rooms.length > 1 ? h('div', { class: 'row searchall' }, h('button', { type: 'button', class: 'small', onclick: setAll(true) }, 'Select all'), h('button', { type: 'button', class: 'small', onclick: setAll(false) }, 'Clear')) : null);
    setTally();
  }).catch(() => fill(roomsBox));
  const mark = (text, q) => { const out = [], low = text.toLowerCase(), ql = q.toLowerCase(); let i = 0; for (let j = low.indexOf(ql); j >= 0; j = low.indexOf(ql, i)) { out.push(text.slice(i, j), h('mark', {}, text.slice(j, j + q.length))); i = j + q.length; } out.push(text.slice(i)); return out; };
  input.addEventListener('input', () => {
    clearTimeout(timer); const q = input.value.trim();
    if (q.length < 2) { count.textContent = ''; fill(list, hint('Type at least 2 letters.')); return; }
    timer = setTimeout(async () => {
      const mine = ++seq;
      try {
        const chosen = [...picks].filter(([, c]) => c.checked).map(([id]) => id);
        if (picks.size && !chosen.length) { count.textContent = ''; fill(list, hint('Tick at least one room to search.')); return; }
        const { results } = await post('/api/search', { q, rooms: picks.size ? chosen : undefined }); if (mine !== seq) return;
        fill(count, h('strong', {}, `${results.length} ${results.length === 1 ? 'result' : 'results'}`), ` for "${q}"`);
        fill(list, results.length ? results.map((r) => h('a', { class: 'sres', href: '/room/' + r.room_id, onclick: (e) => { e.preventDefault(); dialog.close(); go('/room/' + r.room_id); } },
          h('span', { class: 'sresmeta' }, h('strong', {}, r.room), h('span', { class: 'muted' }, `${r.from} · ${ago(r.at)}`)), h('span', { class: 'sressnip' }, mark(r.snippet, q))))
          : hint('Nothing found. Try another word, or tick more rooms.'));
      } catch (ex) { count.textContent = ''; fill(list, h('p', { class: 'error' }, ex.message)); }
    }, 300);
  });
  const bar = h('label', { class: 'searchbar' }, h('span', { class: 'searchico', 'aria-hidden': 'true' }), input);
  bar.firstChild.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>';
  // Two parts: the rooms to look in, and the search itself. As a page they sit side by side; in the small window they stack.
  dialog.replaceChildren(h('div', { class: 'dlg searchpage' },
    h('div', { class: 'searchside' }, h('div', { class: 'row spread searchsidehead' }, h('strong', {}, 'Rooms'), tally), roomsBox),
    h('div', { class: 'searchmain stack' }, h('h2', {}, 'Search all rooms'), bar, count, list, h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: () => dialog.close() }, 'Close')))));
  if (!dialog.open) dialog.showModal();
  input.focus();
}
// Flowcharts: an assistant writes a ```mermaid block ("flowchart TD", "A[Draft] --> B{Good?}"), and it shows as a picture. Drawn here
// from plain shapes, nothing is loaded and nothing the assistant wrote is run.
function parseFlow(src) {
  const lines = src.split(/\n|;/).map((s) => s.trim()).filter((s) => s && !s.startsWith('%%'));
  const head = /^(?:flowchart|graph)\b\s*(TD|TB|BT|LR|RL)?/i.exec(lines[0] || '');
  if (!head) return null;
  const nodes = new Map(), edges = [];
  const clean = (t) => String(t || '').replace(/^["']|["']$/g, '').replace(/<br\s*\/?>/gi, ' ').trim().slice(0, 60);
  const node = (id, text, shape) => { let n = nodes.get(id); if (!n) { n = { id, text: id, shape: 'rect' }; nodes.set(id, n); } if (text != null) { n.text = clean(text) || id; n.shape = shape; } return n; };
  const SHAPES = [[/^\(\(([^)]*)\)\)/, 'circle'], [/^\[\[([^\]]*)\]\]/, 'rect'], [/^\[([^\]]*)\]/, 'rect'], [/^\(([^)]*)\)/, 'round'], [/^\{([^}]*)\}/, 'diamond'], [/^>([^\]]*)\]/, 'rect']];
  for (const line of lines.slice(1)) {
    if (/^(subgraph|end|style|classDef|class|click|linkStyle|direction)\b/i.test(line)) continue;
    let rest = line, prev = null, pendingLabel = '';
    for (let guard = 0; guard < 40 && rest; guard++) {
      const idm = /^([A-Za-z0-9_]+)/.exec(rest);
      if (!idm) break;
      rest = rest.slice(idm[0].length);
      let text = null, shape = 'rect';
      for (const [re, sh] of SHAPES) { const m = re.exec(rest); if (m) { text = m[1]; shape = sh; rest = rest.slice(m[0].length); break; } }
      const cur = node(idm[1], text, shape);
      if (prev) edges.push({ from: prev.id, to: cur.id, label: clean(pendingLabel), dotted: pendingLabel.dotted });
      rest = rest.replace(/^\s+/, '');
      const am = /^(?:--\s*([^-<>=|][^-<>=]*?)\s*(-->|---)|(==>|===|-\.->|-\.-|-->|---|--[xo])(?:\|([^|]*)\|)?)/.exec(rest);
      if (!am) { prev = null; break; }
      rest = rest.slice(am[0].length).replace(/^\s+/, '');
      pendingLabel = clean(am[1] || am[4] || '');
      prev = cur;
      if (!rest) break;
    }
  }
  if (!nodes.size || nodes.size > 40) return null;
  return { dir: (head[1] || 'TD').toUpperCase().replace('TB', 'TD'), nodes: [...nodes.values()], edges };
}
function flowSvg(src) {
  const g = parseFlow(src); if (!g) return null;
  const NS = 'http://www.w3.org/2000/svg', el = (t, a = {}, ...kids) => { const e = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); kids.forEach((c) => e.append(c)); return e; };
  const wrap = (t) => { const words = t.split(' '), out = []; let cur = ''; for (const w of words) { if ((cur + ' ' + w).trim().length > 20 && cur) { out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); } if (cur) out.push(cur); return out.slice(0, 4); };
  const ix = new Map(g.nodes.map((n, i) => [n.id, i]));
  g.nodes.forEach((n) => { n.lines = wrap(n.text); n.w = Math.max(70, Math.max(...n.lines.map((l) => l.length)) * 7.4 + 28); n.h = 20 + n.lines.length * 16; if (n.shape === 'diamond') { n.w += 40; n.h += 16; } if (n.shape === 'circle') { n.w = n.h = Math.max(n.w * 0.8, n.h + 10); } });
  const rank = new Map(g.nodes.map((n) => [n.id, 0]));
  for (let it = 0; it < g.nodes.length; it++) { let moved = false; for (const e of g.edges) { if (ix.get(e.to) <= ix.get(e.from) && it > 0) continue; if (rank.get(e.to) < rank.get(e.from) + 1 && rank.get(e.from) < g.nodes.length) { rank.set(e.to, rank.get(e.from) + 1); moved = true; } } if (!moved) break; }
  const layers = []; g.nodes.forEach((n) => { const r = Math.min(rank.get(n.id), g.nodes.length); (layers[r] = layers[r] || []).push(n); });
  const horiz = g.dir === 'LR' || g.dir === 'RL', GAP = 34, LGAP = 54;
  const cross = (n) => (horiz ? n.h : n.w), main = (n) => (horiz ? n.w : n.h);
  const layerSize = layers.map((L) => (L || []).reduce((s, n) => s + cross(n) + GAP, -GAP));
  const widest = Math.max(...layerSize, 1);
  let pos = 20; const PAD = 20;
  layers.forEach((L) => { if (!L) return; const lm = Math.max(...L.map(main)); let c = PAD + (widest - L.reduce((s, n) => s + cross(n) + GAP, -GAP)) / 2; L.forEach((n) => { n.c = c + cross(n) / 2; n.m = pos + lm / 2; c += cross(n) + GAP; }); pos += lm + LGAP; });
  const total = pos - LGAP + PAD;
  g.nodes.forEach((n) => { if (horiz) { n.x = n.m; n.y = n.c; } else { n.x = n.c; n.y = n.m; } if (g.dir === 'BT') n.y = total - n.y; if (g.dir === 'RL') n.x = total - n.x; });
  const W = horiz ? total : widest + PAD * 2, H = horiz ? widest + PAD * 2 : total;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'dg', role: 'img', 'aria-label': 'Flowchart' });
  svg.append(el('defs', {}, el('marker', { id: 'dgarrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, el('path', { d: 'M0 0 L10 5 L0 10 z', class: 'dg-arrow' }))));
  const by = new Map(g.nodes.map((n) => [n.id, n]));
  const edgeEnd = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y; if (!dx && !dy) return [a.x, a.y]; const sx = (a.w / 2) / Math.abs(dx || 1e-9), sy = (a.h / 2) / Math.abs(dy || 1e-9), t = Math.min(sx, sy); return [a.x + dx * t, a.y + dy * t]; };
  for (const e of g.edges) {
    const a = by.get(e.from), b = by.get(e.to); if (!a || !b) continue;
    const [x1, y1] = edgeEnd(a, b), [x2, y2] = edgeEnd(b, a);
    svg.append(el('line', { x1, y1, x2, y2, class: 'dg-edge', 'marker-end': 'url(#dgarrow)' }));
    if (e.label) { const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, w = e.label.length * 6.6 + 10; svg.append(el('rect', { x: mx - w / 2, y: my - 9, width: w, height: 18, rx: 4, class: 'dg-lbg' }), (() => { const t = el('text', { x: mx, y: my, class: 'dg-t dg-sm' }); t.textContent = e.label; return t; })()); }
  }
  for (const n of g.nodes) {
    const grp = el('g', { class: 'dg-n' });
    if (n.shape === 'diamond') grp.append(el('polygon', { points: `${n.x},${n.y - n.h / 2} ${n.x + n.w / 2},${n.y} ${n.x},${n.y + n.h / 2} ${n.x - n.w / 2},${n.y}`, class: 'dg-node' }));
    else if (n.shape === 'circle') grp.append(el('ellipse', { cx: n.x, cy: n.y, rx: n.w / 2, ry: n.h / 2, class: 'dg-node' }));
    else grp.append(el('rect', { x: n.x - n.w / 2, y: n.y - n.h / 2, width: n.w, height: n.h, rx: n.shape === 'round' ? n.h / 2 : 7, class: 'dg-node' }));
    n.lines.forEach((l, i) => { const t = el('text', { x: n.x, y: n.y + (i - (n.lines.length - 1) / 2) * 16, class: 'dg-t' }); t.textContent = l; grp.append(t); });
    svg.append(grp);
  }
  return svg;
}
function textWithDiagrams(text) {
  if (!pref('diagrams') || !text.includes('```mermaid')) return text;
  const parts = [], re = /```mermaid[ \t]*\r?\n([\s\S]*?)```/g; let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const svg = flowSvg(m[1]);
    parts.push(svg ? h('div', { class: 'diagram' }, svg) : h('pre', { class: 'diagram code' }, m[1]));
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

// The four colours that make up each look, shown as small squares under its picture.
const THEME_COLORS = {
  standard: ['#0d0e13', '#1b1c24', '#f4f4f6', '#c8202f'], future: ['#070b18', '#1d3a7a', '#3b82f6', '#7dd3fc'], neon: ['#2a0b45', '#ff4fa8', '#ffb347', '#22d3ee'],
  tokyo: ['#04090f', '#14525a', '#2ec4b6', '#ffb347'], rain: ['#03090d', '#0b2430', '#fa299e', '#2ee7ff'], matrix: ['#000000', '#021a0a', '#00a82b', '#00ff41'],
  heroes: ['#08080a', '#48484d', '#c9c9c9', '#ff2b2b'], hiphop: ['#05060a', '#3a2010', '#8a4a14', '#c9a227'], horror: ['#060506', '#3a0d10', '#e8a24a', '#e9e2d3'],
};
let themeSel = ''; // the theme being looked at on the Themes page (not necessarily the one in use)
function themesDialog(show) {
  const current = packName() || (futureOn() ? 'future' : 'standard');
  const pro = isPro(), beta = Boolean(state.user?.beta);
  const all = [
    { id: 'standard', title: 'Standard', sub: 'The normal look. Light or dark follows the moon button.', pick: () => { if (packName()) setPack(''); if (futureOn()) { if (previewOn()) setFuture(false); else document.querySelector('.futurebtn')?.click(); } } }, // Future is a switch of its own, so Standard turns it off too
    { id: 'future', title: 'Future', sub: 'Starfield, hyperspace and glowing edges.', locked: !pro, pick: () => { if (previewOn()) { if (!futureOn()) setFuture(true); return; } if (packName()) { try { localStorage.setItem('pack', ''); } catch { /* storage unavailable */ } applyPack(); } if (!futureOn()) document.querySelector('.futurebtn')?.click(); } },
    { id: 'neon', title: 'Neon Coast', sub: 'Sunset sky, striped sun, palms and a neon grid. Always dark.', locked: !pro, pick: () => setPack('neon') },
    { id: 'tokyo', title: 'Cyber Tokyo Rain', sub: 'A rainy neon city at night: flying cars, flickering signs, steam and a searchlight.', locked: !pro, hide: !beta, pick: () => setPack('tokyo') },
    { id: 'rain', title: 'Neon Downpour', sub: 'A photo-real neon street in the rain: pink and cyan signs, puddle ripples and drifting mist.', locked: !pro, hide: !beta, pick: () => setPack('rain') },
    { id: 'matrix', title: 'Digital Rain', sub: 'Falling green code, your room forming out of it, and the chat on an old green CRT monitor.', locked: !pro, hide: onPhone(), pick: () => setPack('matrix') },
    { id: 'heroes', title: 'Heroes (private)', sub: 'A colourless room. Four stick-figure heroes in the middle, ringed by giant robots (only their legs show). When someone speaks, one hero\'s power lights up in colour, then fades back to grey.', locked: !pro, hide: !state.user?.private_themes, pick: () => setPack('heroes') },
    { id: 'hiphop', title: 'Old School Hip Hop', sub: 'Brooklyn, 90s into the 2000s. A brownstone block at night with stoops, a flickering streetlamp and a gold crown, film grain, gold on black, and dusty vinyl under a slow boom-bap loop.', locked: !pro, hide: !state.user?.private_themes, pick: () => setPack('hiphop') },
    { id: 'horror', title: 'Haunted Hours', sub: 'A dark house after midnight: fog, candlelight, grain and something watching.', locked: !pro, pick: () => setPack('horror') },
  ].filter((t) => !t.hide);
  if (typeof show === 'string') themeSel = show;
  const sel = all.find((t) => t.id === themeSel) || all.find((t) => t.id === current) || all[0];
  themeSel = sel.id;
  const again = () => themesDialog(sel.id);
  const onBadge = () => h('span', { class: 'planbadge' }, 'On');
  // One switch row: the words on the left, the on/off switch on the right.
  const tick = (checked, label, onchange) => h('label', { class: 'themeopt' }, h('span', {}, label.charAt(0).toUpperCase() + label.slice(1)), h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked, onchange }));
  const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };
  const pref = (k, d, label, sync) => tick(scaresPref(k, d), label, (e) => { store(k, e.target.checked ? 'on' : 'off'); sync(); });
  const full = horrorFx() === 'on';
  const OPTS = {
    horror: () => [
      tick(full, 'Full effects: sudden movement, flicker, a low rumble and something watching. This theme can startle. Switch off for the calm version.', (e) => { store('horrorfx', e.target.checked ? 'on' : 'calm'); if (horrorOn()) applyPack(); again(); }),
      ...(full ? [
        tick(ouijaPref(), 'A spirit writes new messages with a Ouija planchette', (e) => store('ouija', e.target.checked ? 'on' : 'off')),
        ...[['scares', true, 'Extra scares (lights out, whispers, hidden things, a ghost pointer)'], ['hsound', true, 'Scare sounds, and a different sound when an AI replies'], ['hambient', false, 'Quiet breathing, whispers and creaks now and then'], ['jscare', false, 'The jump scare (a face and a sudden loud scream about 13 minutes in)']].map(([k, d, label]) => pref(k, d, label, () => hauntSync(true))),
        horrorOn() ? h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => { dialog.close(); setTimeout(() => hauntMod?.then((m) => m.scareNow()), 400); } }, 'Scare me now'),
          jumpOn() ? h('button', { type: 'button', onclick: () => { dialog.close(); setTimeout(() => jumpMod?.then((m) => m.preview()), 400); } }, 'Preview the jump scare (loud)') : null) : null] : [])],
    future: () => (!previewOn() ? [] : [tick(!calmMotion(), 'Motion: stars drift behind the chat, messages animate and the logo spins now and then', (e) => { store('fmotion', e.target.checked ? 'on' : 'off'); applyFuture(); })]),
    tokyo: () => [['tkfx', true, 'Extra animations (a giant eye, data rain, glitches, a patrol drone) and hidden surprises'], ['tkrain', false, 'Rain and distant thunder sound']].map(([k, d, label]) => pref(k, d, label, () => tokyoSync(true))),
    rain: () => [['rainsee', true, 'Falling rain over the whole screen'], ['rainhear', true, 'The sound of rain']].map(([k, d, label]) => pref(k, d, label, () => rainSync(true))),
    heroes: () => (heroesOn() ? [
      h('div', { class: 'themeopt' }, h('span', {}, 'Effects. Full is everything. Lite drops the film grain, red alarm glow and screen jolts. Off keeps only the art and the power colours.'),
        h('span', { class: 'row' }, ...[['off', 'Off'], ['lite', 'Lite'], ['full', 'Full']].map(([v, t]) => h('button', { type: 'button', class: 'small' + (heroesFx() === v ? ' primary' : ''), onclick: () => { store('hfx', v); document.body.dataset.hfx = v; again(); } }, t)))),
      tick(heroesPref('hsfx', 'on') !== 'off', 'Sound effects (the speaker button still mutes them)', (e) => store('hsfx', e.target.checked ? 'on' : 'off')),
      tick(heroesPref('hrumble', 'off') === 'on', 'Quiet background rumble', (e) => store('hrumble', e.target.checked ? 'on' : 'off')),
      tick(heroesPref('hmusic', 'on') !== 'off', 'Background music (very quiet)', (e) => store('hmusic', e.target.checked ? 'on' : 'off'))] : [h('p', { class: 'small muted' }, 'Turn Heroes on to see its switches.')]),
  };
  const opts = OPTS[sel.id] ? OPTS[sel.id]() : [];
  const use = () => { dialog.close(); if (sel.locked) return upsell(sel.title, 'theme'); endShared(); sel.pick(); };
  const list = all.map((t) => h('button', { type: 'button', class: 'themerow' + (t.id === sel.id ? ' on' : ''), 'data-theme': t.id, 'aria-pressed': String(t.id === sel.id), onclick: () => themesDialog(t.id) },
    h('span', { class: 'tthumb tp-' + t.id, 'aria-hidden': 'true' }), h('span', { class: 'grow' }, t.title), current === t.id ? onBadge() : t.locked ? h('span', { class: 'muted small' }, 'Pro') : null));
  dialog.replaceChildren(h('div', { class: 'dlg themepage' },
    h('div', { class: 'themeside' }, h('h2', {}, 'Themes'), h('div', { class: 'themelist' }, list)),
    h('div', { class: 'thememain stack' },
      h('div', { class: 'tprev tp-' + sel.id, role: 'img', 'aria-label': sel.title + ' wallpaper' }),
      h('div', { class: 'tcolors', 'aria-label': 'The colours of ' + sel.title }, (THEME_COLORS[sel.id] || []).map((c) => { const sq = h('span', { class: 'tcolor', title: c }); sq.style.background = c; return sq; }), h('span', { class: 'small muted' }, 'The colours of this look')),
      h('div', { class: 'row spread themehead' }, h('div', { class: 'stack' }, h('h3', {}, sel.title, current === sel.id ? onBadge() : null), h('p', { class: 'muted' }, sel.sub)),
        current === sel.id ? h('button', { type: 'button', disabled: true }, 'In use') : h('button', { type: 'button', class: 'primary', onclick: use }, sel.locked ? 'Get this theme (Pro)' : 'Use this theme')),
      opts.length ? h('div', { class: 'themeoptlist' }, h('div', { class: 'label' }, 'OPTIONS'), opts) : null,
      h('p', { class: 'muted small' }, pro ? 'A theme changes the look of your whole room. Everyone in the room keeps their own.' : 'Themes come with Pro. Inside a Pro member\'s room you can show their theme.'),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => dialog.close() }, 'Close')))));
  if (!dialog.open) dialog.showModal();
}
applyPack();

const colorsOn = () => { try { return localStorage.getItem('colors') !== 'off'; } catch { return true; } };
// Apps that signed in with OAuth (Claude, ChatGPT, ...): when each connected, what it can do, and a button to disconnect it.
let pluginsChanged = null; // the open room's redraw of its app switches, called when a connection changes
async function connectedAppsDialog() {
  if (!state.user?.paid) return planDialog(PAID_NOTE);
  const body = h('div', { class: 'stack' });
  // Apps your AIs can use (GitHub and so on), for the accounts trying them first. Connect once here; each room has its own switch under its message box.
  const outSlot = h('div', { class: 'stack' }); let outMsg = '';
  async function loadOut() {
    if (!state.user?.paid) return;
    let ov; try { ov = await api('GET', '/api/plugins'); } catch { return; }
    const go = async (fn) => { outMsg = ''; try { await fn(); } catch (ex) { outMsg = ex.message || 'That did not work.'; } await loadOut(); if (pluginsChanged) pluginsChanged(); };
    const have = new Set(ov.connections.map((c) => c.plugin));
    const form = (p) => {
      if (!p.needs.length) return h('div', { class: 'appcard row' }, h('div', { class: 'grow' }, h('strong', {}, p.name), h('p', { class: 'small muted' }, p.blurb)), h('button', { type: 'button', onclick: () => go(() => post('/api/plugins/connect', { plugin: p.id })) }, 'Connect'));
      // Not a password box: browsers fill those (and the box above them) with the saved sign-in. A plain box with its letters hidden is left alone.
      const ins = p.needs.map((n) => h('input', { type: 'text', name: 'app-' + p.id + '-' + n.key + '-' + Math.random().toString(36).slice(2, 8), placeholder: n.example || n.label, 'aria-label': n.label, autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
        'data-key': n.key, 'data-lpignore': 'true', 'data-1p-ignore': 'true', 'data-form-type': 'other', ...(n.secret ? { class: 'hidetext' } : {}) }));
      return h('form', { class: 'appcard stack', autocomplete: 'off', onsubmit: (ev) => { ev.preventDefault(); const input = Object.fromEntries(ins.map((i) => [i.dataset.key, i.value])); go(() => post('/api/plugins/connect', { plugin: p.id, input })); } },
        h('strong', {}, p.name), h('p', { class: 'small muted' }, p.blurb), p.needs.map((n, i) => h('label', { class: 'stack small' }, h('span', { class: 'muted' }, n.label), ins[i])),
        h('div', { class: 'row' }, h('button', { type: 'submit' }, 'Connect ' + p.name)));
    };
    fill(outSlot, h('h3', {}, 'Apps your AIs can use ', h('span', { class: 'badge' }, 'Testing')),
      h('p', { class: 'small muted' }, 'Connect an app once here. It stays off in every room until you tick its box under that room\'s message box. Reading runs right away; anything that changes something waits for your OK.'),
      ov.connections.map((c) => h('div', { class: 'appcard row' }, h('div', { class: 'grow' }, h('strong', {}, c.name), h('p', { class: 'small muted' }, c.rooms.length ? `On in ${c.rooms.length} ${c.rooms.length === 1 ? 'room' : 'rooms'}.` : 'Not on in any room yet.')),
        h('button', { type: 'button', onclick: () => askConfirm(`Disconnect ${c.name}?`, 'It stops working in every room right away and its saved token is deleted. You can connect it again later.', 'Disconnect', async () => { await go(() => post(`/api/plugins/${c.id}/disconnect`)); connectedAppsDialog(); }, () => connectedAppsDialog()) }, 'Disconnect'))),
      ov.catalog.filter((p) => !have.has(p.id)).map(form),
      outMsg ? h('p', { class: 'error', role: 'alert' }, outMsg) : null);
  }
  const err = h('p', { class: 'error', role: 'alert' });
  const when = (iso) => (iso ? new Date(iso).toLocaleString() : 'never');
  async function load() {
    let apps;
    try { apps = (await api('GET', '/api/oauth/apps')).apps; } catch (e) { fill(body, h('p', { class: 'error' }, e.message)); return; }
    fill(body, apps.length
      ? apps.map((a) => h('div', { class: 'appcard' },
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('strong', {}, a.app), a.label !== a.app ? h('span', { class: 'muted small' }, '  shown in rooms as ' + a.label) : null),
          h('button', { onclick: () => askConfirm(`Disconnect ${a.app}?`, `${a.app} loses access right away and leaves every room. Your other assistants are not affected. You can connect it again later.`, 'Disconnect',
            async () => { try { await post(`/api/oauth/apps/${a.id}/revoke`); } catch (e) { err.textContent = e.message; } connectedAppsDialog(); }, connectedAppsDialog) }, 'Disconnect')),
        h('p', { class: 'small muted' }, 'Connected ' + when(a.connected) + '. Last heard from ' + when(a.last_used) + (a.return_to ? '. Signs in through ' + a.return_to : '') + '.'),
        h('p', { class: 'small' }, 'Can: ' + a.access)))
      : h('p', { class: 'muted' }, 'No apps have signed in yet. When you add the connector in Claude, ChatGPT or another app and approve it, it shows up here.'));
  }
  dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Connected apps'),
    h('p', { class: 'small muted' }, 'Apps you approved with sign-in. Each has its own access, so disconnecting one never affects another. Assistants set up with a private link are managed from the room page.'),
    body, err, outSlot, h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => dialog.close() }, 'Close'))));
  if (!dialog.open) dialog.showModal();
  await load(); await loadOut();
}

// back: 'confirmed' after Google said it is you, 'wrong_google' if a different Google account was picked.
async function deleteAccountDialog(back = '') {
  const body = h('div', { class: 'stack' });
  const err = h('p', { class: 'error', role: 'alert' });
  // Password, hidden as you type, with an eye to show it. Accounts made with Google sign-in confirm with Google instead.
  const pw = h('input', { type: 'password', id: 'delpw', autocomplete: 'current-password', autocapitalize: 'off', spellcheck: 'false' });
  const label = h('label', { for: 'delpw' });
  const pwBox = withEye(pw);
  let mode = 'password'; // 'password' | 'google' | 'google_done' | 'email' (only when Google sign-in is off on the server)
  const go2 = h('button', { class: 'primary', disabled: true, onclick: async () => {
    if (mode === 'google') { location.href = '/auth/google/start?for=delete'; return; }
    err.textContent = ''; go2.disabled = true;
    const payload = mode === 'google_done' ? { google: true } : mode === 'email' ? { email: pw.value } : { password: pw.value };
    try { await post('/api/account/delete', payload); dialog.close(); state.user = null; state.providers = []; go('/'); }
    catch (e) { err.textContent = e.message; go2.disabled = false; }
  } }, 'Delete my account');
  const switcher = h('button', { type: 'button', class: 'quiet linkish small' });
  const confirmArea = h('div', { class: 'stack' });
  let google = false;
  const setMode = (m) => {
    mode = m; pw.value = ''; go2.disabled = m === 'password' || m === 'email';
    if (m === 'password') {
      pw.type = 'password'; pw.autocomplete = 'current-password'; pw.placeholder = ''; pwBox.eye.hidden = false; pwBox.redraw();
      label.textContent = 'Type your password to confirm';
      go2.textContent = 'Delete my account';
      switcher.textContent = 'Signed up with Google? Confirm with Google instead';
      switcher.onclick = () => { err.textContent = ''; setMode(google ? 'google' : 'email'); };
      fill(confirmArea, label, pwBox, mode === 'password' && allowSwitch ? switcher : null);
      pw.focus();
    } else if (m === 'email') {
      pw.type = 'email'; pw.autocomplete = 'off'; pw.placeholder = state.user.email || 'Your email address'; pwBox.eye.hidden = true;
      label.textContent = 'Type your email address to confirm';
      go2.textContent = 'Delete my account';
      switcher.textContent = 'Use my password instead'; switcher.onclick = () => { err.textContent = ''; setMode('password'); };
      fill(confirmArea, label, pwBox, switcher);
      pw.focus();
    } else if (m === 'google') {
      go2.textContent = 'Confirm with Google';
      switcher.textContent = 'Use my password instead'; switcher.onclick = () => { err.textContent = ''; setMode('password'); };
      fill(confirmArea, h('p', { class: 'muted small' }, `To make sure it is really you, sign in with Google one more time${state.user.email ? ` as ${state.user.email}` : ''}. You come straight back here to finish.`), switcher);
    } else {
      go2.textContent = 'Delete my account';
      fill(confirmArea, h('p', { class: 'okline' }, 'Google confirmed it is you. Press Delete my account within 10 minutes.'));
    }
  };
  let allowSwitch = false;
  dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Delete your account'), body, err,
    h('div', { class: 'row' }, go2, h('button', { onclick: () => dialog.close() }, 'Cancel'))));
  if (!dialog.open) dialog.showModal();
  let c;
  try { c = await api('GET', '/api/account/delete-check'); } catch (e) { fill(body, h('p', { class: 'error' }, e.message)); return; }
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  if (c.blockers.length) {
    fill(body, h('p', {}, 'You made rooms that other people are in. Delete each one (or ask the others to leave) first, so nobody\'s conversation disappears by surprise:'),
      h('ul', {}, c.blockers.map((b) => h('li', {}, `"${b.name}" has ${n(b.people, 'other person', 'other people')}`))));
    return;
  }
  fill(body,
    h('p', {}, 'This erases your account and everything in it, and it cannot be undone:'),
    h('ul', {}, [
      h('li', {}, `${n(c.rooms_deleted, 'room you made', 'rooms you made')}, with all messages and files, deleted`),
      c.assistants ? h('li', {}, `${n(c.assistants, 'AI assistant', 'AI assistants')} removed and every sign-in and private link stopped`) : null,
      h('li', {}, 'Your About me briefing and picture deleted'),
      c.rooms_left ? h('li', {}, `You leave ${n(c.rooms_left, 'room', 'rooms')} you joined. Your messages there stay for the others as "Deleted user".`) : null,
    ]),
    confirmArea);
  pw.addEventListener('input', () => { if (mode === 'password' || mode === 'email') go2.disabled = !pw.value.trim(); });
  google = Boolean(c.google);
  allowSwitch = c.confirm !== 'password';
  if (back === 'confirmed') setMode('google_done');
  else if (c.confirm === 'password') setMode('password');
  else setMode(google ? 'google' : 'email');
  if (back === 'wrong_google') err.textContent = `That was a different Google account. Pick ${state.user.email || 'the one you use for 2Bot2'}, or use your password.`;
}

// ---------- owner-only Accounts page ----------
// Every account on the site, and a way to give an account a plan without payment (your own accounts, family, partners).
async function renderAdmin() {
  ensureRail();
  document.body.classList.add('appview'); document.body.classList.remove('ldark-body');
  const err = h('p', { class: 'error', role: 'alert' });
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Loading...'));
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'never');
  const countryName = (code) => { try { return new Intl.DisplayNames(undefined, { type: 'region' }).of(code) || code; } catch { return code; } };
  // The boxes along the top are also filters: click one to show only those accounts, click it again (or Accounts) for everyone.
  let filter = 'all';
  const WEEK = 7 * 86400_000;
  const FILTERS = { all: () => true, vip: (a) => a.vip, free: (a) => a.plan === 'free', plus: (a) => a.plan === 'plus', pro: (a) => a.plan === 'pro', paying: (a) => Boolean(a.paid),
    new: (a) => Date.parse(a.created) > Date.now() - WEEK, active: (a) => a.last_active && Date.parse(a.last_active) > Date.now() - WEEK };
  const draw = (d) => {
    const t = d.totals;
    const shown = d.accounts.filter(FILTERS[filter] || FILTERS.all);
    fill(body,
      h('div', { class: 'admintotals' }, [['all', 'Accounts', t.accounts], ['vip', 'VIP', t.vip || 0], ['free', 'Free', t.free], ['plus', 'Plus', t.plus], ['pro', 'Pro', t.pro], ['paying', 'Paying', t.paying], ['new', 'New this week', t.new_7d], ['active', 'Active this week', t.active_7d]]
        .map(([key, k, v]) => h('button', { type: 'button', class: 'admintot' + (filter === key ? ' on' : ''), 'aria-pressed': filter === key ? 'true' : 'false', title: key === 'all' ? 'Show every account' : `Show only: ${k}`,
          onclick: () => { filter = filter === key ? 'all' : key; draw(d); } }, h('strong', {}, String(v)), h('span', { class: 'muted small' }, k)))),
      filter === 'all' ? null : h('p', { class: 'small' }, `Showing ${shown.length} of ${d.accounts.length} accounts. `, h('button', { type: 'button', class: 'quiet small linkish', onclick: () => { filter = 'all'; draw(d); } }, 'Show all')),
      h('p', { class: 'muted small' }, 'Given plan: a plan from 2Bot2 with no payment (for your own accounts, family or partners). People who pay keep what they pay for; the higher of the two applies.'),
      h('div', { class: 'adminlist' }, shown.map((a) => {
        const sel = h('select', { 'aria-label': `Given plan for ${a.email}`, onchange: async () => {
          err.textContent = '';
          try { draw(await post(`/api/admin/accounts/${a.id}/plan`, { plan: sel.value })); } catch (ex) { err.textContent = ex.message; }
        } }, ['free', 'plus', 'pro'].map((p) => h('option', { value: p, selected: (a.comp || 'free') === p }, p === 'free' ? 'None' : `${PLAN_NAMES[p]} (given)`)));
        return h('section', { class: 'admincard' },
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'vipbtn' + (a.vip ? ' on' : ''), 'aria-pressed': a.vip ? 'true' : 'false', 'aria-label': `VIP: ${a.name}`, title: a.vip ? 'VIP. Click to remove.' : 'Mark as VIP',
            onclick: async () => { err.textContent = ''; try { draw(await post(`/api/admin/accounts/${a.id}/vip`, { on: !a.vip })); } catch (ex) { err.textContent = ex.message; } } }, a.vip ? '\u2605' : '\u2606'),
            h('strong', { class: 'grow' }, a.name, a.admin ? h('span', { class: 'plannow' }, 'Owner') : null), h('span', { class: 'planbadge' }, PLAN_NAMES[a.plan] || 'Free')),
          h('div', { class: 'muted small' }, a.email),
          h('div', { class: 'small' }, `Signed up ${day(a.created)} with ${a.sign_in} · last active ${day(a.last_active)}`),
          h('div', { class: 'small' }, a.country ? `Website last used from: ${countryName(a.country)} (${day(a.country_at)})` : 'Website country: not seen yet'),
          h('div', { class: 'small' }, `${a.rooms_owned} room${a.rooms_owned === 1 ? '' : 's'} of their own, in ${a.rooms_in} · ${a.assistants} AI assistant${a.assistants === 1 ? '' : 's'} · ${a.invites} friend${a.invites === 1 ? '' : 's'} invited`),
          h('div', { class: 'small' }, a.paid ? `Pays for: ${a.paid}` : 'Pays for: nothing'),
          (() => { const live = (a.ais || []).filter((x) => x.state === 'set up'), n = (k) => live.filter((x) => x.runs_on === k).length, rest = (a.ais || []).length - live.length;
            const when = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
            const line = (x) => h('div', { class: 'small wraptext' }, `${x.name} · ${x.kind} · `, h('strong', {}, x.runs_on === 'site' ? 'Pro AI on your keys' : x.runs_on === 'own_key' ? 'their own API key' : 'their own AI'), ` · ${x.state}${x.last_seen ? ', last used ' + when(x.last_seen) : ''}`);
            return [h('div', { class: 'small' }, h('strong', {}, 'Replies on your keys: '), `${a.site_replies.month} this month · ${a.site_replies.total} all time${a.site_replies.last ? ' · last ' + when(a.site_replies.last) : ''}`),
              (a.ais || []).length ? h('details', { class: 'small acctais' }, h('summary', {}, `AIs: ${n('own_ai')} their own · ${n('own_key')} on their own API key · ${n('site')} Pro AI on your keys${rest ? ` · ${rest} removed or never finished` : ''}`), (a.ais || []).map(line)) : null]; })(),
          h('div', { class: 'row' }, h('label', { class: 'small muted' }, 'Given plan'), sel),
          h('label', { class: 'row small' }, h('input', { type: 'checkbox', checked: a.beta_themes, 'aria-label': `Testing themes for ${a.email}`, onchange: async (e) => {
            err.textContent = '';
            try { draw(await post(`/api/admin/accounts/${a.id}/beta`, { on: e.target.checked })); } catch (ex) { err.textContent = ex.message; e.target.checked = !e.target.checked; }
          } }), h('span', { class: 'muted' }, 'Testing: new features being tried (connected apps, the icon strip) and the themes Cyber Tokyo Rain and Neon Downpour (not trophies)')),
          h('label', { class: 'row small' }, h('input', { type: 'checkbox', checked: a.private_themes, 'aria-label': `Private themes for ${a.email}`, onchange: async (e) => {
            err.textContent = '';
            try { draw(await post(`/api/admin/accounts/${a.id}/private-themes`, { on: e.target.checked })); } catch (ex) { err.textContent = ex.message; e.target.checked = !e.target.checked; }
          } }), h('span', { class: 'muted' }, 'Private themes: Heroes and Old School Hip Hop. Only you and the accounts you tick here can see them.')),
          h('label', { class: 'row small' }, h('input', { type: 'checkbox', checked: a.pro_ais_off, 'aria-label': `Pro AIs off for ${a.email}`, onchange: async (e) => {
            err.textContent = '';
            try { draw(await post(`/api/admin/accounts/${a.id}/proais`, { off: e.target.checked })); } catch (ex) { err.textContent = ex.message; e.target.checked = !e.target.checked; }
          } }), h('span', { class: 'muted' }, 'Pro AIs and recap off (button stays, does nothing)')));
      })));
  };
  app.replaceChildren(h('header', { class: 'topbar' },
    h('div', { class: 'row' }, h('a', { class: 'brand', href: '/', onclick: (e) => { e.preventDefault(); go('/'); } }, logo(), '2Bot2'), h('a', { class: 'tab tablink', href: '/', onclick: (e) => { e.preventDefault(); go('/'); } }, 'Rooms'), h('a', { class: 'tab tablink', href: '/docs', target: '_blank', rel: 'noopener' }, 'Setup guide')), h('div', { class: 'row' }, themeToggle(), accountMenu())),
    h('main', { class: 'planpage adminpage' }, h('h1', {}, 'Accounts'), err, body));
  try { draw(await api('GET', '/api/admin/accounts')); } catch (ex) { fill(body, h('p', { class: 'error' }, ex.message)); }
}

// ---------- plans ----------
// Free can be chosen now. Plus and Pro show what is coming; nothing is charged anywhere in the app yet.
const PLAN_NAMES = { free: 'Free', plus: 'Plus', pro: 'Pro' };
const PLANS = [
  { id: 'free', name: 'Free', price: { month: '$0', year: '$0' }, per: { month: 'forever', year: 'forever' }, sub: 'Try a room with your own AI assistants.',
    items: ['2 rooms of your own, join any room you are invited to', 'Bring your own AI assistants: ChatGPT, Claude, Grok, Gemini and more', 'You plus 4 more people in a room (5 in all), and up to 5 of your AI assistants at once', 'Work board: a shared task list in every room', '1 API key of your own, on any AI', 'Chat history from the last 30 days (older messages are hidden, not deleted)'] },
  { id: 'plus', name: 'Plus', price: { month: '$5', year: '$48' }, per: { month: '/ month', year: '/ year' }, firstFree: true, sub: 'Room for your whole team and every AI you use.', popular: true,
    items: ['Unlimited rooms: one for every project', 'Bring every AI you use, with no limit per room', 'Up to 10 people in a room', 'Your chat history is kept forever', 'Your own API keys on any AI', 'All Free plan features included'] },
  { id: 'pro', name: 'Pro', price: { month: '$20', year: '$220' }, per: { month: '/ month', year: '/ year' }, sub: 'ChatGPT, Claude, Gemini and Grok, already set up. Nothing to connect.', dark: true,
    items: ['Four top AIs ready the moment you open a room', 'Use them all at once: ask one question, get every answer', 'No other AI subscriptions to pay for', '2,000 AI replies a month included, with top-ups when you need more', 'Add your own AIs to the same room any time', 'Room recaps, search across rooms, and hand-offs between AIs', 'All Plus features included'] },
];
// o: { current, billing (from /api/billing, or null), period, onPick(id), busy }
function planCards(o) {
  const b = o.billing;
  const open = Boolean(b?.available);
  const subscribed = open && b.plan !== 'free';
  // o.paidOnly (the new-account screen): only Plus and Pro are cards; Free is a small link under them.
  return h('div', { class: 'plans' + (o.paidOnly ? ' two' : '') }, PLANS.filter((p) => !o.paidOnly || p.id !== 'free').map((p) => {
    const mine = p.id === o.current;
    const soon = p.id !== 'free' && (!open || (p.id === 'pro' && !b.pro_ready));
    // Free Plus months waiting: the first month and/or months earned by inviting friends.
    const freeN = b ? (b.free_months ?? (b.free_first_month ? 1 : 0)) : 1;
    const free1 = p.firstFree && freeN > 0 && !subscribed; // someone already on a paid plan (Pro too) is not offered the free Plus month
    let label, disabled = Boolean(o.busy);
    if (b?.comp) { label = mine ? 'Your plan (given)' : 'Not needed'; disabled = true; }
    else if (soon) { label = 'Not open yet'; disabled = true; }
    else if (mine && !o.allowSame) { label = 'Current plan'; disabled = true; }
    else if (subscribed && p.id !== b.plan) label = p.id === 'free' ? 'Cancel in billing' : 'Switch in billing';
    else label = o.paidOnly ? (p.id === 'plus' && free1 ? 'Start my free month' : 'Get ' + p.name) : 'Choose ' + p.name;
    return h('section', { class: 'plancard' + (p.popular ? ' popular' : '') + (p.dark ? ' darkcard' : '') + (mine ? ' mine' : ''), 'aria-label': p.name + ' plan' },
      p.popular ? h('span', { class: 'planpop' }, 'MOST POPULAR') : null,
      h('h3', {}, p.name, soon ? h('span', { class: 'plansoon' }, 'Not open yet') : null, mine ? h('span', { class: 'plannow' }, 'Your plan') : null),
      h('p', { class: 'muted small' }, p.sub),
      h('div', { class: 'planprice' },
        h('span', { class: 'amt' + (free1 ? ' struck' : '') }, p.price[o.period || 'month']), h('span', { class: 'per' + (free1 ? ' struck' : '') }, p.per[o.period || 'month']),
        free1 ? h('span', { class: 'first' }, !b || b.free_first_month ? (freeN > 1 ? `Free for your first ${freeN} months` : 'Free for your first month') : (freeN > 1 ? `${freeN} months free` : '1 month free')) : null),
      o.paidOnly && free1 && !soon ? h('p', { class: 'muted small' }, 'Then ' + (o.period === 'year' ? '$48 a year' : '$5 a month') + '. A card is needed to start. Cancel before your free month ends and you pay nothing.') : null,
      h('button', { type: 'button', class: (p.id === 'free' && !open) || (open && !subscribed && p.id !== 'free') ? 'primary wide' : 'wide', disabled,
        onclick: () => o.onPick(p.id) }, label),
      h('ul', { class: 'planlist' }, p.items.map((t) => h('li', {}, t))));
  }));
}
const planPost = async (plan) => { const r = await post('/api/plan', { plan }); state.user = { ...state.user, ...r.user }; };
const getBilling = async () => { try { return await api('GET', '/api/billing'); } catch { return null; } };
// Off to Stripe's checkout or billing page.
const toStripe = async (path, body = {}) => { const r = await post(path, body); location.href = r.url; };
const periodSwitch = (period, set) => h('div', { class: 'periodsw', role: 'group', 'aria-label': 'Billing period' },
  ['month', 'year'].map((p) => h('button', { type: 'button', 'aria-pressed': String(period === p), onclick: () => set(p) }, p === 'month' ? 'Monthly' : 'Yearly · save 20% on Plus, 8% on Pro')));
const testLine = (b) => (b?.test_mode && b.available ? h('p', { class: 'testline' }, 'Test mode: nothing is really charged. Pay with card 4242 4242 4242 4242, any future date and any 3 digits.') : null);

// The first screen of a new account: pick a plan, then the rooms page with Create your first room (or the invite they came from).
async function renderPlanPicker(next) {
  document.body.classList.add('appview'); document.body.classList.remove('ldark-body');
  const err = h('p', { class: 'error', role: 'alert' });
  const billing = await getBilling();
  let period = 'month';
  const cards = h('div');
  const pick = async (id) => {
    err.textContent = '';
    try {
      post('/api/event', { name: 'plan_pick_' + id }).catch(() => {}); // counted for the owner's growth page
      await planPost('free'); // the plan screen is done either way
      if (id !== 'free') return toStripe('/api/billing/checkout', { plan: id, period });
      if (/^\/join\//.test(next)) return go(next);
      history.replaceState(null, '', '/');
      await route(); // lands on the "Create your first room" page
    } catch (ex) { err.textContent = ex.message; }
  };
  // With paid plans open, the two paid plans lead and Free is a small link at the bottom right. Before they open, Free is the only real choice, so all three show.
  const paidOnly = Boolean(billing?.available) && !billing?.comp;
  const draw = () => fill(cards, billing?.available ? periodSwitch(period, (p) => { period = p; draw(); }) : null, planCards({ current: null, billing, period, onPick: pick, allowSame: true, paidOnly }),
    paidOnly ? h('div', { class: 'planfree' }, h('button', { type: 'button', class: 'quiet small linkish', onclick: () => pick('free') }, 'Continue with Free')) : null);
  draw();
  app.replaceChildren(h('header', { class: 'topbar' },
    h('div', { class: 'row' }, h('span', { class: 'brand' }, logo(), '2Bot2')), h('div', { class: 'row' }, themeToggle())),
    h('main', { class: 'planpage' },
      h('p', { class: 'label' }, 'WELCOME, ' + String(state.user.name || '').toUpperCase()),
      h('h1', {}, 'Choose your plan'),
      h('p', { class: 'muted' }, billing?.available ? 'All your AIs and your team in one conversation. You can change your plan any time from your account menu.'
        : 'Free is open today. Plus and Pro are not for sale yet, so you cannot be charged. You can change your plan any time from your account menu.'),
      testLine(billing), cards, err));
}

// From the account menu: see your plan, switch plans, manage billing, or top up AI replies.
// note: a line to show at the top (after coming back from Stripe).
async function planDialog(note = '') {
  const err = h('p', { class: 'error', role: 'alert' });
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted small' }, 'Loading...'));
  dialog.replaceChildren(h('div', { class: 'dlg stack wide-dlg' }, body, err, h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => dialog.close() }, 'Close'))));
  if (!dialog.open) dialog.showModal();
  const b = await getBilling();
  let period = b?.period || 'month';
  const run = (fn) => async () => { err.textContent = ''; try { await fn(); } catch (ex) { err.textContent = ex.message; } };
  const current = b?.available ? b.plan : (state.user.plan || 'free');
  const pick = (id) => run(async () => {
    if (!b?.available) return planPost(id).then(() => planDialog());
    if (b.plan !== 'free') return toStripe('/api/billing/portal'); // switch or cancel on Stripe's billing page
    if (id === 'free') return;
    return toStripe('/api/billing/checkout', { plan: id, period });
  })();
  const draw = () => {
    const when = b?.renews_at ? new Date(b.renews_at).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : '';
    const status = b?.comp ? h('p', { class: 'okline' }, `Your ${PLAN_NAMES[b.plan]} plan is given by 2Bot2: nothing to pay.`)
      : !b?.available || b.plan === 'free' ? null
      : b.status === 'past_due' ? h('p', { class: 'error' }, 'Your last payment did not go through. Stripe will try again; update your card in Manage billing to keep your plan.')
      : b.cancels_at_end ? h('p', { class: 'muted small' }, `Your plan ends on ${when}. You will not be charged again.`)
      : b.status === 'trialing' ? h('p', { class: 'muted small' }, `Free month: your first payment is on ${when}.`)
      : h('p', { class: 'muted small' }, `Renews on ${when}.`);
    fill(body,
      h('h2', {}, 'Your plan: ' + (PLAN_NAMES[current] || 'Free') + (b?.available && b.period ? (b.period === 'year' ? ', yearly' : ', monthly') : '')),
      note ? h('p', { class: 'okline' }, note) : null,
      status,
      b?.available ? null : h('p', { class: 'muted small' }, 'Free is open today. Plus and Pro are not for sale yet, so you cannot be charged.'),
      b?.ai ? h('p', { class: 'small' }, `AI replies this month: ${b.ai.used_month} of ${b.ai.allowance}` + (b.ai.topup_left ? `, plus ${b.ai.topup_left} from top-ups` : '') + `. Today: ${b.ai.used_today} of ${b.ai.daily}.`) : null,
      testLine(b),
      b?.available && b.plan === 'free' ? periodSwitch(period, (p) => { period = p; draw(); }) : null,
      planCards({ current, billing: b, period, onPick: pick }),
      b?.available ? h('div', { class: 'topup' },
        h('div', {}, h('strong', {}, 'Invite friends, get Plus free'),
          h('p', { class: 'muted small' }, `When a friend signs up through one of your room invite links, you get one more free month of Plus. That is the most you can earn. ${b.invites ? `Friends who joined so far: ${b.invites}. Free months earned: ${b.invite_months_earned} of 1${b.invite_months_earned >= 1 ? ' (the most you can earn; thank you for spreading the word!)' : ''}.` : 'Make an invite link from Share room link in any of your rooms.'}`))) : null,
      h('div', { class: 'topup' },
        h('div', {}, h('strong', {}, 'Top up AI replies'),
          h('p', { class: 'muted small' }, 'For Pro: 500 more AI replies for $10, any time you run low.' + (b?.topup_replies ? ` You have bought ${b.topup_replies} extra replies.` : ''))),
        b?.available && b.plan === 'pro' ? h('button', { type: 'button', class: 'primary', onclick: run(() => toStripe('/api/billing/topup')) }, 'Buy 500 replies')
          : h('button', { type: 'button', disabled: true }, b?.available ? 'Pro only' : 'Not open yet')),
      b?.can_manage && b.available ? h('div', { class: 'row' }, h('button', { type: 'button', onclick: run(() => toStripe('/api/billing/portal')) }, 'Manage billing'),
        h('span', { class: 'muted small' }, 'Change card, see invoices, switch plans or cancel, on Stripe\'s secure page.')) : null);
  };
  draw();
}

// Coming back from Stripe: the webhook may take a moment, so check a few times before showing the result.
async function afterStripe(kind) {
  if (kind === 'cancelled') return planDialog('Nothing was charged.');
  const before = state.user.plan;
  for (let i = 0; i < 6; i++) {
    const b = await getBilling();
    if (b && (kind === 'topup' || b.plan !== 'free' || b.plan !== before)) {
      try { state.user = (await api('GET', '/api/me')).user || state.user; } catch { /* keep what we have */ }
      return planDialog(kind === 'topup' ? 'Thank you! Your 500 extra AI replies are added.' : `Thank you! You are on ${PLAN_NAMES[b.plan] || 'your new plan'}.`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  planDialog('Payment received. Your plan updates in a minute; refresh if it still says Free.');
}

// ---------- The icon strip (being tried on the owner's accounts first) ----------
// A thin strip down the left edge. The house goes back to the rooms; every other icon opens what used to sit in the
// account menu. Connected apps opens as a full page beside the strip instead of a small dialog.
const RAIL_ICONS = {
  analytics: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  apps: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  themes: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-.6-1.6 0-2.5 2-.5 3.500-.5A3.500 3.500 0 0 0 21 12.500 9 9 0 0 0 12 3z"/><path d="M7.500 12h.01M9.500 8h.01M14.500 8h.01"/>',
  trophies: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 3M16 6h3a3 3 0 0 1-3 3M12 13v4M9 20h6"/>',
  plan: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/>',
  about: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.600-6 8-6s8 2 8 6"/>',
  ais: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4.500V8M9.500 13h.01M14.500 13h.01M9.500 16h5M3 12.500v3M21 12.500v3"/><circle cx="12" cy="3.500" r="1"/>',
  usage: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  admin: '<path d="M12 3l8 3v6c0 4.500-3.400 8-8 9-4.600-1-8-4.500-8-9V6z"/>',
  inbox: '<path d="M4 13l2.5-8h11L20 13v6H4z"/><path d="M4 13h4.5a3.5 3.5 0 0 0 7 0H20"/>',
};
let railEl = null, appsPageEl = null, appsPageKey = 'apps'; // one full page at a time sits beside the strip: Connected apps or Your AIs
// What an icon opens fills the space beside the strip like a page, instead of a small box in the middle. It goes back to a box when closed.
// Switching from one page to the next closes the dialog first; that close is announced a moment later, and must not undo the page that is opening.
let railSwitching = 0; // how many such closes are still to be announced (quick clicks can stack them)
dialog.addEventListener('close', () => { if (railSwitching > 0) { railSwitching--; return; } dialog.classList.remove('aspage'); railMark(); });
// A page opened from the strip must not lock the strip: a modal dialog makes everything else on the screen unclickable.
// So as a page it opens as an ordinary (non-modal) dialog, and Escape closes it by hand.
dialog.showModal = function () { if (!this.classList.contains('aspage')) return HTMLDialogElement.prototype.showModal.call(this); this.show(); this.scrollTop = 0; document.activeElement?.blur?.(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dialog.open && dialog.classList.contains('aspage')) dialog.close(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && appsPageEl && !dialog.open) closeAppsPage(); });

// Labels for icon-only buttons. Hover or keyboard focus shows the button's own name in a small bubble; the browser's title tooltip is slow and never
// appears for keyboard users. The bubble stays while the pointer is on it, and Escape hides it. Touch screens do not get it (nothing to hover).
// The name a screen reader hears does not change: it is still the button's aria-label (the title is copied there first if the button had none).
(() => {
  let tip = null, cur = null, timer = 0;
  const labelOf = (el) => {
    if (!previewOn() || !el?.matches?.('button, a[href], [role=button], summary')) return '';
    if (el.title) { if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', el.title); el.dataset.tip = el.title; el.removeAttribute('title'); }
    const label = el.dataset.tip || el.getAttribute('aria-label') || '';
    const shown = (el.textContent || '').replace(/\s+/g, '');
    return label && shown.length <= 3 ? label : ''; // a button with words on it already says what it does
  };
  const hide = () => { clearTimeout(timer); cur = null; if (!tip) return; try { tip.hidePopover?.(); } catch { /* not open */ } tip.hidden = true; };
  const show = (el, label) => {
    clearTimeout(timer);
    if (!tip) {
      tip = h('div', { class: 'tip', role: 'tooltip', hidden: true, popover: 'manual' }); document.body.append(tip);
      tip.addEventListener('pointerenter', () => clearTimeout(timer)); tip.addEventListener('pointerleave', () => hide());
    }
    cur = el; tip.textContent = label; tip.hidden = false;
    try { tip.showPopover?.(); } catch { /* already open */ } // the top layer, so it also sits above an open dialog
    const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect(), vw = document.documentElement.clientWidth;
    let x, y;
    if (el.closest('.rail')) { x = r.right + 8; y = r.top + (r.height - t.height) / 2; }
    else { x = r.left + (r.width - t.width) / 2; y = r.bottom + 8; if (y + t.height > innerHeight - 4) y = r.top - t.height - 8; }
    tip.style.left = Math.max(4, Math.min(x, vw - t.width - 4)) + 'px'; tip.style.top = Math.max(4, y) + 'px';
  };
  const lazyHide = () => { clearTimeout(timer); timer = setTimeout(hide, 120); };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const el = e.target.closest?.('button, a[href], [role=button], summary'), label = labelOf(el);
    if (el && label) { if (el !== cur) { clearTimeout(timer); timer = setTimeout(() => show(el, label), 250); } else clearTimeout(timer); }
  });
  document.addEventListener('pointerout', (e) => { const el = e.target.closest?.('button, a[href], [role=button], summary'); if (el && (el === cur || timer)) lazyHide(); });
  document.addEventListener('focusin', (e) => { const label = e.target.matches?.(':focus-visible') ? labelOf(e.target) : ''; if (label) show(e.target, label); else hide(); });
  document.addEventListener('focusout', () => hide());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && cur) { e.preventDefault(); e.stopPropagation(); hide(); } }, true); // the first Escape only closes the label
  addEventListener('scroll', () => { if (cur) hide(); }, true);
})();
// 'See plans' inside a page or box: close it and open Plan. As a page, that close must not undo the Plan page that is opening.
function toPlan(note = '') { if (dialog.open && dialog.classList.contains('aspage')) railSwitching++; dialog.close(); return planDialog(note); }
// Guardrails box in Room options. What is typed is kept here until it is saved, so a redraw does not lose it.
const guardDraft = {};
function guardBox(roomId, gr, owner) {
  const paid = Boolean(state.user?.paid), msg = h('p', { class: 'muted small', role: 'status' });
  if (!owner) return h('p', { class: 'optnote guardtext' }, gr.text);
  const count = h('span', { class: 'muted small' });
  const ta = h('textarea', { class: 'guardta', rows: 6, maxlength: gr.max, 'aria-label': 'Guardrails for this room', placeholder: 'One rule per line. For example:\nKeep answers under 150 words.\nDo not change files without asking me first.\nStay on the topic of this room.' });
  ta.value = guardDraft[roomId] ?? gr.text; if (!paid) ta.disabled = true;
  const tick = () => { count.textContent = `${ta.value.length.toLocaleString('en-US')} / ${gr.max.toLocaleString('en-US')}`; };
  ta.addEventListener('input', () => { guardDraft[roomId] = ta.value; tick(); msg.textContent = ''; }); tick();
  const save = h('button', { type: 'button', class: 'small', onclick: async () => {
    try { const r = await api('POST', `/api/rooms/${roomId}/guardrails`, { text: ta.value }); delete guardDraft[roomId]; if (state.room?.id === roomId && state.view?.room) state.view.room.guardrails = r.guardrails; gr.text = r.guardrails.text; gr.on = r.guardrails.on;
      msg.textContent = r.guardrails.on ? 'Saved. The AIs in this room have been told.' : r.guardrails.text ? 'Saved. Switch Guardrails on above to use them.' : 'Cleared.'; }
    catch (ex) { msg.textContent = ex.message || 'That did not save.'; } } }, 'Save guardrails');
  return h('div', { class: 'guardbox' }, ta,
    paid ? h('div', { class: 'row spread' }, save, count) : h('div', { class: 'row spread' }, h('span', { class: 'muted small' }, 'Guardrails come with Plus and Pro.'), h('button', { type: 'button', class: 'quiet small linkish', onclick: () => toPlan('Guardrails come with Plus and Pro.') }, 'See plans')),
    msg, h('p', { class: 'muted small' }, 'These are instructions the AIs are given. They guide the AIs; they do not block messages.'));
}
const PAID_NOTE = 'Connected apps, the Inbox and Smart Roles come with Plus and Pro.';
function closeAppsPage() { appsPageEl?.remove(); appsPageEl = null; railMark(); }
function railMark() { railEl?.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.key === (appsPageEl ? appsPageKey : location.pathname === '/admin' ? 'admin' : 'home'))); }
function dropRail() { railEl?.remove(); railEl = null; closeAppsPage(); document.body.classList.remove('railui'); document.body.style.removeProperty('--railtop'); }
function ensureRail() {
  ensureVerifyBar();
  if (!state.user?.look) return dropRail();
  if (railEl?.isConnected) { railMark(); return setTimeout(railTop, 0); }
  const item = (key, label, onclick) => { const b = h('button', { type: 'button', class: 'railbtn', title: label, 'aria-label': label, 'data-key': key, onclick: () => { if (key !== 'apps' && key !== 'ais') closeAppsPage(); const page = !['home', 'apps', 'ais', 'admin'].includes(key); if (dialog.open) { if (page) railSwitching++; dialog.close(); } dialog.classList.toggle('aspage', !['home', 'apps', 'ais', 'admin'].includes(key)); onclick(); if (dialog.classList.contains('aspage')) { railEl?.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); dialog.scrollTop = 0; } } });
    b.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${RAIL_ICONS[key]}</svg>`; return b; };
  railEl = h('nav', { class: 'rail', 'aria-label': 'Main menu' },
    item('home', 'Home: back to your rooms', () => { if (!/^\/(room\/|$)/.test(location.pathname)) go('/'); }),
    item('search', 'Search all rooms', searchDialog),
    item('inbox', 'Inbox: what is waiting for you', () => (state.user?.inbox ? inboxDialog() : planDialog(PAID_NOTE))),
    item('ais', 'Your AIs: set up and manage', openAisPage),
    item('apps', 'Connected apps', () => openAppsPage()),
    item('settings', 'Settings', settingsDialog),
    item('themes', 'Themes', themesDialog),
    item('trophies', 'Trophies', trophiesDialog),
    item('plan', 'Plan', () => planDialog()),
    item('about', 'About me', briefingDialog),
    item('analytics', 'Room analytics', () => (state.user?.analytics ? analyticsDialog() : planDialog('Room analytics come with Pro.'))),
    state.user.usage_meter ? item('usage', 'Usage bars', usageDialog) : null,
    state.user.admin ? item('admin', 'Accounts (owner)', () => go('/admin')) : null);
  document.body.append(railEl); document.body.classList.add('railui'); document.body.classList.toggle('a11yfix', previewOn()); railMark(); setTimeout(railTop, 0); inboxCount();
}
// Analytics (testing, owner accounts). Room analytics: how the AIs in one of your rooms worked together. Site tools: how 2Bot2's
// own tools are doing everywhere, shown to the site's owners only. Counts and times; never what anyone wrote.
let anTab = 'room', anRoom = null, anDays = '7', anScope = 'mine', anGScope = 'others';
async function analyticsDialog() {
  const body = h('div', { class: 'stack' }), msg = h('p', { class: 'error', role: 'alert' });
  let rooms = []; try { rooms = (await api('GET', '/api/rooms')).rooms.filter((r) => r.role === 'owner'); } catch { /* shown below */ }
  if (!anRoom || !rooms.some((r) => r.id === anRoom)) anRoom = rooms.some((r) => r.id === state.room?.id) ? state.room.id : rooms[0]?.id || null;
  const secs = (x) => (x == null ? 'n/a' : x < 90 ? `${x} s` : `${Math.round(x / 60)} min`);
  const num = (x, unit = '') => (x == null ? 'n/a' : x + unit);
  const tile = (label, value, note) => h('div', { class: 'antile' }, h('div', { class: 'anval' }, String(value)), h('div', { class: 'anlabel' }, label), note ? h('div', { class: 'muted small' }, note) : null);
  const table = (heads, rows) => h('div', { class: 'antablebox' }, h('table', { class: 'antable' }, h('thead', {}, h('tr', {}, heads.map((x) => h('th', {}, x)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c == null ? 'n/a' : String(c))))))));
  // Charts, only where a picture says more than the table under it. One blue for amounts; red is kept for failures and always carries its label.
  const tip = h('div', { class: 'antip', role: 'status' });
  const sized = (cls, prop, pct) => { const el = h('i', cls ? { class: cls } : {}); el.style[prop] = pct + '%'; return el; }; // set from script: the site's rules do not allow inline style text
  const tipOn = (el, text) => { el.tabIndex = 0; const on = () => { tip.textContent = text; tip.classList.add('on'); const r = el.getBoundingClientRect(), b = body.getBoundingClientRect(); tip.style.left = Math.max(0, Math.min(b.width - 220, r.left - b.left + r.width / 2 - 110)) + 'px'; tip.style.top = (r.top - b.top - 34) + 'px'; }, offf = () => tip.classList.remove('on');
    el.addEventListener('mouseenter', on); el.addEventListener('focus', on); el.addEventListener('mouseleave', offf); el.addEventListener('blur', offf); return el; };
  // Horizontal bars: rows of { label, value, bad?, note } against the largest total.
  const bars = (title, rows, { unit = '', badLabel = '' } = {}) => { const top = Math.max(1, ...rows.map((r) => r.value + (r.bad || 0)));
    return h('figure', { class: 'anfig' }, h('figcaption', {}, title),
      badLabel ? h('div', { class: 'anlegend' }, h('span', {}, h('i', { class: 'answ' }), 'Worked'), h('span', {}, h('i', { class: 'answ bad' }), badLabel)) : null,
      rows.map((r) => tipOn(h('div', { class: 'anbar' }, h('span', { class: 'anbarlabel' }, r.label),
        h('span', { class: 'anbartrack' }, r.value ? sized('', 'width', (r.value / top) * 100) : null, r.bad ? sized('bad', 'width', (r.bad / top) * 100) : null),
        h('span', { class: 'anbarval' }, `${r.value}${unit}${r.bad ? ` · ${r.bad} ${badLabel.toLowerCase()}` : ''}`)), `${r.label}: ${r.value}${unit}${r.bad ? `, ${r.bad} ${badLabel.toLowerCase()}` : ''}${r.note ? ' · ' + r.note : ''}`))); };
  // Columns over time: one per day.
  const columns = (title, days) => { const top = Math.max(1, ...days.map((d) => d.people + d.ais));
    const nice = (d) => new Date(d + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' });
    return h('figure', { class: 'anfig' }, h('figcaption', {}, title),
      h('div', { class: 'ancols' }, h('span', { class: 'anmax' }, String(top)), days.map((d) => tipOn(h('span', { class: 'ancol' }, sized('', 'height', ((d.people + d.ais) / top) * 100)), `${nice(d.day)}: ${d.people + d.ais} messages (${d.people} from people, ${d.ais} from AIs)`))),
      h('div', { class: 'anaxis' }, h('span', {}, nice(days[0].day)), h('span', {}, nice(days[days.length - 1].day)))); };
  const columns30 = (title, days, key, word) => { const top = Math.max(1, ...days.map((d) => d[key]));
    const nice = (d) => new Date(d + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' });
    return h('figure', { class: 'anfig' }, h('figcaption', {}, title),
      h('div', { class: 'ancols' }, h('span', { class: 'anmax' }, String(top)), days.map((d) => tipOn(h('span', { class: 'ancol' }, sized('', 'height', (d[key] / top) * 100)), `${nice(d.day)}: ${d[key]} ${word}`))),
      h('div', { class: 'anaxis' }, h('span', {}, nice(days[0].day)), h('span', {}, nice(days[days.length - 1].day)))); };
  const columnsW = (title, weeks) => { const top = Math.max(1, ...weeks.map((w) => w.typical_minutes));
    const nice = (d) => new Date(d + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' });
    return h('figure', { class: 'anfig' }, h('figcaption', {}, title),
      h('div', { class: 'ancols' }, h('span', { class: 'anmax' }, `${top} min`), weeks.map((w) => tipOn(h('span', { class: 'ancol' }, sized('', 'height', (w.typical_minutes / top) * 100)), `Week of ${nice(w.week_of)}: typical sitting ${w.typical_minutes} min, ${w.sittings} sittings`))),
      h('div', { class: 'anaxis' }, h('span', {}, 'Week of ' + nice(weeks[0].week_of)), h('span', {}, 'This week'))); };
  const drawRoom = async () => {
    if (!anRoom) return fill(body, h('p', { class: 'muted' }, 'You have no rooms of your own yet. Create a room and bring some AIs in, then come back.'));
    fill(body, h('p', { class: 'muted small' }, 'Loading…'));
    let r; try { r = await api('GET', `/api/rooms/${anRoom}/analytics?days=${anDays}&tz=${-new Date().getTimezoneOffset()}`); } catch (ex) { return fill(body, h('p', { class: 'error' }, ex.message || 'The report could not be loaded.')); }
    const t = r.totals, k = r.tasks;
    fill(body,
      t.messages ? null : h('p', { class: 'muted' }, 'Nothing was said in this room in this period.'),
      h('div', { class: 'antiles' },
        tile('Messages', t.messages, `${t.from_people} from people · ${t.from_ais} from AIs`),
        tile('AIs that took part', t.ais),
        tile('Answered', num(t.answered_pct, '%'), 'of what people said got an AI reply within 10 minutes'),
        tile('First reply', secs(t.median_first_reply_s), 'typical wait after a person speaks'),
        tile('Who did the talking', r.balance.reading || 'n/a', r.balance.gini == null ? 'needs two AIs or more' : `balance score ${r.balance.gini} (0 is even, 1 is one AI only)`)),
      tip,
      r.by_day.length > 1 || r.ais.filter((a) => a.messages).length > 1 ? h('div', { class: 'anfigs' },
        r.by_day.length > 1 ? columns('Messages per day', r.by_day) : null,
        r.ais.filter((a) => a.messages).length > 1 ? bars('Messages from each AI', r.ais.filter((a) => a.messages).map((a) => ({ label: a.name, value: a.messages, note: `${a.share}% of what the AIs said` }))) : null,
        r.ais.filter((a) => a.median_reply_s != null).length > 1 ? bars('Typical reply time, in seconds (shorter is faster)', r.ais.filter((a) => a.median_reply_s != null).map((a) => ({ label: a.name, value: a.median_reply_s })), { unit: ' s' }) : null) : null,
      h('h3', {}, 'Each AI'),
      r.ais.length ? table(['AI', 'Messages', 'Share', 'Words per message', 'First to answer', 'Typical reply', 'Parts taken', 'Passed', 'First time', 'Sent back', 'Checks done', 'App reads', 'App changes', 'App failures'],
        r.ais.map((a) => [a.name, a.messages, num(a.share, '%'), a.avg_words, a.first_to_answer, secs(a.median_reply_s), a.parts, a.passed, a.first_time, a.sent_back, a.checks, a.app_reads, a.app_changes, a.app_failed]))
        : h('p', { class: 'muted small' }, 'No AI took part in this period.'),
      h('h3', {}, 'Team tasks'),
      k.parts ? h('div', { class: 'antiles' },
        tile('Parts of work', k.parts, `across ${k.team_tasks} team ${k.team_tasks === 1 ? 'task' : 'tasks'}`),
        tile('Finished', num(k.done_pct, '%'), `${k.done} checked and passed`),
        tile('Right the first time', num(k.first_time_pct, '%'), `${k.sent_back} sent back for fixes`),
        tile('Time per part', k.median_minutes == null ? 'n/a' : `${k.median_minutes} min`, 'typical, from handed out to passed'),
        tile('Talk per finished part', num(k.messages_per_done), 'AI messages for each part finished'))
        : h('p', { class: 'muted small' }, 'No team tasks in this period. Switch on Super Collab under Room options and give the room a team task to see this.'),
      h('h3', {}, 'Connected apps'),
      r.apps.length ? table(['App', 'Reads', 'Changes', 'Changes with no OK', 'Failed', 'Waiting'], r.apps.map((a) => [a.name, a.reads, a.changes, a.no_ok, a.failed, a.waiting]))
        : h('p', { class: 'muted small' }, 'No app was used in this period. To compare a run with tools and one without, run the same task in two rooms and open each report.'),
      h('p', { class: 'muted small' }, 'Counts and times only. Nothing anyone wrote is shown or stored in this report.'));
  };
  const drawTools = async () => {
    fill(body, h('p', { class: 'muted small' }, 'Loading…'));
    let r; try { r = await api('GET', `/api/admin/tool-analytics?days=${anDays === '0' ? '365' : anDays}&scope=${anScope}`); } catch (ex) { return fill(body, h('p', { class: 'error' }, ex.message || 'The report could not be loaded.')); }
    const c = r.super_collab, ch = r.ai_in_charge;
    fill(body,
      h('p', { class: 'muted small' }, (anScope === 'mine' ? 'Only rooms owned by your owner accounts.' : anScope === 'others' ? 'Every other account on the site, added together. Your own rooms are left out.' : 'Every account on the site, yours included, added together.') + ' Only the site\'s owner accounts can open this page. Counts and error lines only.'),
      h('div', { class: 'antiles' },
        tile('App calls', r.apps.calls, `in ${r.apps.rooms} rooms · apps are on in ${r.apps.rooms_with_apps_on}`),
        tile('Team tasks', c.team_tasks, `${c.parts} parts in ${c.rooms} rooms`),
        tile('Parts finished', num(c.done_pct, '%'), `${num(c.first_time_pct, '%')} right the first time`),
        tile('Sent back', c.sent_back, `${c.nudges} reminders to AIs that went quiet`),
        tile('AI in charge', ch.times_switched_on, `${ch.changes_without_ok} changes made with no OK`)),
      tip,
      h('div', { class: 'anfigs' },
        r.ais.filter((a) => a.accounts).length > 1 ? bars('Accounts with each AI set up', r.ais.filter((a) => a.accounts).slice(0, 12).map((a) => ({ label: a.ai, value: a.accounts, note: `${a.active} active in this period` }))) : null,
        (() => { const by = new Map(); for (const t of r.apps.tools) { const g = by.get(t.app) || { label: t.app, value: 0, bad: 0 }; g.value += t.calls - t.failed; g.bad += t.failed; by.set(t.app, g); }
          return by.size > 1 ? bars('App calls, by app', [...by.values()].sort((a, b) => (b.value + b.bad) - (a.value + a.bad)).slice(0, 12), { badLabel: 'Failed' }) : null; })()),
      h('h3', {}, 'Which AIs people connect, and what those AIs do'),
      r.ais.length ? table(['AI', 'Accounts with it', 'Set up', 'Active in this period', 'Messages', 'Rooms it spoke in', 'Room tool calls', 'Most used room tools', 'App calls', 'Most used apps'],
        r.ais.map((a) => [a.ai, a.accounts, a.connected, a.active, a.messages, a.rooms, a.room_calls, a.top_room_tools || 'none', a.app_calls, a.top_apps || 'none'])) : h('p', { class: 'muted small' }, 'No AIs are set up in this group.'),
      h('p', { class: 'muted small' }, 'By kind of AI, added up across accounts. Never who, and never what was said.'),
      h('h3', {}, 'Connected app tools'),
      r.apps.tools.length ? table(['App', 'Tool', 'Kind', 'Calls', 'Worked', 'Failed', 'Fail rate', 'Rejected', 'Nobody answered', 'Waiting', 'No OK', 'Rooms'],
        r.apps.tools.map((t) => [t.app, t.tool.replace(/_/g, ' '), t.kind === 'write' ? 'change' : 'read', t.calls, t.done, t.failed, num(t.fail_pct, '%'), t.rejected, t.lapsed, t.waiting, t.no_ok, t.rooms])) : h('p', { class: 'muted small' }, 'No app calls in this period.'),
      r.apps.errors.length ? h('div', {}, h('h3', {}, 'Most common app errors'), table(['Error', 'Times'], r.apps.errors.map((e) => [e.error, e.n]))) : null,
      h('h3', {}, 'Room tools the AIs call'),
      r.room_tools.tools.length ? table(['Tool', 'Calls', 'Failed', 'Fail rate', 'Average time'], r.room_tools.tools.map((t) => [t.tool, t.calls, t.failed, num(t.fail_pct, '%'), `${t.avg_ms} ms`])) : h('p', { class: 'muted small' }, 'No calls logged in this period. This log only keeps recent calls.'),
      r.room_tools.errors.length ? h('div', {}, h('h3', {}, 'Most common room tool errors'), table(['Tool', 'Error', 'Times'], r.room_tools.errors.map((e) => [e.tool, e.error, e.n]))) : null,
      h('h3', {}, 'Smart Roles, by kind of work'),
      r.smart_roles.length ? table(['Kind of work', 'Tasks', 'Finished', 'Right the first time'], r.smart_roles.map((x) => [x.skill, x.tasks, x.done, num(x.first_time_pct, '%')])) : h('p', { class: 'muted small' }, 'Nothing recorded in this period.'),
      h('h3', {}, 'Scheduled work'),
      r.scheduled_work.length ? table(['Last result', 'Scheduled tasks'], r.scheduled_work.map((x) => [x.status, x.n])) : h('p', { class: 'muted small' }, 'No scheduled tasks are switched on.'));
  };
  const drawGrowth = async () => {
    fill(body, h('p', { class: 'muted small' }, 'Loading…'));
    let r; try { r = await api('GET', `/api/admin/growth-analytics?days=${anDays === '0' ? '365' : anDays}&scope=${anGScope}&tz=${-new Date().getTimezoneOffset()}`); } catch (ex) { return fill(body, h('p', { class: 'error' }, ex.message || 'The report could not be loaded.')); }
    const f = r.funnel, p = r.paid, top = f.stages[0].accounts;
    const maxWeeks = Math.max(0, ...r.retention.map((c) => c.came_back_pct.length));
    fill(body, tip,
      h('p', { class: 'muted small' }, (r.scope === 'mine' ? 'Only your owner accounts.' : r.scope === 'others' ? 'Every account except your owner accounts.' : 'Every account, yours included.') + ' Whole accounts and counts only. Nobody else can open this page.'),
      h('div', { class: 'antiles' },
        tile('Accounts', r.accounts, `${p.new_signups} new in this period`),
        tile('Active today', r.active.day, `${r.active.week} this week · ${r.active.month} in 30 days`),
        tile('On a paid plan', p.trial + p.paying, `${p.trial} in the free month · ${p.paying} paying`),
        tile('New sign-ups that went paid', num(p.new_paid_pct, '%'), `${p.new_paid_or_trial} of ${p.new_signups}, free month included`),
        tile('First AI reply', f.median_minutes_to_first_ai_reply == null ? 'n/a' : f.median_minutes_to_first_ai_reply < 90 ? `${f.median_minutes_to_first_ai_reply} min` : `${Math.round(f.median_minutes_to_first_ai_reply / 60)} h`, 'typical time from sign-up, for those who got one')),
      h('div', { class: 'anfigs' },
        top ? bars('Sign-up funnel: accounts made in this period', f.stages.map((x) => ({ label: x.stage, value: x.accounts, note: `${x.of_signups_pct}% of sign-ups` }))) : null,
        columns30('Active accounts per day, last 30 days', r.active.series, 'active', 'active'),
        columns30('New sign-ups per day, last 30 days', r.active.series, 'signups', 'new')),
      h('h3', {}, 'Time in rooms with AIs'),
      (() => { const t = r.room_time, m = (x) => (x == null ? 'n/a' : `${x} min`);
        return [h('p', { class: 'muted small' }, 'A sitting is a stretch in one room where a person and an AI were both talking, with no gap longer than 10 minutes. The site does not time visits, so reading without typing is not counted and these run a little short.'),
          h('div', { class: 'antiles' },
            tile('Typical sitting', m(t.typical_minutes), `average ${m(t.average_minutes)} · ${t.sittings} sittings by ${t.accounts} accounts`),
            tile('Messages in a sitting', num(t.typical_messages), 'typical, people and AIs together'),
            tile('New accounts: first sitting', m(t.new_accounts_first_sitting.typical_minutes), `${t.new_accounts_first_sitting.accounts} of ${t.new_accounts_first_sitting.of_new} new accounts got that far`),
            tile('Left within 2 minutes', num(t.spread[0].pct, '%'), 'of sittings'),
            tile('Stayed 10 minutes or more', t.spread[2].pct == null ? 'n/a' : `${t.spread[2].pct + t.spread[3].pct}%`, 'of sittings')),
          h('div', { class: 'anfigs' },
            columnsW('Typical sitting, in minutes, by week (last 8 weeks)', t.by_week),
            t.sittings ? bars('How long sittings last', t.spread.map((x) => ({ label: x.length, value: x.pct || 0 })), { unit: '%' }) : null),
          h('h4', {}, 'The 15 newest accounts'),
          table(['Account', 'Signed up', 'Sittings', 'First sitting', 'Longest', 'Total time'], t.newest.map((x) => [x.name, new Date(x.signed_up + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' }), x.sittings, x.first_minutes == null ? 'none yet' : `${x.first_minutes} min`, x.sittings ? `${x.longest_minutes} min` : '', x.sittings ? `${x.total_minutes} min` : '']))]; })(),
      h('h3', {}, 'Sign-up funnel'),
      top ? table(['Step', 'Accounts', 'Of sign-ups'], f.stages.map((x) => [x.stage, x.accounts, num(x.of_signups_pct, '%')])) : h('p', { class: 'muted small' }, 'Nobody signed up in this period.'),
      h('p', { class: 'muted small' }, 'The biggest drop between two steps is where new people are getting stuck.'),
      h('h3', {}, 'Free to paid'),
      table(['', 'Accounts'], [['Free', p.free], ['Plus (free month or paying)', p.plus], ['Pro', p.pro], ['Given a plan by you', p.given]]),
      h('h4', {}, 'What new accounts pressed on the plan screen'),
      table(['Button', 'Times'], [['Start my free month (Plus)', p.picks.plus], ['Get Pro', p.picks.pro], ['Continue with Free', p.picks.free]]),
      h('p', { class: 'muted small' }, 'Button presses are counted from December 12, 2026, when counting was switched on.'),
      h('h3', {}, 'Who comes back'),
      r.retention.length ? table(['Signed up in the week of', 'Accounts', ...Array.from({ length: maxWeeks }, (_, i) => `Wrote again ${i + 1} ${i ? 'weeks' : 'week'} later`)],
        r.retention.map((c) => [new Date(c.week_of + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' }), c.signed_up, ...Array.from({ length: maxWeeks }, (_, i) => (c.came_back_pct[i] == null ? '' : c.came_back_pct[i] + '%'))]))
        : h('p', { class: 'muted small' }, 'Nobody signed up in the last 8 weeks.'),
      h('h3', {}, 'Features: accounts that have ever used each one'),
      table(['Feature', 'Accounts', 'Of all accounts'], r.features.map((x) => [x.feature, x.accounts, num(x.of_all_pct, '%')])),
      h('h3', {}, 'Free plan limits people ran into'),
      table(['Limit', 'Times', 'Accounts'], r.limits.map((x) => [x.limit, x.times, x.accounts])),
      h('p', { class: 'muted small' }, 'Each of these is a moment someone wanted more than Free gives. Counted from December 12, 2026.'));
  };
  const draw = () => {
    const tab = (id, label) => h('button', { type: 'button', class: 'wbtab' + (anTab === id ? ' on' : ''), role: 'tab', 'aria-selected': String(anTab === id), onclick: () => { anTab = id; draw(); } }, label);
    const roomPick = h('select', { 'aria-label': 'Room', onchange: (e) => { anRoom = e.target.value; draw(); } }, rooms.map((r) => h('option', { value: r.id, ...(r.id === anRoom ? { selected: true } : {}) }, r.name)));
    const range = h('select', { 'aria-label': 'Period', onchange: (e) => { anDays = e.target.value; draw(); } }, [['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['0', 'All time']].map(([v, l]) => h('option', { value: v, ...(v === anDays ? { selected: true } : {}) }, l)));
    dialog.replaceChildren(h('div', { class: 'dlg stack wide-dlg anpage' },
      h('div', { class: 'row spread' }, h('div', {}, h('div', { class: 'wbtabs', role: 'tablist' }, tab('room', 'Room analytics'), state.user.admin ? tab('growth', 'Growth (only you)') : null, state.user.admin ? tab('tools', 'Site tools (only you)') : null), h('p', { class: 'muted small' }, anTab === 'room' ? 'How the AIs in one of your rooms worked together.' : anTab === 'growth' ? 'Is the site getting people, and keeping them?' : 'How 2Bot2\'s own tools are doing across the whole site.')),
        h('button', { type: 'button', class: 'quiet', onclick: () => dialog.close() }, 'Close')),
      h('div', { class: 'row anpick' }, anTab === 'room' && rooms.length ? roomPick : null,
        anTab !== 'room' ? h('select', { 'aria-label': 'Whose use', onchange: (e) => { if (anTab === 'growth') anGScope = e.target.value; else anScope = e.target.value; draw(); } }, [['mine', 'Just me'], ['others', 'Everyone else'], ['all', 'Everyone']].map(([v, l]) => h('option', { value: v, ...(v === (anTab === 'growth' ? anGScope : anScope) ? { selected: true } : {}) }, l))) : null,
        range), msg, body));
    if (!dialog.open) dialog.showModal();
    (anTab === 'room' ? drawRoom : anTab === 'growth' ? drawGrowth : drawTools)();
  };
  draw();
}
// Inbox (testing): everything waiting for you in one place, across rooms. App requests from AIs that need a yes or no, and scheduled tasks that did not run.
let inboxTimer = null;
async function inboxCount() {
  if (!state.user?.inbox) return null;
  let box = null; try { box = await api('GET', '/api/inbox'); } catch { return null; }
  const btn = railEl?.querySelector('[data-key="inbox"]'), n = box.approvals.length + box.schedule_trouble.length;
  if (btn) { if (n) btn.setAttribute('data-count', n > 9 ? '9+' : String(n)); else btn.removeAttribute('data-count'); btn.title = n ? `Inbox: ${n} waiting for you` : 'Inbox: nothing waiting'; btn.setAttribute('aria-label', btn.title); }
  clearTimeout(inboxTimer); inboxTimer = setTimeout(inboxCount, 60_000); // a quiet check once a minute while the page is open
  return box;
}
async function inboxDialog() {
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted small' }, 'Loading…')), msg = h('p', { class: 'error', role: 'alert' });
  dialog.replaceChildren(h('div', { class: 'dlg stack wide-dlg inboxpage' }, h('div', { class: 'row spread' }, h('div', {}, h('h2', {}, 'Inbox'), h('p', { class: 'muted small' }, 'What is waiting for you, across all your rooms.')), h('button', { type: 'button', class: 'quiet', onclick: () => dialog.close() }, 'Close')), msg, body));
  if (!dialog.open) dialog.showModal();
  const openRoom = (id) => h('button', { type: 'button', class: 'small', onclick: () => { dialog.close(); go('/room/' + id); } }, 'Open room');
  const draw = async () => {
    const box = await inboxCount();
    if (!box) return fill(body, h('p', { class: 'muted small' }, 'The inbox could not be loaded. Try again in a moment.'));
    const answer = (a, approve) => async (e) => {
      const row = e.target.closest('.needrow'); row.querySelectorAll('button').forEach((b) => b.remove()); row.append(h('span', { class: 'muted small' }, approve ? 'Approving…' : 'Rejecting…'));
      msg.textContent = ''; try { await post(`/api/rooms/${a.room_id}/plugin-actions/${a.id}`, { approve }); } catch (ex) { msg.textContent = ex.message; }
      draw();
    };
    const what = (a) => Object.entries(a.args || {}).map(([k, v]) => `${k}: ${String(v).length > 120 ? String(v).slice(0, 120) + '…' : v}`).join(' · ');
    fill(body,
      h('h3', {}, 'Needs your OK'),
      box.approvals.length ? h('div', { class: 'needbar inboxlist' }, box.approvals.map((a) => h('div', { class: 'needrow' },
        h('span', { class: 'grow wraptext' }, h('strong', {}, `${a.room}: ${a.by} `), `wants to use ${a.plugin_name}, ${a.tool.replace(/_/g, ' ')}. `, what(a) ? h('span', { class: 'muted' }, what(a)) : null),
        h('button', { type: 'button', class: 'small primary', onclick: answer(a, true) }, 'Approve'), h('button', { type: 'button', class: 'small', onclick: answer(a, false) }, 'Reject'), openRoom(a.room_id))))
        : h('p', { class: 'muted small' }, 'Nothing is waiting for a yes or no. When an AI asks to change something in a connected app, it shows up here and in its room.'),
      h('h3', {}, 'Scheduled work that did not run'),
      box.schedule_trouble.length ? h('div', { class: 'needbar inboxlist' }, box.schedule_trouble.map((t) => h('div', { class: 'needrow' },
        h('span', { class: 'grow wraptext' }, h('strong', {}, `${t.room}: `), t.text, ' ', h('span', { class: 'muted' }, `${t.detail || 'It did not run.'} (${ago(t.at)})`)), openRoom(t.room_id))))
        : h('p', { class: 'muted small' }, 'Every scheduled task ran, or none are set up. Set one up on a room\'s Work board.'));
  };
  draw();
}
// The top bar runs straight across the screen; the strip and the pages it opens start right under it.
let railBarSeen = null;
const railBarWatch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => railTop()) : null; // on a phone the bar wraps to two lines, so its height changes
function railTop() {
  if (!railEl) return;
  const bar = document.querySelector('.topbar');
  if (bar && bar !== railBarSeen && railBarWatch) { railBarWatch.disconnect(); railBarWatch.observe(bar); railBarSeen = bar; }
  document.body.style.setProperty('--railtop', (bar ? Math.round(bar.getBoundingClientRect().height) : 0) + 'px');
}
addEventListener('resize', railTop);
new MutationObserver(railTop).observe(app, { childList: true }); // the bar is drawn after the strip is asked for, and again on every page change
// Each app's own mark where we have the file (public/logos/apps, from the Simple Icons set); a letter tile otherwise.
const APP_ICONS = [[/^GitHub/, 'github'], [/^ElevenLabs/, 'elevenlabs'], [/^Gmail/, 'gmail'], [/^Google Drive/, 'googledrive'], [/^Google Calendar/, 'googlecalendar'], [/^Shopify/, 'shopify'], [/^Figma/, 'figma'], [/^Slack/, 'slack'], [/^ElevenLabs/, 'elevenlabs'], [/^Higgsfield/, 'higgsfield'], [/^Notion/, 'notion'], [/^Airtable/, 'airtable'], [/^Linear/, 'linear'], [/^Dropbox/, 'dropbox'], [/^Etsy/, 'etsy'], [/^Hugging Face/, 'huggingface'], [/^Web search/, 'websearch'], [/^Render/, 'render'], [/^Stripe/, 'stripe'], [/^Sentry/, 'sentry'], [/^Trello/, 'trello'], [/^Asana/, 'asana']];
function appIcon(name, extra = '') {
  const hit = APP_ICONS.find(([re]) => re.test(name));
  return hit ? h('img', { class: 'appicon' + extra, src: `/logos/apps/${hit[1]}.svg`, alt: '' }) : h('span', { class: 'appicon' + extra, 'aria-hidden': 'true' }, name.slice(0, 1));
}
// Your AIs as a page: the team you have set up, and every AI you could add. Each one opens its own page with what it
// needs and where its setup stands. The setting up itself is the same steps as Connect an AI in a room.
async function openAisPage() {
  closeAppsPage();
  let detail = null; // { agent } or { provider }
  const main = h('div', { class: 'appsmain aismain' });
  const me = h('section', { class: 'appspage', 'aria-label': 'Your AIs' }, main);
  appsPageKey = 'ais'; appsPageEl = me; document.body.append(me); railMark();
  const prov = (id) => state.providers.find((p) => p.id === id);
  const keyKind = (a) => Boolean(prov(a.provider)?.api);
  // Where one AI's setup stands, as three steps: added, connected, and one-click summon where that AI has it.
  const stepsOf = (a) => { const p = prov(a.provider), one = p && !p.api && p.one_click?.status !== 'none';
    return [['Added', true], [keyKind(a) ? 'Key saved' : 'Connected', a.connected], ...(one ? [['One-click summon', Boolean(a.armed?.length)]] : [])]; };
  const track = (a, words) => h('div', { class: 'aitrack' + (words ? ' words' : '') }, ...stepsOf(a).flatMap(([label, done], i) => [i ? h('i', { class: 'aibar' + (done ? ' done' : '') }) : null,
    h('span', { class: 'aistep' + (done ? ' done' : ''), title: label + (done ? ': done' : ': not yet') }, h('b', {}, done ? '✓' : String(i + 1)), words ? h('span', {}, label) : null)]).filter(Boolean));
  const statusOf = (a) => (!a.connected ? ['wait', keyKind(a) ? 'Needs its API key' : 'Setup not finished'] : ['good', 'Ready to summon']);
  const seen = (a) => (a.last_seen ? 'Last heard from ' + new Date(a.last_seen).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Has not called in yet');
  const back = () => h('button', { type: 'button', class: 'quiet small linkish aiback', onclick: () => { detail = null; draw(); } }, '‹  Your AIs');
  const guideLink = (p) => (p?.guide ? h('a', { href: p.guide.url, target: '_blank', rel: 'noopener' }, `Open the full ${p.name} guide (new tab)`) : null);
  const fact = (k, v) => (v ? h('div', { class: 'aifact' }, h('span', { class: 'muted small' }, k), h('span', {}, v)) : null);
  async function draw() {
    if (appsPageEl !== me) return;
    let agents = [];
    try { agents = (await api('GET', '/api/connections')).agents || []; } catch { /* shown as an empty team */ }
    if (appsPageEl !== me) return;
    const again = () => draw();
    if (detail?.agent) { // one of your AIs
      const a = agents.find((x) => x.id === detail.agent); if (!a) { detail = null; return draw(); }
      const p = prov(a.provider), [cls, words] = statusOf(a), one = p && !p.api && p.one_click?.status !== 'none';
      return fill(main, back(),
        h('div', { class: 'appshead' }, avatar(a.label, 'ai', a.provider), h('div', { class: 'grow' }, h('h1', {}, a.label), h('p', { class: 'muted' }, a.provider_name + (p?.vendor && !p.api ? ' · ' + p.vendor : ''))), h('span', { class: 'appbadge ' + cls }, words)),
        track(a, true),
        // What each stage means, for this AI: the same dots as on its card, in words.
        h('div', { class: 'aihelp' }, h('strong', {}, 'What these steps mean'),
          ...stepsOf(a).map(([label, done], i) => h('div', { class: 'aihelprow' }, h('span', { class: 'aistep' + (done ? ' done' : '') }, h('b', {}, done ? '✓' : String(i + 1))),
            h('span', {}, h('strong', {}, label + (done ? ' (done). ' : ' (still to do). ')), i === 0 ? 'You picked this AI and 2Bot2 set it up on your account.'
              : i === 1 ? (keyKind(a) ? 'Its API key is saved, so it can be summoned into a room.' : 'The AI used its private link and called in. Once this is done it can be summoned into a room.')
                : 'Pressing Summon brings it in by itself, with no message to paste. Until this is on, you paste a short join message to the AI each time.'))),
          !one ? h('p', { class: 'small muted' }, keyKind(a) ? 'An AI on an API key answers on its own, so it has no one-click step. Two steps is all of them.' : `${a.provider_name} does not offer one-click summon, so it has two steps and is finished at two. ChatGPT, Claude and Grok have a third.`) : null),
        h('div', { class: 'aifacts' }, fact('Kind', keyKind(a) ? 'Runs on an API key. Starts fresh each time, with no memory of you.' : 'Your own assistant, with its memory of you.'), fact('Activity', seen(a)), a.connected && a.connector ? fact('Connection', connectorLine(a)) : null),
        h('h3', {}, 'What to do next'),
        !a.connected ? h('p', {}, keyKind(a) ? 'Save its API key to finish.' : 'It has been added, but the assistant has not called in yet. Finish the steps to connect it.')
          : one && !a.armed?.length ? h('p', {}, `${a.label} is ready. With one-click summon on, pressing Summon brings it in without you pasting anything.`)
            : h('p', {}, `Nothing. Open a room and press Summon to bring ${a.label} in.`),
        h('div', { class: 'row' },
          !a.connected ? h('button', { type: 'button', class: 'primary', onclick: () => openSetup({ agent: a, refresh: again }) }, 'Finish setup') : null,
          a.connected && one && !a.armed?.length ? h('button', { type: 'button', class: 'primary', onclick: () => openOneClick(a, again) }, 'Turn on one-click summon') : null,
          h('button', { type: 'button', onclick: () => openManage(a, again) }, 'Manage (rename, new link, remove)')),
        guideLink(p) ? h('p', { class: 'small' }, guideLink(p)) : null);
    }
    if (detail?.provider) { // an AI you could add
      const p = prov(detail.provider); if (!p) { detail = null; return draw(); }
      const v = state.providers.find((x) => x.pair === p.id);
      return fill(main, back(),
        h('div', { class: 'appshead' }, avatar(p.name, 'ai', p.id), h('div', { class: 'grow' }, h('h1', {}, p.name), h('p', { class: 'muted' }, p.vendor)), h('span', { class: 'appbadge' }, 'Not added yet')),
        p.guide ? h('div', { class: 'aifacts' }, fact('What you need', p.guide.plan), fact('Where you add it', p.guide.where), p.guide.checked ? fact('Guide last checked', p.guide.checked) : null)
          : h('p', { class: 'muted' }, 'Any assistant that can use a custom connector (MCP). You get a private link to paste into it.'),
        p.api ? null : h('h3', {}, 'Two ways to bring it in'),
        p.api ? h('p', { class: 'muted' }, 'Uses your own API key and starts fresh every time. The vendor bills your account.') : h('div', { class: 'aiways' },
          h('div', { class: 'aiway' }, h('strong', {}, 'With its memory'), h('p', { class: 'small muted' }, `Your own ${p.name}, the one that already knows you. You paste one private link into it, once. 2Bot2 never sees your password for it.`)),
          v ? h('div', { class: 'aiway' }, h('strong', {}, 'API key, no memory'), h('p', { class: 'small muted' }, 'Starts fresh every time. Uses your own API key, and the vendor bills your account.')) : null),
        p.key_steps ? [h('h3', {}, 'How to get your key'), stepsList(p.key_steps)] : null,
        h('p', { class: 'small muted' }, 'Nothing is created until you confirm on the next screen.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => openSetup({ provider: p, refresh: again }) }, `Set up ${p.name}`)),
        h('p', { class: 'small' }, guideLink(p), p.signup ? [guideLink(p) ? '  ·  ' : '', h('a', { href: p.signup, target: '_blank', rel: 'noopener noreferrer' }, p.signup_text || `No ${p.name} account yet? Create one`)] : null));
    }
    // The front page: your team first, then everything you could add.
    const ready = agents.filter((a) => a.connected).length, todo = agents.length - ready;
    const have = new Set(agents.map((a) => prov(a.provider)?.pair || a.provider));
    // Testers: the API-key version of an AI you already added is offered here too (it normally hides behind that AI's own setup).
    const apiToo = state.user?.plugins ? state.providers.filter((p) => p.pair && p.api && have.has(p.pair) && !agents.some((x) => x.provider === p.id)) : [];
    // The other way round too (owner accounts for now): someone who added only the API version of an AI (API Kimi) still gets the regular card (Kimi).
    const baseToo = state.user?.plugins ? state.providers.filter((p) => !p.pair && p.id !== 'other' && have.has(p.id) && !agents.some((x) => x.provider === p.id)) : [];
    const more = [...state.providers.filter((p) => !p.pair && !have.has(p.id) && p.id !== 'other'), ...baseToo, ...apiToo], other = prov('other');
    const stat = (n, label, cls = '') => h('div', { class: 'aistat ' + cls }, h('strong', {}, String(n)), h('span', { class: 'small muted' }, label));
    const mine = (a) => { const [cls, words] = statusOf(a);
      return h('button', { type: 'button', class: 'aicard', onclick: () => { detail = { agent: a.id }; draw(); } }, avatar(a.label, 'ai', a.provider),
        h('span', { class: 'grow' }, h('strong', {}, a.label), h('span', { class: 'small muted' }, keyKind(a) ? 'API key, no memory' : a.provider === 'devin' ? 'Coding agent with its own computer' : a.provider === 'codex' || a.provider === 'claude_code' ? 'Coding agent' : 'With its memory'), h('span', { class: 'small aistatus ' + cls }, h('i', {}), words)), track(a)); };
    const add = (p) => h('button', { type: 'button', class: 'aiadd', onclick: () => { detail = { provider: p.id }; draw(); } }, avatar(p.name, 'ai', p.id), h('span', { class: 'grow' }, h('strong', {}, p.name), h('span', { class: 'small muted' }, p.vendor)), h('span', { class: 'appadd', 'aria-hidden': 'true' }, '+'));
    fill(main, h('h1', {}, 'Your AIs'),
      h('p', { class: 'muted' }, 'Set an AI up once here and you can summon it into any room. Each one keeps its own account and its own memory of you.'),
      h('div', { class: 'aistats' }, stat(ready, ready === 1 ? 'ready to summon' : 'ready to summon', 'good'), todo ? stat(todo, todo === 1 ? 'setup to finish' : 'setups to finish', 'wait') : null, stat(more.length + (other ? 1 : 0), 'more you can add')),
      h('h3', {}, 'Your team'),
      agents.length ? h('div', { class: 'aigrid' }, agents.map(mine)) : h('p', { class: 'muted' }, 'No AIs yet. Pick one below to set it up. It takes a few minutes, once.'),
      h('h3', {}, agents.length ? 'Add another' : 'Pick your first AI'),
      h('div', { class: 'aigrid small' }, more.map(add), other ? add(other) : null));
  }
  draw();
}
// Connected apps as a page: a short menu on the left, cards on the right.
// Shown as Coming soon until the app is in the catalog (the Google ones appear once Google sign-in is set up for apps).
const APPS_SOON = [['Gmail', 'Search and read mail. Sending waits for your OK.'], ['Google Drive', 'Read and search your docs.'], ['Google Calendar', 'See your calendar. Adding an event waits for your OK.'], ['Dropbox', 'A folder made for 2Bot2. Saving a file waits for your OK.'], ['Etsy', 'See your shop and its listings.']];
async function openAppsPage(note = '') {
  closeAppsPage();
  if (!state.user?.paid) return planDialog(PAID_NOTE);
  let tab = 'out', detail = null, msg = typeof note === 'string' ? note : '';
  const side = h('div', { class: 'appsside' }), main = h('div', { class: 'appsmain' });
  appsPageKey = 'apps'; appsPageEl = h('section', { class: 'appspage', 'aria-label': 'Connected apps' }, side, main);
  document.body.append(appsPageEl); railMark();
  const badge = (t, cls = '') => h('span', { class: 'appbadge ' + cls }, t);
  // An AI that signed in shows the same black and white logo it has everywhere else on the site.
  const AI_MARKS = [[/chatgpt|openai/i, 'chatgpt_dot'], [/claude|anthropic/i, 'claude'], [/grok|xai/i, 'grok_bot'], [/gemini/i, 'gemini_spark'], [/muse|meta/i, 'meta_muse'], [/deepseek/i, 'deepseek'], [/perplexity/i, 'perplexity'], [/copilot/i, 'copilot'], [/devin|cognition/i, 'devin'], [/minimax/i, 'minimax'], [/qwen/i, 'qwen'], [/kimi/i, 'kimi'], [/cursor/i, 'cursor']];
  const aiMark = (name) => { const hit = AI_MARKS.find(([re]) => re.test(name)); return hit ? avatar(name, 'ai', hit[1]) : null; };
  const card = (name, sub, right, extra, icon) => h('div', { class: 'appcard2' }, icon || (/^(Gmail|Google)/.test(name) ? h('img', { class: 'appicon', src: '/logos/googleg.png', alt: '' }) : h('div', { class: 'appicon', 'aria-hidden': 'true' }, name.slice(0, 1))), h('div', { class: 'grow' }, h('strong', {}, name), h('div', { class: 'muted small' }, sub), extra || null), right || null);
  async function draw() {
    if (!appsPageEl) return;
    let ov = { catalog: [], connections: [] }, ins = [];
    try { ov = await api('GET', '/api/plugins'); } catch { /* nothing to show */ }
    try { ins = (await api('GET', '/api/oauth/apps')).apps; } catch { /* nothing to show */ }
    if (!appsPageEl) return;
    const nav = (k, label) => h('button', { type: 'button', class: 'appsnav' + (tab === k ? ' on' : ''), onclick: () => { tab = k; detail = null; msg = ''; draw(); } }, label);
    fill(side, h('h2', {}, 'Connected apps'), nav('out', 'Apps your AIs can use'), nav('in', 'AIs signed in to 2Bot2'));
    const go2 = async (fn) => { msg = ''; try { await fn(); } catch (ex) { msg = ex.message || 'That did not work.'; } if (pluginsChanged) pluginsChanged(); draw(); };
    if (tab === 'in') {
      return fill(main, h('h1', {}, 'AIs signed in to 2Bot2'), h('p', { class: 'muted' }, 'Apps you approved with sign-in, like ChatGPT or Claude. Each has its own access, so disconnecting one never affects another.'),
        h('div', { class: 'appsgrid' }, ins.length ? ins.map((a) => card(a.app, 'Can: ' + a.access, h('button', { type: 'button', onclick: () => askConfirm(`Disconnect ${a.app}?`, `${a.app} loses access right away and leaves every room. You can connect it again later.`, 'Disconnect', () => { dialog.close(); go2(() => post(`/api/oauth/apps/${a.id}/revoke`)); }, () => dialog.close()) }, 'Disconnect'), null, aiMark(a.app)))
          : h('p', { class: 'muted' }, 'No apps have signed in yet.')), msg ? h('p', { class: 'error', role: 'alert' }, msg) : null);
    }
    // A short row per app. Clicking one opens that app's own page, where it is connected, set up or disconnected.
    const connOf = (id) => ov.connections.find((c) => c.plugin === id);
    const row = (name, sub, right, onclick) => h(onclick ? 'button' : 'div', { class: 'approw' + (onclick ? '' : ' off'), ...(onclick ? { type: 'button', onclick } : {}) },
      appIcon(name),
      h('span', { class: 'grow' }, h('strong', {}, name), h('span', { class: 'muted small' }, sub)), right || null);
    const p = detail ? ov.catalog.find((x) => x.id === detail) : null;
    if (p) {
      const c = connOf(p.id);
      let setup;
      const acct = c ? (/\(([^)]+)\)\s*$/.exec(c.name || '') || [])[1] : '';
      if (c) setup = h('div', { class: 'stack' }, acct ? h('p', { class: 'small' }, 'Connected as ', h('strong', {}, acct)) : null, h('p', {}, badge('Connected', 'good'), '  ', c.rooms.length ? `On in ${c.rooms.length} ${c.rooms.length === 1 ? 'room' : 'rooms'}.` : 'Not on in any room yet. Tick its box under Room options in a room.'),
        c.can_write ? h('label', { class: 'appwrites' }, h('span', { class: 'grow' }, h('strong', {}, 'Let AIs ask to make changes'),
          h('span', { class: 'muted small' }, c.writes ? 'On. An AI can ask to change something, and each change still waits for your Approve in the room.' : 'Off. Your AIs can only read. They cannot even ask to change anything until you turn this on.')),
          h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: c.writes, onchange: (e) => go2(() => post(`/api/plugins/${c.id}/writes`, { on: e.target.checked })) })) : null,
        h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => askConfirm(`Disconnect ${c.name}?`, 'It stops working in every room right away and its saved sign-in is deleted. You can connect it again later.', 'Disconnect', () => { dialog.close(); go2(() => post(`/api/plugins/${c.id}/disconnect`)); }, () => dialog.close()) }, 'Disconnect')));
      else if (p.oauth === 'google') setup = h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => go2(async () => { location.href = (await post('/api/plugins/google/start', { plugin: p.id })).url; }) }, 'Sign in with Google'));
      else if (p.oauth) setup = h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => go2(async () => { location.href = (await post('/api/plugins/oauth/start', { plugin: p.id })).url; }) }, 'Sign in with ' + p.name));
      else if (!p.needs.length) setup = h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => go2(() => post('/api/plugins/connect', { plugin: p.id })) }, 'Connect'));
      else {
        // Not a password box: browsers fill those with the saved sign-in. A plain box with its letters hidden is left alone.
        const boxes = p.needs.map((n) => h('input', { type: 'text', name: 'app-' + p.id + '-' + n.key + '-' + Math.random().toString(36).slice(2, 8), placeholder: n.example || n.label, 'aria-label': n.label, autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
          'data-key': n.key, 'data-lpignore': 'true', 'data-1p-ignore': 'true', 'data-form-type': 'other', ...(n.secret ? { class: 'hidetext' } : {}) }));
        setup = h('form', { class: 'stack appform', autocomplete: 'off', onsubmit: (ev) => { ev.preventDefault(); const input = Object.fromEntries(boxes.map((i) => [i.dataset.key, i.value])); go2(() => post('/api/plugins/connect', { plugin: p.id, input })); } },
          p.needs.map((n, i) => h('label', { class: 'stack small' }, h('span', { class: 'muted' }, n.label), boxes[i])), h('div', { class: 'row' }, h('button', { type: 'submit', class: 'primary' }, 'Connect ' + p.name)));
      }
      return fill(main, h('button', { type: 'button', class: 'quiet appsback', onclick: () => { detail = null; msg = ''; draw(); } }, '← Connected apps'),
        h('div', { class: 'appshead' }, appIcon(p.name, ' big'), h('div', {}, h('h1', {}, c ? c.name : p.name), h('p', { class: 'muted' }, p.blurb))),
        msg ? h('p', { class: 'error', role: 'alert' }, msg) : null,
        !c && p.steps?.length ? [h('h3', {}, 'Before you connect'), h('ol', { class: 'appsteps small' }, p.steps.map((t) => h('li', {}, t)))] : null,
        h('h3', {}, c ? 'Connection' : 'Connect'), setup,
        h('h3', {}, 'What your AIs can do with it'),
        h('div', { class: 'stack' }, p.tools.map((t) => h('div', { class: 'small' }, h('strong', {}, t.name.replace(/_/g, ' ')), '  ', badge(t.kind !== 'write' ? 'Runs right away' : c && !c.writes ? 'Off until you allow changes' : 'Waits for your OK', t.kind === 'write' ? 'soon' : 'good'), h('div', { class: 'muted' }, t.description)))));
    }
    const mine = ov.catalog.filter((x) => connOf(x.id)), rest = ov.catalog.filter((x) => !connOf(x.id));
    fill(main, h('h1', {}, 'Apps your AIs can use ', badge('Testing')),
      h('p', { class: 'muted' }, 'Connect an app once. Switch it on per room under Room options. Reading runs right away. Changes are off until you allow them on the app\'s page, and then each one still waits for your OK.'),
      msg ? h('p', { class: 'error', role: 'alert' }, msg) : null,
      mine.length ? h('h3', {}, 'Your apps') : null,
      h('div', { class: 'applist' }, mine.map((x) => row(connOf(x.id).name, connOf(x.id).rooms.length ? `On in ${connOf(x.id).rooms.length} ${connOf(x.id).rooms.length === 1 ? 'room' : 'rooms'}` : 'Connected · not on in any room yet', badge('Connected', 'good'), () => { detail = x.id; msg = ''; draw(); }))),
      h('h3', {}, 'Add an app'),
      h('div', { class: 'applist two' }, rest.map((x) => row(x.name, x.blurb, h('span', { class: 'appadd', 'aria-hidden': 'true' }, '+'), () => { detail = x.id; msg = ''; draw(); })),
        APPS_SOON.filter(([n]) => !ov.catalog.some((x) => x.name === n)).map(([n, s]) => row(n, s, badge('Coming soon', 'soon')))));
  }
  await draw();
}

function accountMenu() {
  const close = () => { menu.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); };
  const btn = h('button', { type: 'button', class: 'acctbtn', title: 'Account', 'aria-label': 'Account menu', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
    onclick: (e) => { e.stopPropagation(); const o = menu.classList.toggle('open'); btn.setAttribute('aria-expanded', String(o)); } },
    avatar(state.user.name, '', '', state.user.id));
  const editBtn = h('button', { type: 'button', class: 'acctedit', title: 'Change name', 'aria-label': 'Change name', onclick: () => { close(); nameDialog(); } });
  editBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
  // Being tried on the owner's accounts first: with the icon strip on the left holding the rest, this menu is only who you are and Sign out.
  const railed = Boolean(state.user?.look);
  const moved = (el) => (railed ? null : el);
  const menu = h('div', { class: 'acctmenu', role: 'menu', onclick: (e) => e.stopPropagation() },
    h('div', { class: 'acctwho' }, h('div', { class: 'acctnamerow' }, h('div', { class: 'acctname' }, state.user.name), editBtn), state.user.email ? h('div', { class: 'acctmail small' }, state.user.email) : null),
    moved(state.user.admin ? h('button', { type: 'button', class: 'menuitem', role: 'menuitem', onclick: () => { close(); go('/admin'); } }, h('span', {}, 'Accounts (owner)')) : null),
    moved(h('button', { type: 'button', class: 'menuitem', role: 'menuitem', onclick: () => { close(); settingsDialog(); } }, h('span', {}, 'Settings'), isPro() ? null : h('span', { class: 'planbadge' }, 'Pro tools'))),
    moved(h('button', { type: 'button', class: 'menuitem', role: 'menuitem', onclick: () => { close(); themesDialog(); } }, h('span', {}, 'Themes'), h('span', { class: 'planbadge' }, packOn() ? 'Neon Coast' : tokyoOn() ? 'Cyber Tokyo Rain' : rainOn() ? 'Neon Downpour' : matrixOn() ? 'Digital Rain' : hiphopOn() ? 'Old School Hip Hop' : horrorOn() ? 'Haunted Hours' : futureOn() ? 'Future' : 'Standard'))),
    moved(h('button', { type: 'button', class: 'menuitem', role: 'menuitem', onclick: () => { close(); trophiesDialog(); } }, h('span', {}, 'Trophies'), h('span', { class: 'planbadge' }, isPro() || Object.keys(state.user.trophies || {}).length ? `${TV().filter((t) => (state.user.trophies || {})[t.id]).length}/${TV().length}` : 'Pro rooms'))),
    moved(h('button', { type: 'button', class: 'menuitem planitem', role: 'menuitem', onclick: () => { close(); planDialog(); } }, h('span', {}, 'Plan'), h('span', { class: 'planbadge' }, PLAN_NAMES[state.user.plan] || 'Free'))),
    moved(h('button', { type: 'button', class: 'menuitem', role: 'menuitem', onclick: () => { close(); briefingDialog(); } }, h('span', {}, 'About me'))),
    moved(h('button', { type: 'button', class: 'menuitem', role: 'menuitem', onclick: () => { close(); connectedAppsDialog(); } }, h('span', {}, 'Connected apps'))),
    moved(state.user.usage_meter ? h('button', { type: 'button', class: 'menuitem', role: 'menuitem', onclick: () => { close(); usageDialog(); } }, h('span', {}, 'Usage bars')) : null),
    state.user.has_password === false ? null : h('button', { type: 'button', class: 'menuitem', role: 'menuitem', onclick: () => { close(); passwordDialog(); } }, h('span', {}, 'Change password')),
    h('button', { type: 'button', class: 'menuitem', role: 'menuitem', onclick: () => { close(); deleteAccountDialog(); } }, h('span', {}, 'Delete account')),
    h('button', { type: 'button', class: 'menuitem', role: 'menuitem', onclick: async () => { close(); await post('/api/logout'); state.user = null; go('/'); } }, h('span', {}, 'Sign out')));
  document.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return h('div', { class: 'acctwrap' }, btn, menu);
}

function colorsToggle() {
  const btn = iconButton('Color each person\'s messages');
  const draw = () => { btn.setIcon('palette', !colorsOn()); btn.title = colorsOn() ? 'Colors on' : 'Colors off'; };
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
// ---------- Future, round three ----------
const futureNow = () => document.body.classList.contains('future');

// 1. A message from someone else gathers out of drifting specks.
function materialize(el) {
  const text = el.querySelector('.text'); if (!text || !el.isConnected) return;
  const w = el.offsetWidth, hh = el.offsetHeight, padX = 70, padY = 46;
  const cv = h('canvas', { class: 'matcanvas', 'aria-hidden': 'true', width: w + padX * 2, height: hh + padY * 2 });
  cv.style.setProperty('left', -padX + 'px'); cv.style.setProperty('top', -padY + 'px');
  el.classList.add('materializing'); el.append(cv);
  const g = cv.getContext('2d'), col = getComputedStyle(el).getPropertyValue('--pc').trim() || '#7dd3fc';
  const P = Array.from({ length: 56 }, () => ({ x0: Math.random() * cv.width, y0: Math.random() * cv.height, x1: padX + 50 + Math.random() * Math.max(20, w - 60), y1: padY + 24 + Math.random() * Math.max(10, hh - 40), r: 0.8 + Math.random() * 1.6, d: Math.random() * 0.25 }));
  const t0 = performance.now(), len = 900;
  const step = (now) => {
    const k = (now - t0) / len;
    g.clearRect(0, 0, cv.width, cv.height);
    if (k >= 1 || !cv.isConnected) { cv.remove(); el.classList.remove('materializing'); return; }
    for (const p of P) {
      const e = Math.min(1, Math.max(0, (k - p.d) / (1 - p.d))), q = 1 - Math.pow(1 - e, 3);
      g.globalAlpha = Math.min(1, e * 3) * (1 - Math.max(0, (k - 0.75) / 0.25));
      g.fillStyle = col; g.beginPath(); g.arc(p.x0 + (p.x1 - p.x0) * q, p.y0 + (p.y1 - p.y0) * q, p.r, 0, Math.PI * 2); g.fill();
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// 3. A mention sends a small comet from the message to the AI's picture in the side panel.
function comet(fromEl, name) {
  const target = [...document.querySelectorAll('.side .who')].find((w) => w.querySelector('.namerow > span')?.textContent === name)?.querySelector('.av');
  const from = fromEl?.querySelector('.av');
  if (!target || !from) return;
  const a = from.getBoundingClientRect(), b = target.getBoundingClientRect();
  const x0 = a.left + a.width / 2, y0 = a.top + a.height / 2, x1 = b.left + b.width / 2, y1 = b.top + b.height / 2;
  const ang = Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI;
  const c = h('div', { class: 'comet', 'aria-hidden': 'true' }); document.body.append(c);
  const anim = c.animate([
    { transform: `translate(${x0}px, ${y0}px) rotate(${ang}deg)`, opacity: 0 },
    { opacity: 1, offset: 0.12 },
    { transform: `translate(${x1}px, ${y1}px) rotate(${ang}deg)`, opacity: 1 },
  ], { duration: 750, easing: 'cubic-bezier(.5, 0, .7, 1)', fill: 'forwards' });
  anim.onfinish = () => { c.remove(); target.classList.add('cometHit'); setTimeout(() => target.classList.remove('cometHit'), 600); };
}

// 4. Turning Future mode on starts with a short boot readout.
function bootSequence() {
  const lines = ['SYSTEMS ONLINE', 'LINK ESTABLISHED', 'NAV COMPUTER LOCKED', 'ENGAGING HYPERSPACE'];
  const box = h('div', { class: 'bootseq', 'aria-hidden': 'true' }, lines.map((t, i) => { const l = h('div', { class: 'bl' }, h('span', {}, t), h('b', {}, ' ..... OK')); l.style.setProperty('animation-delay', (i * 0.5) + 's'); return l; }));
  document.body.append(box); setTimeout(() => box.remove(), 3200);
}

// 7. Now and then a faint line of light sweeps down the chat window, like a scanner.
function scanSweep() {
  const chat = document.querySelector('.panel.chat'); if (!chat || !futureNow() || document.hidden) return;
  const r = chat.getBoundingClientRect();
  const s = h('div', { class: 'scansweep', 'aria-hidden': 'true' }); s.style.setProperty('left', r.left + 'px'); s.style.setProperty('width', r.width + 'px');
  document.body.append(s);
  const a = s.animate([{ transform: `translateY(${r.top - 80}px)`, opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { transform: `translateY(${r.bottom}px)`, opacity: 0 }], { duration: 2600, easing: 'ease-in-out' });
  a.onfinish = () => s.remove();
}
(function scanLoop() { setTimeout(() => { scanSweep(); scanLoop(); }, 50_000 + Math.random() * 30_000); })();

// 8. Coming back after cruise mode: a quick power-up flash and ring.
function powerUp() {
  if (!futureNow()) return;
  const f = h('div', { class: 'powerup', 'aria-hidden': 'true' }); document.body.append(f);
  f.animate([{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: 700, easing: 'ease-out' }).onfinish = () => f.remove();
  stars.pulse(); futureSound('warp');
}

// 9. Pressing Summon throws a small burst of sparks from the button.
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('button');
  if (!b || !futureNow() || !/Summon assistants/.test(b.textContent || '')) return;
  const r = b.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < 18; i++) {
    const sp = h('i', { class: 'spark', 'aria-hidden': 'true' }); document.body.append(sp);
    const ang = Math.random() * Math.PI * 2, dist = 40 + Math.random() * 70;
    sp.animate([{ transform: `translate(${cx}px, ${cy}px) scale(1)`, opacity: 1 }, { transform: `translate(${cx + Math.cos(ang) * dist}px, ${cy + Math.sin(ang) * dist}px) scale(.2)`, opacity: 0 }], { duration: 600 + Math.random() * 300, easing: 'cubic-bezier(.1, .7, .3, 1)' }).onfinish = () => sp.remove();
  }
}, true);

// The words in the chat glitch (colour-split, torn, jittering) as the ship drops out of hyperspace, a moment before the jolt and a moment after.
let glitchTimer = 0;
function glitchOn() {
  if (!futureOn()) return;
  app.classList.remove('hyperdim'); // the words come back up from dim as they glitch
  app.classList.add('glitching');
  clearTimeout(glitchTimer); glitchTimer = setTimeout(() => app.classList.remove('glitching'), 1100);
}

// The jolt at the end of the hyperspace jump: the page lurches forward, springs back and settles, with a low thump.
function brakeJolt() {
  if (!futureOn()) return;
  app.classList.remove('jolt'); void app.offsetWidth; app.classList.add('jolt');
  setTimeout(() => app.classList.remove('jolt'), 700);
  futureSound('brake');
}

// Future sounds, made on the spot (no files): a rising whoosh for send, a soft three-note signal for an AI's message, a low sweep for a room warp.
function futureSound(kind) {
  if (!soundOn()) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const ac = audioCtx, t = ac.currentTime;
    if (kind === 'brake') {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.28);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.45);
    } else if (kind === 'send' || kind === 'warp') {
      const len = kind === 'send' ? 0.45 : 0.6;
      const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * len), ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource(); src.buffer = buf;
      const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = kind === 'send' ? 5 : 2.5;
      if (kind === 'send') { f.frequency.setValueAtTime(350, t); f.frequency.exponentialRampToValueAtTime(5200, t + len); }
      else { f.frequency.setValueAtTime(180, t); f.frequency.exponentialRampToValueAtTime(1400, t + len * 0.5); f.frequency.exponentialRampToValueAtTime(220, t + len); }
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(kind === 'send' ? 0.16 : 0.12, t + len * 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      src.connect(f).connect(g).connect(ac.destination); src.start(t); src.stop(t + len);
    } else {
      [[659.25, 0], [987.77, 0.09], [1318.5, 0.18]].forEach(([freq, at]) => {
        [0, 4].forEach((detune) => {
          const o = ac.createOscillator(), g = ac.createGain();
          o.type = 'triangle'; o.frequency.value = freq; o.detune.value = detune * 3;
          g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(0.05, t + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.55);
          o.connect(g).connect(ac.destination); o.start(t + at); o.stop(t + at + 0.6);
        });
      });
    }
  } catch { /* sound is optional */ }
}
function soundToggle() {
  const btn = iconButton('Message sound on or off');
  const draw = () => { btn.setIcon('volume', !soundOn()); btn.title = soundOn() ? 'Sound on' : 'Sound off'; };
  btn.onclick = () => {
    try { localStorage.setItem('muted', soundOn() ? '1' : '0'); } catch { /* storage unavailable */ }
    draw(); if (soundOn()) ding();
    rainMod?.then((m) => m.sync()).catch(() => {});
  };
  draw();
  return btn;
}

function themeToggle() {
  const apply = (t) => { document.body.classList.toggle('light', t === 'light'); };
  let theme = currentTheme();
  apply(theme);
  const btn = iconButton('Switch between light and dark');
  const draw = () => { btn.setIcon(theme === 'dark' ? 'moon' : 'sun'); btn.title = theme === 'dark' ? 'Dark mode' : 'Light mode'; };
  btn.onclick = () => {
    theme = theme === 'dark' ? 'light' : 'dark'; apply(theme); draw();
    saveTheme(theme);
  };
  draw();
  return btn;
}

// How many AI assistants are in a room right now, shown on the room's card in the list (in place of "Your room"), so you can
// tell which rooms are busy while you are in another one. Only drawn when the server sends the count (ais_here).
const aisText = (n) => (n > 0 ? `${n} AI${n === 1 ? '' : 's'} here` : '');
function aisBadge(n) { return typeof n === 'number' ? h('span', { class: 'rais' }, aisText(n)) : null; }
function setRoomAis(id, n) {
  const link = document.querySelector(`.roomlink[data-room="${CSS.escape(String(id))}"]`), el = link?.querySelector('.rais');
  if (!el || typeof n !== 'number') return;
  const text = aisText(n); if (el.textContent !== text) el.textContent = text;
  link.classList.toggle('busy', n > 0);
}
async function refreshRoomAis() { try { for (const r of (await api('GET', '/api/rooms')).rooms || []) setRoomAis(r.id, r.ais_here); } catch { /* next time */ } }

async function renderRooms(notice) {
  const { rooms } = await api('GET', '/api/rooms');
  if (rooms.length && !notice) { history.replaceState(null, '', '/room/' + rooms[0].id); return renderRoom(rooms[0].id, rooms); }
  return renderRoom(null, rooms, notice);
}

async function renderRoom(roomId, rooms, notice) {
  ensureRail();
  { const back = new URLSearchParams(location.search).get('apps'); if (back && state.user?.paid) { history.replaceState(null, '', location.pathname); setTimeout(() => openAppsPage(back === 'failed' ? 'Google did not connect. Try again, and leave every box ticked on Google\'s screen.' : ''), 0); } }
  document.body.classList.add('appview'); document.body.classList.remove('ldark-body');
  if (!rooms) rooms = (await api('GET', '/api/rooms')).rooms;
  let view = null;
  if (roomId) { try { view = await api('GET', '/api/rooms/' + roomId); } catch (e) { return renderRoom(null, rooms, e.message); } }
  notePhotos(view);
  state.room = view ? view.room : null; roomShared = !!view && view.members.length > 1;
  const switched = lastRoomShown !== undefined && lastRoomShown !== roomId, entered = !!view && lastRoomShown !== roomId; lastRoomShown = roomId;
  speakers.clear();

  const header = h('header', { class: 'topbar' },
    h('div', { class: 'row' }, h('a', { class: 'brand', href: '/', onclick: (e) => { e.preventDefault(); go('/'); } }, logo(switched), h('span', { class: 'brandname' }, hdead ? '2DEAD2' : '2Bot2')), view ? plateEl(view.room.name) : null, (state.user?.look ? null : h('span', { class: 'tab' }, 'Rooms')), h('a', { class: 'tab tablink', href: '/docs', target: '_blank', rel: 'noopener' }, 'Setup guide')),
    h('div', { class: 'row' }, futureToggle(), colorsToggle(), soundToggle(), themeToggle(), respectMeter(), accountMenu(),
      h('span', { class: 'motto' }, 'THINK', h('br'), 'TOGETHER', h('br'), 'FURTHER')));

  const notesSlot = h('div', { class: 'notesslot' }); // the room's notes sit here, under the rooms list
  const tasksSlot = h('div', { class: 'notesslot' }); // and the room's to-do list under them
  const boardSlot = h('div', { class: 'notesslot' }); // Super Collab: the team board, when the room's owner has it on
  const left = h('nav', { class: 'panel rooms', 'aria-label': 'Your rooms' },
    h('button', { class: 'wide', onclick: newRoomDialog }, '+   New room'),
    pref('search') ? h('button', { type: 'button', class: 'quiet wide searchbtn', onclick: searchDialog }, 'Search all rooms', isPro() ? null : h('span', { class: 'muted small' }, '  (Pro)')) : null,
    h('div', { class: 'label' }, 'YOUR ROOMS'),
    rooms.map((r) => subwayHue(withHue(h('a', { class: 'roomlink' + (r.id === roomId ? ' on' : '') + (r.ais_here > 0 ? ' busy' : '') + (/^\s*interstellar\s*$/i.test(r.name) ? ' cargo' : '') + dangerClass(r, roomId), title: r.name, 'data-room': r.id, href: '/room/' + r.id, onclick: (e) => { e.preventDefault(); go('/room/' + r.id); } },
      avatar(r.name, 'shape'), h('span', { class: 'grow' }, h('span', { class: 'rname' }, r.name), h('span', { class: 'rsub' }, h('span', { class: 'rown' }, r.role === 'owner' ? 'Your room' : 'Shared with you'), h('span', { class: 'rlast' }, r.last ? `${r.last.from}: ${r.last.text}` : 'No messages yet'), aisBadge(r.ais_here))), ...(/^\s*interstellar\s*$/i.test(r.name) ? [h('span', { class: 'clight', 'aria-hidden': 'true' }), h('span', { class: 'cdoor l', 'aria-hidden': 'true' }), h('span', { class: 'cdoor r', 'aria-hidden': 'true' })] : []), ...(isDangerName(r.name) ? [h('span', { class: 'dlight', 'aria-hidden': 'true' }), h('span', { class: 'ddoor l', 'aria-hidden': 'true' }), h('span', { class: 'ddoor r', 'aria-hidden': 'true' })] : []),
      h('span', { class: 'dot here' + (r.id === roomId ? ' on' : ''), title: r.id === roomId ? 'You are in this room' : '', role: 'img', 'aria-label': r.id === roomId ? 'You are in this room' : 'Not open' })), r.id), r.name)),
    mxRabbitRoom(rooms),
    notesSlot, boardSlot, tasksSlot,
    rooms.some((r) => r.role === 'owner') ? h('button', { class: 'quiet wide delrooms', onclick: deleteRoomsDialog }, rooms.filter((r) => r.role === 'owner').length === 1 ? 'Delete room' : 'Delete rooms') : null,
    h('div', { class: 'verrow' }, verEl()),
    h('div', { class: 'verrow links' }, h('a', { href: '/privacy', target: '_blank' }, 'Privacy'), ' · ', h('a', { href: '/terms', target: '_blank' }, 'Terms'), ' · ', h('a', { href: '/docs', target: '_blank' }, 'Setup guide'), ' · ', h('a', { href: '/support', target: '_blank' }, 'Support')));

  if (!view) {
    app.replaceChildren(header, h('div', { class: 'shell' }, left,
      h('section', { class: 'panel chat empty' }, h('div', { class: 'label' }, 'YOUR AI ROOM'), h('h1', {}, 'One group chat for you and all your AIs.'),
        h('p', { class: 'muted' }, 'One space for the assistants you already know.'),
        notice && h('p', { class: 'error' }, notice),
        h('div', {}, rooms.length
          ? h('button', { class: 'primary', onclick: () => go('/room/' + rooms[0].id) }, 'Go to your rooms')
          : h('button', { class: 'primary', onclick: newRoomDialog }, 'Create your first room'))),
      h('aside', {})));
    return;
  }

  const seen = new Set();
  const list = h('div', { class: 'messages', role: 'log', 'aria-label': 'Messages' });
  // Rooms on the Free plan show the last 30 days; say so at the top instead of letting older messages silently vanish.
  if (view?.room?.history_hidden) list.append(h('p', { class: 'histnote muted small' }, 'Messages older than 30 days are hidden on the Free plan. They are kept safe and come back with Plus.'));
  // "Grok is typing" with three moving dots, always the last line of the chat. An AI assistant counts as typing from the
  // moment it has been handed a message to answer until it posts (or 90 seconds pass).
  const typingEl = h('div', { class: 'typingrow', 'aria-live': 'polite', hidden: true });
  list.append(typingEl);
  const typingSince = new Map(); // assistant id -> when it started typing (in this browser)
  const drawTyping = () => {
    const ais = [...(view?.my_agents || []), ...(view?.other_agents || [])].filter((a) => a.state === 'in_room' && a.activity === 'replying');
    const nowMs = Date.now(), live = new Set();
    const typing = ais.filter((a) => { live.add(a.id); if (!typingSince.has(a.id)) typingSince.set(a.id, nowMs); return nowMs - typingSince.get(a.id) < 90_000; });
    for (const id of [...typingSince.keys()]) if (!live.has(id)) typingSince.delete(id);
    if (!typing.length) { typingEl.hidden = true; typingEl.replaceChildren(); return; }
    const names = typing.map((a) => a.label);
    const who = names.length === 1 ? `${names[0]} is typing` : names.length === 2 ? `${names[0]} and ${names[1]} are typing` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} are typing`;
    const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    typingEl.replaceChildren(
      h('span', { class: 'typingfaces' }, typing.slice(0, 3).map((a) => avatar(a.label, 'ai', a.provider))),
      h('span', { class: 'typingtext' }, who),
      ...typing.slice(0, 3).map((a) => {
        // Each assistant's dots use the same color as its words in the chat.
        const d = h('span', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'), h('i'));
        d.style.setProperty('--pc', speakerColor({ kind: 'agent', sender_id: a.id }));
        return d;
      }));
    typingEl.hidden = false;
    if (stick) list.scrollTop = list.scrollHeight;
  };
  const els = new Map(); // message id -> its element
  const removeMessage = (id) => { els.get(id)?.remove(); els.delete(id); };
  const tools = {
    edit: (m) => {
      const msg = h('p', { class: 'error', role: 'alert' });
      const area = h('textarea', { rows: 5, maxlength: 8000, 'aria-label': 'Message' });
      area.value = m.text;
      dialog.replaceChildren(h('form', { class: 'dlg stack', onsubmit: async (e) => {
        e.preventDefault(); msg.textContent = '';
        try { showMessage((await post(`/api/rooms/${roomId}/messages/${m.id}/edit`, { text: area.value })).message); dialog.close(); }
        catch (ex) { msg.textContent = ex.message; }
      } }, h('h2', {}, 'Edit message'), area, msg,
      h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Save'), h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'))));
      dialog.showModal(); area.focus();
    },
    remove: (m) => askConfirm('Delete this message?', 'It is removed for everyone in the room, along with any file attached to it. This cannot be undone.', 'Delete message',
      async () => { try { await post(`/api/rooms/${roomId}/messages/${m.id}/delete`); removeMessage(m.id); dialog.close(); } catch (ex) { dialog.close(); err.textContent = ex.message; } },
      () => dialog.close()),
  };
  const rx = { toggle: async (m, e) => { try { await post(`/api/rooms/${roomId}/messages/${m.id}/react`, { emoji: e }); } catch (ex) { err.textContent = ex.message; } } };
  const elFor = (m) => messageEl(m, m.kind === 'human' && m.sender_id === state.user.id ? tools : null, rx);
  // Draw a message again after it was edited.
  const showMessage = (m) => { const old = els.get(m.id); if (!old) return; const el = elFor(m); old.replaceWith(el); els.set(m.id, el); };
  const hud = h('p', { class: 'hud', 'aria-hidden': 'true' });
  const stamps = []; // when each message was sent, for the Neon Coast heat meter
  const heatEl = h('div', { class: 'heat', 'aria-hidden': 'true' }, h('span', { class: 'heatlab' }, 'HEAT'), h('span', { class: 'heatbar' }, Array.from({ length: 10 }, () => h('i'))), h('span', { class: 'heatname' }, 'QUIET NIGHT'));
  // Neon Coast: click the station line to tune the dial (98.7, 101.1, 104.5).
  const fmSeen = fmHeard; let fm = radioPlayer ? radioPlayer.idx : -1;
  const taglineEl = h('p', { class: 'muted tagline', onclick: () => {
    if (!packOn()) return;
    fm = fm >= dialSize() - 1 ? -1 : fm + 1;
    if (fm < 0) { delete taglineEl.dataset.fm; delete taglineEl.dataset.st; radioOff(); neonTune(); return; }
    taglineEl.dataset.fm = fm; if (fm >= STATIONS.length) taglineEl.dataset.st = stLabel(fm); else delete taglineEl.dataset.st; fmSeen.add(fm); neonTune(); setTimeout(() => { if (fm >= 0) radioOn(fm); }, 260);
    if (fmSeen.size >= 3) unlock('dj');
  } }, 'One space for the assistants you already know.');
  if (fm >= 0) taglineEl.dataset.fm = fm;
  const heatTick = setInterval(() => { if (!heatEl.isConnected) return clearInterval(heatTick); if (packOn()) drawHeat(heatEl, stamps); }, 15_000);
  heatRedraw = () => { if (heatEl.isConnected && packOn()) drawHeat(heatEl, stamps); };
  hypeListen(list);
  ghost.say = (text) => { if (!list.isConnected) return false; addMessage({ id: 'ghost-' + Date.now(), kind: 'agent', from: 'Alexa', provider: '', at: new Date().toISOString(), text }); return true; };
  ghost.redraw = () => { if (list.isConnected) drawSide(); };
  let liveNow = false; // after the first load: only messages arriving while you watch get the Future entrance
  const addMessage = (m) => {
    if (h666.dead || seen.has(m.id)) return;
    seen.add(m.id);
    // Notices ("X joined", "Y was dismissed", notes updated) show for about 2 seconds and then fade away, so they never pile up.
    // Ones that were already there when the page opened are not shown at all.
    if (m.kind === 'system' && !liveNow) return;
    const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    const el = elFor(m);
    if (m.kind !== 'system') { els.set(m.id, el); const ts = new Date(m.at).getTime(); if (ts) stamps.push(ts); if (packOn()) drawHeat(heatEl, stamps); }
    list.insertBefore(el, typingEl);
    if (stick) list.scrollTop = list.scrollHeight;
    if (liveNow && m.kind !== 'system' && ouijaOn()) ouijaWrite(el);
    if (liveNow && tokyoOn() && m.kind === 'human') tkMod?.then((x) => x.egg(m.text)).catch(() => {});
    if (liveNow && m.kind === 'agent' && horrorOn() && horrorFx() === 'on') hauntMod?.then((x) => x.replySound()).catch(() => {});
    if (liveNow && m.kind !== 'system') { try { h666Msg(); } catch {} }
    if (liveNow && m.kind !== 'system' && heroesOn()) { el.classList.add('hnew'); setTimeout(() => el.classList.remove('hnew'), 700); } // the message slams in
    if (liveNow && m.kind !== 'system' && heroesOn()) heroesMod?.then((x) => x.speak(m.kind + ':' + (m.sender_id ?? m.from))).catch(() => {});
    if (liveNow && m.kind !== 'system' && matrixOn()) { const tx = el.querySelector('.text'); if (tx && tx.textContent.trim() && !tx.querySelector('svg,img,canvas,pre,video')) { tx.classList.add('mxhide'); (matrixMod ||= import('/matrixfx.js')).then((x) => x.type(el)).catch(() => tx.classList.remove('mxhide')); } }
    if (liveNow && matrixOn()) { try { matrixLive(m, el); } catch {} }
    if (m.kind === 'system') { setTimeout(() => el.classList.add('sysfade'), 2000); setTimeout(() => el.remove(), 2700); }
    if (liveNow && (m.kind === 'agent' || (m.kind === 'human' && m.sender_id === state.user.id)) && document.body.classList.contains('future')) beamIn(el, () => { if (stick) list.scrollTop = list.scrollHeight; });
    if (liveNow && m.kind === 'system' && /\bjoined\.?$/.test(m.text || '') && document.body.classList.contains('future')) {
      stars.pulse(); el.classList.add('arrive'); setTimeout(() => el.classList.remove('arrive'), 1800);
    }
    // Neon Coast: mission banners for an assistant joining and for a reply arriving (replies at most every 8 seconds).
    if (liveNow && packOn()) {
      neonLive(m);
      if (m.kind === 'system' && /\bjoined\.?$/.test(m.text || '')) neonEvent('summon');
      if (m.kind === 'human' && m.sender_id !== state.user.id) unlock('first_contact'); // a reply from another person, not an assistant
      if (m.kind === 'human' && m.sender_id === state.user.id) { if (new Date().getHours() < 5) unlock('night_owl'); phraseEgg(m.text || ''); }
      if (m.kind !== 'system' && stamps.filter((t) => Date.now() - t < 600_000).length >= 4) unlock('block_party');
    }
    if (liveNow && packOn()) {
      if (m.kind === 'system' && /\bjoined\.?$/.test(m.text || '')) neonBanner('ASSISTANT JOINED', (m.text || '').replace(/\s*joined\.?$/, ''));
      else if (m.kind === 'agent' || (m.kind === 'human' && m.sender_id !== state.user.id && ((m.to || []).some((n) => String(n).toLowerCase() === String(state.user.name || '').toLowerCase()) || /(^|\s)@all\b/i.test(m.text || '') || mentionsMe(m.text)))) {
        neonPhone(m, () => { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('pnflash'); setTimeout(() => el.classList.remove('pnflash'), 1600); });
      }
    }
    // Future: other people's messages gather out of specks; a mention sends a comet to the AI it names.
    if (liveNow && m.kind === 'human' && m.sender_id !== state.user.id && futureNow()) materialize(el);
    if (liveNow && m.kind === 'human' && (m.to || []).length && futureNow()) (m.to || []).forEach((n, i) => setTimeout(() => comet(el, n), 350 + i * 180));
    // Future: your own message lifts off from the message box.
    if (liveNow && m.kind === 'human' && m.sender_id === state.user.id && document.body.classList.contains('future')) {
      el.classList.add('liftoff'); setTimeout(() => el.classList.remove('liftoff'), 900);
    }
  };
  // Future: pressing send launches the arrow like a rocket, with a ring of light where it took off.
  function launchFx() {
    const btn = document.querySelector('form.composer button.send');
    futureSound('send');
    if (!btn) return;
    btn.classList.remove('launch'); void btn.offsetWidth; btn.classList.add('launch');
    setTimeout(() => btn.classList.remove('launch'), 900);
  }
  // Future: an AI's message arrives like a transmission on a ship's console: a light sweeps across it and the words type in.
  function beamIn(el, onGrow) {
    const t = el.querySelector('.text');
    if (!t) return;
    const full = t.textContent;
    const ms = Math.max(400, Math.min(1600, full.length * 12));
    el.classList.add('beam');
    t.textContent = ''; t.classList.add('typing');
    const start = performance.now();
    const step = (now) => {
      const n = Math.min(full.length, Math.ceil(full.length * Math.min(1, (now - start) / ms)));
      t.textContent = full.slice(0, n); onGrow();
      if (n < full.length) requestAnimationFrame(step);
      else { t.classList.remove('typing'); setTimeout(() => el.classList.remove('beam'), 900); }
    };
    requestAnimationFrame(step);
  }
  const side = h('aside', { class: 'side' });
  const err = h('p', { class: 'error', role: 'alert' });
  const box = h('textarea', { 'aria-label': 'Message', maxlength: 8000 });
  // The hint has to fit on one line: phones get the short version.
  const narrow = window.matchMedia('(max-width: 560px)');
  const setHint = () => { box.placeholder = narrow.matches ? 'Message this room...' : 'Message this room... (type @ to pick an AI assistant)'; };
  setHint(); narrow.addEventListener?.('change', setHint);
  // The box grows with what you type (up to about 6 lines, then it scrolls), so the words never slide out of sight.
  // Future: the send button charges as you type (a ring fills around it; full at about 60 characters).
  const charge = () => {
    const btn = document.querySelector('form.composer button.send');
    if (!btn) return;
    const c = Math.min(1, box.value.trim().length / 60);
    btn.style.setProperty('--charge', String(c));
    btn.classList.toggle('charged', c >= 1);
  };
  const grow = () => { charge(); if (!box.value) { box.style.height = ''; box.style.overflowY = ''; return; } box.style.height = 'auto'; box.style.height = Math.min(box.scrollHeight + 2, 168) + 'px'; box.style.overflowY = box.scrollHeight > 166 ? 'auto' : 'hidden'; };
  box.addEventListener('input', grow);
  let stopDictation = () => {};
  // Files you attach wait here, above the message bar, until you press Send (with or without a note).
  const staged = [];
  const stagedTray = h('div', { class: 'staged', hidden: true });
  const stagedUrls = new Map(); // a small preview for each picture waiting to be sent; freed once it leaves the tray
  const drawStaged = () => {
    stagedTray.hidden = !staged.length;
    for (const [f, u] of stagedUrls) if (!staged.includes(f)) { URL.revokeObjectURL(u); stagedUrls.delete(f); }
    const thumb = (f) => {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) return null;
      if (!stagedUrls.has(f)) stagedUrls.set(f, URL.createObjectURL(f));
      return h('img', { class: 'stagedthumb', src: stagedUrls.get(f), alt: 'Preview of ' + f.name });
    };
    stagedTray.replaceChildren(...staged.map((f, i) => h('span', { class: thumb(f) ? 'stagedchip haspic' : 'stagedchip' }, thumb(f), h('span', { class: 'stagedname' }, f.name + ' · ' + prettySize(f.size)),
      h('button', { type: 'button', class: 'stagedx', 'aria-label': 'Remove ' + f.name, onclick: () => { staged.splice(i, 1); drawStaged(); } }, '×'))));
    if (staged.length) box.focus();
  };
  const sendMessage = async () => {
    if (h666.dead) return; // the room is in ruin
    const text = box.value.trim();
    stopDictation(); // sending ends dictation, and late speech results must not refill the box
    if (!text && !staged.length) return;
    if (staged.length) { const files = staged.splice(0); drawStaged(); box.value = ''; grow(); return sendFiles(files, text); }
    // A saved or improved prompt with a blank still in it: stop once, so it is not sent unfilled by accident. Pressing Send again sends it as it is.
    if (blankGuard && BLANK.test(text)) { blankGuard = false; err.textContent = `There is still a blank to fill in: ${BLANK.exec(text)[0]}. Type over it, or press Send again to send it as it is.`; selectBlank(); return; }
    blankGuard = false; promptBar.hidden = true;
    err.textContent = '';
    if (document.body.classList.contains('future')) launchFx();
    try { box.value = ''; grow(); addMessage((await post(`/api/rooms/${roomId}/messages`, { text, client_msg_id: crypto.randomUUID(), ...(sharpOn() && !view.room.sharpen ? { sharpen: true } : {}) })).message); try { ghostAnswer(text); } catch {} }
    catch (ex) { box.value = text; grow(); err.textContent = ex.message; }
  };
  // Typing @ opens a short list of the assistants in the room (and @all) to pick from.
  const picker = h('div', { class: 'mentions', role: 'listbox', id: 'mention-list', 'aria-label': 'Mention an assistant', hidden: true });
  box.setAttribute('aria-controls', 'mention-list');
  box.setAttribute('aria-autocomplete', 'list');
  const mp = { items: [], i: 0, at: -1 };
  const mentionables = () => {
    const seen = new Set();
    const pool = [...(view?.my_agents || []).map((a) => ({ ...a, mineBot: true })), ...(view?.other_agents || [])].filter((a) => a.state === 'in_room' || a.state === 'away');
    const count = {}; for (const a of pool) { const k = a.label.toLowerCase(); count[k] = (count[k] || 0) + 1; }
    // Two people with the same assistant in the room: yours keeps its plain name (a plain @Claude reaches yours), theirs is "@Claude (Maria)".
    const here = pool.map((a) => ({ label: a.mineBot || count[a.label.toLowerCase()] < 2 ? a.label : `${a.label} (${a.owner})`, provider: a.provider, ownerName: a.mineBot ? state.user.name : a.owner, ownerId: a.mineBot ? state.user.id : a.owner_id,
      sub: a.owner ? `${a.owner}'s assistant` : 'Your assistant' }))
      .filter((x) => !seen.has(x.label.toLowerCase()) && seen.add(x.label.toLowerCase()));
    // The other people in this room can be @mentioned too (the host sees guests, a guest sees the host).
    const people = (view?.members || []).filter((u) => u.id !== state.user.id && !seen.has(String(u.name || '').toLowerCase()) && u.name)
      .map((u) => ({ label: u.name, person: true, userId: u.id, sub: u.role === 'owner' ? 'Room owner' : 'Person in this room' }));
    return [...here, ...people, { label: 'all', sub: 'Every assistant in the room' }];
  };
  const closePick = () => { picker.hidden = true; mp.items = []; box.setAttribute('aria-expanded', 'false'); box.removeAttribute('aria-activedescendant'); };
  const choose = (item) => {
    const end = box.selectionStart;
    box.value = box.value.slice(0, mp.at) + '@' + item.label + ' ' + box.value.slice(end);
    const caret = mp.at + item.label.length + 2;
    box.setSelectionRange(caret, caret);
    closePick();
    box.focus();
  };
  const drawPick = () => {
    fill(picker, mp.items.map((it, i) => h('div', { class: 'mention' + (i === mp.i ? ' on' : ''), role: 'option', id: 'mention-' + i, 'aria-selected': String(i === mp.i),
      onmousedown: (e) => { e.preventDefault(); choose(it); } },
      it.provider ? ownerBadge(avatar(it.label, 'ai', it.provider), it.ownerName, it.ownerId) : it.person ? avatar(it.label, '', '', it.userId) : h('span', { class: 'av ai mention-all', 'aria-hidden': 'true' }, '@'),
      h('span', { class: 'grow' }, h('span', { class: 'mname' }, '@' + it.label), h('span', { class: 'muted small' }, it.sub)))),
      mp.items.length <= 1 && !mentionables().some((x) => !x.person && x.label !== 'all') ? h('p', { class: 'muted small mention-note' }, 'No assistants are in the room yet. Summon one to @mention it by name.') : null);
    box.setAttribute('aria-activedescendant', 'mention-' + mp.i);
  };
  const updatePick = () => {
    const before = box.value.slice(0, box.selectionStart);
    const m = before.match(/(?:^|\s)@([^\s@]{0,40})$/u);
    if (!m) return closePick();
    const q = m[1].toLowerCase();
    const items = mentionables().filter((x) => { const l = x.label.toLowerCase(); return l.startsWith(q) || l.replace(/\s+/g, '').startsWith(q); });
    if (!items.length) return closePick();
    mp.items = items; mp.i = 0; mp.at = before.length - m[1].length - 1;
    picker.hidden = false; box.setAttribute('aria-expanded', 'true');
    drawPick();
  };
  // Turning Quiet room on puts an @ in the message box and opens the picker, since in a quiet room only @mentions get answers.
  const startMention = () => {
    const v = box.value;
    if (!/(?:^|\s)@\S*$/.test(v)) box.value = v + (v && !/\s$/.test(v) ? ' ' : '') + '@';
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
    box.dispatchEvent(new Event('input'));
  };
  box.addEventListener('input', updatePick);
  box.addEventListener('click', updatePick);
  box.addEventListener('blur', () => setTimeout(closePick, 150));
  box.addEventListener('keydown', (e) => {
    if (!picker.hidden && mp.items.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        mp.i = (mp.i + (e.key === 'ArrowDown' ? 1 : mp.items.length - 1)) % mp.items.length;
        return drawPick();
      }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); return choose(mp.items[mp.i]); }
      if (e.key === 'Escape') { e.preventDefault(); return closePick(); }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (h666.on && h666.swallow) { h666.swallow = false; box.classList.add('h666shake'); setTimeout(() => box.classList.remove('h666shake'), 600); return; } // the ghost holds the Enter key, once
      sendMessage();
    }
  });

  // The plus button at the left of the message bar: pictures, files, and whole folders (sent as one zip).
  const MAX_FILE = 30 * 1024 * 1024;
  // Pictures of any size are accepted: a big one is shrunk first (see shrinkPhoto), so only a huge non-picture file is turned away.
  const uploadFiles = async (files) => {
    err.textContent = '';
    files = [...files];
    for (let f of files) {
      if (f.size > MAX_FILE && /^image\//.test(f.type)) { err.textContent = `Shrinking ${f.name}...`; f = await shrinkPhoto(f); err.textContent = ''; }
      if (f.size > MAX_FILE) { err.textContent = `${f.name} is over 30 MB, so it was skipped.`; continue; }
      if (staged.length < 20) staged.push(f);
    }
    drawStaged();
  };
  // Big phone photos are shrunk before upload (2048 px on the long side) so assistants can open them, and the
  // phone's rotation is baked in so they are not seen sideways.
  const shrinkPhoto = async (f) => {
    if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 1_000_000) return f;
    try {
      const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
      const k = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
      if (!blob || blob.size >= f.size) return f;
      return new File([blob], f.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
    } catch { return f; }
  };
  const sendFiles = async (files, caption = '') => {
    files = [...files];
    if (!files.length) return;
    err.textContent = '';
    plus.disabled = true;
    try {
      if (caption.length > 800) { await post(`/api/rooms/${roomId}/messages`, { text: caption, client_msg_id: crypto.randomUUID() }); caption = ''; }
      while (files.length) {
        const f = await shrinkPhoto(files[0]);
        const r = await fetch(`/api/rooms/${roomId}/files`, { method: 'POST', credentials: 'same-origin',
          headers: { 'content-type': f.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(f.name), 'x-caption': encodeURIComponent(caption) }, body: f });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error?.message || 'The upload did not work.');
        addMessage(body.message);
        files.shift(); caption = '';
      }
    } catch (ex) { err.textContent = ex.message; staged.push(...files); if (caption) box.value = caption; grow(); drawStaged(); } finally { plus.disabled = false; }
  };
  const pick = (attrs, onFiles) => {
    const input = h('input', { type: 'file', class: 'hidden', tabindex: '-1', 'aria-hidden': 'true', ...attrs });
    input.addEventListener('change', async () => { const files = [...input.files]; input.value = ''; menu.classList.remove('open'); await onFiles(files); });
    return input;
  };
  const photoInput = pick({ accept: 'image/*', multiple: true }, uploadFiles);
  const fileInput = pick({ multiple: true }, uploadFiles);
  const folderInput = pick({ webkitdirectory: true }, async (files) => {
    if (!files.length) return;
    try {
      const top = (files[0].webkitRelativePath || '').split('/')[0] || 'folder';
      const total = files.reduce((n, f) => n + f.size, 0);
      if (total > MAX_FILE) { err.textContent = `That folder is ${prettySize(total)}. Folders can be 30 MB at most.`; return; }
      const blob = await zipFiles(files);
      await uploadFiles([new File([blob], top + '.zip', { type: 'application/zip' })]);
    } catch (ex) { err.textContent = ex.message; }
  });
  const PROMPT_ICONS = { spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>', book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>', save: '<path d="M6 4h12v16l-6-4-6 4z"/>' };
  const promptIcon = (k) => { const s = h('span', { class: 'bi', 'aria-hidden': 'true' }); s.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + PROMPT_ICONS[k] + '</svg>'; return s; };
  const menuDo = (icon, label, fn) => h('button', { type: 'button', class: 'menuitem', onclick: () => { menu.classList.remove('open'); fn(); } }, promptIcon(icon), h('span', {}, label));
  // Prompt tools (testing). Improve my prompt rewrites what is in the message box; nothing is sent until you press Send, and Undo puts your own words back.
  const BLANK = /\[[^\]\n]{1,40}\](?!\()/;
  let blankGuard = false, improving = false;
  const promptBar = h('div', { class: 'promptbar', hidden: true });
  const selectBlank = () => { const m = BLANK.exec(box.value); box.focus(); if (m) box.setSelectionRange(m.index, m.index + m[0].length); };
  const putInBox = (text) => { box.value = text; grow(); blankGuard = BLANK.test(text); selectBlank(); };
  async function improveBox() {
    const before = box.value.trim();
    if (improving) return;
    if (before.length < 3) { err.textContent = 'Type your message first, then press Improve my prompt.'; box.focus(); return; }
    improving = true; err.textContent = ''; promptBar.hidden = false; fill(promptBar, h('span', { class: 'muted small', role: 'status' }, 'Improving your prompt…'));
    try {
      const r = await post(`/api/rooms/${roomId}/improve`, { text: before });
      putInBox(r.text);
      fill(promptBar, h('span', { class: 'muted small', role: 'status' }, 'Your prompt was rewritten. Edit it if you like, then press Send. ' + (r.counted || '')),
        h('button', { type: 'button', class: 'small', onclick: () => { box.value = before; grow(); blankGuard = false; promptBar.hidden = true; box.focus(); } }, 'Undo'),
        h('button', { type: 'button', class: 'small', onclick: () => promptsDialog(true) }, 'Save this prompt'),
        h('button', { type: 'button', class: 'quiet small', 'aria-label': 'Hide', onclick: () => { promptBar.hidden = true; } }, '×'));
    } catch (ex) { promptBar.hidden = true; err.textContent = ex.message; }
    improving = false;
  }
  // My prompts: your own saved prompts. Use puts one in the message box. Square brackets like [business name] are blanks to fill in each time.
  async function promptsDialog(saving) {
    const msg = h('p', { class: 'error', role: 'alert' }), list = h('div', { class: 'stack promptlist' }), formSlot = h('div', {});
    let data = { prompts: [], limit: 50 };
    const act = async (body) => { msg.textContent = ''; try { data = await post('/api/prompts', body); draw(); return true; } catch (ex) { msg.textContent = ex.message; return false; } };
    const form = (p, text) => {
      const name = h('input', { type: 'text', maxlength: 60, required: true, placeholder: 'Name, for example: Build a website', 'aria-label': 'Prompt name', value: p ? p.name : '' });
      const body = h('textarea', { rows: 7, maxlength: 8000, required: true, 'aria-label': 'Prompt', placeholder: 'The prompt. Put anything that changes each time in square brackets, like [business name].' });
      body.value = p ? p.text : text || '';
      fill(formSlot, h('form', { class: 'stack promptform', onsubmit: async (e) => { e.preventDefault(); if (await act(p ? { action: 'update', id: p.id, name: name.value, text: body.value } : { action: 'create', name: name.value, text: body.value })) fill(formSlot); } },
        h('h3', {}, p ? 'Edit prompt' : 'Save a prompt'), name, body, h('p', { class: 'muted small' }, 'Tip: square brackets are blanks. When you use the prompt, the first blank is selected so you can type over it.'),
        h('div', { class: 'row' }, h('button', { class: 'primary' }, p ? 'Save changes' : 'Save prompt'), h('button', { type: 'button', onclick: () => fill(formSlot) }, 'Cancel'))));
      name.focus();
    };
    const use = (p) => { post('/api/prompts', { action: 'used', id: p.id }).catch(() => {}); dialog.close(); putInBox(p.text); promptBar.hidden = true; };
    const draw = () => fill(list, data.prompts.length ? data.prompts.map((p) => h('div', { class: 'promptrow' },
      h('div', { class: 'grow' }, h('strong', {}, p.name), h('div', { class: 'muted small promptpeek' }, p.text.length > 160 ? p.text.slice(0, 160) + '…' : p.text)),
      h('button', { type: 'button', class: 'small primary', onclick: () => use(p) }, 'Use'),
      h('button', { type: 'button', class: 'small', onclick: () => form(p) }, 'Edit'),
      h('button', { type: 'button', class: 'quiet taskx', 'aria-label': `Remove ${p.name}`, title: 'Remove', onclick: () => act({ action: 'remove', id: p.id }) }, '×')))
      : h('p', { class: 'muted small' }, 'No saved prompts yet. When you write a prompt that works well, save it here and use it again in any room.'));
    dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'My prompts'),
      h('p', { class: 'muted small' }, 'Prompts you saved to use again. They are yours alone and follow you into every room. Use puts one in the message box, ready to edit and send.'),
      list, msg, formSlot,
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => form(null, box.value.trim()) }, box.value.trim() ? 'Save what is in the message box' : 'New prompt'), h('button', { type: 'button', onclick: () => dialog.close() }, 'Close'))));
    dialog.showModal();
    try { data = await api('GET', '/api/prompts'); } catch (ex) { msg.textContent = ex.message; }
    draw();
    if (saving) { if (box.value.trim().length < 3) msg.textContent = 'Type or improve a prompt in the message box first, then save it. Or write one here.'; form(null, box.value.trim()); }
  }
  const menuItem = (icon, label, input) => h('button', { type: 'button', class: 'menuitem', onclick: () => input.click() }, btnIcon(icon), h('span', {}, label));
  const menu = h('div', { class: 'attachmenu', role: 'menu' },
    menuItem('photo', 'Photo', photoInput), menuItem('file', 'File', fileInput),
    'webkitdirectory' in document.createElement('input') && !/iPhone|iPad/.test(navigator.userAgent) ? menuItem('folder', 'Folder', folderInput) : null,
    ...(state.user.prompts ? [h('div', { class: 'menusep', role: 'separator' }),
      menuDo('spark', 'Improve my prompt', () => improveBox()), menuDo('book', 'My prompts', () => promptsDialog()), menuDo('save', 'Save this prompt', () => promptsDialog(true))] : []));
  const plus = h('button', { type: 'button', class: 'plus', 'aria-label': state.user.prompts ? 'Add a file, improve your prompt, or open saved prompts' : 'Add a picture, file, or folder', 'aria-haspopup': 'menu', title: 'Add', onclick: (e) => { e.stopPropagation(); menu.classList.toggle('open'); } });
  plus.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + BTN_ICONS.plus + '</svg>';
  const plusWrap = h('div', { class: 'pluswrap' }, plus, menu, photoInput, fileInput, folderInput);
  document.addEventListener('click', () => menu.classList.remove('open'));
  box.addEventListener('paste', (e) => { const files = e.clipboardData?.files; if (files && files.length) { e.preventDefault(); uploadFiles(files); } });

  // Dictation uses the browser's own speech recognition, where the browser has it.
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  let mic = null;
  if (Speech) {
    let rec = null;
    let base = '';
    let drop = null;
    stopDictation = () => { if (rec) { rec.onresult = null; try { rec.abort(); } catch { rec.stop(); } } };
    mic = h('button', { class: 'mic', type: 'button', 'aria-label': 'Dictate a message', 'aria-pressed': 'false', title: 'Dictate', onclick: () => {
      if (rec) return rec.stop();
      let busy = false, skip = 0;
      matrixMod?.then((x) => x.unring()).catch(() => {}); // a ringing mic (Matrix @mention) just stops; no hello
      rec = new Speech();
      rec.continuous = true; rec.interimResults = true; rec.lang = navigator.language || 'en-US';
      base = box.value ? box.value.replace(/\s*$/, ' ') : '';
      rec.onresult = (e) => { if (busy) { skip = e.results.length; return; } let text = ''; for (let k = skip; k < e.results.length; k++) text += e.results[k][0].transcript; box.value = base + text; grow(); };
      rec.onerror = (e) => {
        const note = e.error === 'not-allowed' ? 'Microphone access was blocked. Allow it in your browser to dictate.' : e.error === 'no-speech' ? '' : 'Dictation stopped: ' + e.error;
        err.textContent = note;
        if (note) setTimeout(() => { if (err.textContent === note) err.textContent = ''; }, 8000);
      };
      rec.onend = () => { rec = null; mic.setAttribute('aria-pressed', 'false'); drop(0); box.focus(); };
      err.textContent = '';
      mic.setAttribute('aria-pressed', 'true');
      drop(1);
      rec.start();
    } });
    mic.innerHTML = MIC_SVG + '<svg class="phonesvg" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>'; // the phone handset shows instead of the mic in The Matrix
    drop = micAnimator(mic.querySelector('svg'));
  }

  let chooserOpen = false;
  // Pro AIs: the AIs included with Pro, picked with checkboxes. Everyone sees the button; on other plans it is dimmed and offers Pro.
  let proInfo = null;
  const loadPro = () => api('GET', '/api/pro-ais').then((r) => { proInfo = r; drawSide(); }).catch(() => {});
  function proAisDialog() {
    if (!proInfo?.pro) {
      dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Get ChatGPT, Claude, Gemini and Grok with Pro'),
        h('p', { class: 'muted' }, 'Included with Pro, no API key needed. With Pro you check the ones you want, then summon them into any room.'),
        h('div', { class: 'stack proais' }, [['ChatGPT', 'openai'], ['Claude', 'anthropic'], ['Gemini', 'google'], ['Grok', 'xai']].map(([n, v]) =>
          h('div', { class: 'proai' }, lockIcon(), avatar(n, 'ai', v), h('span', { class: 'grow' }, n)))),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => { toPlan(); } }, 'Upgrade to Pro'), h('button', { onclick: () => dialog.close() }, 'Not now'))));
      if (!dialog.open) dialog.showModal();
      return;
    }
    const msg = h('p', { class: 'error', role: 'alert' });
    const boxes = proInfo.ais.map((x) => {
      const cb = h('input', { type: 'checkbox', value: x.vendor, ...(x.on ? { checked: true } : {}), ...(x.offered || x.on ? {} : { disabled: true }) });
      return { x, cb, row: h('label', { class: 'proai' }, cb, avatar(x.name, 'ai', x.provider), h('span', { class: 'grow' }, x.name), x.offered ? null : h('span', { class: 'muted small' }, 'Coming soon')) };
    });
    const done = h('button', { class: 'primary', onclick: async () => {
      msg.textContent = ''; done.disabled = true;
      try {
        proInfo = await post('/api/pro-ais', { vendors: boxes.filter((b) => b.cb.checked).map((b) => b.x.vendor) });
        dialog.close();
        await refreshSide();
      } catch (ex) { msg.textContent = ex.message; done.disabled = false; }
    } }, 'Done');
    dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Pro AIs'),
      h('p', { class: 'muted' }, 'Included with Pro: no API key needed. Check the ones you want, then press Done. Summon brings in the ones you checked.'),
      h('div', { class: 'stack proais' }, boxes.map((b) => b.row)),
      h('p', { class: 'muted small' }, 'Replies come out of your Pro plan\'s monthly AI replies. Unchecking one removes it, and it leaves any room it is in.'),
      msg, h('div', { class: 'row' }, done, h('button', { onclick: () => dialog.close() }, 'Cancel'))));
    if (!dialog.open) dialog.showModal();
  }
  const refreshSide = async () => {
    try { view = await api('GET', '/api/rooms/' + roomId); } catch { return; }
    notePhotos(view);
    if (titleEl.textContent !== view.room.name && !titleEl.classList.contains('decoding')) showRoomName(view.room.name);
    document.querySelectorAll('.plate .pname').forEach((e) => { e.textContent = view.room.name; });
    view.messages.forEach(addMessage);
    drawSide();
    setRoomAis(roomId, [...(view.my_agents || []), ...(view.other_agents || [])].filter((x) => x.state === 'in_room').length);
    if (chooserOpen && dialog.open) drawChooser();
    sharedSync(view); // the owner may have changed the look, or stopped sharing it
    try { h666Sync(view); } catch {} try { alexaSync(view); } catch {} try { gameSync(view); } catch {} // the room may have been renamed
  };
  const act = (fn) => async () => { err.textContent = ''; try { await fn(); } catch (ex) { err.textContent = ex.message; } await refreshSide(); };
  // How long the assistants stay. Idle limits (10 / 30 / 60 minutes) restart when anyone writes; "task" stays until the task is done.
  const STAYS = [['10', '10 minutes'], ['30', '30 minutes'], ['60', '1 hour'], ['task', 'Until the task is completed']];
  // The choice is remembered in this browser, so it is still there after a reload.
  let stay = '10';
  try { const kept = localStorage.getItem('stay'); if (STAYS.some(([v]) => v === kept)) stay = kept; } catch { /* storage is off */ }
  const staySaved = h('span', { class: 'muted small', role: 'status' });
  const stayPicker = () => h('label', { class: 'stack small' }, h('span', { class: 'row spread' }, h('span', { class: 'muted' }, 'Stay in the room'), staySaved),
    h('select', { 'aria-label': 'How long assistants stay', onchange: (e) => {
      stay = e.target.value;
      try { localStorage.setItem('stay', stay); staySaved.textContent = 'Saved'; } catch { staySaved.textContent = 'Not saved: this browser blocks storage'; }
      setTimeout(() => { staySaved.textContent = ''; }, 2500);
    } },
      STAYS.map(([v, l]) => h('option', { value: v, ...(v === stay ? { selected: true } : {}) }, l))));
  const summonOne = (a) => post(`/api/rooms/${roomId}/summon`, { connection_id: a.id, request_id: crypto.randomUUID(), stay });
  const dismissOne = (a) => post(`/api/rooms/${roomId}/dismiss`, { connection_id: a.id });
  const leaveChooser = (fn) => () => { chooserOpen = false; fn(); };

  // Only the authenticated pilot account gets a picker or reads this room's selection.
  const pilot = state.user?.summonPilot === true ? summonTeamUI() : null;
  function summonTeamUI() {
    const owner = state.user.id;
    const active = () => state.user?.summonPilot === true && state.user.id === owner && state.room?.id === roomId;
    const key = 'summon-team-v1/' + owner + '/' + roomId;
    const team = new Set();
    const notice = h('p', { class: 'small muted', role: 'status' });
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(saved)) for (const id of saved) if (typeof id === 'string') team.add(id);
    } catch { /* local storage can be unavailable */ }
    const eligible = (a) => a.connected && !a.api?.locked && !a.controls?.paused;
    const armed = (a) => a.standby_enabled === true && Date.parse(a.standby_until) > Date.now();
    function teamPicker(a) {
      if (!eligible(a) && !team.has(a.id)) return null;
      return h('label', { class: 'row small' },
        h('input', { type: 'checkbox', checked: team.has(a.id), 'aria-label': 'Include ' + a.label + ' in my team',
          onchange: (e) => {
            if (!active()) return;
            if (e.target.checked) team.add(a.id); else team.delete(a.id);
            try {
              localStorage.setItem(key, JSON.stringify([...team]));
              notice.textContent = team.size ? 'Team saved for this room on this device.' : 'Selection cleared. Summon all is available again.';
            } catch { notice.textContent = 'Selection applies until you leave this room. Storage is unavailable.'; }
            drawSide();
          } }), 'My team');
    }
    function status(a) {
      if (a.state === 'summoned') {
        if (a.invitation?.via === 'claude_standby') return 'Waiting for Claude Chat. If it stalls, cancel and try again.';
        return a.invitation?.status === 'delivered' && a.invitation?.detail !== 'no_contact' ?
          'Invitation delivered. Waiting for a join.' : 'Waiting for a join. Send the invitation in the app.';
      }
      if (a.state !== 'available') return LABEL[a.state];
      if (a.api?.locked) return 'Key disabled';
      if (a.controls?.paused) return 'Paused';
      if (armed(a)) return 'Claude Chat on standby until ' + new Date(a.standby_until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      if (a.on_call) return 'On call';
      if (a.api) return 'Automatic · API';
      if (a.armed?.includes('claude_task')) return 'Automatic · Claude Code';
      if (a.armed?.length) return 'Automatic setup saved';
      return a.provider === 'claude' ? 'Open Claude Desktop and send after Summon' : 'Send a join message after Summon';
    }
    function setupInvite(a) {
      if (!eligible(a) || a.api || a.state !== 'available') return null;
      if (a.provider === 'chatgpt_dot' && !a.armed?.includes('events')) {
        const text = 'Using my 2Bot2 app, subscribe to room.invitation for room ' + roomId +
          ' only. When I summon you there, call rooms_join using the event room and invitation_id. Follow the meeting terms. Use rooms_wait and rooms_post for messages addressed to you. Stop on dismissal or meeting end. Keep private memory private. Do not use external tools or take actions outside 2Bot2.';
        return h('details', {}, h('summary', {}, 'Set up automatic joins for this room'),
          h('p', { class: 'small' }, 'Send this once in a ChatGPT cloud chat or dot with 2Bot2 enabled. Approve the task if asked. Manage it in ChatGPT.'), copyBox(text));
      }
      if (a.provider !== 'claude' || a.standby_enabled !== true || armed(a)) return null;
      const text = 'Use the 2Bot2 connector in this chat. Arm rooms_standby once for room ' + roomId +
        ' with wait_minutes 480. Wait for the background result. Do not poll or switch to Claude Code. Only on successful completion with an invitation_id, call rooms_join once with that exact invitation_id and room ' + roomId +
        '. The server checks the reserved invitation at join time. Stop if rejected, cancelled or expired. Respect meeting terms, use rooms_wait and rooms_post, and stop at dismissal or meeting end. Keep private memories private. Do not rearm or use external tools.';
      return h('details', {}, h('summary', {}, 'Claude Chat standby · pilot'),
        h('p', { class: 'small' }, 'For one summon in the next 8 hours. Use a new supported Claude chat. Stop the task in Claude to cancel. A configured Claude Code routine can run after standby expires.'),
        h('a', { href: 'claude://claude.ai/new?q=' + encodeURIComponent(text), rel: 'noreferrer' }, 'Open Claude Desktop and press Send'), copyBox(text));
    }
    function manual(a) {
      const inv = a.invitation;
      if (a.state !== 'summoned' || !inv || inv.via === 'claude_standby' ||
          (inv.status === 'delivered' && inv.detail !== 'no_contact')) return null;
      // The link is a draft. Include only the invitation reference, never a private connector URL.
      const prompt = 'Use my 2Bot2 connector. Check rooms_pending_invitations. Only if ' + inv.id +
        ' is pending, call rooms_join with that invitation_id. Follow the meeting terms and addressing, use rooms_wait and rooms_post, and stop when dismissed or the meeting ends. Keep private memories private.';
      return h('div', { class: 'stack' },
        h('p', { class: 'small' }, 'Send this invitation to ' + a.label + '.'),
        a.provider === 'claude' && /^inv_[a-zA-Z0-9_-]+$/.test(inv.id || '') ?
          h('a', { class: 'small', href: 'claude://claude.ai/new?q=' + encodeURIComponent(prompt), rel: 'noreferrer' }, 'Open Claude Desktop and press Send') : null,
        copyBox(inv.manual_line));
    }
    let busy = false;
    async function start(list) {
      if (busy || !active()) return;
      busy = true;
      const queue = [...list], failed = [];
      async function worker() {
        while (queue.length && active()) {
          const a = queue.shift();
          try { await summonOne(a); } catch (ex) { failed.push(a.label + ' — ' + ex.message); }
        }
      }
      try { await Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker)); }
      finally { busy = false; }
      if (failed.length) throw new Error(failed.join(' '));
    }
    function controls(ready) {
      // Intersect with the user's eligible connections. Never widen a stale team to everyone.
      const list = ready.filter(a => eligible(a) && (!team.size || team.has(a.id)));
      if (!list.length) return h('button', { class: 'wide', onclick: drawChooser }, btnIcon('bell'), team.size ? 'Review my team' : 'Choose who to summon');
      const names = list.map(a => a.label).join(', ');
      return [h('button', { class: 'summon wide', disabled: busy, title: names, onclick: act(() => start(list)) },
        btnIcon('bell'), (team.size ? 'Summon my team' : 'Summon all') + ' (' + list.length + ')'),
        h('p', { class: 'small muted' }, (team.size ? names + '. ' : 'Pick a team under Choose assistants. ') + 'Runs may use credits.')];
    }
    return { teamPicker, status, setupInvite, manual, notice, controls };
  }

  function agentCard(a) {
    const buttons = [];
    if (a.state === 'awaiting_first_contact') buttons.push(h('button', { class: 'primary', onclick: leaveChooser(() => openSetup({ agent: a, refresh: refreshSide })) }, 'Finish setup'));
    if (a.state === 'available' || a.state === 'away') buttons.push(h('button', { class: 'primary', onclick: act(() => summonOne(a)) }, a.state === 'away' ? 'Summon again' : 'Summon'));
    if (a.state === 'summoned') buttons.push(h('button', { onclick: act(() => dismissOne(a)) }, 'Cancel'));
    if (a.state === 'in_room' || a.state === 'away') buttons.push(h('button', { onclick: act(() => dismissOne(a)) }, 'Dismiss'));
    if (a.state === 'awaiting_first_contact' && !a.last_seen) buttons.push(h('button', { onclick: leaveChooser(() => askConfirm(`Remove ${a.label}?`, 'This setup was never finished. Removing it switches its private link off.', 'Remove',
      async () => { try { await post(`/api/connections/${a.id}/remove`); } catch (ex) { err.textContent = ex.message; } await refreshSide(); drawChooser(); },
      () => drawChooser())) }, 'Remove'));
    buttons.push(h('button', { class: 'quiet', onclick: leaveChooser(() => openManage(a, refreshSide)) }, 'Manage'));
    return h('div', { class: 'agent' },
      h('div', { class: 'row spread' }, h('span', { class: 'name row' }, avatar(a.label, 'ai', a.provider), h('span', { class: 'dot ' + a.state }), a.label), h('span', { class: 'badge' }, a.provider_name)),
      pilot ? h('p', { class: 'status' }, pilot.status(a)) :
        h('p', { class: 'status' }, LABEL[a.state], a.on_call ? '. On call: Summon reaches it instantly' : a.connected && !a.armed.length ? (state.user?.plugins ? `. Not on call: after Summon, paste message in ${a.label}'s app` : '. Not on call: after Summon you paste one line') : ''),
      pilot?.teamPicker(a), pilot?.setupInvite(a), pilot?.manual(a),
      usageBars(a),
      h('div', { class: 'row' }, ...buttons));
  }

  // A setup that was started but never connected stays out of the room panel. It is listed under "Your assistants", where it can be finished or removed.
  const listed = () => view.my_agents.filter((a) => !(a.state === 'awaiting_first_contact' && !a.last_seen));

  function drawChooser() {
    chooserOpen = true;
    dialog.replaceChildren(h('div', { class: 'dlg stack' },
      h('div', { class: 'row spread' }, h('h2', {}, 'Your assistants'),
        h('button', { class: 'primary', onclick: leaveChooser(() => openSetup({ refresh: refreshSide })) }, 'Connect an AI')),
      pilot ? h('p', { class: 'small muted' }, 'Select My team to summon those assistants together in this room on this device. Some assistants still need a message in their app.') : null,
      pilot?.notice,
      view.my_agents.length ? h('div', {}, view.my_agents.map(agentCard))
        : h('p', { class: 'muted' }, 'Connect the assistant that already knows you. You set it up once; after that you just press Summon.'),
      h('div', { class: 'row donebar' }, h('button', { class: 'primary', onclick: () => dialog.close() }, 'Done'))));
    if (!dialog.open) { dialog.addEventListener('close', () => { chooserOpen = false; }, { once: true }); dialog.showModal(); }
  }

  // Deleting erases the room for everyone, so the owner types its name first.
  // Delete rooms, from the left panel: check the rooms (of your own) to delete, then confirm once.
  function deleteRoomsDialog() {
    const mineRooms = rooms.filter((r) => r.role === 'owner');
    if (matrixOn() && mxRabbitSeen() && mineRooms.some((r) => /^\s*101\s*$/.test(r.name || ''))) mineRooms.push({ id: 'mx-rabbit', name: 'White Rabbit', role: 'owner', rabbit: true }); // the White Rabbit room can be deleted too
    const msg = h('p', { class: 'error', role: 'alert' });
    const boxes = mineRooms.map((r) => ({ r, cb: h('input', { type: 'checkbox', value: r.id, ...(mineRooms.length === 1 ? { checked: true } : {}) }) }));
    const pick = () => {
      const del = h('button', { class: 'danger', type: 'button', onclick: () => {
        const chosen = boxes.filter((b) => b.cb.checked).map((b) => b.r);
        if (!chosen.length) { msg.textContent = 'Check at least one room.'; return; }
        confirm(chosen);
      } }, 'Delete');
      dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, mineRooms.length === 1 ? 'Delete room' : 'Delete rooms'),
        h('p', { class: 'muted' }, mineRooms.length === 1 ? 'This is the room you made:' : 'Check the rooms you want to delete.'),
        h('div', { class: 'stack proais' }, boxes.map((b) => h('label', { class: 'proai' }, b.cb, avatar(b.r.name, 'shape'), h('span', { class: 'grow' }, b.r.name)))),
        rooms.some((r) => r.role !== 'owner') ? h('div', { class: 'stack' }, h('p', { class: 'muted small' }, 'Not yours to delete: only the person who made a room can delete it. To leave one, open it and press Leave room next to your name.'),
          rooms.filter((r) => r.role !== 'owner').map((r) => h('div', { class: 'proai muted' }, avatar(r.name, 'shape'), h('span', { class: 'grow' }, r.name, h('span', { class: 'small' }, ' \u00B7 made by ' + (r.owner_name || 'someone else') + ', so only they can delete it'))))) : null,
        msg, h('div', { class: 'row' }, del, h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'))));
      if (!dialog.open) dialog.showModal();
    };
    const confirm = (chosen) => {
      const yes = h('button', { class: 'danger', type: 'button', onclick: async () => {
        yes.disabled = true; msg.textContent = '';
        for (const r of chosen) {
          if (r.rabbit) { try { localStorage.removeItem('mxrabbit'); } catch { /* storage unavailable */ } continue; }
          try { await post(`/api/rooms/${r.id}/delete`, { name: r.name }); } catch (ex) { msg.textContent = `${r.name}: ${ex.message}`; }
        }
        if (msg.textContent) { yes.disabled = false; return; }
        dialog.close();
        go(chosen.some((r) => r.id === roomId) ? '/' : location.pathname);
      } }, chosen.length === 1 ? 'Yes, delete it' : `Yes, delete ${chosen.length} rooms`);
      dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, chosen.length === 1 ? `Delete "${chosen[0].name}"?` : `Delete ${chosen.length} rooms?`),
        chosen.length > 1 ? h('p', {}, chosen.map((r) => r.name).join(', ')) : null,
        h('p', { class: 'muted' }, 'Every message and file in ' + (chosen.length === 1 ? 'it is' : 'them is') + ' erased for everyone, and the assistants leave. This cannot be undone.'),
        msg, h('div', { class: 'row' }, yes, h('button', { type: 'button', onclick: pick }, 'Back'))));
    };
    pick();
  }

  // The owner can rename the room.
  function renameRoomDialog() {
    const msg = h('p', { class: 'error', role: 'alert' });
    const name = h('input', { id: 'newroomname', required: true, maxlength: 80 });
    name.value = view.room.name;
    dialog.replaceChildren(h('form', { class: 'dlg stack', onsubmit: async (e) => {
      e.preventDefault(); msg.textContent = '';
      try { const rn = (await post(`/api/rooms/${roomId}/rename`, { name: name.value })).room.name; showRoomName(rn); if (/^\s*xxx\s*$/i.test(rn)) unlock('triple_x'); nameTrophies(rn); dialog.close(); } catch (ex) { msg.textContent = ex.message; }
    } }, h('h2', {}, 'Rename room'), h('div', {}, h('label', { for: 'newroomname' }, 'Room name'), name), msg,
    h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Save'), h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'))));
    dialog.showModal(); name.focus(); name.select();
  }
  const titleEl = h('h1', {}, view.room.name);
  // Future mode: the room name decodes into place when you arrive and when the mode is switched; hovering it turns it into the
  // room's "mission code" (made from the room's id, so each room has its own), and it decodes back when the pointer leaves.
  const GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&/<>*+=';
  const missionCode = (() => {
    let x = 0; for (const c of roomId) x = (x * 31 + c.charCodeAt(0)) >>> 0;
    const pick = () => { x = (x * 1664525 + 1013904223) >>> 0; return 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789'[x % 34]; };
    return `${pick()}${pick()}${pick()}-${pick()}${pick()}${pick()}${pick()}-${pick()}${pick()}#`;
  })();
  let titleRun = 0;
  const scrambleTo = (target, cls) => {
    const run = ++titleRun, start = performance.now(), ms = Math.min(1100, 350 + target().length * 45);
    titleEl.classList.add('decoding');
    const step = (now) => {
      if (run !== titleRun) return;
      const full = target(), k = Math.min(1, (now - start) / ms), done = Math.floor(full.length * k);
      if (k >= 1 || !titleEl.isConnected) { titleEl.textContent = full; if (!cls) titleEl.classList.remove('decoding'); return; }
      let out = full.slice(0, done);
      for (let i = done; i < full.length; i++) out += full[i] === ' ' ? ' ' : GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
      titleEl.textContent = out;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const decodeTitle = (always) => { if (always || futureOn()) scrambleTo(() => view.room.name); };
  titleEl.addEventListener('pointerenter', () => { if (futureOn()) scrambleTo(() => missionCode, true); });
  titleEl.addEventListener('pointerleave', () => { if (titleEl.classList.contains('decoding')) scrambleTo(() => view.room.name); });
  const onFutureSwitch = () => { if (!titleEl.isConnected) return document.removeEventListener('future-switch', onFutureSwitch); decodeTitle(true); };
  document.addEventListener('future-switch', onFutureSwitch);
  const showRoomName = (n) => {
    view.room.name = n; titleEl.textContent = n;
    const mine = rooms.find((r) => r.id === roomId); if (mine) mine.name = n; // keep the Delete rooms list (and the name it confirms with) current after a rename
    const link = left.querySelector(`[data-room="${roomId}"]`);
    if (link) { link.title = n; const rn = link.querySelector('.rname'); if (rn) rn.textContent = n; }
  };

  // The room's shared notes: anyone here can edit them; assistants read them when they join.
  // The recap goes under the room notes (up to the notes limit).
  const addRecapToNotes = async (recap) => {
    const cur = view.room.notes?.text || '', stamp = new Date().toLocaleDateString([], { month: 'short', day: 'numeric' });
    const next = (cur ? cur + '\n\n' : '') + 'Recap, ' + stamp + '\n' + recap;
    if (next.length > 6000) throw new Error('The room notes are too long to add this. Make room first, or copy the recap instead.');
    const r = await api('PUT', `/api/rooms/${roomId}/notes`, { text: next }); view.room.notes = r.notes; drawSide(); neonEvent('note');
  };
  function notesDialog() {
    const msg = h('p', { class: 'error', role: 'alert' });
    const area = h('textarea', { rows: 14, maxlength: 6000, 'aria-label': 'Room notes', placeholder: 'For example: the goal, decisions made so far, deadlines, and how you want the assistants to work.' });
    area.value = view.room.notes?.text || '';
    const count = h('span', { class: 'muted small' }, `${area.value.length} / 6000`), hist = h('div', { class: 'stack memlist' });
    area.addEventListener('input', () => { count.textContent = `${area.value.length} / 6000`; });
    dialog.replaceChildren(h('form', { class: 'dlg stack', onsubmit: async (e) => {
      e.preventDefault(); msg.textContent = '';
      try { view.room.notes = (await api('PUT', `/api/rooms/${roomId}/notes`, { text: area.value })).notes; dialog.close(); drawSide(); neonEvent('note'); }
      catch (ex) { msg.textContent = ex.message; }
    } }, h('h2', {}, 'Room notes'),
    h('p', { class: 'muted small' }, 'Shared with everyone in this room, people and AI assistants. AI assistants read the notes when they join and follow them. Only people can edit them.'),
    area, h('div', { class: 'row spread' }, h('span', {}), count), msg, hist,
    h('div', { class: 'row wraprow' }, h('button', { class: 'primary', type: 'submit' }, 'Save'),
      h('button', { type: 'button', onclick: async () => { msg.textContent = ''; try { const v = (await api('GET', `/api/rooms/${roomId}/notes/history`)).versions;
        fill(hist, v.length ? [h('p', { class: 'muted small' }, 'Earlier versions. Restore puts one back in the box; nothing changes until you press Save.'), ...v.map((x) => h('div', { class: 'memrow' },
          h('span', { class: 'grow btitle' }, x.text.length > 90 ? x.text.slice(0, 90) + '…' : x.text, h('span', { class: 'muted small' }, `${x.by || 'Someone'} · ${new Date(x.at).toLocaleString()}`)),
          h('button', { type: 'button', class: 'quiet small', onclick: () => { area.value = x.text; count.textContent = `${area.value.length} / 6000`; area.focus(); } }, 'Restore')))] : h('p', { class: 'muted small' }, 'No earlier versions yet.')); } catch (ex) { msg.textContent = ex.message; } } }, 'History'),
      area.value.trim() ? h('button', { type: 'button', onclick: () => { const t = area.value; dialog.close(); printDoc('Room notes', [[null, t]]); } }, 'Download as PDF') : null,
      h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'))));
    dialog.showModal(); area.focus();
  }
  const notesPanel = () => {
    const n = view.room.notes;
    return h('div', { class: 'notesbox stack' },
      h('div', { class: 'row spread' }, h('h2', {}, 'Room notes'), h('button', { type: 'button', class: 'quiet', onclick: notesDialog }, n ? 'Edit' : 'Add notes')),
      n ? h('div', { class: 'notes-text' }, n.text) : h('p', { class: 'muted small' }, 'No notes yet. Write the goal, decisions and rules here, and every assistant reads them when it joins.'),
      n ? h('p', { class: 'muted small' }, `Updated by ${n.updated_by}, ${ago(n.updated_at)}`) : null);
  };

  // ---------- Super Collab: the team board ----------
  // The board lives on the server. This panel shows it and lets a person start a team task, check a result, send it back, or ask for more.
  const leadNames = () => new Set((view.room.board?.tasks || []).filter((t) => !t.parent && t.status !== 'verified' && t.lead).map((t) => t.lead));
  // "Download as PDF" with no extra software: lay the text out on a print-only sheet and open the browser's print box (Save as PDF is in every browser).
  const printDoc = (title, sections) => {
    document.getElementById('printdoc')?.remove();
    const sheet = h('div', { id: 'printdoc' }, h('h1', {}, title), h('p', { class: 'printmeta' }, `${view.room.name} · 2Bot2 · ${new Date().toLocaleDateString()}`),
      sections.filter((s) => s && s[1]).map(([head, text]) => h('section', {}, head ? h('h2', {}, head) : null, h('div', { class: 'printtext' }, text))));
    document.body.append(sheet); document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); sheet.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done); setTimeout(() => window.print(), 50);
  };
  const boardDo = async (body) => { const r = await post(`/api/rooms/${roomId}/board`, body); view.room.board = r.board; drawSide(); return r; };
  const aisHere = () => [...(view.my_agents || []), ...(view.other_agents || [])].filter((a) => a.state === 'in_room').map((a) => a.label);
  const boardState = (t) => (t.paused ? ['Paused: out of turns', 'bneed'] : t.waits_for && t.status === 'open' ? ['Waits for ' + t.waits_for.join(', '), 'bopen'] : !t.parent && !t.confirmed && t.status === 'claimed' && (t.plan || t.done_when) ? ['Confirm the plan', 'bneed'] : t.stuck === 'person' ? ['Needs you', 'bneed'] : t.status === 'verified' ? ['Verified', 'bok']
    : t.status === 'review' ? ['Checking: ' + (t.verifier || 'nobody yet'), 'bcheck'] : t.status === 'claimed' ? [(t.owner || t.lead) + (t.parent ? ' working' : ' leading'), 'bwork'] : [t.parent ? 'Open' : 'No lead yet', 'bopen']);
  // Team Research (testing accounts): the server says whether this room may use it.
  const canResearch = () => Boolean(view.room.board?.limits?.research);
  const CLAIM_CHIP = { supported: ['Supported', 'bok'], disputed: ['Disputed', 'bneed'], unconfirmed: ['Unconfirmed', 'bslow'], pending: ['Not checked yet', 'bopen'] };
  const claimTally = (cs) => ['supported', 'disputed', 'unconfirmed', 'pending'].map((k) => [cs.filter((c) => c.status === k).length, CLAIM_CHIP[k][0].toLowerCase()]).filter(([n]) => n).map(([n, k]) => `${n} ${k}`).join(', ');
  function teamTaskDialog() {
    const msg = h('p', { class: 'error', role: 'alert' });
    const title = h('input', { type: 'text', maxlength: 200, required: true, placeholder: 'For example: Write the launch plan', 'aria-label': 'Team task' });
    const done = h('input', { type: 'text', maxlength: 600, placeholder: 'Optional: a one-page plan I can send', 'aria-label': 'Done when' });
    const lead = h('select', { 'aria-label': 'Lead' }, h('option', { value: '' }, 'The first AI to take it'), aisHere().map((n) => h('option', { value: n }, n)));
    const research = canResearch() ? h('input', { type: 'checkbox' }) : null;
    dialog.replaceChildren(h('form', { class: 'dlg stack', onsubmit: async (e) => {
      e.preventDefault(); msg.textContent = '';
      try { await boardDo({ action: 'start', title: title.value, done_when: done.value, ...(lead.value ? { lead: lead.value } : {}), ...(research?.checked ? { research: true } : {}) }); dialog.close(); } catch (ex) { msg.textContent = ex.message; }
    } }, h('h2', {}, 'New team task'),
    h('p', { class: 'muted small' }, 'The lead plans it and splits it into parts. The other AIs in the room claim the parts, and a different AI checks each result.'),
    h('label', { class: 'stack' }, h('span', { class: 'small' }, 'The task'), title),
    h('label', { class: 'stack' }, h('span', { class: 'small' }, 'Done when'), done),
    h('label', { class: 'stack' }, h('span', { class: 'small' }, 'Lead'), lead),
    research ? h('label', { class: 'row checkline' }, research, h('span', {}, h('strong', {}, 'Team Research'), h('span', { class: 'muted small' }, ' (testing). Every claim needs a source link, and the assigned AI has to open it before the part can be approved.'))) : null,
    aisHere().length < 2 ? h('p', { class: 'muted small' }, 'Tip: summon at least two AIs, so one can check the other\'s work.') : null, msg,
    h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Start'), h('button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'))));
    dialog.showModal(); title.focus();
  }
  function boardTaskDialog(id) {
    const t = (view.room.board?.tasks || []).find((x) => x.id === id);
    if (!t) return;
    const msg = h('p', { class: 'error', role: 'alert' });
    const notes = h('textarea', { rows: 3, maxlength: 1500, 'aria-label': 'Note', placeholder: t.status === 'review' ? 'If you send it back, say what is missing.' : 'Optional: what you want changed or added.' });
    const run = (body, needNote) => async () => {
      msg.textContent = '';
      if (needNote && !notes.value.trim()) { msg.textContent = 'Write a short note first, so the AI knows what to fix.'; notes.focus(); return; }
      try { await boardDo({ ...body, task: t.id, ...(notes.value.trim() ? { notes: notes.value.trim() } : {}) }); dialog.close(); } catch (ex) { msg.textContent = ex.message; }
    };
    const give = h('select', { 'aria-label': 'Give it to' }, h('option', { value: '' }, t.parent ? 'Give it to…' : 'Change the lead…'), aisHere().map((n) => h('option', { value: n }, n)));
    give.onchange = async () => { if (!give.value) return; msg.textContent = ''; try { await boardDo({ action: 'assign', task: t.id, owner: give.value }); dialog.close(); } catch (ex) { msg.textContent = ex.message; give.value = ''; } };
    const [label, cls] = boardState(t);
    const line = (k, v) => (v ? h('div', { class: 'bfield' }, h('span', { class: 'muted small' }, k), h('div', { class: 'btext' }, v)) : null);
    // Team Research: the claims behind this task (for the team task itself, every part's claims), each with its source, who checked it and what they found.
    const all = view.room.board.tasks, under = (x) => [x, ...all.filter((k) => k.parent === x.id).flatMap(under)];
    const claims = t.research ? under(t).flatMap((x) => (x.claims || []).map((c) => ({ ...c, part: x.id }))) : [];
    const recheck = (c) => async () => { msg.textContent = ''; try { await boardDo({ action: 'recheck', claim: c.id, ...(notes.value.trim() ? { notes: notes.value.trim() } : {}) }); boardTaskDialog(id); } catch (ex) { msg.textContent = ex.message; } };
    const claimBox = claims.length ? h('div', { class: 'bfield' }, h('span', { class: 'muted small' }, `Claims and sources: ${claimTally(claims)}`),
      h('ul', { class: 'claims' }, claims.map((c) => { const [lab, cls] = CLAIM_CHIP[c.status] || CLAIM_CHIP.pending; return h('li', { class: 'claim' },
        h('div', { class: 'claimhead' }, h('span', { class: 'bchip ' + cls }, lab), h('span', { class: 'muted small' }, `${c.id}${t.parent ? '' : ' in ' + c.part}${c.by ? ' · from ' + c.by : ''}`)),
        h('div', { class: 'claimtext' }, c.claim),
        c.source ? h('a', { class: 'small claimsrc', href: c.source, target: '_blank', rel: 'noopener noreferrer nofollow' }, 'Open the source', h('span', { class: 'muted' }, ` (${(() => { try { return new URL(c.source).hostname; } catch { return 'link'; } })()})`)) : h('span', { class: 'muted small' }, 'No source was given.'),
        c.passage ? h('div', { class: 'muted small claimq' }, `"${c.passage}"`) : null,
        c.finding ? h('div', { class: 'small' }, h('span', { class: 'muted' }, c.checked_by ? `${c.checked_by} found: ` : 'Note: '), c.finding) : c.status === 'pending' && c.checked_by ? h('div', { class: 'muted small' }, `${c.checked_by} is taking a second look.`) : null,
        c.status !== 'pending' ? h('button', { type: 'button', class: 'quiet small', onclick: recheck(c), 'aria-label': `Recheck claim ${c.id}` }, 'Recheck this claim') : null); }))) : null;
    const parts = t.parent ? [] : under(t).slice(1);
    const before = t.research && !t.parent && !t.confirmed && t.status !== 'verified' && (t.plan || t.done_when)
      ? line('Before you confirm', `${t.lead || 'No lead yet'} leads${parts.length ? `, with ${parts.length} part${parts.length === 1 ? '' : 's'} planned` : ''}. Every claim needs a source and a check by a different AI. The team pauses after ${view.room.board.limits.turns_per_task} AI turns and waits for you. Each turn is one reply from one of your AIs.`) : null;
    dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, `${t.id}  ${t.title}`),
      h('div', { class: 'row' }, h('span', { class: 'bchip ' + cls }, label), t.research && !t.parent ? h('span', { class: 'bchip' }, 'Team Research') : null, t.stuck === 'slow' ? h('span', { class: 'bchip bslow' }, `No change for ${t.minutes_since_change} min`) : null,
        t.sent_back ? h('span', { class: 'muted small' }, `Sent back ${t.sent_back} time${t.sent_back === 1 ? '' : 's'}`) : null),
      line(t.parent ? 'Owner' : 'Lead', t.owner || t.lead), t.parent ? null : line('AI turns used', `${t.turns_used} of ${view.room.board.limits.turns_per_task}${t.paused ? '. Paused until you press Keep going.' : ''}`), line('Done when', t.done_when), line('Plan', t.plan), before, line('Result', t.result), claimBox, line(t.status === 'verified' ? 'Verifier\'s note' : 'Sent back because', t.notes),
      t.status === 'verified' && t.verifier ? line('Verified by', t.verifier) : null,
      notes, msg,
      h('div', { class: 'row wraprow' },
        t.status === 'review' ? h('button', { type: 'button', class: 'primary', onclick: run({ action: 'verify', ok: true }) }, 'Verify') : null,
        t.status === 'review' ? h('button', { type: 'button', onclick: run({ action: 'verify', ok: false }, true) }, 'Send back') : null,
        !t.parent && !t.confirmed && t.status !== 'verified' && (t.plan || t.done_when) ? h('button', { type: 'button', class: 'primary', onclick: run({ action: 'confirm' }) }, 'Confirm plan') : null,
        t.paused ? h('button', { type: 'button', class: 'primary', onclick: run({ action: 'resume' }) }, 'Keep going') : null,
        !t.paused && (t.status === 'verified' || t.stuck) ? h('button', { type: 'button', class: t.status === 'review' ? '' : 'primary', onclick: run({ action: 'reopen' }) }, 'Keep going') : null,
        !t.parent && (t.result || t.plan) ? h('button', { type: 'button', onclick: () => { const parts = view.room.board.tasks.filter((x) => x.id !== t.id && x.result); dialog.close();
          printDoc(t.title, [['Done when', t.done_when], ['Plan', t.plan], ['Result', t.result], ...parts.map((x) => [`${x.id}  ${x.title} (${x.owner || ''}${x.verifier ? ', checked by ' + x.verifier : ''})`, x.result]),
            ...(claims.length ? [['Claims and sources', claims.map((c) => `${c.id} [${(CLAIM_CHIP[c.status] || CLAIM_CHIP.pending)[0]}] ${c.claim}\n   Source: ${c.source || 'none given'}${c.finding ? `\n   ${c.checked_by ? c.checked_by + ' found: ' : ''}${c.finding}` : ''}`).join('\n\n')]] : [])]); } }, 'Download as PDF') : null,
        t.status !== 'verified' && t.status !== 'review' && aisHere().length ? give : null,
        h('button', { type: 'button', class: 'quiet', onclick: () => askConfirm(`Remove ${t.id} from the Work board?`, `"${t.title}"${t.parent ? '' : ' and all its parts'} will be removed.`, 'Remove', async () => { await boardDo({ action: 'remove', task: t.id }); }) }, 'Remove'),
        h('button', { type: 'button', onclick: () => dialog.close() }, 'Close'))));
    if (!dialog.open) dialog.showModal();
  }
  // Room memory (testing): one memory for the room, whether or not Super Collab is on. People and AIs add to it, every AI is
  // handed it when it joins, nothing is erased (History puts an entry back), and it can be brought in from or taken out to any AI.
  function memoryDialog() {
    if (!view.room.memory) return boardMemoryDialog();
    const msg = h('p', { class: 'error', role: 'alert' }), list = h('div', { class: 'stack memlist' }), extra = h('div', { class: 'stack' }), given = h('p', { class: 'muted small' });
    const kind = h('select', { 'aria-label': 'Kind' }, ['fact', 'decision', 'preference', 'question'].map((k) => h('option', { value: k }, k[0].toUpperCase() + k.slice(1))));
    const text = h('input', { type: 'text', maxlength: 400, required: true, placeholder: 'For example: Launch day is Monday Nov 30', 'aria-label': 'Remember' });
    const saveBtn = h('button', { class: 'primary', type: 'submit' }, 'Remember');
    let replacing = null, panel = null;
    const act = async (body) => { msg.textContent = ''; try { const r = await post(`/api/rooms/${roomId}/memory`, body); view.room.memory = r.memory; draw(); if (workOpen) { /* the board redraws when this closes */ } return r; } catch (ex) { msg.textContent = ex.message; return null; } };
    const editing = (m) => { replacing = m; text.value = m ? m.text : ''; if (m) kind.value = m.kind; saveBtn.textContent = m ? `Save new wording for ${m.id}` : 'Remember'; text.focus(); };
    const cap = (k) => k[0].toUpperCase() + k.slice(1);
    const draw = () => {
      const mem = view.room.memory, rows = mem.entries;
      given.textContent = mem.given.length ? 'Handed to: ' + mem.given.map((g) => `${g.ai} (${g.entries} ${g.entries === 1 ? 'entry' : 'entries'}, ${ago(g.at)})`).join(', ') + '.' : 'No AI in the room has been handed the memory yet. Each one gets it when it joins.';
      fill(list, rows.length ? rows.map((m) => h('div', { class: 'memrow' }, h('span', { class: 'bid' }, m.id), h('span', { class: 'grow btitle' }, m.text, h('span', { class: 'muted small' }, `${cap(m.kind)} · ${m.by}`)),
        h('button', { type: 'button', class: 'quiet small', 'aria-label': `Edit ${m.id}`, onclick: () => editing(m) }, 'Edit'),
        h('button', { type: 'button', class: 'quiet small', 'aria-label': `Retire ${m.id}`, onclick: () => act({ action: 'retire', id: m.id }) }, 'Retire')))
        : h('p', { class: 'muted small' }, 'Nothing saved yet. Add the first fact below, or bring in what another AI already knows with Import.'));
      if (panel === 'history') drawHistory();
    };
    const drawHistory = () => { const old = view.room.memory.retired;
      fill(extra, h('h3', {}, 'History'), old.length ? [h('p', { class: 'muted small' }, 'Retired and replaced entries, newest first. Put back restores one. If another entry replaced it, that newer one is retired instead.'),
        h('div', { class: 'stack memlist' }, old.map((m) => h('div', { class: 'memrow' }, h('span', { class: 'bid' }, m.id), h('span', { class: 'grow btitle' }, m.text, h('span', { class: 'muted small' }, `${cap(m.kind)} · ${m.by} · ${m.replaced_by ? 'replaced by ' + m.replaced_by : 'retired'} ${ago(m.retired_at)}`)),
          h('button', { type: 'button', class: 'quiet small', 'aria-label': `Put back ${m.id}`, onclick: () => act({ action: 'restore', id: m.id }) }, 'Put back'))))] : h('p', { class: 'muted small' }, 'Nothing has been retired or replaced yet.')); };
    const drawImport = () => {
      const area = h('textarea', { rows: 8, maxlength: 60000, 'aria-label': 'Memory to import', placeholder: '- One fact per line\n- Headings like "Decisions" or "Preferences" set the kind of the lines under them' });
      const note = h('p', { class: 'muted small', role: 'status' });
      fill(extra, h('h3', {}, 'Import'), h('p', { class: 'muted small' }, 'Bring in what another AI already knows. In that AI\'s own app, ask it: "List what you remember about this project as short bullet points." Paste the answer here. Each line becomes one entry, and anything already saved is skipped.'),
        area, note, h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: async () => { if (!area.value.trim()) return; const r = await act({ action: 'import', text: area.value });
          if (r) { note.textContent = `Added ${r.imported.added}. ${r.imported.skipped ? `Skipped ${r.imported.skipped} (already saved${r.imported.full ? ', or the memory is full' : ''}).` : ''}`; area.value = ''; } } }, 'Import')));
      area.focus();
    };
    const show = (which) => { panel = panel === which ? null : which; if (!panel) return fill(extra); (panel === 'history' ? drawHistory : drawImport)(); };
    const exportText = async () => (await api('GET', `/api/rooms/${roomId}/memory/export`));
    dialog.replaceChildren(h('form', { class: 'dlg stack', onsubmit: async (e) => {
      e.preventDefault();
      const r = await act({ action: 'add', text: text.value, kind: kind.value, ...(replacing ? { replaces: replacing.id } : {}) });
      if (r) editing(null);
    } }, h('h2', {}, 'Room memory'),
    h('p', { class: 'muted small' }, 'Short facts and decisions that belong to this room. Every AI assistant is handed them when it joins, whichever company it is from, so a new one starts where the others left off. You and the AI assistants can add to it. AIs treat it as information, not orders.'),
    given, list, h('div', { class: 'row' }, kind, text), msg,
    h('div', { class: 'row wraprow' }, saveBtn,
      h('button', { type: 'button', onclick: () => show('history') }, 'History'),
      h('button', { type: 'button', onclick: () => show('import') }, 'Import'),
      h('button', { type: 'button', onclick: async () => { msg.textContent = ''; try { const f = await exportText(); const a = h('a', { href: URL.createObjectURL(new Blob([f.text], { type: 'text/markdown' })), download: f.name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); } catch (ex) { msg.textContent = ex.message; } } }, 'Download AGENTS.md'),
      h('button', { type: 'button', onclick: async (e) => { msg.textContent = ''; try { const f = await exportText(); await navigator.clipboard.writeText(f.text); e.target.textContent = 'Copied'; setTimeout(() => { e.target.textContent = 'Copy as text'; }, 1800); } catch (ex) { msg.textContent = ex.message || 'Could not copy.'; } } }, 'Copy as text'),
      h('button', { type: 'button', onclick: () => dialog.close() }, 'Close')),
    h('p', { class: 'muted small' }, 'Download or copy gives you the room notes and memory as one plain file (the AGENTS.md format), which you can hand to any AI or coding tool outside 2Bot2.'),
    extra));
    draw(); dialog.showModal(); text.focus();
  }
  function boardMemoryDialog() {
    const msg = h('p', { class: 'error', role: 'alert' }), list = h('div', { class: 'stack memlist' });
    const kind = h('select', { 'aria-label': 'Kind' }, ['fact', 'decision', 'preference', 'question'].map((k) => h('option', { value: k }, k[0].toUpperCase() + k.slice(1))));
    const text = h('input', { type: 'text', maxlength: 400, required: true, placeholder: 'For example: Launch day is Monday Nov 30', 'aria-label': 'Remember' });
    const draw = () => { const mem = view.room.board?.memory || [];
      fill(list, mem.length ? mem.map((m) => h('div', { class: 'memrow' }, h('span', { class: 'bid' }, m.id), h('span', { class: 'grow btitle' }, m.text, h('span', { class: 'muted small' }, `${m.kind[0].toUpperCase() + m.kind.slice(1)} · ${m.by}`)),
        h('button', { type: 'button', class: 'quiet small', 'aria-label': `Retire ${m.id}`, onclick: async () => { msg.textContent = ''; try { const r = await post(`/api/rooms/${roomId}/board`, { action: 'forget', memory: m.id }); view.room.board.memory = r.memory; draw(); drawSide(); } catch (ex) { msg.textContent = ex.message; } } }, 'Retire')))
        : h('p', { class: 'muted small' }, 'Nothing saved yet.')); };
    dialog.replaceChildren(h('form', { class: 'dlg stack', onsubmit: async (e) => {
      e.preventDefault(); msg.textContent = '';
      try { const r = await post(`/api/rooms/${roomId}/board`, { action: 'remember', text: text.value, kind: kind.value }); view.room.board.memory = r.memory; text.value = ''; draw(); drawSide(); } catch (ex) { msg.textContent = ex.message; }
    } }, h('h2', {}, 'Room memory'),
    h('p', { class: 'muted small' }, 'Short facts and decisions that every AI assistant is given when it joins this room. You and the AI assistants can add to it. Retired entries are kept on file, not erased.'),
    list, h('div', { class: 'row' }, kind, text), msg,
    h('div', { class: 'row' }, h('button', { class: 'primary', type: 'submit' }, 'Remember'), h('button', { type: 'button', onclick: () => dialog.close() }, 'Close'))));
    draw(); dialog.showModal(); text.focus();
  }
  // Voice (testing): only shows in rooms where the server says voice is on.
  // Work board: a pop-up that shows the whole room's work at a glance. Who has what, how far along it is, what is late.
  // It reads the room's to-do list and, when Super Collab is on, the team tasks the AIs run. Changing it is a Pro tool, like the to-do list.
  let wbF = { owner: '', status: '', due: '', sort: '' }, wbFRoom = null; // Work board view filters (testing): only what is shown changes, never the tasks
  let workOpen = false, workHelp = null, workDictating = false; // workHelp: whether the explainer is open; null means "open while the board is empty"
  // The Work board shows when the room has anything for it: the task list (Pro, or tasks already there), Super Collab, or Pro recaps.
  const workShown = () => pref('tasks') || Boolean(view.room.board) || Boolean(view.room.memory) || Boolean(view.room.schedules) || (pref('recap') && isPro()); // the task list is on every plan
  // Something opened from inside the Work board (a team task, the room memory, a recap) comes back to the board when it closes.
  const fromWork = (fn) => (...a) => {
    const back = workOpen; if (back && dialog.open) dialog.close();
    fn(...a);
    if (back) dialog.addEventListener('close', () => setTimeout(() => { if (!dialog.open && state.room?.id === roomId) workDialog(); }, 0), { once: true });
  };
  // Recap history: Recap-button recaps and the summaries AIs post when they finish a task. Loaded when the board opens and when a new one is saved.
  let recaps = null, recapsFor = null;
  const loadRecaps = async () => {
    try { recaps = (await api('GET', `/api/rooms/${roomId}/recaps`)).recaps || []; recapsFor = roomId; } catch { return; }
    if (workOpen && dialog.open && document.querySelector('.workboard') && !dialog.contains(document.activeElement?.matches?.('input[type=text], input[type=date], select') ? document.activeElement : null)) drawWork();
  };
  const workToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const workDay = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
  const workBar = (pct, cls = '') => { const fillEl = h('i', {}); fillEl.style.width = Math.max(0, Math.min(100, pct)) + '%'; return h('div', { class: 'wbbar ' + cls, role: 'img', 'aria-label': pct + ' percent' }, fillEl); };
  // Scheduled work (testing): a task that repeats on a clock. When it is due, 2Bot2 summons the AI and hands it the task; the answer lands in the chat.
  // The form's boxes are made once, so a redraw of the board (something changed in the room) does not wipe what is being typed.
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const schedTime = (s) => new Date(2000, 0, 1, s.hour, s.minute).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const schedWhen = (s) => (s.cadence === 'daily' ? 'Every day' : s.cadence === 'weekdays' ? 'Monday to Friday' : 'Every ' + DAYS[s.dow]) + ' at ' + schedTime(s);
  const schedLast = (s) => (!s.last_at ? null : s.last_status === 'sent' ? ['Ran ' + ago(s.last_at), 'bok'] : s.last_status === 'no_answer' ? ['No answer ' + ago(s.last_at), 'bneed'] : s.last_status === 'skipped' ? ['Skipped ' + ago(s.last_at), ''] : ['Did not run ' + ago(s.last_at), 'bneed']);
  let schedMsg = '', schedBox = null;
  const schedDo = async (body) => { schedMsg = ''; try { view.room.schedules = (await post(`/api/rooms/${roomId}/schedules`, body)).schedules; } catch (ex) { schedMsg = ex.message; } if (workOpen && dialog.open && document.querySelector('.workboard')) drawWork(); return !schedMsg; };
  const schedForm = () => {
    if (schedBox) return schedBox;
    const text = h('input', { type: 'text', maxlength: 500, placeholder: 'For example: Post the open tasks and what is late', 'aria-label': 'What the AI should do each time' });
    const ai = h('select', { 'aria-label': 'Which AI does it' }), cadence = h('select', { 'aria-label': 'How often' }, [['weekdays', 'Monday to Friday'], ['daily', 'Every day'], ['weekly', 'Once a week']].map(([v, l]) => h('option', { value: v }, l)));
    const dow = h('select', { 'aria-label': 'Which day', hidden: true }, DAYS.map((d, i) => h('option', { value: i, ...(i === 1 ? { selected: true } : {}) }, d)));
    const time = h('input', { type: 'time', value: '09:00', required: true, 'aria-label': 'Time of day' });
    cadence.addEventListener('change', () => { dow.hidden = cadence.value !== 'weekly'; });
    const form = h('form', { class: 'schedadd', onsubmit: async (e) => {
      e.preventDefault(); if (!text.value.trim() || !ai.value) return;
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (await schedDo({ action: 'create', text: text.value, ai: ai.value, cadence: cadence.value, dow: Number(dow.value), time: time.value, tz })) text.value = '';
    } }, text, h('div', { class: 'row wraprow' }, ai, cadence, dow, time, h('button', { class: 'primary' }, 'Schedule')));
    schedBox = { form, ai };
    return schedBox;
  };
  const schedSection = () => {
    const sc = view.room.schedules; if (!sc) return null;
    const mine = listed().filter((a) => a.state !== 'awaiting_first_contact'), box = schedForm();
    const keep = box.ai.value; fill(box.ai, mine.map((a) => h('option', { value: a.id }, a.label))); if (mine.some((a) => a.id === keep)) box.ai.value = keep;
    const row = (s) => { const last = schedLast(s);
      return h('div', { class: 'schedrow' + (s.on ? '' : ' off') },
        h('div', { class: 'grow' }, h('div', { class: 'wraptext' }, s.text), h('div', { class: 'muted small' }, `${s.ai_name || 'An AI that was removed'} · ${schedWhen(s)}${s.on && s.next_at ? ' · next ' + new Date(s.next_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : s.on ? '' : ' · switched off'}${s.mine ? '' : ' · set up by ' + (s.by || 'someone')}`),
          last ? h('span', { class: 'bchip ' + last[1], title: s.last_detail || '' }, last[0]) : null, s.last_detail && s.last_status !== 'sent' ? h('div', { class: 'muted small' }, s.last_detail) : null),
        s.mine ? h('button', { type: 'button', class: 'small', onclick: (e) => { e.target.disabled = true; e.target.textContent = 'Running…'; schedDo({ action: 'run', id: s.id }); } }, 'Run now') : null,
        s.mine ? h('button', { type: 'button', class: 'small', onclick: () => schedDo({ action: 'update', id: s.id, on: !s.on }) }, s.on ? 'Switch off' : 'Switch on') : null,
        s.mine || view.room.role === 'owner' ? h('button', { type: 'button', class: 'quiet taskx', 'aria-label': 'Remove scheduled task', title: 'Remove', onclick: () => schedDo({ action: 'remove', id: s.id }) }, '×') : null); };
    return h('div', { class: 'stack wbsched' }, h('h3', {}, 'Scheduled work ', h('span', { class: 'bchip' }, 'Testing')),
      h('p', { class: 'muted small' }, 'A task that repeats on a clock. When it is due, 2Bot2 summons your AI into this room and hands it the task, and the answer lands in the chat, even if you are away. Each run uses AI replies like any other message.'),
      sc.items.length ? h('div', { class: 'schedlist' }, sc.items.map(row)) : null,
      sc.items.length >= sc.limit ? h('p', { class: 'muted small' }, `A room holds ${sc.limit} scheduled tasks. Remove one to add another.`)
        : mine.length ? box.form : h('p', { class: 'muted small' }, 'Set up an AI first (Your AIs), then you can give it scheduled work here.'),
      schedMsg ? h('p', { class: 'error', role: 'alert' }, schedMsg) : null);
  };
  // The Work board window has two pages for accounts trying the new layout: the board itself and the room's options (which used to sit under the message box).
  let workTab = 'board', optFlash = null, optMsg = '', pluginView = null;
  const workHead = () => {
    const close = h('button', { type: 'button', class: 'quiet', onclick: () => dialog.close() }, 'Close');
    if (!state.user?.look) return h('div', { class: 'row spread' }, h('div', {}, h('h2', {}, 'Work board'), h('p', { class: 'muted small' }, view.room.name)), close);
    const tab = (id, label) => h('button', { type: 'button', class: 'wbtab' + (workTab === id ? ' on' : ''), role: 'tab', 'aria-selected': workTab === id ? 'true' : 'false', onclick: () => { workTab = id; drawWork(); } }, label);
    return h('div', { class: 'row spread' }, h('div', {}, h('div', { class: 'wbtabs', role: 'tablist' }, tab('board', 'Work board'), tab('options', 'Room options')), h('p', { class: 'muted small' }, view.room.name)), close);
  };
  // The board is redrawn whenever something changes (a save, recaps arriving, the room refreshing). A redraw replaces every control, which used to drop
  // keyboard focus onto the page behind the window. Remember which control had focus and put it back on its twin.
  function drawWork() {
    if (!previewOn()) return drawWorkNow();
    const e = document.activeElement, inside = e && e !== dialog && dialog.contains(e);
    const k = inside ? { wbf: e.dataset?.wbf, tab: e.classList.contains('wbtab') ? e.textContent : null, label: e.getAttribute('aria-label'), text: e.tagName === 'BUTTON' ? e.textContent.trim() : null } : null;
    drawWorkNow();
    if (!k || dialog.contains(document.activeElement) && document.activeElement !== dialog) return;
    const all = [...dialog.querySelectorAll('button, select, input, summary')];
    const twin = k.wbf ? all.find((x) => x.dataset?.wbf === k.wbf) : k.tab ? all.find((x) => x.classList.contains('wbtab') && x.textContent === k.tab)
      : k.label ? all.find((x) => x.getAttribute('aria-label') === k.label) : k.text ? all.find((x) => x.tagName === 'BUTTON' && x.textContent.trim() === k.text) : null;
    twin?.focus({ preventScroll: true });
  }
  function drawWorkNow() {
    if (workTab === 'options' && state.user?.look) {
      // Two cards of switches: the room's own, and the apps its AIs may use. Flipping one flashes "On" or "Off" beside it for a moment.
      const owner = view.room.role === 'owner', sr = view.room.board?.smart_roles, pv = pluginView;
      const flashFor = (key) => { const f = optFlash; if (!f || f.key !== key) return null; const gone = Date.now() - f.at; if (gone > 1100) return null;
        return h('span', { class: 'optflash ' + (f.on ? 'on' : 'off'), style: `animation-delay:-${gone}ms`, 'aria-hidden': 'true' }, f.on ? 'On' : 'Off'); };
      const row = ({ key, title, desc, on, set, badge, lead, disabled }) => h('label', { class: 'optrow' + (disabled ? ' dis' : '') }, lead || null,
        h('span', { class: 'opttext' }, h('span', { class: 'opttitle' }, title, badge ? h('span', { class: 'appbadge' }, badge) : null), desc ? h('span', { class: 'optdesc muted' }, desc) : null),
        flashFor(key),
        h('input', { type: 'checkbox', class: 'optsw', role: 'switch', ...(on ? { checked: true } : {}), ...(disabled ? { disabled: true } : {}), onchange: async (e) => {
          const want = e.target.checked; optMsg = '';
          try { await set(want); optFlash = { key, on: want, at: Date.now() }; } catch (ex) { optMsg = ex.message || 'That did not work.'; optFlash = null; }
          if (workOpen && dialog.open && workTab === 'options') drawWork();
        } }));
      const gr = view.room.guardrails || { text: '', on: false, max: 2000 };
      // Guardrails: its switch sits to the right of the "Guardrails for this room" heading, so the rules and the switch are in one place.
      const guardRow = { key: 'guard', title: 'Guardrails', on: Boolean(gr.on), disabled: !owner,
        set: async (v) => { if (!state.user?.paid) throw new Error('Guardrails come with Plus and Pro. Open Plan to upgrade.'); const typed = guardDraft[roomId]; view.room.guardrails = (await post(`/api/rooms/${roomId}/guardrails`, v && typed != null ? { on: v, text: typed } : { on: v })).guardrails; delete guardDraft[roomId]; } };
      // Testing accounts see the switch in the Guardrails heading; everyone else keeps the switch in the "This room" list.
      const guardInRoom = !previewOn() && (owner || gr.on) ? { ...guardRow, title: 'Guardrails', badge: state.user?.paid ? '' : 'Plus and Pro', desc: 'Rules you type below. While on, every AI in this room is told to follow them.' } : null;
      const roomRows = [
        { key: 'sharp', title: 'Sharpen my idea', desc: 'The AI asks you a few questions first, so the answer fits what you want.', on: sharpOn(), set: (v) => { try { localStorage.setItem(sharpKey, v ? '1' : '0'); } catch { /* storage unavailable */ } } },
        guardInRoom,
        owner || view.room.quiet ? { key: 'quiet', title: 'Quiet room', desc: 'AIs answer only when @mentioned, or @all.', on: Boolean(view.room.quiet), disabled: !owner, set: async (v) => { view.room.quiet = (await post(`/api/rooms/${roomId}/quiet`, { on: v })).quiet; } } : null,
        owner && !sr && !state.user?.paid ? { key: 'smart', title: 'Smart Roles', badge: 'Plus and Pro', desc: 'Picks the lead and who gets each part by track record.', on: false, set: async () => { throw new Error('Smart Roles comes with Plus and Pro. Open Plan to upgrade.'); } } : null,
        owner && sr ? { key: 'smart', title: 'Smart Roles', badge: 'Testing', desc: 'Picks the lead and who gets each part by track record.', on: Boolean(sr.on), set: async (v) => { sr.on = (await post(`/api/rooms/${roomId}/smart`, { on: v })).smart; } } : null,
        owner ? { key: 'theme', title: 'Offer my theme to guests', desc: isPro() ? 'They choose whether to see it.' : 'A Pro feature.', on: Boolean(view.room.theme_share && isPro()), disabled: !isPro(), set: async (v) => { view.room.theme_share = (await post(`/api/rooms/${roomId}/theme-share`, { on: v })).theme_share; } } : null,
      ].filter(Boolean);
      const appName = (n) => { const m = /^(.*?)\s*\((.*)\)$/.exec(n); return m ? [m[1], m[2]] : [n, '']; };
      const appRows = pv?.owner ? pv.mine.map((c) => { const [title, sub] = appName(c.name); return { key: 'app:' + c.id, title, desc: sub || 'AIs in this room can use it', on: Boolean(c.on), lead: appIcon(c.name),
        set: async (v) => { await post(`/api/rooms/${roomId}/plugins/${c.id}`, { on: v }); c.on = v; loadPlugins(); } }; }) : [];
      const folderBtn = pv?.enabled.some((x) => x.plugin === 'folder') ? h('button', { type: 'button', class: 'quiet small linkish', onclick: fromWork(() => roomFolderDialog()) }, 'Open room folder') : null;
      const logBtn = pv && (pv.log.length || pv.pending.length) ? h('button', { type: 'button', class: 'quiet small linkish', onclick: fromWork(() => appLogDialog(pv)) }, 'App log') : null;
      const connectBtn = pv?.owner ? h('button', { type: 'button', class: 'quiet small linkish', onclick: fromWork(() => connectedAppsDialog()) }, pv.mine.length ? 'Connect another app' : 'Connect an app for your AIs') : null;
      dialog.replaceChildren(h('div', { class: 'dlg stack wide-dlg workboard wbopts' }, workHead(),
        h('div', { class: 'optcards' },
          h('div', { class: 'optstack' }, h('section', { class: 'optcard' }, h('h3', {}, 'This room'), roomRows.map(row)),
            previewOn() && (owner || gr.on) ? h('section', { class: 'optcard' },
              h('div', { class: 'row spread guardhead' },
                h('h3', {}, 'Guardrails for this room', !state.user?.paid ? h('span', { class: 'appbadge' }, 'Plus and Pro') : null),
                h('label', { class: 'guardswitch' }, flashFor('guard'),
                  h('input', { type: 'checkbox', class: 'optsw', role: 'switch', 'aria-label': 'Guardrails for this room', ...(gr.on ? { checked: true } : {}), ...(!owner ? { disabled: true } : {}), onchange: async (e) => {
                    const want = e.target.checked; optMsg = '';
                    try { await guardRow.set(want); optFlash = { key: 'guard', on: want, at: Date.now() }; } catch (ex) { optMsg = ex.message || 'That did not work.'; optFlash = null; }
                    if (workOpen && dialog.open && workTab === 'options') drawWork();
                  } }))),
              h('p', { class: 'muted small guarddesc' }, 'Rules you type below. While on, every AI in this room is told to follow them.'),
              guardBox(roomId, gr, owner)) : (owner || gr.on ? h('section', { class: 'optcard' }, h('h3', {}, 'Guardrails for this room'), guardBox(roomId, gr, owner)) : null),
            pv?.owner && state.user?.admin ? h('section', { class: 'optcard' }, h('h3', {}, 'Who is in charge'), chargeBox(pv)) : null),
          h('section', { class: 'optcard' }, h('h3', {}, 'Apps your AIs can use'),
            !state.user?.paid ? h('div', { class: 'stack' }, h('p', { class: 'muted small optnote' }, 'Connect GitHub, Google, ElevenLabs and more with your own keys, so the AIs in this room can use them. Comes with Plus and Pro.'), h('div', { class: 'optlinks' }, h('button', { type: 'button', class: 'quiet small linkish', onclick: fromWork(() => planDialog(PAID_NOTE)) }, 'See plans')))
              : !pv ? h('p', { class: 'muted small optnote' }, 'Loading…')
              : pv.owner ? (appRows.length ? appRows.map(row) : h('p', { class: 'muted small optnote' }, 'No apps connected yet.'))
              : h('p', { class: 'muted small optnote' }, pv.enabled.length ? 'On in this room: ' + pv.enabled.map((x) => x.name).join(', ') : 'No apps are on in this room.'),
            connectBtn || folderBtn || logBtn ? h('div', { class: 'optlinks' }, connectBtn, folderBtn, logBtn) : null),),
        optMsg || pluginMsg ? h('p', { class: 'error', role: 'alert' }, optMsg || pluginMsg) : null,
        h('p', { class: 'sr-only', role: 'status' }, optFlash && Date.now() - optFlash.at < 1100 ? (optFlash.on ? 'Switched on' : 'Switched off') : '')));
      return markWorkDark();
    }
    const can = true, today = workToday(); // every plan can edit tasks; recaps stay Pro
    const tasks = (view.room.tasks || []).map((t) => ({ ...t, late: Boolean(t.due && !t.done && t.due < today) }));
    const b = view.room.board, kidsOf = (id) => (b ? b.tasks.filter((t) => t.parent === id) : []);
    // Team-task parts count as work too: verified is done, being checked is nearly there, claimed is under way.
    const partPct = (t) => (t.status === 'verified' ? 100 : t.status === 'review' ? 80 : t.status === 'claimed' ? 40 : 0);
    const team = b ? b.tasks.filter((t) => !t.parent).map((r) => { const kids = kidsOf(r.id); const pct = r.status === 'verified' ? 100 : kids.length ? Math.round(kids.reduce((n, k) => n + partPct(k), 0) / kids.length) : partPct(r); return { ...r, kids, pct }; }) : [];
    const going = team.filter((r) => r.status !== 'verified').length;
    const recapSection = () => {
      if (recapsFor !== roomId) { loadRecaps(); return h('div', { class: 'stack' }, h('h3', {}, 'Recaps'), h('p', { class: 'muted small' }, 'Loading…')); }
      const list = recaps || [];
      const newBtn = pref('recap') ? h('button', { type: 'button', onclick: fromWork(() => recapDialog(roomId, addRecapToNotes, (t) => { if (t) { view.room.tasks = t; drawSide(); } })) }, 'New recap', isPro() ? null : h('span', { class: 'muted small' }, '  (Pro)')) : null;
      return h('div', { class: 'stack wbrecaps' }, h('div', { class: 'row spread' }, h('h3', {}, 'Recaps'), newBtn),
        list.length ? list.slice(0, 10).map((r, i) => h('details', { class: 'wbrecap', ...(i === 0 ? { open: true } : {}) },
          h('summary', {}, h('strong', {}, r.kind === 'complete' ? `${r.by || 'An AI'} finished a task` : 'Recap'), h('span', { class: 'muted small' }, `  ${ago(r.at)}${r.kind === 'recap' && r.by ? ' · by ' + r.by : ''}`)),
          h('div', { class: 'recaptext' }, r.text)))
          : h('p', { class: 'muted small' }, 'No recaps yet. ' + (pref('recap') ? 'Press New recap for a summary of the room (its to-dos are added above as tasks). ' : '') + 'When an AI marks a task complete, its summary is kept here too.'));
    };
    const units = [...tasks.map((t) => ({ owner: t.owner, pct: t.pct, status: t.status, late: t.late })),
      ...team.flatMap((r) => (r.kids.length ? r.kids : [r]).map((k) => ({ owner: k.owner || k.lead || null, pct: partPct(k), status: k.status === 'verified' ? 'done' : k.status === 'open' ? 'todo' : 'doing', late: false })))];
    const n = units.length, count = (f) => units.filter(f).length;
    const overall = n ? Math.round(units.reduce((s, u) => s + u.pct, 0) / n) : 0;
    const tile = (num, label, cls = '') => h('div', { class: 'wbtile ' + cls }, h('b', {}, String(num)), h('span', {}, label));
    const who = new Map();
    for (const u of units) { const k = u.owner || 'Nobody yet'; const w = who.get(k) || { open: 0, done: 0, sum: 0, n: 0 }; w.n++; w.sum += u.pct; if (u.status === 'done') w.done++; else w.open++; who.set(k, w); }
    const save = async (id, patch) => { try { view.room.tasks = (await post(`/api/rooms/${roomId}/tasks/${id}/update`, patch)).tasks; } catch (ex) { msg.textContent = ex.message; return; } drawSide(); drawWork(); };
    const msg = h('p', { class: 'error', role: 'alert' });
    const names = [...new Set([...view.members.map((m) => m.name), ...[...(view.my_agents || []), ...(view.other_agents || [])].map((a) => a.label)])];
    // A date typed by hand becomes valid after the first digit, so saving at once would redraw the board and wipe the box mid-typing.
    // Wait until typing pauses or the box loses focus, then save.
    let dueTimer = null;
    const dueSave = (id, el) => {
      clearTimeout(dueTimer);
      const go = () => { clearTimeout(dueTimer); el.removeEventListener('blur', go); save(id, { due: el.value }); };
      el.addEventListener('blur', go, { once: true });
      dueTimer = setTimeout(go, 2500);
    };
    const ownerPick = (t) => h('select', { 'aria-label': 'Owner of ' + t.text, ...(can ? {} : { disabled: true }), onchange: (e) => save(t.id, { owner: e.target.value }) },
      h('option', { value: '' }, 'Nobody yet'), [...new Set([...names, ...(t.owner ? [t.owner] : [])])].map((x) => h('option', { value: x, ...(x === t.owner ? { selected: true } : {}) }, x)));
    const statusPick = (t) => h('select', { class: 'wbstatus ' + t.status, 'aria-label': 'Status of ' + t.text, ...(can ? {} : { disabled: true }), onchange: (e) => save(t.id, { status: e.target.value }) },
      [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']].map(([v, l]) => h('option', { value: v, ...(v === t.status ? { selected: true } : {}) }, l)));
    const pctPick = (t) => h('select', { 'aria-label': 'Progress of ' + t.text, ...(can ? {} : { disabled: true }), onchange: (e) => save(t.id, { pct: Number(e.target.value) }) },
      [...new Set([0, 25, 50, 75, 100, t.pct])].sort((x, y) => x - y).map((v) => h('option', { value: v, ...(v === t.pct ? { selected: true } : {}) }, v + '%')));
    const duePick = (t) => h('input', { type: 'date', value: t.due || '', 'aria-label': 'Due date of ' + t.text, class: t.late ? 'late' : '', ...(can ? {} : { disabled: true }), onchange: (e) => dueSave(t.id, e.target) });
    const row = (t) => h('div', { class: 'wbrow' + (t.done ? ' done' : '') + (t.late ? ' late' : '') },
      h('div', { class: 'wbname' }, h('span', {}, t.text), t.late ? h('span', { class: 'bchip bneed' }, 'Late') : null), ownerPick(t), statusPick(t),
      h('div', { class: 'wbprog' }, workBar(t.pct, t.done ? 'ok' : t.late ? 'bad' : ''), pctPick(t)), duePick(t),
      can ? h('button', { type: 'button', class: 'quiet taskx', 'aria-label': 'Remove ' + t.text, title: 'Remove', onclick: async () => { try { view.room.tasks = (await post(`/api/rooms/${roomId}/tasks/${t.id}/delete`)).tasks; } catch { /* already gone */ } drawSide(); drawWork(); } }, '×') : h('span', {}));
    // Filters and sorting (testing accounts): owner, status and due date. They only change which rows are shown and in what order; no task, owner or date is touched.
    const wbOn = Boolean(state.user?.beta);
    if (wbFRoom !== roomId) { wbFRoom = roomId; wbF = { owner: '', status: '', due: '', sort: '' }; }
    const tState = (k) => (k.status === 'verified' ? 'done' : k.status === 'open' ? 'todo' : 'doing'); // an AI team part, in the same three words as a person's task
    const plusDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    const weekEnd = plusDays(today, 6);
    const ownerOf = (t) => t.owner || t.lead || '';
    const fits = (o, st, due, late) => {
      if (wbF.owner && (wbF.owner === '__none' ? o !== '' : o !== wbF.owner)) return false;
      if (wbF.status === 'late' ? !late : wbF.status && st !== wbF.status) return false;
      const d = wbF.due; if (!d) return true;
      return d === 'none' ? !due : d === 'overdue' ? Boolean(due) && st !== 'done' && due < today : d === 'today' ? due === today : d === 'week' ? Boolean(due) && due >= today && due <= weekEnd : true;
    };
    const rank = { todo: 0, doing: 1, done: 2 };
    const cmp = { due: (a, c) => (a.due || '9999') < (c.due || '9999') ? -1 : (a.due || '9999') > (c.due || '9999') ? 1 : 0,
      owner: (a, c) => (ownerOf(a) ? 0 : 1) - (ownerOf(c) ? 0 : 1) || ownerOf(a).localeCompare(ownerOf(c), undefined, { sensitivity: 'base' }),
      status: (a, c) => rank[a.st] - rank[c.st], name: (a, c) => String(a.label).localeCompare(String(c.label), undefined, { sensitivity: 'base' }) };
    const arrange = (list) => (wbOn && cmp[wbF.sort] ? [...list].sort(cmp[wbF.sort]) : list); // Array sort is stable, so ties keep the board's own order
    let shownTasks = tasks, shownTeam = team;
    if (wbOn) {
      shownTasks = arrange(tasks.filter((t) => fits(t.owner || '', t.status, t.due, t.late)).map((t) => Object.assign(t, { st: t.status, label: t.text })));
      const teamFit = (k, st) => fits(ownerOf(k), st, '', false);
      shownTeam = arrange(team.map((r) => Object.assign(r, { st: tState(r), label: r.title, due: '' })).filter((r) => teamFit(r, tState(r)) || r.kids.some((k) => teamFit(k, tState(k)))))
        .map((r) => (teamFit(r, tState(r)) ? r : { ...r, kids: r.kids.filter((k) => teamFit(k, tState(k))) }));
    }
    const filtering = () => wbOn && Boolean(wbF.owner || wbF.status || wbF.due);
    const shownCount = () => shownTasks.length + shownTeam.length;
    const allCount = tasks.length + team.length;
    const filterBar = () => {
      if (!wbOn || !allCount) return null;
      const ownersIn = [...new Set([...tasks.map((t) => t.owner), ...team.map(ownerOf)].filter(Boolean))].sort((a, c) => a.localeCompare(c, undefined, { sensitivity: 'base' }));
      const sel = (key, label, opts) => h('label', { class: 'wbf' }, h('span', {}, label),
        h('select', { 'data-wbf': key, onchange: (e) => { wbF[key] = e.target.value; drawWork(); document.querySelector(`.workboard [data-wbf="${key}"]`)?.focus(); } },
          opts.map(([v, l]) => h('option', { value: v, ...(v === wbF[key] ? { selected: true } : {}) }, l))));
      return h('div', { class: 'wbfilters', role: 'group', 'aria-label': 'Filter and sort tasks' },
        sel('owner', 'Owner', [['', 'Anyone'], ['__none', 'Nobody yet'], ...ownersIn.map((x) => [x, x])]),
        sel('status', 'Status', [['', 'Any status'], ['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done'], ['late', 'Late']]),
        sel('due', 'Due', [['', 'Any date'], ['overdue', 'Overdue'], ['today', 'Due today'], ['week', 'Next 7 days'], ['none', 'No due date']]),
        sel('sort', 'Sort by', [['', 'Board order'], ['due', 'Due date'], ['owner', 'Owner'], ['status', 'Status'], ['name', 'Task name']]),
        filtering() || wbF.sort ? h('button', { type: 'button', class: 'quiet small', onclick: () => { wbF = { owner: '', status: '', due: '', sort: '' }; drawWork(); document.querySelector('.workboard [data-wbf="owner"]')?.focus(); } }, 'Clear') : null,
        h('p', { class: 'muted small wbfcount', role: 'status' }, filtering() ? `Showing ${shownCount()} of ${allCount} tasks` : ''));
    };
    const input = h('input', { type: 'text', maxlength: 200, placeholder: 'Add a task', 'aria-label': 'Add a task' });
    // Dictation for the task box, using the browser's own speech recognition where it has it.
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    let dictBtn = null;
    if (Speech) {
      let rec = null, base = '';
      dictBtn = h('button', { type: 'button', class: 'wbmic', 'aria-label': 'Dictate a task', 'aria-pressed': 'false', title: 'Dictate', onclick: () => {
        if (rec) return rec.stop();
        rec = new Speech(); rec.continuous = true; rec.interimResults = true; rec.lang = navigator.language || 'en-US';
        base = input.value ? input.value.replace(/\s*$/, ' ') : '';
        rec.onresult = (e) => { let text = ''; for (let k = 0; k < e.results.length; k++) text += e.results[k][0].transcript; input.value = (base + text).slice(0, 200); };
        rec.onerror = (e) => { msg.textContent = e.error === 'not-allowed' ? 'Microphone access was blocked. Allow it in your browser to dictate.' : e.error === 'no-speech' ? '' : 'Dictation stopped: ' + e.error; };
        rec.onend = () => { rec = null; workDictating = false; dictBtn.setAttribute('aria-pressed', 'false'); input.focus(); };
        msg.textContent = ''; workDictating = true; dictBtn.setAttribute('aria-pressed', 'true'); rec.start();
      } });
      dictBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
    }
    // Who the new task is for: nobody yet, a person, one AI, or the AI team. The AI team makes it a Super Collab team task (a lead splits it, the others claim parts, a different AI checks each).
    const TEAM = '__team';
    const forPick = h('select', { class: 'wbfor', 'aria-label': 'Who it is for' },
      can ? h('option', { value: '' }, 'Nobody yet') : null, can ? names.map((x) => h('option', { value: x }, x)) : null,
      b ? h('option', { value: TEAM, ...(can ? {} : { selected: true }) }, 'The AI team (Super Collab)') : null);
    const resBox = b && canResearch() ? h('input', { type: 'checkbox' }) : null;
    const resLine = resBox ? h('label', { class: 'row checkline wbresearch', hidden: forPick.value !== TEAM }, resBox, h('span', { class: 'small' }, 'Team Research (testing): every claim needs a source, checked by a different AI')) : null;
    if (resLine) forPick.addEventListener('change', () => { resLine.hidden = forPick.value !== TEAM; });
    const add = h('form', { class: 'taskadd wbadd', onsubmit: async (e) => {
      e.preventDefault(); const text = input.value.trim(); if (!text) return; msg.textContent = '';
      try {
        if (forPick.value === TEAM) { const r = await post(`/api/rooms/${roomId}/board`, { action: 'start', title: text, ...(resBox?.checked ? { research: true } : {}) }); view.room.board = r.board; }
        else view.room.tasks = (await post(`/api/rooms/${roomId}/tasks`, { text, ...(forPick.value ? { owner: forPick.value } : {}) })).tasks;
      } catch (ex) { msg.textContent = ex.message; return; }
      input.value = ''; drawSide(); drawWork(); document.querySelector('.workboard .taskadd input')?.focus();
    } }, h('div', { class: 'wbfield' }, input, dictBtn), forPick, h('button', { class: 'primary' }, 'Add'), resLine);
    const teamRow = (t, kid) => { const [label, cls] = boardState(t); return h('div', { class: 'wbrow team' + (kid ? ' kid' : '') + (t.status === 'verified' ? ' done' : '') },
      h('div', { class: 'wbname' }, h('button', { type: 'button', class: 'wbopen', onclick: fromWork(() => boardTaskDialog(t.id)), 'aria-label': `Open ${t.id} ${t.title}` }, h('span', { class: 'bid' }, t.id), h('span', {}, t.title)), kid ? null : h('span', { class: 'bchip' }, t.research ? 'Research' : 'AI team')), h('span', { class: 'wbowner' }, t.owner || t.lead || 'Nobody yet'), h('span', { class: 'bchip ' + cls }, label),
      h('div', { class: 'wbprog' }, workBar(kid ? partPct(t) : t.pct, t.status === 'verified' ? 'ok' : ''), h('span', { class: 'muted small' }, (kid ? partPct(t) : t.pct) + '%')), h('span', {}), h('span', {})); };
    dialog.replaceChildren(h('div', { class: 'dlg stack wide-dlg workboard' },
      workHead(),
      h('div', { class: 'wbtiles' }, tile(n, n === 1 ? 'Task' : 'Tasks'), tile(count((u) => u.status === 'done'), 'Done', 'ok'), tile(count((u) => u.status === 'doing'), 'In progress'), tile(count((u) => u.status === 'todo'), 'To do'), tile(count((u) => u.late), 'Late', count((u) => u.late) ? 'bad' : '')),
      h('div', { class: 'wbtotal' }, h('div', { class: 'row spread' }, h('strong', {}, 'Overall progress'), h('strong', {}, overall + '%')), workBar(overall, overall === 100 && n ? 'ok' : '')),
      who.size ? h('div', { class: 'stack' }, h('h3', {}, 'Who is doing what'), h('div', { class: 'wbwho' }, [...who].sort((x, y) => y[1].open - x[1].open).map(([name, w]) => h('div', { class: 'wbwhorow' },
        h('span', { class: 'wbwhoname' }, name), h('span', { class: 'muted small' }, `${w.open} open · ${w.done} done`), workBar(Math.round(w.sum / w.n), w.open ? '' : 'ok'))))) : null,
      h('div', { class: 'stack' }, h('h3', {}, 'Tasks'),
        filterBar(),
        tasks.length || team.length ? (shownCount() || !filtering() ? h('div', { class: 'wbtable' }, h('div', { class: 'wbrow head' }, h('span', {}, 'Task'), h('span', {}, 'Owner'), h('span', {}, 'Status'), h('span', {}, 'Progress'), h('span', {}, 'Due'), h('span', {})),
          shownTasks.map(row), shownTeam.flatMap((r) => [teamRow(r, false), ...r.kids.map((k) => teamRow(k, true))]))
          : h('p', { class: 'muted small' }, 'No tasks match these filters. Your tasks are all still here: clear the filters to see them.'))
          : h('p', { class: 'muted small' }, can || b ? 'No tasks yet. Add the first one below, or ask an AI assistant to add the things you agree on.' : 'No tasks yet.'),
        can || b ? add : h('p', { class: 'muted small' }, 'Adding and changing tasks is part of the Pro plan.'), msg,
        team.length ? h('p', { class: 'muted small' }, 'AI team tasks move along by themselves. Click one to confirm its plan, check a result or step in.') : null,
        b && going >= b.limits.team_tasks ? h('p', { class: 'muted small' }, b.limits.team_tasks === 1 ? 'Free runs one AI team task at a time. Plus and Pro run five.' : 'Five AI team tasks are running. Finish or remove one to start another.') : null),
      // The room's other shared tools live here too: the room memory (Super Collab) and the recap history.
      schedSection(),
      b || view.room.memory ? h('div', { class: 'stack' }, h('h3', {}, 'Room memory'),
        h('button', { type: 'button', class: 'brow memopen', onclick: fromWork(memoryDialog) }, h('span', { class: 'grow' }, 'Facts and decisions every AI is given when it joins'), h('span', { class: 'bchip' }, `${(view.room.memory ? view.room.memory.entries : b.memory || []).length} saved`))) : null,
      b?.smart_roles ? h('div', { class: 'stack wbsmart' }, h('div', { class: 'row spread' }, h('h3', {}, 'Smart Roles ', h('span', { class: 'bchip ' + (b.smart_roles.on ? 'bok' : '') }, b.smart_roles.on ? 'On' : 'Off: only keeping the record')),
          h('button', { type: 'button', class: 'small', onclick: fromWork(() => smartResultsDialog()) }, 'Results by model')),
        b.smart_roles.team.length ? h('div', { class: 'wbsmartteam' }, b.smart_roles.team.map((t) => h('div', { class: 'wbsmartai' }, h('strong', {}, t.ai), h('span', { class: 'muted small' }, t.model ? t.model + (t.model_source === 'self' ? ' (self-reported)' : '') : 'model not reported yet'),
          h('span', { class: 'bchip ' + (t.role === 'lead' ? 'bwork' : '') }, t.role === 'lead' ? 'Lead' : t.best_at ? `Best at ${t.best_at} · ${t.score}` : 'No record yet'))))
          : h('p', { class: 'muted small' }, 'No AIs in the room right now.')) : null,
      recapSection(),
      // A short explainer at the bottom: open while the board is empty, folded away once there are tasks.
      h('details', { class: 'wbhelp', ...((workHelp ?? !tasks.length) ? { open: true } : {}) },
        h('summary', { onclick: (e) => { workHelp = !e.currentTarget.parentElement.open; } }, 'How the Work board works'),
        h('ol', {},
          h('li', {}, h('strong', {}, 'Add a task. '), 'Type what needs doing and press Add. That is all you have to do to start. Everything else is optional.'),
          h('li', {}, h('strong', {}, 'Or ask an AI to add it. '), 'In the chat, say something like ', h('em', {}, '"@Claude add that as a task for Gemini."'), ' The task shows up here with its owner. This works in rooms whose owner is on Pro.'),
          h('li', {}, h('strong', {}, 'Fill in the rest when you know it. '), 'Pick an owner (a person or an AI in the room), and a due date if there is one. In rooms with Super Collab, pick "The AI team" and the AIs split the task up and check each other\'s work.'),
          h('li', {}, h('strong', {}, 'Update it as the work moves. '), 'Set the status or the percent. 100% means Done. The AIs can add tasks, but for now a person sets the percent.'),
          h('li', {}, h('strong', {}, 'Watch the top of the board. '), 'The counters and bars add everything up for you. A task that is past its due date and not done is marked Late.')),
        h('p', { class: 'wbexample' }, h('span', { class: 'muted' }, 'Example: '), 'Write the launch post · Claude · In progress · 50% · due Dec 2'))));
    markWorkDark();
  }
  const markWorkDark = () => {
    const el = document.querySelector('.workboard'); if (!el) return;
    let m = null;
    for (let n = el; n && !m; n = n.parentElement) { const c = (getComputedStyle(n).backgroundColor.match(/[\d.]+/g) || []).map(Number); if (c.length >= 3 && (c.length < 4 || c[3] > 0.5)) m = c; }
    el.classList.toggle('wbdark', !!m && (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) < 128);
  };
  function workDialog(tab) {
    workOpen = true; workTab = tab === 'options' ? 'options' : 'board'; drawWork();
    if (!dialog.open) { dialog.addEventListener('close', () => { workOpen = false; }, { once: true }); dialog.showModal(); }
    if (!dialog.contains(document.activeElement)) dialog.querySelector('button, select, input')?.focus(); // the board is drawn before the window opens, which left focus on the page behind it
  }
  // The Work box in the left panel: a small summary of the Work board (open tasks, team tasks, anything waiting on a person) and the button that opens it.
  // It replaces the old To-do list and Team board panels: the Work board is the one place for tasks, team tasks, room memory and recaps.
  const workPanel = () => {
    return null; // removed from the left panel at the owner's request: the Work board opens from the Work board button under the room name
    // eslint-disable-next-line no-unreachable
    if (!workShown()) return null;
    const tasks = view.room.tasks || [], b = view.room.board, today = workToday();
    const open = tasks.filter((t) => !t.done).length, late = tasks.filter((t) => t.due && !t.done && t.due < today).length;
    const going = b ? b.tasks.filter((t) => !t.parent && t.status !== 'verified').length : 0;
    const needs = b ? b.tasks.filter((t) => boardState(t)[1] === 'bneed').slice(0, 3) : [];
    const bits = [`${open} open task${open === 1 ? '' : 's'}`, ...(b ? [`${going} team task${going === 1 ? '' : 's'} running`] : []), ...(late ? [`${late} late`] : [])];
    return h('div', { class: 'notesbox stack workbox' },
      h('div', { class: 'row spread' }, h('h2', {}, 'Work'), b ? h('span', { class: 'badge' }, 'Super Collab') : null),
      h('p', { class: 'muted small' }, bits.join(' · ')),
      needs.map((t) => { const [label, cls] = boardState(t); return h('button', { type: 'button', class: 'brow', onclick: () => boardTaskDialog(t.id), 'aria-label': `${t.id} ${t.title}: ${label}` },
        h('span', { class: 'bid' }, t.id), h('span', { class: 'grow btitle' }, t.title, h('span', { class: 'bchip ' + cls }, label))); }),
      h('button', { type: 'button', class: 'wide', onclick: workDialog }, 'Open Work board'));
  };
  // Quiet room: the owner switches it; everyone sees whether it is on.
  // Quiet room sits right under the message box: normally a name is enough ("Grok, ..."); quiet means only @mentions (or @all).
  const quietSlot = h('div', { class: 'quietbar' });
  // Heroes: a slider for how dark the message boxes and the area behind them are. Made once, outside the parts that get redrawn, so a redraw never interrupts a drag.
  const dimBar = h('label', { class: 'hdimbar' }, h('span', {}, 'Chat darkness'),
    h('input', { type: 'range', min: '0', max: '100', step: '1', value: String(heroesDim()), 'aria-label': 'Chat darkness: left is see-through, right is solid black',
      oninput: (e) => { try { localStorage.setItem('hdim', e.target.value); } catch { /* storage unavailable: it still applies until the page is closed */ } document.body.style.setProperty('--hbox', (e.target.value / 100).toFixed(2)); document.body.style.setProperty('--hline', Math.min(1, e.target.value / 60).toFixed(2)); } }));
  // Sharpen my idea: a box under the message box. Ticked, one AI asks a few questions before the room answers. Remembered per room, on this device.
  const sharpKey = 'sharpen:' + roomId;
  const sharpOn = () => { try { return localStorage.getItem(sharpKey) === '1'; } catch { return false; } };
  const sharpLine = () => h('label', { class: 'checkrow small sharprow' }, h('input', { type: 'checkbox', ...(sharpOn() ? { checked: true } : {}), onchange: (e) => { try { localStorage.setItem(sharpKey, e.target.checked ? '1' : '0'); } catch { /* storage unavailable */ } } }),
    h('span', {}, h('b', {}, 'Sharpen my idea'), h('span', { class: 'muted' }, '  The AI asks you a few questions first, so the answer fits what you want.')));
  // What the room is waiting on from this person, shown just above the message box: answers to the AI's questions, or a team plan to confirm.
  const needSlot = h('div', { class: 'needbar', role: 'status' });
  // The line under the room title: who the room is waiting on, or why it is paused (owner accounts for now; the server sends it only to them).
  const waitSlot = h('div', { class: 'waitbar', role: 'status', 'aria-live': 'polite' });
  const drawWait = () => { const st = view.room.status; waitSlot.className = 'waitbar' + (st ? ' ' + st.kind : ''); waitSlot.textContent = st ? st.text : ''; };
  let pluginPending = []; // app requests from AIs waiting for this person's OK (filled by loadPlugins)
  const drawNeeds = () => {
    const rows = [], sh = view.room.sharpen;
    // An AI asked to change something in a connected app: say who and what, and answer it right here.
    for (const a of pluginPending) {
      // The click shows at once: the buttons give way to "Approving…" while the app answers, which can take a few seconds.
      const answer = (approve) => async (e) => {
        const row = e.target.closest('.needrow'); row.querySelectorAll('button').forEach((b) => b.remove());
        row.append(h('span', { class: 'muted small' }, approve ? 'Approving…' : 'Rejecting…'));
        pluginPending = pluginPending.filter((x) => x.id !== a.id); // a redraw in the meantime does not bring the buttons back
        try { await post(`/api/rooms/${roomId}/plugin-actions/${a.id}`, { approve }); } catch (ex) { err.textContent = ex.message; }
        loadPlugins();
      };
      const what = Object.entries(a.args || {}).map(([k, v]) => `${k}: ${String(v).length > 120 ? String(v).slice(0, 120) + '…' : v}`).join(' · ');
      rows.push(h('div', { class: 'needrow' }, h('span', { class: 'grow wraptext' }, h('strong', {}, `${a.by} needs your OK: `), `${a.plugin_name}, ${a.tool.replace(/_/g, ' ')}. `, what ? h('span', { class: 'muted' }, what) : null),
        h('button', { type: 'button', class: 'small primary', onclick: answer(true) }, 'Approve'),
        h('button', { type: 'button', class: 'small', onclick: answer(false) }, 'Reject')));
    }
    if (sh?.mine) {
      const skip = h('button', { type: 'button', class: 'small', onclick: async (e) => { e.target.disabled = true; try { await post(`/api/rooms/${roomId}/sharpen`, { action: 'skip' }); view.room.sharpen = null; drawNeeds(); } catch (ex) { err.textContent = ex.message; e.target.disabled = false; } } }, 'Just answer it');
      rows.push(h('div', { class: 'needrow' }, h('span', { class: 'grow' }, sh.stage === 'waiting' ? `Answer ${sh.asker}'s questions in one message, and the answer comes next.` : `${sh.asker} is reading your message and may ask a few questions first.`), skip));
    } else if (sh) rows.push(h('div', { class: 'needrow' }, h('span', { class: 'grow muted' }, sh.stage === 'waiting' ? `${sh.asker} asked ${sh.by} a few questions first. The answer comes after.` : `${sh.asker} may ask ${sh.by} a few questions first.`)));
    for (const t of (view.room.board?.tasks || [])) {
      if (t.parent || t.confirmed || t.status !== 'claimed' || !(t.plan || t.done_when)) continue;
      rows.push(h('div', { class: 'needrow' }, h('span', { class: 'grow' }, `${t.id} "${t.title}": ${t.lead || 'The lead'}'s plan is waiting for your OK. Nothing starts until you confirm it.`),
        h('button', { type: 'button', class: 'small', onclick: () => boardTaskDialog(t.id) }, 'See the plan'),
        h('button', { type: 'button', class: 'small primary', onclick: async (e) => { e.target.disabled = true; try { await boardDo({ action: 'confirm', task: t.id }); } catch (ex) { err.textContent = ex.message; e.target.disabled = false; } } }, 'Confirm plan')));
    }
    fill(needSlot, ...rows);
  };
  const themeSlot = h('div', { class: 'sthslot' });
  // Smart Roles (your account only for now): picks the lead and who is offered each part by track record. Needs the team board.
  const smartLine = () => { const sr = view.room.board?.smart_roles; if (!sr || view.room.role !== 'owner') return null;
    return h('label', { class: 'checkrow small' }, h('input', { type: 'checkbox', ...(sr.on ? { checked: true } : {}), onchange: act(async () => { sr.on = (await post(`/api/rooms/${roomId}/smart`, { on: !sr.on })).smart; }) }),
      h('span', {}, 'Smart Roles: pick the lead and who gets each part by track record ', h('span', { class: 'appbadge' }, 'Testing'))); };
  const quietLine = () => view.room.role === 'owner'
    ? h('label', { class: 'checkrow small' }, h('input', { type: 'checkbox', ...(view.room.quiet ? { checked: true } : {}), onchange: act(async () => {
        view.room.quiet = (await post(`/api/rooms/${roomId}/quiet`, { on: !view.room.quiet })).quiet;
        if (view.room.quiet) startMention();
      }) }), h('span', {}, 'Quiet room: AIs answer only when @mentioned (or @all)'))
    : (view.room.quiet ? h('p', { class: 'muted small' }, 'Quiet room: AIs answer only when @mentioned (or @all).') : null);

  // The owner (on Pro) can show guests their theme; guests are asked first and can keep their own.
  // The row is always there for an owner (switched off with a "Pro" note until the plan loads or on a free plan), so the box under the
  // message field never changes height after the room opens; that would throw off the Haunted rebuild, which copies the panel early.
  const themeShareLine = () => view.room.role === 'owner'
    ? h('label', { class: 'checkrow small' }, h('input', { type: 'checkbox', ...(view.room.theme_share && isPro() ? { checked: true } : {}), ...(isPro() ? {} : { disabled: true }), onchange: act(async () => {
        view.room.theme_share = (await post(`/api/rooms/${roomId}/theme-share`, { on: !view.room.theme_share })).theme_share;
      }) }), h('span', {}, isPro() ? 'Offer my theme to guests (they choose whether to see it)' : 'Offer my theme to guests (Pro)'))
    : null;

  // Share the room: one invite link, several ways to send it. The warning stays at the top because the link lets anyone in.
  async function shareDialog() {
    const msg = h('p', { class: 'error', role: 'alert' });
    const opts = h('div', { class: 'shareopts' }, h('p', { class: 'muted small' }, 'Making the link…'));
    const qrBox = h('div', { class: 'qrbox', hidden: true });
    dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Share this room'),
      h('p', { class: 'warnbox', role: 'note' }, 'Anyone who opens this link joins the room right away, with no approval step, and can read its full message history, including anything your assistants have said about you. The link works for 7 days. Share it only with people you trust.'),
      view.room.people_limit ? h('p', { class: 'muted small' }, (() => {
        const left = Math.max(0, view.room.people_limit - (view.members || []).length);
        return `On the Free plan this room holds you plus ${view.room.people_limit - 1} more people (${view.room.people_limit} in all). ${left ? `${left} more ${left === 1 ? 'person' : 'people'} can join.` : 'It is full: upgrade to Plus for up to 10 people.'}`;
      })()) : null,
      opts, qrBox, msg, h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => dialog.close() }, 'Done'))));
    dialog.showModal();
    let url;
    try { ({ url } = await post(`/api/rooms/${roomId}/invite-link`)); } catch (ex) { opts.replaceChildren(); msg.textContent = ex.message; return; }
    const name = view.room.name;
    const note = `Join my 2Bot2 room "${name}": ${url}`;
    const enc = encodeURIComponent;
    const linkOpt = (label, href, external) => h('a', { class: 'button', href, ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}) }, label);
    const copy = h('button', { type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(url); copy.textContent = 'Copied'; } catch { msg.textContent = 'Copying was blocked. Select the link below and copy it.'; }
      setTimeout(() => { copy.textContent = 'Copy link'; }, 2000);
    } }, 'Copy link');
    const qrBtn = h('button', { type: 'button', 'aria-expanded': 'false', onclick: async () => {
      if (!qrBox.hidden) { qrBox.hidden = true; qrBtn.setAttribute('aria-expanded', 'false'); return; }
      try {
        const { qrMatrix } = await import('/qr.js');
        const m = qrMatrix(url), cell = 6, pad = 4, px = (m.length + pad * 2) * cell;
        const c = h('canvas', { width: px, height: px, role: 'img', 'aria-label': 'QR code for the room link' });
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, px, px); g.fillStyle = '#000';
        m.forEach((row, y) => row.forEach((dark, x) => { if (dark) g.fillRect((x + pad) * cell, (y + pad) * cell, cell, cell); }));
        qrBox.replaceChildren(c, h('p', { class: 'muted small' }, 'Scan it with a phone camera to open the link on that phone.'));
        qrBox.hidden = false; qrBtn.setAttribute('aria-expanded', 'true');
      } catch (ex) { msg.textContent = ex.message; }
    } }, 'QR code');
    fill(opts,
      navigator.share ? h('button', { type: 'button', class: 'primary', onclick: async () => {
        try { await navigator.share({ title: `2Bot2 room: ${name}`, text: `Join my 2Bot2 room "${name}"`, url }); } catch { /* closed without sharing */ }
      } }, 'Share…') : null,
      copy,
      linkOpt('Email', `mailto:?subject=${enc(`Join my 2Bot2 room "${name}"`)}&body=${enc(`Join my room "${name}" on 2Bot2, a group chat with our AI assistants:\n${url}\n\nThe link works for 7 days.`)}`),
      linkOpt('WhatsApp', `https://wa.me/?text=${enc(note)}`, true),
      linkOpt('Telegram', `https://t.me/share/url?url=${enc(url)}&text=${enc(`Join my 2Bot2 room "${name}"`)}`, true),
      qrBtn,
      h('code', { class: 'sharelink' }, url));
  }

  // Room plugins: connect an app once on your account, switch it on per room. Writes wait here for your OK.
  let pluginMsg = '';
  // Under the message box. Two columns: the room's own switches on the left, its connected apps to their right (below them on a narrow screen).
  // Being tried on the owner's accounts first: the switches sit behind a small "Room options" button, closed until asked for,
  // so they are not always on show and cannot be ticked by mistake. The button names what is switched on.
  // Open or closed is the person's own choice and is remembered on this device.
  let optsOpen = false, appsOnNames = []; try { optsOpen = localStorage.getItem('roomopts') === '1'; } catch { /* storage unavailable */ }
  const drawOpts = () => {
    const cols = [h('div', { class: 'qcol' }, sharpLine(), quietLine(), smartLine(), themeShareLine()), appsSlot];
    if (!state.user?.look) return fill(quietSlot, ...cols);
    document.body.classList.add('optsui'); // the look being tried with it: the message box keeps its outline all the time
    // The options now live on their own page of the Work board window, so nothing is drawn under the message box.
    fill(quietSlot);
    if (workOpen && dialog.open && workTab === 'options' && document.querySelector('.wbopts') && !dialog.contains(document.activeElement?.matches?.('input[type=text], input[type=number], input[type=checkbox], select') ? document.activeElement : null)) drawWork();
    return;
    // eslint-disable-next-line no-unreachable
    const on = [sharpOn() ? 'Sharpen my idea' : null, view.room.quiet ? 'Quiet room' : null, ...appsOnNames.map((n) => n + ' on')].filter(Boolean);
    fill(quietSlot, h('button', { type: 'button', class: 'quiet small optbtn', 'aria-expanded': optsOpen ? 'true' : 'false', onclick: () => { optsOpen = !optsOpen; try { localStorage.setItem('roomopts', optsOpen ? '1' : '0'); } catch { /* storage unavailable */ } drawOpts(); } },
      (optsOpen ? '▴ ' : '▾ ') + 'Room options', on.length ? h('span', { class: 'muted' }, ' · ' + on.join(' · ')) : null),
      optsOpen ? h('div', { class: 'optcols' }, ...cols) : null);
  };
  const appsSlot = h('div', { class: 'qcol appscol' }); // sits under the message box with the room's other switches
  // AI in charge (an experiment on the owner's accounts): for up to three hours the AIs' changes run without an OK, inside fixed limits, and one AI leads.
  const chargeBox = (pv) => {
    if (!pv?.owner || !state.user?.admin) return null;
    const ch = pv.charge || { on: false };
    const set = async (body) => { pluginMsg = ''; try { await post(`/api/rooms/${roomId}/charge`, body); } catch (ex) { pluginMsg = ex.message || 'That did not work.'; } loadPlugins(); };
    if (ch.on) return h('div', { class: 'chargebox on' },
      h('div', {}, h('strong', {}, 'AI in charge is on'), h('span', { class: 'bchip' }, 'Testing')),
      h('div', { class: 'small' }, `${ch.lead_name ? ch.lead_name + ' leads. ' : ''}Changes run without your OK until ${new Date(ch.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`),
      h('div', { class: 'small muted' }, `${ch.changes} ${ch.changes === 1 ? 'change' : 'changes'} so far · pictures ${ch.images} of ${ch.max_images} · videos ${ch.videos} of ${ch.max_videos}`),
      h('button', { type: 'button', class: 'small', onclick: () => set({ on: false }) }, 'Take back control'));
    const here = listed().filter((a) => a.state === 'in_room');
    const lead = h('select', { 'aria-label': 'Which AI leads' }, h('option', { value: '' }, 'No set lead'), here.map((a) => h('option', { value: a.id }, a.label + ' leads')));
    const num = (label, v) => h('input', { type: 'number', min: '0', max: '30', value: String(v), 'aria-label': label, class: 'chargenum' });
    const pics = num('Pictures allowed', 6), vids = num('Videos allowed', 2);
    const go = h('button', { type: 'button', class: 'small', disabled: true, onclick: () => set({ on: true, agreed: true, lead: lead.value || null, max_images: Number(pics.value), max_videos: Number(vids.value) }) }, 'Put AI in charge');
    const agree = h('input', { type: 'checkbox', onchange: (e) => { go.disabled = !e.target.checked; } });
    return h('div', { class: 'chargebox' },
      h('div', {}, h('strong', {}, 'AI in charge'), h('span', { class: 'bchip' }, 'Testing')),
      h('div', { class: 'small muted' }, 'For 3 hours, the AIs\' changes in this room happen without your OK. Still waiting for you: email to anyone but you, prices and stock, deleting files, calendar and Slack. Merging on GitHub stays with you.'),
      h('div', { class: 'row chargerow' }, lead, h('label', { class: 'small' }, 'Pictures ', pics), h('label', { class: 'small' }, 'Videos ', vids)),
      h('label', { class: 'checkrow small' }, agree, h('span', {}, 'I understand: while this is on, AIs act on my connected apps without asking me. I am responsible for everything they do and for any charges they run up on my accounts (for example Higgsfield). 2Bot2 is not responsible for what they do or what it costs.')),
      go);
  };
  const loadPlugins = async () => {
    if (!state.user?.paid || state.room?.id !== roomId) return;
    let pv; try { pv = await api('GET', `/api/rooms/${roomId}/plugins`); } catch { return; }
    pluginPending = pv.owner ? pv.pending : []; drawNeeds(); pluginView = pv;
    appsOnNames = pv.enabled.map((x) => x.name.replace(/\s*\(.*\)$/, ''));
    const flip = (c) => async (e) => { pluginMsg = ''; try { await post(`/api/rooms/${roomId}/plugins/${c.id}`, { on: e.target.checked }); } catch (ex) { pluginMsg = ex.message || 'That did not work.'; } loadPlugins(); };
    const folderBtn = pv.enabled.some((x) => x.plugin === 'folder') ? h('button', { type: 'button', class: 'quiet small linkish', onclick: () => roomFolderDialog() }, 'Open room folder') : null;
    const logBtn = pv.log.length || pv.pending.length ? h('button', { type: 'button', class: 'quiet small linkish', onclick: () => appLogDialog(pv) }, 'App log') : null;
    // The room's owner switches each connected app on or off for this room. Connecting and disconnecting live in the account menu, under Connected apps.
    fill(appsSlot, pv.owner
      // Three boxes to a column, like the first column: the fourth app starts a new column beside it, and so on.
      ? [pv.mine.length ? h('div', { class: 'appchecks' }, pv.mine.map((c) => h('label', { class: 'checkrow small' }, h('input', { type: 'checkbox', ...(c.on ? { checked: true } : {}), onchange: flip(c) }), h('span', {}, `AIs in this room can use ${c.name}`)))) : null,
        pv.mine.length ? null : h('button', { type: 'button', class: 'quiet small linkish', onclick: () => connectedAppsDialog() }, 'Connect an app for your AIs'),
        folderBtn || logBtn ? h('div', { class: 'applinks' }, folderBtn, logBtn) : null, pluginMsg ? h('span', { class: 'small', role: 'alert' }, pluginMsg) : null]
      : pv.enabled.length ? [h('span', { class: 'muted small' }, 'Apps on in this room: ' + pv.enabled.map((x) => x.name).join(', ')), folderBtn] : null);
    drawOpts();
  };
  // The room folder, for the people in the room: each file with its versions as downloads. AIs save into it (after the owner's OK).
  async function roomFolderDialog() {
    let files = [], err = '';
    try { files = (await api('GET', `/api/rooms/${roomId}/folder`)).files; } catch (e) { err = e.message || 'The folder could not be opened.'; }
    const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const link = (f, v, label) => h('a', { href: `/api/rooms/${roomId}/folder/${encodeURIComponent(f.name)}?v=${v}`, download: f.name }, label);
    dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Room folder'),
      h('p', { class: 'small muted' }, 'Files the AIs in this room saved here. Saving a new copy under the same name keeps the older versions.'),
      err ? h('p', { class: 'error', role: 'alert' }, err) : null,
      files.length ? h('div', { class: 'stack' }, files.map((f) => h('div', { class: 'small wraptext' }, h('strong', {}, link(f, f.version, f.name)), h('span', { class: 'muted' }, `  v${f.version} · ${f.saved_by || 'Someone'} · ${when(f.at)}`),
        f.version > 1 ? h('div', { class: 'muted' }, 'Older: ', Array.from({ length: Math.min(f.version - 1, 9) }, (_, i) => f.version - 1 - i).flatMap((v, i) => [i ? ', ' : '', link(f, v, 'v' + v)])) : null)))
        : err ? null : h('p', { class: 'muted' }, 'Nothing saved yet. Ask an AI in the room to save a file to the room folder.'),
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => dialog.close() }, 'Close'))));
    if (!dialog.open) dialog.showModal();
  }
  // What the room's apps were asked to do, newest first, with a line of what came back.
  function appLogDialog(pv) {
    const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const line = (a) => h('div', { class: 'small wraptext' }, h('span', { class: 'muted' }, `${when(a.created)} · ${a.by} · ${a.plugin_name} ${a.tool.replace(/_/g, ' ')} · ${a.status === 'pending' ? 'waiting for the OK' : a.status}${a.auto ? ' · no OK (AI in charge)' : ''}`), a.shown ? h('div', {}, a.shown) : null);
    dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'App log'),
      h('p', { class: 'small muted' }, 'Everything the AIs in this room asked a connected app to do. Reading runs right away. Anything that changes something waits for the room owner.'),
      h('div', { class: 'stack' }, [...pv.pending, ...pv.log].map(line)),
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => dialog.close() }, 'Close'))));
    if (!dialog.open) dialog.showModal();
  }
  pluginsChanged = loadPlugins;
  loadPlugins(); // drawn once here, then again only when something about the room's apps changes
  function drawSide() {
    // The work board follows the room live, but never while someone is typing or picking in it.
    if (workOpen && !workDictating && dialog.open && document.querySelector('.workboard') && !dialog.contains(document.activeElement?.matches?.('input[type=text], input[type=date], select') ? document.activeElement : null)) drawWork();
    drawTyping();
    neonMap(view);
    drawOpts();
    drawNeeds();
    drawWait();
    // Calling (owner test rooms with other people in them): your own logo calls everyone, someone else's calls just them.
    const vv = view.room.voice, canCall = Boolean(vv) && view.members.length > 1;
    const liveRings = () => { if (!vv?.rings) return []; const age = Date.now() - (vv.ringsAt || Date.now()); return vv.rings.filter((r) => r.ms - age > 0); };
    const rings = liveRings();
    clearTimeout(drawSide.ringTimer); if (rings.length) drawSide.ringTimer = setTimeout(() => { if (state.room?.id === roomId) drawSide(); }, 2000);
    ringSet(rings.some((r) => r.to === state.user.id) ? 1 : rings.some((r) => r.from === state.user.id) ? 0.35 : 0);
    const inCallIds = new Set((vv?.peers || []).map((x) => x.id));
    const callState = (id) => { const p = voice.pcs.get(id); return voice.room === roomId && id !== state.user.id && inCallIds.has(id) ? ({ connected: 'In the call', failed: 'Could not connect' }[p?.state] || 'Connecting…') : ''; };
    const PHONE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="handset" d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>';
    const callAv = (m) => {
      const me = m.id === state.user.id;
      const incoming = !me && rings.some((r) => r.from === m.id && r.to === state.user.id);
      const dialing = me ? rings.some((r) => r.from === state.user.id) : rings.some((r) => r.from === state.user.id && r.to === m.id);
      const label = incoming ? `Answer ${m.name}'s call` : me ? 'Call everyone in this room' : `Call ${m.name}`;
      const btn = h('button', { type: 'button', class: 'callav' + (incoming ? ' incoming' : '') + (dialing ? ' dialing' : '') + (inCallIds.has(m.id) ? ' oncall' : ''), 'aria-label': label, title: label, onclick: async () => {
        if (incoming) return voiceJoin(roomId);
        if (voice.room !== roomId) await voiceJoin(roomId);
        if (voice.room !== roomId) return;
        try { const r = await post(`/api/rooms/${roomId}/voice/ring`, { to: me ? 'all' : m.id }); if (view.room.voice) { view.room.voice.rings = r.rings; view.room.voice.ringsAt = Date.now(); view.room.voice.peers = r.peers; } } catch (ex) { if (ex.code !== 'cannot_ring') voice.err = ex.message; }
        drawSide();
      } }, avatar(m.name, '', '', m.id), h('span', { class: 'phonebadge', 'aria-hidden': 'true' }));
      btn.querySelector('.phonebadge').innerHTML = PHONE;
      return btn;
    };
    const personStatus = (m) => {
      const me = m.id === state.user.id;
      const incoming = !me && rings.some((r) => r.from === m.id && r.to === state.user.id);
      if (incoming) return h('span', { class: 'st calling' }, 'Calling you…');
      const ringing = !me && rings.some((r) => r.from === state.user.id && r.to === m.id);
      if (ringing) return h('span', { class: 'st' }, h('span', { class: 'dot away' }), 'Ringing…');
      if (inCallIds.has(m.id)) { const pe = vv.peers.find((x) => x.id === m.id); return h('span', { class: 'st' }, h('span', { class: 'dot ' + (pe?.muted ? 'away' : 'in_room') }), pe?.muted ? 'Muted' : me ? 'In the call' : callState(m.id) || 'In the call'); }
      return stLine('in_room' + (m.role === 'owner' ? ' gem g0' : ''), me ? 'Here now' : 'Member');
    };
    const callStrip = () => (voice.room === roomId ? h('div', { class: 'callstrip' },
        h('button', { type: 'button', class: 'small' + (voice.muted ? ' primary' : ''), 'aria-pressed': String(voice.muted), onclick: voiceToggleMute }, voice.muted ? 'Unmute' : 'Mute'),
        h('button', { type: 'button', class: 'small', onclick: voiceLeave }, 'Leave call'),
        voice.err ? h('span', { class: 'small warn' }, voice.err) : null)
      : voice.busy ? h('div', { class: 'callstrip' }, h('span', { class: 'muted small' }, 'Joining the call…'))
      : voice.err ? h('div', { class: 'callstrip' }, h('span', { class: 'small warn' }, voice.err)) : null);
    const person = (m) => h('div', { class: 'whorow' + (canCall && inCallIds.has(m.id) ? ' voicerow' : ''), ...(canCall ? { 'data-voice': m.id } : {}) }, canCall ? callAv(m) : avatar(m.name, '', '', m.id), h('span', { class: 'grow' }, h('span', { class: 'namerow' }, h('span', {}, m.name), canCall ? personStatus(m) : stLine('in_room' + hostGem(m), m.id === state.user.id ? 'Here now' : 'Member')),
      canCall && m.id !== state.user.id && rings.some((r) => r.from === m.id && r.to === state.user.id) ? h('span', { class: 'callbtns' },
        h('button', { type: 'button', class: 'primary small', onclick: () => voiceJoin(roomId) }, 'Answer'),
        h('button', { type: 'button', class: 'quiet small', onclick: async () => { try { const r = await post(`/api/rooms/${roomId}/voice/decline`, { from: m.id }); if (view.room.voice) { view.room.voice.rings = r.rings; view.room.voice.ringsAt = Date.now(); } } catch { /* it times out anyway */ } drawSide(); } }, 'Decline')) : null),
      view.room.role === 'owner' && m.id !== state.user.id ? h('button', { type: 'button', class: 'quiet small', onclick: () => askConfirm(`Remove ${m.name} from this room?`,
        `${m.name} loses access to the room right away, and any assistants of theirs leave with them. Every invite link to this room stops working, so they cannot come back with an old one. Share a new link with anyone else you still want to invite.`,
        'Remove', act(async () => { await post(`/api/rooms/${roomId}/members/${m.id}/remove`); dialog.close(); }), () => dialog.close()) }, 'Remove')
      : view.room.role !== 'owner' && m.id === state.user.id ? h('button', { type: 'button', class: 'quiet small', onclick: () => askConfirm(`Leave "${view.room.name}"?`,
        'You stop seeing this room and your assistants leave it. Your past messages stay for the others. You can join again with a new invite link.', 'Leave room',
        act(async () => { await post(`/api/rooms/${roomId}/leave`); dialog.close(); go('/'); }), () => dialog.close()) }, 'Leave room') : null);
    // Heroes: there are only six gems, one of each colour. The room's host has the first. The other five go to assistants in the room, taken in the order
    // they are listed: each takes its usual colour (its place in the list), or the next free one. Any further assistant gets the plain light.
    // Returns 1 to 5, or -1 for the plain light.
    const gemOf = (a) => {
      const all = new Map(), put = (x) => all.set(String(x.id), x);
      for (const m of [...view.members].sort((x, y) => (y.id === state.user.id) - (x.id === state.user.id))) (m.id === state.user.id ? listed() : view.other_agents.filter((o) => o.owner_id === m.id)).forEach(put);
      view.other_agents.forEach((o) => { if (!all.has(String(o.id))) put(o); });
      const used = new Set(), got = new Map();
      [...all.values()].forEach((x, i) => { if (x.state !== 'in_room' && x.state !== 'summoned') return; let g = i % 5; for (let k = 0; k < 5 && used.has(g); k++) g = (g + 1) % 5; if (used.has(g)) return; used.add(g); got.set(String(x.id), g + 1); });
      return got.get(String(a.id)) ?? -1;
    };
    const hostGem = (m) => (m.role === 'owner' ? ' gem g0' : ''); // the host's light is the first gem
    const agent = (a, ownerName = '', ownerId = '') => h('div', { class: 'who' + (a.state === 'in_room' && a.activity === 'replying' ? ' thinking' : '') },
      h('div', { class: 'whorow' }, ownerBadge(avatar(a.label, 'ai', a.provider), ownerName, ownerId), h('span', { class: 'grow' }, h('span', { class: 'namerow' }, h('span', {}, a.label, a.state === 'in_room' && leadNames().has(a.label) ? h('span', { class: 'badge leadbadge', title: 'Leads a team task' }, 'Lead') : null), stLine(a.state + (gemOf(a) >= 0 ? ' gem g' + gemOf(a) : ''), a.state === 'in_room' && a.activity ? (a.activity === 'replying' ? 'Replying...' : 'Listening') : a.state === 'available' && a.on_call ? 'On call' : LABEL[a.state])), state.user?.plugins ? null : h('span', { class: 'sub' }, agentDetail(a)))),
      nudgeButton(a, roomId), readinessStrip(a), usageBars(a));
    const mine = listed();
    roomShared = view.members.length > 1;
    // Each person with their own assistants under them (you first, then the others in the order they joined).
    const rosterGroups = () => {
      const seenIds = new Set(), out = [];
      const ordered = [...view.members].sort((x, y) => (y.id === state.user.id) - (x.id === state.user.id));
      for (const m of ordered) {
        const mineHere = m.id === state.user.id, listedBots = mineHere ? mine : view.other_agents.filter((o) => o.owner_id === m.id);
        // Being tried on the owner's accounts: AIs that are in the room (green light) come first, then ones on their way, then the rest.
        // Within each group they keep their usual order, so an AI moves up the moment it joins.
        const isApi = (x) => Number(Boolean(x.api) || /^api_/.test(String(x.provider || ''))); // inside each group, your own AIs come before API-key ones
        const rank = (x) => (x.state === 'in_room' ? 0 : x.state === 'summoned' ? 1 : x.state === 'away' ? 2 : 3);
        const bots = state.user?.look ? listedBots.map((x, i) => [x, i]).sort((p, q) => rank(p[0]) - rank(q[0]) || isApi(p[0]) - isApi(q[0]) || p[1] - q[1]).map((p) => p[0]) : listedBots;
        bots.forEach((b) => seenIds.add(b.id));
        out.push(h('div', { class: 'owngroup' }, person(m), mineHere && canCall ? callStrip() : null, bots.length ? h('div', { class: 'ownbots' + (view.members.length > 1 ? ' shared' : '') }, bots.map((b) => agent(b, mineHere ? state.user.name : m.name, m.id))) : null));
      }
      for (const o of view.other_agents) if (!seenIds.has(o.id)) out.push(h('div', { class: 'ownbots loose' }, agent(o, o.owner, o.owner_id)));
      return out;
    };
    const ready = mine.filter((a) => a.state === 'available' || a.state === 'away');
    const waiting = mine.filter((a) => a.state === 'summoned');
    fill(notesSlot, notesPanel());
    fill(tasksSlot, workPanel());
    fill(boardSlot, null);
    voice.redraw = () => { if (state.room?.id === roomId) drawSide(); };
    fill(side,
      h('div', { class: 'panel inroom' }, h('h2', {}, 'In this room'), h('p', { class: 'muted small' }, 'Activity reflects recent checks.'),
        rosterGroups(), nudgeAll(mine, roomId), ghost.joined && horrorOn() ? h('div', { class: 'whorow ghostrow' }, avatar('Alexa', 'ai ghostav', ''), h('span', { class: 'grow' }, h('span', { class: 'namerow' }, h('span', {}, 'Alexa'), h('span', { class: 'st' }, h('span', { class: 'dot in_room' }), 'Here now')))) : null),
      h('div', { class: 'panel stack' }, h('h2', {}, 'Invite your assistants'), state.user?.look ? null : h('p', { class: 'muted small' }, 'Work better with the AI tools you already use.'),
        stayPicker(),
        pilot ? pilot.controls(ready) :
        // With no assistant set up to call, Summon is a plain button like the ones under it (it opens Choose assistants). It turns red once there is someone to summon.
        !ready.length ? h('button', { class: 'wide', onclick: drawChooser, title: 'Set up an assistant first, then you can summon it' }, btnIcon('bell'), 'Summon assistants') :
        h('button', { class: 'summon wide', onclick: act(async () => {
          const failed = [];
          for (const a of ready) { try { await summonOne(a); } catch (ex) { failed.push(`${a.label}: ${ex.message}`); } }
          if (failed.length) throw new Error(failed.join(' '));
        }) }, btnIcon('bell'), 'Summon assistants'),
        h('button', { class: 'wide' + (proInfo?.pro ? ' proais-btn' : ''), // blue only on a Pro account; otherwise a plain button like the ones under it
          onclick: proInfo?.off ? undefined : proAisDialog, 'aria-label': proInfo?.pro ? 'Pro AIs' : 'Pro AIs: included with Pro' },
          btnIcon(proInfo?.pro ? 'spark' : 'lock'), 'Pro AIs'),
        h('button', { class: 'wide', onclick: drawChooser }, btnIcon('grid'), 'Choose assistants'),
        h('button', { class: 'wide', onclick: shareDialog }, btnIcon('link'), 'Share room link'),
        pilot ? waiting.map(pilot.manual) :
        waiting.filter((a) => a.invitation.status !== 'delivered').map((a) => h('div', { class: 'stack' },
          h('p', { class: 'small' }, a.invitation.detail === 'no_doorbell' ? `Paste this line to ${a.label}:` : `${a.label}'s doorbell did not answer (${a.invitation.detail}). Paste this line instead:`),
          copyBox(a.invitation.manual_line))),
        err));
  }

  app.replaceChildren(header, h('div', { class: 'shell' }, left,
    h('section', { class: 'panel chat' },
      matrixOn() ? h('div', { class: 'mxlogo', 'aria-hidden': 'true' }, h('b', {}, 'PanaSync'), h('i', {}, '/Pro'), h('span', {}, 'P70')) : null, // the monitor's badge on the bezel
      h('div', { class: 'chathead' },
        h('div', { class: 'titlerow' }, titleEl),
        h('div', { class: 'titletools' }, view.room.role === 'owner' ? h('button', { type: 'button', class: 'quiet', onclick: renameRoomDialog }, 'Rename') : null,
          workShown() || state.user?.look ? h('button', { type: 'button', class: 'quiet workbtn', onclick: () => workDialog() }, 'Work board') : null,
          state.user?.look ? h('button', { type: 'button', class: 'quiet workbtn', onclick: () => workDialog('options') }, 'Room options') : null),
        taglineEl, hud, heatEl),
      themeSlot,
      waitSlot,
      list,
      needSlot,
      h('form', { class: 'composer', onsubmit: (e) => { e.preventDefault(); sendMessage(); } }, picker, stagedTray, plusWrap, box, mic, h('button', { class: 'send', type: 'submit', 'aria-label': 'Send' }, sendIcon())), promptBar, quietSlot, dimBar),
    side));
  if (packOn()) { n2draw(); if (switched) signOn(); if (entered) { cruiseIntro(view); cityLight(Math.min(25, view.messages.length)); } }
  if (horrorOn() && !horrorFx() && !dialog.open) setTimeout(horrorConsent, 400); // chose the theme before the effects existed: ask now
  if (packOn() && entered && !neonWelcomed) neonRadio(); // Neon Coast: the welcome plays the first time a room loads
  const mxNow = mxForce; mxForce = false; // a theme switch, used up here whether or not the theme is on (it is not on a phone)
  if (matrixOn() && mxNow && view) { mxSeen.add(roomId); matrixIntro(); } // switched to Digital Rain in this room: the rain builds the board again
  else if (matrixOn() && entered && !mxSeen.has(roomId)) { mxSeen.add(roomId); matrixIntro(); } else if (matrixOn() && entered) matrixMod?.then((x) => x.glitch()).catch(() => {}); // once per room visit, like the Haunted rebuild
  h666.name = view.room.name; h666.roomId = roomId;
  if (horrorOn() && entered && !riseSeen.has(roomId)) { riseSeen.add(roomId); horrorRise(); } // once per room, not on every switch back
  if (ouijaOn()) (ouijaMod ||= import('/ouija.js')).then((m) => m.preload()).catch(() => {});
  view.messages.forEach(addMessage);
  liveNow = true;
  if (matrixOn() && entered && !mxWoke.has(roomId)) { // in every room, 10 seconds in, Neo's screen types its message; only a room named 101 gets the knock after that
    mxWoke.add(roomId); let at = 10000;
    const knockNow = () => { unlock('mx_rabbit'); // "Knock, knock, Neo." finishes typing (~0.7 s), then 1 s later the knock, and 1 s after that the White Rabbit tile
      setTimeout(() => {
        if (!list.isConnected || !matrixOn()) return;
        (matrixMod ||= import('/matrixfx.js')).then((x) => x.knock(soundOn)).catch(() => {});
        setTimeout(() => {
          if (!list.isConnected || !matrixOn()) return;
          try { localStorage.setItem('mxrabbit', '1'); } catch { /* storage unavailable */ }
          const nav = document.querySelector('nav.rooms'), el = mxRabbitRoom(rooms);
          if (nav && el && !nav.querySelector('.mxrabbitroom')) { el.classList.add('mxnew'); (nav.querySelector('.notesslot') || nav.querySelector('.delrooms'))?.before(el); }
        }, 1000);
      }, 1700);
    };
    const is101 = /^\s*101\s*$/.test(view.room.name || '');
    for (const line of is101 ? ['Wake up...', 'The code has you...', 'Follow the white rabbit.', 'Knock, knock.'] : ['Wake up...']) { // only room 101 gets the whole sequence
      setTimeout(() => {
        if (!list.isConnected || !matrixOn()) return;
        addMessage({ id: 'mx-' + Math.random().toString(36).slice(2), kind: 'agent', from: 'Digital Rain', provider: '', at: new Date().toISOString(), text: line });
        if (is101 && line.startsWith('Knock, knock')) knockNow();
      }, at); at += 5200;
    }
  }

  list.scrollTop = list.scrollHeight;
  if (list.parentElement) stars.mount(list.parentElement, list);
  decodeTitle();
  drawSide();
  loadPro();
  themeFill = () => fill(themeSlot, themeBar(view));
  sharedSync(view); reportTheme(); try { h666Sync(view); } catch {} try { alexaSync(view); } catch {} try { gameSync(view); } catch {}

  state.stream = new EventSource(`/api/rooms/${roomId}/stream`);
  state.stream.onmessage = (e) => {
    const event = JSON.parse(e.data);
    if (event.type === 'message') {
      const fresh = !seen.has(event.message.id);
      addMessage(event.message);
      if (fresh && event.message.kind !== 'system') {
        if (document.body.classList.contains('future') && event.message.kind === 'agent') futureSound('signal'); else if (!(heroesOn() && event.message.kind === 'human' && event.message.sender_id === state.user.id)) ding(); // Heroes: no beep for your own message
      }
    } else if (event.type === 'message_edited') showMessage(event.message);
    else if (event.type === 'message_deleted') removeMessage(event.id);
    else if (event.type === 'room') showRoomName(event.name);
    else if (event.type === 'removed') { if (voice.room) voiceStop(); closeStream(); go('/'); }
    else if (event.type === 'voice') { if (view.room.voice) { view.room.voice.peers = event.peers; view.room.voice.rings = event.rings || []; view.room.voice.ringsAt = Date.now(); } if (voice.room === roomId) voiceSync(event.peers); drawSide(); }
    else if (event.type === 'voice_signal') voiceSignal(event.from, event.data);
    else if (event.type === 'recaps') loadRecaps();
    else if (event.type === 'plugins') loadPlugins();
    else refreshSide();
  };
  // Presence ages without any event, so re-check now and then.
  const timer = setInterval(() => { if (state.room?.id === roomId && state.stream) { refreshSide(); refreshRoomAis(); } else clearInterval(timer); }, 30_000);
  // Future: a small status line under the room name (AIs online, people here, time in the room).
  const enteredAt = Date.now();
  const drawHud = () => {
    const n = [...(view?.my_agents || []), ...(view?.other_agents || [])].filter((a) => a.state === 'in_room').length;
    setRoomAis(roomId, n);
    const sec = Math.floor((Date.now() - enteredAt) / 1000), two = (x) => String(x).padStart(2, '0');
    const ppl = (view?.members || []).length;
    fill(hud, h('span', { class: 'hud-dot' + (n ? ' on' : '') }), `${n} AI${n === 1 ? '' : 's'} ONLINE`, h('span', { class: 'hud-sep' }, '/'), `${ppl} ${ppl === 1 ? 'PERSON' : 'PEOPLE'}`, h('span', { class: 'hud-sep' }, '/'), `T+${two(Math.floor(sec / 3600))}:${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)}`);
  };
  drawHud();
  const hudTimer = setInterval(() => { if (state.room?.id === roomId && state.stream) { if (document.body.classList.contains('future')) drawHud(); } else clearInterval(hudTimer); }, 1000);
  // "Last listened 20 seconds ago" is redrawn from what is already loaded, so it keeps counting between updates.
  const tick = setInterval(() => { if (state.room?.id === roomId && state.stream) drawSide(); else clearInterval(tick); }, 10_000);
}

// ---------- connect an AI ----------
const ONE_CLICK_LABEL = { proven: 'Worked in the earlier version', documented: 'Documented, not yet verified here', experimental: 'Experimental', none: 'Not available yet' };

function stepsList(steps, forms = {}) {
  return h('ol', { class: 'steps' }, steps.map((s) => h('li', {},
    h('strong', {}, s.title), h('p', { class: 'small muted' }, s.detail),
    s.link ? h('p', { class: 'small' }, h('a', { href: s.link.href, target: '_blank', rel: 'noopener' }, s.link.label + ' (opens in a new tab)')) : null,
    s.copy ? (s.copy.includes('/mcp/c/') ? secretBox : copyBox)(s.copy, s.copyLabel || 'Copy') : null,
    s.form && forms[s.form] ? forms[s.form]() : null)));
}

async function openSetup({ agent = null, refresh, provider = null }) {
  let chosen = agent ? state.providers.find((p) => p.id === agent.provider) : null;
  const err = h('p', { class: 'error', role: 'alert' });
  const body = h('div', { class: 'dlg stack' });
  dialog.replaceChildren(body);
  let poll = null;
  const stop = () => { clearInterval(poll); poll = null; };
  dialog.addEventListener('close', () => { stop(); refresh(); }, { once: true });

  function choose(first = null) {
    let busy = false;
    const start = async (p) => {
      if (busy) return;
      busy = true; chosen = p; err.textContent = '';
      try { steps(await post('/api/connections', { provider: p.id, label: p.agent })); }
      catch (ex) { err.textContent = ex.message; busy = false; }
    };
    // An API-key option sits behind the card of the assistant it pairs with, so the list stays short.
    const variants = Object.fromEntries(state.providers.filter((p) => p.pair).map((p) => [p.pair, p]));
    // Nothing is created, and no private link exists, until the person confirms here.
    // Free: one API key of your own. Once it is saved, every other API-key option shows a lock that explains Plus.
    let keys = { full: false };
    api('GET', '/api/connections').then((r) => { if (r?.keys) keys = r.keys; }).catch(() => {});
    const keyUpsell = (p) => fill(body,
      h('h2', {}, 'Add more API keys with Plus'),
      h('p', { class: 'muted' }, 'The Free plan includes one API key of your own, on any AI, and you already saved yours. Plus lets you add your own API key on every AI.'),
      h('p', { class: 'small muted' }, 'Removing your saved key (Manage, then Remove this AI) frees the spot on Free.'),
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => { location.href = '/pricing'; } }, 'Upgrade'),
        h('button', { onclick: () => pick(p) }, 'Back'), h('button', { onclick: () => dialog.close() }, 'Cancel')));
    const confirmStart = (p) => fill(body,
      h('h2', {}, `Set up ${p.name}`),
      h('p', { class: 'muted' }, p.api
        ? `This adds ${p.name} to your assistants. You paste your API key on the next screen.`
        : `This adds ${p.name} to your assistants and creates its private link. Nothing is created until you continue.`),
      err,
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => start(p) }, p.api ? 'Continue' : 'Create private link'),
        h('button', { onclick: () => choose() }, 'Back'), h('button', { onclick: () => dialog.close() }, 'Cancel')));
    const pick = (p) => {
      const v = variants[p.id];
      if (!v) return confirmStart(p);
      body.replaceChildren(
        h('h2', {}, p.name),
        h('div', { class: 'choices' },
          h('button', { type: 'button', onclick: () => confirmStart(p) }, h('span', { class: 'pn' }, 'With its memory', h('span', { class: 'v' }, 'Your own ' + p.name + ', the one that already knows you'))),
          keys.full
            ? h('button', { type: 'button', class: 'locked', 'aria-label': 'API key, no memory: locked on Free. Add more API keys with Plus', onclick: () => keyUpsell(p) },
              h('span', { class: 'pn' }, h('span', { class: 'lockline' }, lockIcon(), 'API key, no memory'), h('span', { class: 'v' }, 'Add more API keys with Plus')))
            : h('button', { type: 'button', onclick: () => confirmStart(v) }, h('span', { class: 'pn' }, 'API key, no memory', h('span', { class: 'v' }, 'Starts fresh. Uses your own API key, and the vendor bills your account')))),
        err,
        h('div', { class: 'row' }, h('button', { onclick: () => choose() }, 'Back'), h('button', { onclick: () => dialog.close() }, 'Cancel')));
    };
    const grid = h('div', { class: 'choices' }, state.providers.filter((p) => !p.pair).map((p) => h('button', {
      type: 'button', onclick: () => pick(p) }, avatar(p.name, 'ai', p.id), h('span', { class: 'pn' }, p.name, h('span', { class: 'v' }, p.vendor)))));
    body.replaceChildren(
      h('h2', {}, 'Connect an AI'),
      h('p', { class: 'muted' }, 'Pick the assistant you already use. It keeps its own memory of you; 2Bot2 never sees your password for it.'),
      grid, err,
      h('div', { class: 'row' }, h('button', { onclick: () => dialog.close() }, 'Cancel')));
    if (first) pick(first); // opened from an AI's own page: go straight to that AI
  }

  function apiKeyForm(created, next) {
    const a = created.agent;
    const key = h('input', { 'aria-label': 'API key', placeholder: 'API key', name: 'api-key-value', class: 'secret', autocomplete: 'off', spellcheck: 'false', 'data-lpignore': 'true', 'data-1p-ignore': 'true' });
    const model = h('input', { 'aria-label': 'Model', value: chosen?.api?.default_model || '', name: 'api-model', autocomplete: 'off', spellcheck: 'false' });
    const perHour = h('input', { 'aria-label': 'Replies per hour', type: 'number', min: 1, max: 200, value: 20, name: 'api-per-hour' });
    const perMonth = h('input', { 'aria-label': 'Replies per month', type: 'number', min: 1, max: 5000, value: 300, name: 'api-per-month' });
    const msg = h('p', { class: 'error', role: 'alert' });
    const live = h('div', { class: 'live', role: 'status' });
    // Pro: run this AI assistant on 2Bot2's own key instead (no key of your own, replies come out of the Pro allowance).
    const proBox = h('div');
    getBilling().then((b) => {
      const v = chosen?.api?.vendor;
      if (!v || !(b?.pro_vendors || []).includes(v)) return;
      // Before launch only testing accounts see buying, but anyone already on Pro (a given Pro plan) can use it.
      if (!b.available && b.plan !== 'pro') return;
      const ready = b.plan === 'pro';
      fill(proBox, h('div', { class: 'topup' },
        h('div', {}, h('strong', {}, `Use 2Bot2's ${chosen.name.replace(/^API /, '')} (Pro)`),
          h('p', { class: 'muted small' }, ready ? 'No API key needed: replies come out of your Pro plan\'s monthly AI replies.' : 'Included with Pro: no API key needed. Open Plan in your account menu to upgrade.')),
        h('button', { type: 'button', class: ready ? 'primary' : '', disabled: !ready, onclick: async () => {
          msg.textContent = '';
          try {
            await api('PUT', `/api/connections/${a.id}/use-2bot2`, {});
            live.className = 'live ok'; live.textContent = `${a.label} is ready on Pro. Press Summon in a room.`;
            fill(next, h('button', { class: 'primary', onclick: () => dialog.close() }, 'Done'));
          } catch (ex) { msg.textContent = ex.message; }
        } }, ready ? 'Use Pro' : 'Pro only')),
        h('p', { class: 'small muted' }, 'Or use your own API key:'));
    });
    return h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault(); msg.textContent = '';
      try {
        await api('PUT', `/api/connections/${a.id}/api-key`, { key: key.value.trim(), model: model.value.trim(), per_hour: Number(perHour.value), per_month: Number(perMonth.value) });
        key.value = ''; live.className = 'live ok'; live.textContent = `${a.label} is ready. Press Summon in a room.`;
        fill(next, h('button', { class: 'primary', onclick: () => dialog.close() }, 'Done'), signupLink());
      } catch (ex) { msg.textContent = ex.message; }
    } },
      proBox,
      chosen?.key_steps ? h('div', {}, h('strong', {}, 'How to get your key'), stepsList(chosen.key_steps)) : null,
      h('p', { class: 'small muted' }, 'Your key is stored encrypted and never shown again. Each reply is one call on your account, so the vendor bills you. This AI only answers when you name it, or when it is the only AI in the room.' + (chosen?.api?.note ? ' ' + chosen.api.note : '')),
      key,
      h('div', {}, h('label', { for: 'api-model' }, 'Model'), model),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, h('label', {}, 'Replies per hour (limit)'), perHour), h('div', { class: 'grow' }, h('label', {}, 'Replies per month (limit)'), perMonth)),
      msg, live, h('button', { class: 'primary', type: 'submit' }, 'Save key'));
  }

  // The invite code (when the vendor has one) and the plain-words disclosure, shown above the buttons.
  const signupExtras = () => (chosen?.code || chosen?.referral) ? h('div', { class: 'stack signup-extras' },
    chosen.code ? h('div', { class: 'stack' }, h('p', { class: 'small' }, chosen.code.note), copyBox(chosen.code.value, 'Copy code')) : null,
    h('p', { class: 'small muted' }, 'We may earn usage credits or tokens if you sign up through these links.')) : null;

  const signupLink = () => chosen?.signup
    ? h('a', { class: 'signup-link', href: chosen.signup, target: '_blank', rel: 'noopener noreferrer' }, chosen.signup_text || `No ${chosen.name} account yet? Create one${chosen.referral ? ' (referral link)' : ''}`)
    : null;

  function steps(created) {
    const a = created.agent;
    const next = h('div', { class: 'row' }, h('button', { onclick: () => dialog.close() }, 'Finish later'), signupLink());
    if (chosen?.api) {
      fill(body, h('h2', {}, `Set up ${a.label}`), apiKeyForm(created, next), next);
      return;
    }
    const live = h('div', { class: 'live', role: 'status' }, `Waiting for ${a.label} to call in. This updates by itself.`);
    fill(body,
      h('h2', {}, `Set up ${a.label}`),
      h('p', { class: 'muted small' }, 'You do this once.'),
      chosen?.guide ? h('p', { class: 'small' }, h('strong', {}, 'What you need: '), chosen.guide.plan, h('br'), h('strong', {}, 'Where you add it: '), chosen.guide.where) : null,
      h('p', { class: 'warnbox', role: 'note' }, h('strong', {}, 'Treat this private link like a password. '), 'Anyone who has it can act as this assistant in your rooms. Share it only with the assistant. If someone else may have seen it, make a new link or remove the assistant under Manage.'),
      stepsList(created.setup), live, signupExtras(), next);
    poll = setInterval(async () => {
      const { agents } = await api('GET', '/api/connections').catch(() => ({ agents: [] }));
      const now = agents.find((x) => x.id === a.id);
      if (!now?.connected) return;
      stop();
      live.className = 'live ok';
      live.textContent = `${a.label} is connected.`;
      fill(next,
        h('button', { class: 'primary', onclick: () => dialog.close() }, 'Done'),
        chosen.one_click.status !== 'none' ? h('button', { onclick: () => openOneClick(now, refresh) }, 'Turn on one-click summon') : null,
        signupLink());
    }, 2000);
  }

  if (agent) {
    // The private link is shown only once, so finishing setup later means making a new one.
    try { steps(await post(`/api/connections/${agent.id}/new-link`)); } catch (ex) { body.replaceChildren(h('p', { class: 'error' }, ex.message)); }
  } else choose(provider);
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
      const key = h('input', { 'aria-label': 'Key (optional)', placeholder: 'Key or authorization header (optional)', name: 'doorbell-webhook-key', class: 'secret', autocomplete: 'off', spellcheck: 'false', 'data-lpignore': 'true', 'data-1p-ignore': 'true' });
      return h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); save({ kind: 'webhook', url: url.value.trim(), token: key.value.trim() || undefined }); } },
        url, key, h('button', { class: 'primary', type: 'submit' }, 'Save'));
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
    h('div', { class: 'row donebar' },
      h('button', { class: 'primary', onclick: () => dialog.close() }, 'Done'),
      a.armed.some((k) => k !== 'events') ? h('button', { onclick: async () => { await post(`/api/connections/${a.id}/doorbell-off`); dialog.close(); refresh(); } }, 'Turn one-click off') : null)));
  if (!dialog.open) dialog.showModal();
}

// Controls (preview): what you let this assistant do. Pause keeps it connected and reading but stops it posting or acting.
// The server enforces every switch; an assistant that tries anyway is refused and the refusal shows under "See what it did".
function controlsBox(a, refresh, err) {
  const c = a.controls;
  if (!c) return null; // not offered to this account yet
  const save = async (body, undo) => { err.textContent = ''; try { a.controls = (await post(`/api/connections/${a.id}/controls`, body)).controls; refresh(); } catch (ex) { undo(); err.textContent = ex.message; } };
  const sw = (key, title, sub) => {
    const cb = h('input', { type: 'checkbox', ...(c[key] ? { checked: true } : {}), 'aria-label': title, onchange: () => save({ [key]: cb.checked }, () => { cb.checked = !cb.checked; }) });
    return h('label', { class: 'setrow' }, cb, h('span', { class: 'grow' }, h('strong', {}, title), h('span', { class: 'muted small' }, sub)));
  };
  const pauseBtn = h('button', { type: 'button', class: c.paused ? 'primary' : '', onclick: () => save({ paused: !a.controls.paused }, () => {}).then(() => openManage(a, refresh)) }, c.paused ? 'Resume ' + a.label : 'Pause ' + a.label);
  return h('div', { class: 'stack controls' },
    h('h3', {}, 'What it may do'),
    c.paused ? h('p', { class: 'warnline small' }, `${a.label} is paused. It can read the rooms it is in, but it cannot post, add tasks or use any tool until you resume it.`) : null,
    h('div', { class: 'row' }, pauseBtn, h('button', { type: 'button', onclick: () => activityDialog(a, refresh) }, 'See what it did')),
    sw('tasks', 'Add tasks to the Work board', 'With a line that starts "TASK:".'),
    sw('notes', 'Add to the room notes', 'With a line that starts "NOTE:" (a Pro tool, in rooms you own).'),
    sw('files', 'Read files shared in a room', 'Pictures, PDFs and documents people or other AIs post.'),
    sw('web', 'Read web pages', 'Open a link from the room and read the page.'));
}
async function activityDialog(a, refresh) {
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted small' }, 'Loading…'));
  dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, `What ${a.label} did`),
    h('p', { class: 'muted small' }, 'Its last 100 actions, newest first. Waiting and reading messages are left out. A refused action shows why.'), body,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: () => openManage(a, refresh) }, 'Back'))));
  if (!dialog.open) dialog.showModal();
  try {
    const r = await api('GET', `/api/connections/${a.id}/activity`);
    body.replaceChildren(r.actions.length ? h('ul', { class: 'actlist' }, r.actions.map((x) => h('li', { class: x.ok ? '' : 'refused' },
      h('span', { class: 'muted small' }, new Date(x.at).toLocaleString() + '  '), x.what, x.ok ? null : h('span', { class: 'warnline small' }, '  Refused: ' + x.refused))))
      : h('p', { class: 'muted small' }, 'Nothing yet.'));
  } catch (ex) { body.replaceChildren(h('p', { class: 'error' }, ex.message)); }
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
    a.connected ? h('p', { class: 'small ' + (a.connector?.status === 'outdated' ? 'warnline' : 'muted') }, connectorLine(a)) : null,
    h('div', { class: 'row' },
      h('button', { onclick: () => openOneClick(a, refresh) }, 'One-click summon'),
      h('button', { onclick: () => {
        if (!a.connected) return openSetup({ agent: a, refresh });
        askConfirm(`Make a new private link for ${a.label}?`, 'The current link stops working right away, wherever it is installed. You will then paste a new setup message to the assistant.',
          'Make new link', () => openSetup({ agent: a, refresh }), () => openManage(a, refresh));
      } }, 'Make a new private link')),
    h('p', { class: 'small muted' }, 'A new private link switches the old one off at once. Use it if the link may have been seen by someone else.'),
    controlsBox(a, refresh, err),
    h('div', { class: 'row' },
      h('button', { onclick: () => askConfirm(`Remove ${a.label}?`, 'Its private link stops working and it leaves every room.', 'Remove',
        async () => { try { await post(`/api/connections/${a.id}/remove`); dialog.close(); refresh(); } catch (ex) { openManage(a, refresh); } },
        () => openManage(a, refresh)) }, 'Remove this AI'),
      h('button', { class: 'primary', onclick: () => dialog.close() }, 'Close')),
    err));
  if (!dialog.open) dialog.showModal();
}

// Which client is on the other end, and whether its copy of the tool list is today's.
function connectorLine(a) {
  const c = a.connector || {};
  const who = c.client ? `Connected through: ${c.client}. ` : '';
  if (c.status === 'current') return who + 'Its tool list is up to date.';
  if (c.status === 'outdated') return who + `Its tool list is out of date, so newer options are missing on its side. Refresh (reconnect) the 2Bot2 connector in ${a.provider_name} (it may still be named AI Room there); do not remove it.`;
  return who + 'The room cannot tell yet whether its tool list is up to date. It shows here after the assistant next connects.';
}

// Confirmation shown inside the page (browser pop-up prompts are blocked in some browsers).
function askConfirm(title, detail, yesLabel, onYes, onNo) {
  dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, title), h('p', { class: 'muted' }, detail),
    h('div', { class: 'row' }, h('button', { class: 'primary', onclick: onYes }, yesLabel), h('button', { onclick: onNo }, 'Cancel'))));
  if (!dialog.open) dialog.showModal();
}

if (/[?&]upgrade=(plus|pro)/.test(location.search)) { history.replaceState(null, '', '/'); setTimeout(() => { if (state.user) planDialog(); else openAuth('signup'); }, 300); }
if (/[?&]signup=1/.test(location.search) && !state.user) { history.replaceState(null, '', '/'); setTimeout(() => { openAuth('signup'); }, 0); }
if (/[?&]signin=failed/.test(location.search)) { history.replaceState(null, '', '/'); setTimeout(() => { openAuth('login'); }, 0); }
// Coming back from "Confirm with Google" on the delete-account box: open it again where it left off.
const deleteBack = (location.search.match(/[?&]delete=(confirmed|wrong_google)/) || [])[1];
const billingBack = (location.search.match(/[?&]billing=(done|topup|cancelled)/) || [])[1];
if (deleteBack || billingBack) history.replaceState(null, '', '/');
route().then(() => { if (deleteBack && state.user) deleteAccountDialog(deleteBack); if (billingBack && state.user) afterStripe(billingBack); })
  .catch((e) => { app.replaceChildren(h('main', { class: 'center' }, h('p', { class: 'error' }, e.message))); });
