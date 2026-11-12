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

function topbar(...right) {
  return h('header', { class: 'topbar' },
    h('a', { class: 'brand', href: '/', onclick: (e) => { e.preventDefault(); go('/'); } }, 'The Rooms'),
    h('div', { class: 'row' }, ...right,
      h('span', { class: 'muted small' }, state.user.name),
      h('button', { class: 'quiet', onclick: async () => { await post('/api/logout'); state.user = null; go('/'); } }, 'Sign out')));
}

// ---------- routing ----------
async function route() {
  closeStream();
  if (dialog.open) dialog.close();
  const path = location.pathname;
  if (!state.user) {
    state.user = (await api('GET', '/api/me')).user;
    if (!state.user) return renderAuth();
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

// ---------- sign in ----------
function renderAuth(mode = 'login') {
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
      route();
    } catch (ex) { err.textContent = ex.message; }
  } },
    signup && h('div', {}, h('label', { for: 'name' }, 'Your name'), name),
    h('div', {}, h('label', { for: 'email' }, 'Email'), email),
    h('div', {}, h('label', { for: 'password' }, signup ? 'Password (8 characters or more)' : 'Password'), password),
    err,
    h('button', { class: 'primary', type: 'submit' }, signup ? 'Create account' : 'Sign in'));
  app.replaceChildren(h('main', { class: 'center stack' },
    h('h1', {}, 'The Rooms'),
    h('p', { class: 'muted' }, 'One room for you, other people, and the AI assistants that already know you.'),
    h('div', { class: 'card' }, form),
    h('button', { class: 'quiet', onclick: () => renderAuth(signup ? 'login' : 'signup') },
      signup ? 'I already have an account' : 'Create an account')));
  (signup ? name : email).focus();
}

// ---------- rooms list ----------
async function renderRooms(notice) {
  const { rooms } = await api('GET', '/api/rooms');
  const err = h('p', { class: 'error', role: 'alert' }, notice || '');
  const name = h('input', { id: 'roomname', placeholder: 'For example: Weekly planning', required: true, maxlength: 80 });
  const form = h('form', { class: 'row', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    try { const { room } = await post('/api/rooms', { name: name.value }); go('/room/' + room.id); }
    catch (ex) { err.textContent = ex.message; }
  } }, h('div', { class: 'grow' }, name), h('button', { class: 'primary', type: 'submit' }, 'Create room'));
  app.replaceChildren(topbar(), h('main', { class: 'page stack' },
    h('h1', {}, 'Your rooms'),
    rooms.length
      ? h('ul', { class: 'roomlist' }, rooms.map((r) => h('li', {}, h('a', { href: '/room/' + r.id, onclick: (e) => { e.preventDefault(); go('/room/' + r.id); } }, r.name))))
      : h('p', { class: 'muted' }, 'No rooms yet. Create your first one.'),
    h('div', { class: 'card stack' }, h('label', { for: 'roomname' }, 'New room'), form, err)));
}

// ---------- room ----------
const STATUS = {
  awaiting_first_contact: 'Set up, but it has not called in yet',
  available: 'Connected and ready',
  summoned: 'Summoned',
  in_room: 'In the room',
  away: 'In the room, but not responding',
};

function messageEl(m) {
  if (m.kind === 'system') return h('div', { class: 'msg system' }, m.text);
  const time = new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return h('div', { class: 'msg' },
    h('div', { class: 'who' }, m.from, m.kind === 'agent' && h('span', { class: 'tag' }, 'AI'), h('span', { class: 'when' }, time)),
    h('div', { class: 'text' }, m.text));
}

