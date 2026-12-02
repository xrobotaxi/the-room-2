// The call screen of the phone app: this page runs inside the app, in a web view, and speaks the same call protocol as the
// website (public/app.js), so a person on the phone app and a person on the website hear each other.
// Sound goes straight from device to device; the server only passes the short connection notes.
(() => {
  const roomId = location.pathname.split('/').filter(Boolean)[1] || '';
  const $ = (id) => document.getElementById(id);
  const el = { room: $('room'), status: $('status'), people: $('people'), note: $('note'), ring: $('ring'), mute: $('mute'), join: $('join'), leave: $('leave') };
  const tellApp = (type, extra = {}) => { try { window.ReactNativeWebView?.postMessage(JSON.stringify({ type, ...extra })); } catch { /* not inside the app */ } };
  const api = async (method, path, body) => {
    const res = await fetch('/api' + path, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data?.error?.message || 'Something went wrong.'); e.status = res.status; throw e; }
    return data;
  };
  const post = (path, body = {}) => api('POST', `/rooms/${roomId}/voice/${path}`, body);

  let me = null, members = [], rings = [], lastReport = '';
  const voice = { on: false, busy: false, sid: '', mic: null, muted: false, peers: [], ice: [], pcs: new Map(), timer: null, meter: null, ctx: null, levels: new Map(), early: [] };
  const say = (text, bad = false) => { el.status.textContent = text; el.status.classList.toggle('bad', bad); };

  // ---- drawing ----
  function draw() {
    const inCall = new Set(voice.peers.map((p) => p.id));
    el.people.replaceChildren(...members.map((m) => {
      const peer = voice.peers.find((p) => p.id === m.id), mine = m.id === me.id;
      const pc = voice.pcs.get(m.id), ringing = rings.some((r) => r.to === m.id), ringsMe = rings.find((r) => r.to === me.id && r.from === m.id);
      const li = document.createElement('li'); li.dataset.id = m.id;
      li.className = (peer ? 'in' : ringing ? 'ringing' : '') + (voice.levels.get(m.id)?.on ? ' talking' : '');
      const dot = document.createElement('span'); dot.className = 'dot';
      const who = document.createElement('span'); who.className = 'who';
      const name = document.createElement('div'); name.className = 'name'; name.textContent = m.name + (mine ? ' (you)' : '');
      const st = document.createElement('div'); st.className = 'st';
      st.textContent = peer ? (peer.muted ? 'In the call, muted' : mine || !voice.on ? 'In the call' : pc?.state === 'connected' ? 'In the call' : pc?.state === 'failed' ? 'Could not connect' : 'Connecting…')
        : ringsMe ? 'Calling you' : ringing ? 'Ringing…' : 'Not in the call';
      who.append(name, st); li.append(dot, who);
      if (voice.on && !mine && !peer && !ringing) {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Ring'; b.setAttribute('aria-label', 'Ring ' + m.name); b.style.flex = 'none';
        b.onclick = () => ring(m.id, b);
        li.append(b);
      }
      return li;
    }));
    const others = members.filter((m) => m.id !== me.id);
    el.ring.hidden = !voice.on || !others.some((m) => !inCall.has(m.id)); 
    el.mute.hidden = !voice.on; el.mute.textContent = voice.muted ? 'Unmute' : 'Mute'; el.mute.setAttribute('aria-pressed', String(voice.muted));
    el.leave.hidden = !voice.on; el.join.hidden = voice.on || voice.busy;
    if (voice.on) {
      const n = voice.peers.filter((p) => p.id !== me.id).length;
      say(n ? `In the call with ${n === 1 ? voice.peers.find((p) => p.id !== me.id).name : n + ' people'}.` : others.length ? 'You are in the call. Nobody else has joined yet.' : 'You are in the call. Nobody else is in this room yet.');
    }
    el.note.textContent = voice.on ? 'The AI assistants do not hear the call.' : '';
    // Tell the app where the call stands, so it can show its bar while the person is back in the chat.
    const report = JSON.stringify({ on: voice.on, muted: voice.muted, others: voice.on ? voice.peers.filter((p) => p.id !== me.id).length : 0, room: el.room.textContent });
    if (report !== lastReport) { lastReport = report; tellApp('state', JSON.parse(report)); }
  }

  // ---- the call itself (the same steps as the website) ----
  const send = (to, data) => post('signal', { to, data }).catch(() => {});
  function listen(id, stream) {
    try {
      voice.ctx = voice.ctx || new (window.AudioContext || window.webkitAudioContext)();
      voice.ctx.resume?.().catch(() => {});
      const an = voice.ctx.createAnalyser(); an.fftSize = 512;
      voice.ctx.createMediaStreamSource(stream).connect(an);
      voice.levels.set(id, { an, buf: new Uint8Array(an.fftSize), on: false });
    } catch { /* no level meter here: the call still works */ }
  }
  function closePeer(id) {
    const p = voice.pcs.get(id); if (!p) return;
    try { p.pc.close(); } catch { /* already closed */ }
    p.audio?.remove(); voice.pcs.delete(id); voice.levels.delete(id);
  }
  function makePeer(peer, start) {
    const pc = new RTCPeerConnection({ iceServers: voice.ice });
    const p = { pc, sid: peer.sid, audio: null, wait: [], state: 'connecting' };
    voice.pcs.set(peer.id, p);
    voice.mic.getTracks().forEach((t) => pc.addTrack(t, voice.mic));
    pc.onicecandidate = (e) => { if (e.candidate) send(peer.id, { candidate: e.candidate.toJSON() }); };
    pc.ontrack = (e) => {
      if (!p.audio) { p.audio = document.createElement('audio'); p.audio.autoplay = true; p.audio.setAttribute('playsinline', ''); p.audio.hidden = true; document.body.append(p.audio); listen(peer.id, e.streams[0]); }
      p.audio.srcObject = e.streams[0]; p.audio.play?.().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      p.state = pc.connectionState === 'connected' ? 'connected' : pc.connectionState === 'failed' ? 'failed' : pc.connectionState === 'disconnected' ? 'connecting' : p.state;
      if (pc.connectionState === 'failed' && start) { try { pc.restartIce(); pc.createOffer({ iceRestart: true }).then((o) => pc.setLocalDescription(o)).then(() => send(peer.id, { sdp: pc.localDescription.toJSON() })).catch(() => {}); } catch { /* stays failed */ } }
      draw();
    };
    if (start) pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => send(peer.id, { sdp: pc.localDescription.toJSON() })).catch(() => { p.state = 'failed'; draw(); });
    return p;
  }
  // Bring the connections in line with who the server says is in the call. Of any two people, the one whose id sorts first calls the other.
  function sync(peers) {
    voice.peers = peers || [];
    if (!voice.on) return;
    if (!voice.peers.some((x) => x.id === me.id && x.sid === voice.sid)) { stop('You left the call.'); return; }
    for (const [id, p] of voice.pcs) { const now = voice.peers.find((x) => x.id === id); if (!now || (p.sid && now.sid !== p.sid)) closePeer(id); else p.sid = now.sid; }
    for (const peer of voice.peers) if (peer.id !== me.id && !voice.pcs.has(peer.id) && me.id < peer.id) makePeer(peer, true);
  }
  async function signal(from, data) {
    if (voice.busy && !voice.on) { voice.early.push([from, data]); return; } // a note that arrived while we were still joining
    if (!voice.on || !data) return;
    const peer = voice.peers.find((x) => x.id === from) || { id: from, sid: '' };
    const p = voice.pcs.get(from) || makePeer(peer, false);
    try {
      if (data.sdp) {
        await p.pc.setRemoteDescription(data.sdp);
        for (const c of p.wait.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
        if (data.sdp.type === 'offer') { await p.pc.setLocalDescription(await p.pc.createAnswer()); send(from, { sdp: p.pc.localDescription.toJSON() }); }
      } else if (data.candidate) {
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(data.candidate); else p.wait.push(data.candidate);
      }
    } catch { /* a late or repeated note: ignore it */ }
  }
  function stop(note = '') {
    const was = voice.on;
    for (const id of [...voice.pcs.keys()]) closePeer(id);
    voice.mic?.getTracks().forEach((t) => t.stop());
    clearInterval(voice.timer); clearInterval(voice.meter);
    try { voice.ctx?.close(); } catch { /* already closed */ }
    Object.assign(voice, { on: false, busy: false, sid: '', mic: null, muted: false, timer: null, meter: null, ctx: null, early: [] });
    voice.levels.clear();
    if (note) say(note);
    draw();
    if (was) tellApp('ended', { note });
  }
  async function leave() {
    if (!voice.on) { tellApp('close'); return; }
    stop('You left the call.');
    try { await post('leave'); } catch { /* the server drops a silent person by itself */ }
    tellApp('close');
  }
  async function join() {
    if (voice.busy || voice.on) return;
    voice.busy = true; say('Starting the call…'); draw();
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) { voice.busy = false; say('This phone cannot join a voice call here.', true); draw(); return; }
    let mic;
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (ex) {
      voice.busy = false;
      say(ex.name === 'NotAllowedError' ? 'The microphone is blocked. Open Settings, 2Bot2, turn Microphone on, then press Join call.' : 'No microphone was found.', true);
      tellApp('mic_blocked'); draw(); return;
    }
    try {
      const r = await post('join');
      Object.assign(voice, { on: true, busy: false, sid: r.sid, mic, muted: false, ice: r.ice || [] });
      rings = r.rings || rings;
      listen(me.id, mic);
      voice.timer = setInterval(async () => {
        try { const s = await post('ping'); if (voice.on) { if (!s.in_call) stop('The call dropped. Press Join call to come back.'); else { rings = s.rings || []; sync(s.peers); draw(); } } } catch { /* try again on the next beat */ }
      }, 10000);
      // Who is talking: light the name while their sound is above a low level.
      voice.meter = setInterval(() => {
        for (const [id, l] of voice.levels) {
          l.an.getByteTimeDomainData(l.buf); let sum = 0; for (const v of l.buf) sum += (v - 128) * (v - 128);
          const on = Math.sqrt(sum / l.buf.length) > 6 && !(id === me.id && voice.muted);
          if (on !== l.on) { l.on = on; el.people.querySelector(`li[data-id="${CSS.escape(id)}"]`)?.classList.toggle('talking', on); }
        }
      }, 160);
      sync(r.peers); draw(); tellApp('joined');
      for (const [from, data] of voice.early.splice(0)) await signal(from, data);
    } catch (ex) { mic.getTracks().forEach((t) => t.stop()); voice.busy = false; say(ex.message, true); draw(); }
  }
  async function toggleMute() {
    if (!voice.on) return;
    voice.muted = !voice.muted; voice.mic.getAudioTracks().forEach((t) => { t.enabled = !voice.muted; });
    draw();
    try { await post('mute', { muted: voice.muted }); } catch { /* the mic is already off locally, which is what matters */ }
  }
  async function ring(to, btn) {
    if (btn) btn.disabled = true;
    try { const r = await post('ring', { to }); rings = r.rings || []; voice.peers = r.peers || voice.peers; }
    catch (ex) { el.note.textContent = ex.message; }
    if (btn) btn.disabled = false;
    draw();
  }

  // ---- live updates from the room ----
  function listenToRoom() {
    const es = new EventSource(`/api/rooms/${roomId}/stream`);
    es.onmessage = (ev) => {
      let e; try { e = JSON.parse(ev.data); } catch { return; }
      if (e.type === 'voice') { rings = e.rings || []; if (voice.on) sync(e.peers); else voice.peers = e.peers || []; draw(); }
      else if (e.type === 'voice_signal') signal(e.from, e.data);
      else if (e.type === 'removed') { stop('You are no longer in this room.'); tellApp('close'); }
      else if (e.type === 'agents' || e.type === 'room') refreshMembers();
    };
  }
  async function refreshMembers() {
    try { const v = await api('GET', `/rooms/${roomId}`); members = v.members || members; el.room.textContent = v.room?.name || 'Call'; draw(); } catch { /* keep the list we have */ }
  }

  el.mute.onclick = toggleMute; el.leave.onclick = leave; el.join.onclick = join; el.ring.onclick = () => ring('all', el.ring);
  addEventListener('pagehide', () => { if (voice.on) try { navigator.sendBeacon(`/api/rooms/${roomId}/voice/leave`, new Blob(['{}'], { type: 'application/json' })); } catch { /* the server times it out */ } });
  window.leaveCall = leave; window.toggleMute = toggleMute; // the app's own Leave and Mute buttons call these

  (async () => {
    try {
      me = (await api('GET', '/me')).user;
      const v = await api('GET', `/rooms/${roomId}`);
      if (!v.room?.voice) { say('Calls are not turned on for this room.', true); return; }
      members = v.members || []; voice.peers = v.room.voice.peers || []; rings = v.room.voice.rings || [];
      el.room.textContent = v.room.name; draw();
      listenToRoom();
      await join();
      // Someone opened the call to answer a ring: nothing more to do. Otherwise, starting a call rings the others once.
      if (voice.on && !voice.peers.some((p) => p.id !== me.id) && members.length > 1 && new URLSearchParams(location.search).get('ring') === '1') ring('all', el.ring);
    } catch (ex) {
      say(ex.status === 401 ? 'This call screen has expired. Close it and press the call button again.' : ex.message, true);
      el.join.hidden = true;
    }
  })();
})();