async function renderRoom(roomId) {
  let view;
  try { view = await api('GET', '/api/rooms/' + roomId); } catch (e) { return renderRooms(e.message); }
  state.room = view.room;
  const seen = new Set();
  const list = h('div', { class: 'messages', role: 'log', 'aria-label': 'Messages' });
  const addMessage = (m) => {
    if (seen.has(m.id)) return;
    seen.add(m.id);
    const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    list.append(messageEl(m));
    if (stick) list.scrollTop = list.scrollHeight;
  };
  const side = h('aside', { class: 'side stack' });
  const err = h('p', { class: 'error', role: 'alert' });
  const box = h('textarea', { placeholder: 'Write a message', 'aria-label': 'Message', maxlength: 8000 });
  const sendMessage = async () => {
    const text = box.value.trim();
    if (!text) return;
    err.textContent = '';
    try { box.value = ''; addMessage((await post(`/api/rooms/${roomId}/messages`, { text, client_msg_id: crypto.randomUUID() })).message); }
    catch (ex) { box.value = text; err.textContent = ex.message; }
  };
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } });

  const refreshSide = async () => {
    try { view = await api('GET', '/api/rooms/' + roomId); } catch { return; }
    view.messages.forEach(addMessage);
    drawSide();
  };

  const act = (fn) => async () => { err.textContent = ''; try { await fn(); } catch (ex) { err.textContent = ex.message; } await refreshSide(); };

  function agentCard(a) {
    const buttons = [];
    let status = STATUS[a.state];
    const extra = [];
    if (a.state === 'awaiting_first_contact') {
      buttons.push(h('button', { onclick: () => openSetup({ agent: a, refresh: refreshSide }) }, 'Finish setup'));
    } else if (a.state === 'available' || a.state === 'away') {
      buttons.push(h('button', { class: 'primary', onclick: act(() => post(`/api/rooms/${roomId}/summon`, { connection_id: a.id, request_id: crypto.randomUUID() })) },
        a.state === 'away' ? 'Summon again' : 'Summon'));
      if (a.state === 'away') buttons.push(h('button', { onclick: act(() => post(`/api/rooms/${roomId}/dismiss`, { connection_id: a.id })) }, 'Dismiss'));
      if (!a.armed.length) extra.push(h('p', { class: 'small muted' }, 'One-click is off: after Summon you paste one line to ', a.label, '. ',
        h('button', { class: 'quiet', onclick: () => openOneClick(a, refreshSide) }, 'Turn on one-click')));
    } else if (a.state === 'summoned') {
      const inv = a.invitation;
      if (inv.status === 'delivered') status = `Summoned. Waiting for ${a.label} to join`;
      else {
        status = inv.detail === 'no_doorbell' ? `Waiting. Paste this line to ${a.label}:` : `The doorbell did not answer (${inv.detail}). Paste this line to ${a.label}:`;
        extra.push(copyBox(inv.manual_line));
      }
      buttons.push(h('button', { onclick: act(() => post(`/api/rooms/${roomId}/dismiss`, { connection_id: a.id })) }, 'Cancel'));
    } else if (a.state === 'in_room') {
      buttons.push(h('button', { onclick: act(() => post(`/api/rooms/${roomId}/dismiss`, { connection_id: a.id })) }, 'Dismiss'));
    }
    buttons.push(h('button', { class: 'quiet', onclick: () => openManage(a, refreshSide) }, 'Manage'));
    return h('div', { class: 'agent' },
      h('div', { class: 'row spread' }, h('span', { class: 'name' }, h('span', { class: 'dot ' + a.state }), a.label), h('span', { class: 'badge' }, a.provider_name)),
      h('p', { class: 'status' }, status), ...extra, h('div', { class: 'row' }, ...buttons));
  }

  function drawSide() {
    fill(side,
      h('div', { class: 'row spread' }, h('h2', {}, 'Your AIs'),
        h('button', { class: 'primary', onclick: () => openSetup({ refresh: refreshSide }) }, 'Connect an AI')),
      view.my_agents.length ? h('div', {}, view.my_agents.map(agentCard))
        : h('p', { class: 'muted small' }, 'Connect the assistant that already knows you. You set it up once; after that you just press Summon.'),
      err,
      view.other_agents.length ? h('div', { class: 'stack' }, h('h3', {}, 'Other AIs here'),
        view.other_agents.map((o) => h('div', { class: 'agent' }, h('span', { class: 'name' }, h('span', { class: 'dot ' + o.state }), o.label),
          h('p', { class: 'status' }, `${o.owner}'s ${o.provider_name}`)))) : null,
      h('div', { class: 'stack' }, h('h3', {}, 'People'),
        h('p', { class: 'small' }, view.members.map((m) => m.name).join(', ')),
        h('button', { onclick: async () => {
          const { url } = await post(`/api/rooms/${roomId}/invite-link`);
          dialog.replaceChildren(h('div', { class: 'dlg stack' }, h('h2', {}, 'Invite a person'),
            h('p', { class: 'muted' }, 'Anyone with this link can join the room after signing in. It works for 7 days.'),
            copyBox(url, 'Copy link'), h('div', { class: 'row' }, h('button', { onclick: () => dialog.close() }, 'Done'))));
          dialog.showModal();
        } }, 'Invite a person')));
  }

  app.replaceChildren(
    topbar(h('strong', {}, view.room.name)),
    h('div', { class: 'room' },
      h('section', { class: 'chat' }, list,
        h('form', { class: 'composer', onsubmit: (e) => { e.preventDefault(); sendMessage(); } }, box, h('button', { class: 'primary', type: 'submit' }, 'Send'))),
      side));
  view.messages.forEach(addMessage);
  list.scrollTop = list.scrollHeight;
  drawSide();

  state.stream = new EventSource(`/api/rooms/${roomId}/stream`);
  state.stream.onmessage = (e) => {
    const event = JSON.parse(e.data);
    if (event.type === 'message') addMessage(event.message); else refreshSide();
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
      const url = h('input', { 'aria-label': 'Fire URL', placeholder: 'Fire URL' });
      const token = h('input', { 'aria-label': 'Token', placeholder: 'Token', type: 'password', autocomplete: 'off' });
      return h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); save({ kind: 'claude_task', url: url.value.trim(), token: token.value.trim() }); } },
        url, token, h('button', { class: 'primary', type: 'submit' }, 'Save'));
    },
    webhook: () => {
      const url = h('input', { 'aria-label': 'Webhook address', placeholder: 'https://...' });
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
  dialog.replaceChildren(h('div', { class: 'dlg stack' },
    h('h2', {}, a.label),
    h('p', { class: 'muted small' }, `${a.provider_name}. ${a.connected ? 'Last heard from ' + new Date(a.last_seen).toLocaleString() + '.' : 'Has not called in yet.'}`),
    h('div', { class: 'row' },
      h('button', { onclick: () => openOneClick(a, refresh) }, 'One-click summon'),
      h('button', { onclick: () => {
        if (a.connected && !confirm(`Make a new private link for ${a.label}? The current link stops working right away and you will set it up again.`)) return;
        openSetup({ agent: a, refresh });
      } }, 'Make a new private link')),
    h('p', { class: 'small muted' }, 'A new private link switches the old one off at once. Use it if the link may have been seen by someone else.'),
    h('div', { class: 'row' },
      h('button', { onclick: async () => {
        if (!confirm(`Remove ${a.label}? Its private link stops working and it leaves every room.`)) return;
        try { await post(`/api/connections/${a.id}/remove`); dialog.close(); refresh(); } catch (ex) { err.textContent = ex.message; }
      } }, 'Remove this AI'),
      h('button', { class: 'primary', onclick: () => dialog.close() }, 'Close')),
    err));
  dialog.showModal();
}

route().catch((e) => { app.replaceChildren(h('main', { class: 'center' }, h('p', { class: 'error' }, e.message))); });
