import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, FlatList, TextInput, Pressable, KeyboardAvoidingView, Platform, Modal, ScrollView, Share, Linking, Keyboard, Image, Alert, Vibration } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { File as FSFile, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { get, post, SITE, BASE, uploadFile, authHeaders } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { C } from '../../../lib/theme';
import { allAgents, inRoom, markSeen, clock } from '../../../lib/rooms';
import { Avatar, IconButton, Button, Glow, ErrorText, Icon } from '../../../components/ui';
import { useCall } from '../../../components/CallHost';
import { useAiConsent } from '../../../components/AiConsent';
import { reportMessage, blockPerson, blockTarget, choose } from '../../../lib/safety';

const STAYS = [['10', '10 min'], ['30', '30 min'], ['60', '1 hour'], ['task', 'Until done']];
const rid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const STATE = { in_room: ['Here now', 'good'], summoned: ['On the way', 'wait'], available: ['Ready', 'ready'], away: ['Ready', 'ready'], awaiting_first_contact: ['Needs setup', 'off'] };

function Chip({ title, on, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="switch" accessibilityState={{ checked: on }} hitSlop={6}
      style={{ height: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, justifyContent: 'center', borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent + '26' : C.card }}>
      <Text style={{ color: on ? C.text : C.mute, fontSize: 13, fontWeight: '500' }}>{title}</Text>
    </Pressable>
  );
}

function Who({ name, provider, state, note, action, userId, v }) {
  const [label, tone] = state ? STATE[state] || ['Away', 'off'] : ['Here now', 'good'];
  const dot = tone === 'good' ? C.good : tone === 'ready' ? '#6f9bff' : tone === 'wait' ? '#ffb347' : '#6b6f7b';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
      <Avatar name={name} provider={provider} size={36} userId={userId} v={v} />
      <Text numberOfLines={1} style={{ color: C.text, fontSize: 16, fontWeight: '500', flex: 1 }}>{name}{note ? <Text style={{ color: C.mute, fontWeight: '400' }}> {note}</Text> : null}</Text>
      {action || <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} /><Text style={{ color: C.mute, fontSize: 13 }}>{label}</Text></View>}
    </View>
  );
}

// A join/leave notice that hides itself after a few seconds. It owns its own timer, so the list never re-renders on a clock.
function SystemNotice({ m }) {
  const left = 12000 - (Date.now() - Date.parse(m.at));
  const arrival = /\bjoined\.$/.test(m.text || ''); // arrival notices are not shown at all
  const [show, setShow] = useState(left > 0 && !arrival);
  useEffect(() => { if (!show) return; const t = setTimeout(() => setShow(false), Math.max(0, left)); return () => clearTimeout(t); }, []);
  if (!show) return null;
  return <Text style={{ color: C.mute, textAlign: 'center', fontSize: 12, paddingVertical: 6 }}>{m.text}</Text>;
}

export default function Room() {
  const { id, m: jumpId } = useLocalSearchParams();
  const { user } = useSession(); const router = useRouter(); const pad = useSafeAreaInsets();
  // Report, Block and the AI permission (only on accounts the server has them on: user.safety).
  const safe = Boolean(user?.safety); const consent = useAiConsent();
  const [viewRaw, setView] = useState(null); const [text, setText] = useState(''); const [err, setErr] = useState('');
  // Never show another room's messages: if this screen is being reused for a different room, show nothing until the right one loads.
  const view = viewRaw && String(viewRaw.room?.id) === String(id) ? viewRaw : null;
  useEffect(() => { setView(null); setJump(null); setHl(null); setStaged([]); lastCount.current = 0; stick.current = true; }, [id]);
  const [panel, setPanel] = useState(false); const [stay, setStay] = useState('10'); const [sharp, setSharp] = useState(false); const [working, setWorking] = useState(false);
  // Pro AIs: the AIs that come with Pro, picked with checkboxes (same list as the website). Shown to everyone; grayed out without a Pro plan. (The per-AI Summon stays on owner accounts.)
  const [selMsg, setSelMsg] = useState(null);
  const [proOpen, setProOpen] = useState(false); const [proInfo, setProInfo] = useState(null); const [proPick, setProPick] = useState({}); const [proErr, setProErr] = useState(''); const [proBusy, setProBusy] = useState(false);
  // iOS shows one sheet at a time, so the People panel closes while the AI permission is asked, then comes back.
  const pause = () => new Promise((r) => setTimeout(r, 450));
  const askFirst = async (reopen) => {
    if (!consent.needed) return true;
    const wasOpen = panel; if (wasOpen) { setPanel(false); await pause(); }
    const ok = await consent.ensure();
    if (wasOpen && reopen) { await pause(); setPanel(true); }
    return ok;
  };
  const openPro = async () => {
    if (!(await askFirst(false))) return;
    setProErr(''); setPanel(false); await new Promise((r) => setTimeout(r, 450)); setProOpen(true);
    try { const r = await get('/pro-ais'); setProInfo(r); setProPick(Object.fromEntries((r.ais || []).map((x) => [x.vendor, Boolean(x.on)]))); } catch (e) { setProErr(e.message); }
  };
  const saveProAis = async () => {
    setProBusy(true); setProErr('');
    try { await post('/pro-ais', { vendors: Object.keys(proPick).filter((v) => proPick[v]) }); setProOpen(false); load(); } catch (e) { setProErr(e.message); }
    setProBusy(false);
  };
  const list = useRef(null); const lastCount = useRef(0); const stick = useRef(true); // true while the person is at the bottom: new content then keeps the list pinned to the end
  // Coming from a search result: show the messages around that one, scroll to it and light it up for a moment.
  const [jump, setJump] = useState(null); const [hl, setHl] = useState(null); const jumpOn = useRef(false);
  useEffect(() => {
    if (!jumpId) return; let live = true; jumpOn.current = true;
    (async () => { try { const r = await get(`/rooms/${id}/around/${jumpId}`); if (live) { setJump(r.messages); setHl(Number(jumpId)); setTimeout(() => setHl(null), 4000); } } catch (e) { jumpOn.current = false; } })();
    return () => { live = false; };
  }, [id, jumpId]);
  // The list is anchored at the bottom (newest first, drawn upside down), so it never has to chase the end as messages load.
  // Notices that are no longer on screen are left out, so no row is ever empty.
  const baseMsgs = jump || view?.messages;
  const shownMsgs = useMemo(() => (baseMsgs || []).filter((m) => m.kind !== 'system' || (!/\bjoined\.$/.test(m.text || '') && Date.now() - Date.parse(m.at) < 12000)).reverse(), [baseMsgs]);
  useEffect(() => { if (!jump) return; const i = shownMsgs.findIndex((x) => x.id === Number(jumpId)); if (i >= 0) setTimeout(() => list.current?.scrollToIndex({ index: i, viewPosition: 0.5, animated: false }), 120); }, [jump]);
  const backToLatest = () => { jumpOn.current = false; setJump(null); setHl(null); stick.current = true; setTimeout(() => list.current?.scrollToOffset({ offset: 0, animated: false }), 80); };
  // The top bar floats over the chat, so words scroll up behind it and fade out. headH is its measured height.
  const [headH, setHeadH] = useState(120); const [kb, setKb] = useState(false);
  // The message box tracks its own text height, so it shrinks back when text is deleted or sent.
  const [inH, setInH] = useState(44);
  useEffect(() => { if (!text) setInH(44); }, [text]);
  useEffect(() => {
    const a = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKb(true));
    const b = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  const load = useCallback(async () => { try { const v = await get(`/rooms/${id}`); setView((old) => (old && String(old.room?.id) === String(v.room?.id) && JSON.stringify(old.messages) === JSON.stringify(v.messages) ? { ...v, messages: old.messages } : v)); // unchanged messages keep the same list, so the chat is not redrawn every 3 seconds
      setErr(''); markSeen(id, v.messages); } catch (e) { setErr(e.message); } }, [id]);
  // New messages arrive by asking the server every few seconds while the room is open.
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const n = view?.messages?.length || 0; if (jumpOn.current) { lastCount.current = n; return; } if (n !== lastCount.current) { const firstLoad = lastCount.current === 0; lastCount.current = n; if (firstLoad) stick.current = true; } }, [view]);

  // Each person and AI gets a color the first time they speak, the same way the website does it. Your own words use the theme's own color.
  const colors = useMemo(() => {
    const map = new Map();
    for (const m of view?.messages || []) { if (m.kind === 'system' || m.sender_id === user?.id) continue; const k = m.kind + ':' + (m.sender_id ?? m.from); if (!map.has(k)) map.set(k, C.who[map.size % C.who.length]); }
    return map;
  }, [view?.messages, user?.id]);
  const colorOf = (m) => (m.kind === 'human' && m.sender_id === user?.id ? C.me : colors.get(m.kind + ':' + (m.sender_id ?? m.from)) || C.text);

  // Pictures, videos and files wait above the message bar until Send, like on the website.
  // Join, leave and dismiss notices are only shown for a few seconds. A clock tick makes them go away on their own.
  const [staged, setStaged] = useState([]); const [sending, setSending] = useState(false);
  const addStaged = (list) => setStaged((s) => [...s, ...list].slice(0, 10));
  const pickMedia = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { setErr('Allow photo access in Settings to share pictures and videos.'); return; }
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, quality: 0.8, selectionLimit: 10 });
      if (r.canceled) return;
      addStaged(r.assets.map((a, i) => ({ uri: a.uri, size: a.fileSize, type: a.mimeType || (a.type === 'video' ? 'video/mp4' : 'image/jpeg'), name: a.fileName || `${a.type === 'video' ? 'video' : 'photo'}-${Date.now()}-${i}.${a.type === 'video' ? 'mp4' : 'jpg'}`, image: a.type !== 'video' })));
    } catch (e) { setErr(e.message); }
  };
  const pickCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) { setErr('Allow camera access in Settings to take a picture.'); return; }
      const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images', 'videos'], quality: 0.8 });
      if (r.canceled) return;
      addStaged(r.assets.map((a) => ({ uri: a.uri, size: a.fileSize, type: a.mimeType || (a.type === 'video' ? 'video/mp4' : 'image/jpeg'), name: a.fileName || `${a.type === 'video' ? 'video' : 'photo'}-${Date.now()}.${a.type === 'video' ? 'mp4' : 'jpg'}`, image: a.type !== 'video' })));
    } catch (e) { setErr(e.message); }
  };
  const pickFile = async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
      if (r.canceled) return;
      addStaged(r.assets.map((a) => ({ uri: a.uri, size: a.size, type: a.mimeType, name: a.name, image: /^image\//.test(a.mimeType || '') })));
    } catch (e) { setErr(e.message); }
  };
  const plusMenu = () => { Keyboard.dismiss(); Alert.alert('Add to this room', undefined, [
    { text: 'Photo or video', onPress: pickMedia }, { text: 'Take a photo', onPress: pickCamera }, { text: 'File', onPress: pickFile }, { text: 'Cancel', style: 'cancel' }]); };
  const openAttachment = async (a) => {
    try {
      const dest = new FSFile(Paths.cache, `${Date.now()}-${a.name}`);
      const f = await FSFile.downloadFileAsync(BASE + a.url, dest, { headers: authHeaders() });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(f.uri); else setErr('This file cannot be opened on this phone.');
    } catch (e) { setErr('That file did not open. ' + (e.message || '')); }
  };
  const nearEnd = (e) => { const m = e.nativeEvent; stick.current = m.contentOffset.y < 140; }; // only the person's own scrolling decides this, never the list's own jumps
  const send = async () => {
    // Nothing goes to a room with an AI in it until the person has agreed that it may be sent to the AI's company.
    if ((text.trim() || staged.length) && allAgents(view).some(inRoom) && !(await consent.ensure())) return;
    stick.current = true; list.current?.scrollToOffset({ offset: 0, animated: false }); // sending always brings the newest message into view
    if (jumpOn.current) backToLatest();
    if (staged.length) {
      if (sending) return; setSending(true); setErr('');
      const t = text.trim(); setText(''); let left = [...staged], note = t;
      try {
        while (left.length) { await uploadFile(id, left[0], note); left.shift(); note = ''; setStaged([...left]); }
        load();
      } catch (e) { setErr(e.message); if (note) setText(note); setStaged(left.slice(1 - 1)); }
      finally { setSending(false); }
      return;
    }
    const t = text.trim(); if (!t) return; setText('');
    try { await post(`/rooms/${id}/messages`, { text: t, client_msg_id: rid(), ...(sharp && !view?.room?.sharpen ? { sharpen: true } : {}) }); load(); } catch (e) { setErr(e.message); setText(t); }
  };
  const mine = view?.my_agents || []; const others = view?.other_agents || [];
  const ready = mine.filter((a) => a.state === 'available' || a.state === 'away');
  const summonAll = async () => {
    if (!(await askFirst(true))) return;
    setWorking(true); const failed = [];
    for (const a of ready) { try { await post(`/rooms/${id}/summon`, { connection_id: a.id, request_id: rid(), stay }); } catch (e) { failed.push(`${a.label}: ${e.message}`); } }
    setWorking(false); setErr(failed.join(' ')); load();
  };
  // One AI at a time: the Summon button on its row in the People panel (admin accounts only for now, see the preview note there).
  const summonOne = async (a) => {
    if (!(await askFirst(true))) return;
    setWorking(true);
    try { await post(`/rooms/${id}/summon`, { connection_id: a.id, request_id: rid(), stay }); setErr(''); } catch (e) { setErr(`${a.label}: ${e.message}`); }
    setWorking(false); load();
  };
  // People panel, one row per person. The owner can remove someone; anyone else can leave. Same server routes and wording as the website.
  // Remove and Leave are on the owner's own accounts first (user.admin), like one-at-a-time Summon.
  const roomCtl = Boolean(user?.admin);
  const removePerson = (p) => {
    setPanel(false);
    setTimeout(() => Alert.alert(`Remove ${p.name} from this room?`, `${p.name} loses access to the room right away, and any assistants of theirs leave with them. Every invite link to this room stops working, so they cannot come back with an old one. Share a new link with anyone else you still want to invite.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => { try { await post(`/rooms/${id}/members/${p.id}/remove`); load(); } catch (e) { Alert.alert("Couldn't remove them", e.message); } } },
    ]), 450);
  };
  const leaveRoom = () => {
    setPanel(false);
    setTimeout(() => Alert.alert(`Leave "${view?.room?.name}"?`, 'You stop seeing this room and your assistants leave it. Your past messages stay for the others. You can join again with a new invite link.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Leave room', style: 'destructive', onPress: async () => { try { await post(`/rooms/${id}/leave`); router.replace('/'); } catch (e) { Alert.alert("Couldn't leave the room", e.message); } } },
    ]), 450);
  };
  // Each person's row gets a small ••• (like on messages) instead of a text link, so long names aren't squeezed.
  // Tapping it closes the panel and opens a menu: Block and Remove from room for others, Leave room on your own row.
  const personAction = (p) => {
    const me = p.id === user?.id;
    const opts = [], acts = [];
    if (me) {
      if (roomCtl && !owner) { opts.push('Leave room'); acts.push(leaveRoom); }
    } else {
      if (safe) { opts.push(`Block ${p.name}`); acts.push(() => blockPerson({ id: p.id, name: p.name, done: load })); }
      if (roomCtl && owner) { opts.push('Remove from room'); acts.push(() => removePerson(p)); }
    }
    if (!opts.length) return null;
    const open = () => { setPanel(false); setTimeout(() => choose(p.name, undefined, opts, (i) => acts[i](), opts.length - 1), 450); };
    return <Pressable onPress={open} hitSlop={12} accessibilityRole="button" accessibilityLabel={me ? 'More: leave this room' : `More for ${p.name}: ${opts.join(', ').toLowerCase()}`} style={{ minHeight: 44, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center', paddingLeft: 12 }}><Text style={{ color: C.mute, fontSize: 18, fontWeight: '700', lineHeight: 18 }}>•••</Text></Pressable>;
  };
  // The ••• on a message: copy text, report it, or block whoever wrote it (or whose AI wrote it).
  const messageMenu = (m) => {
    const who = blockTarget(m, user?.id); const ownHuman = m.kind === 'human' && m.sender_id === user?.id;
    const opts = [], acts = [];
    if (m.text) { opts.push('Select text'); acts.push(() => setSelMsg(m)); }
    if (!ownHuman) { opts.push('Report message'); acts.push(() => reportMessage({ roomId: id, m, me: user?.id, done: load })); }
    if (who) { opts.push(`Block ${who.name}`); acts.push(() => blockPerson({ ...who, done: load })); }
    if (!opts.length) return;
    choose(`From ${m.from}`, undefined, opts, (i) => acts[i](), who ? opts.length - 1 : -1);
  };
  const dismiss = async (a) => { try { await post(`/rooms/${id}/dismiss`, { connection_id: a.id }); load(); } catch (e) { setErr(e.message); } };
  const quiet = async () => { try { await post(`/rooms/${id}/quiet`, { on: !view.room.quiet }); load(); } catch (e) { setErr(e.message); } };
  const share = async () => { try { const r = await post(`/rooms/${id}/invite-link`, {}); await Share.share({ message: `Join my room "${view.room.name}" on 2Bot2: ${r.url}` }); } catch (e) { if (e.message) setErr(e.message); } };
  // Same one-line join message the website copies for an AI. Share sheet has a Copy option.
  const copyJoin = async () => { try { await Share.share({ message: `Join my room in 2Bot2: call rooms_join with room ${id}. Stay in it: keep waiting for new messages and reply to every one until I say to leave.` }); } catch (e) { if (e.message) setErr(e.message); } };

  const here = allAgents(view).filter(inRoom).length; const people = (view?.members || []).length;
  // Voice: who is in the call, and whether someone in it is ringing this person right now.
  const voice = view?.room?.voice || null; const inCall = voice?.peers?.length || 0;
  const ringMe = (voice?.rings || []).find((r) => r.to === user?.id) || null;
  const call = useCall(); const onCall = call.on && call.roomId === id; // this phone is in this room's call
  const openCall = (ring) => call.start(id, ring);
  const ringFrom = ringMe?.from || '';
  useEffect(() => { if (ringFrom) Vibration.vibrate([0, 500, 400, 500, 400, 500]); }, [ringFrom]); // buzz once when a ring starts
  const decline = async () => { try { await post(`/rooms/${id}/voice/decline`, { from: ringFrom }); load(); } catch (e) { setErr(e.message); } };
  const busyAi = allAgents(view).find((a) => inRoom(a) && a.activity);
  const owner = view?.room?.role === 'owner';
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <Glow />
      <View onLayout={(e) => setHeadH(e.nativeEvent.layout.height)} style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2, paddingTop: Math.max(pad.top - 14, 10), paddingHorizontal: 14, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.bg + 'f8' }}>
        <IconButton icon="back" label="Back to rooms" color="none" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text accessibilityRole="header" numberOfLines={1} style={{ color: C.text, fontSize: 17, fontWeight: '600' }}>{view?.room?.name || ' '}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {here ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: C.good }} /> : null}
            <Text numberOfLines={1} style={{ color: C.mute, fontSize: 12 }}>{view ? `${here ? `${here} ${here === 1 ? 'AI' : 'AIs'} · ` : ''}${people} ${people === 1 ? 'person' : 'people'}` : ' '}</Text>
          </View>
        </View>
        {/* Voice calling is a test feature: the server only sends `voice` for rooms that have it, so the button only shows there. The call opens inside the app and keeps going when you come back to the chat (components/CallHost.js). */}
        {voice ? <IconButton icon="phone" label={onCall ? 'You are in the call. Open the call screen' : inCall ? 'Call in progress. Join the call' : 'Call this room'} filled={Boolean(inCall)} onPress={() => openCall(!onCall && !inCall && !ringMe)} /> : null}
        <IconButton icon="board" label="Work board" onPress={() => router.push(`/board/${id}`)} />
        <IconButton icon="people" label="People and AIs in this room" filled onPress={() => setPanel(true)} />
      </View>
      {ringMe ? (
        <View accessibilityRole="alert" style={{ position: 'absolute', top: headH + 6, left: 12, right: 12, zIndex: 4, backgroundColor: C.card, borderColor: C.good, borderWidth: 1, borderRadius: 16, padding: 12, gap: 10 }}>
          <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{ringMe.name || 'Someone'} is calling</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Decline" kind="plain" onPress={decline} style={{ flex: 1, minHeight: 48 }} />
            <Button title="Answer" icon="phone" onPress={() => openCall(false)} style={{ flex: 1, minHeight: 48, backgroundColor: C.good, borderColor: C.good }} />
          </View>
        </View>
      ) : null}
      {jump ? <Pressable accessibilityRole="button" accessibilityLabel="Back to the latest messages" onPress={backToLatest} style={{ position: 'absolute', alignSelf: 'center', bottom: 130, zIndex: 3, paddingHorizontal: 16, height: 38, borderRadius: 19, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.onAccent, fontWeight: '700', fontSize: 14 }}>Back to latest</Text></Pressable> : null}
      <View pointerEvents="none" style={{ position: 'absolute', top: headH, left: 0, right: 0, height: 30, zIndex: 2 }}>
        {Array.from({ length: 30 }, (_, i) => <View key={i} style={{ height: 1, backgroundColor: C.bg + Math.round(238 * (1 - i / 29)).toString(16).padStart(2, '0') }} />)}
      </View>
      <FlatList ref={list} inverted={shownMsgs.length > 0} maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 140 }} onScrollEndDrag={nearEnd} onMomentumScrollEnd={nearEnd} data={shownMsgs} onScrollToIndexFailed={(f) => { list.current?.scrollToOffset({ offset: f.averageItemLength * f.index, animated: false }); setTimeout(() => list.current?.scrollToIndex({ index: f.index, viewPosition: 0.25, animated: false }), 150); }} keyExtractor={(m) => String(m.id)} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: shownMsgs.length ? 4 : headH + 6, paddingBottom: shownMsgs.length ? headH + 6 : 4 }}
        ListEmptyComponent={view ? <Text style={{ color: C.mute, textAlign: 'center', marginTop: 40, fontSize: 15, lineHeight: 22 }}>Nothing said yet.{'\n'}Tap the red button above to bring your AIs in.</Text> : null}
        renderItem={({ item: m, index }) => {
          if (m.kind === 'system') return <SystemNotice m={m} />;
          const col = colorOf(m); const ai = m.kind === 'agent';
          return (
            <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 12, borderTopWidth: index < shownMsgs.length - 1 ? 1 : 0, borderTopColor: C.line, backgroundColor: m.id === hl ? C.accent + '33' : 'transparent', borderRadius: m.id === hl ? 12 : 0, marginHorizontal: m.id === hl ? -8 : 0, paddingHorizontal: m.id === hl ? 8 : 0 }}>
              <Avatar name={m.from} provider={ai ? m.provider || 'ai' : null} userId={m.kind === 'human' ? m.sender_id : null} v={m.kind === 'human' ? (m.sender_id === user?.id ? user?.avatar_v : (view?.members || []).find((p) => p.id === m.sender_id)?.avatar_v) : null} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <Text style={{ color: col, fontSize: 14, fontWeight: '600' }}>{m.from}</Text>
                  {ai ? <Text style={{ color: col, fontSize: 10, fontWeight: '600', borderWidth: 1, borderColor: col, borderRadius: 8, paddingHorizontal: 5, overflow: 'hidden' }}>AI</Text> : null}
                  <Text style={{ color: C.mute, fontSize: 12 }}>{clock(m.at)}{ai && people > 1 && m.owner ? ` · ${m.owner}` : ''}{m.to?.length ? ` · to ${m.to.join(', ')}` : ''}</Text>
                  {safe ? <Pressable onPress={() => messageMenu(m)} hitSlop={12} accessibilityRole="button" accessibilityLabel={`More for this message from ${m.from}: select text, report or block`} style={{ marginLeft: 'auto', paddingHorizontal: 4 }}><Text style={{ color: C.mute, fontSize: 18, fontWeight: '700', lineHeight: 18 }}>•••</Text></Pressable>
                    : m.text ? <Pressable onPress={() => setSelMsg(m)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Select text from this message"><Text style={{ color: C.accent, fontSize: 12, fontWeight: '600' }}>Select text</Text></Pressable> : null}
                </View>
                {m.text ? <Text onLongPress={() => (safe ? messageMenu(m) : setSelMsg(m))} style={{ color: col, fontSize: 15, lineHeight: 21, marginTop: 4 }}>{m.text}</Text> : null}
                {(m.attachments || []).map((a) => a.image
                  ? <Pressable key={a.id} onPress={() => openAttachment(a)} style={{ marginTop: 6 }}><Image source={{ uri: BASE + a.url, headers: authHeaders() }} style={{ width: 220, height: 220, borderRadius: 14, backgroundColor: C.card }} resizeMode="cover" accessibilityLabel={a.name} /></Pressable>
                  : <Pressable key={a.id} onPress={() => openAttachment(a)} style={{ marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 10, backgroundColor: C.card }}><Text style={{ color: C.text, fontSize: 14, flexShrink: 1 }} numberOfLines={1}>{a.name}</Text><Text style={{ color: C.mute, fontSize: 12 }}>{a.size > 1048576 ? (a.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(a.size / 1024)) + ' KB'}</Text></Pressable>)}
              </View>
            </View>);
        }} />
      {busyAi ? <Text style={{ color: C.mute, fontSize: 13, paddingHorizontal: 16, paddingBottom: 6 }}>{busyAi.label} is working on a reply…</Text> : null}
      <View style={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: kb ? 6 : pad.bottom + 10, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg, gap: 8 }}>
        <ErrorText>{err}</ErrorText>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip title="Sharpen my idea" on={sharp} onPress={() => setSharp(!sharp)} />
          {owner ? <Chip title="Quiet room" on={Boolean(view?.room?.quiet)} onPress={quiet} /> : null}
        </View>
        {staged.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
            {staged.map((f, i) => (
              <View key={f.uri + i} style={{ width: 64, height: 64, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                {f.image ? <Image source={{ uri: f.uri }} style={{ width: 64, height: 64 }} /> : <Text numberOfLines={2} style={{ color: C.mute, fontSize: 10, padding: 4, textAlign: 'center' }}>{/^video\//.test(f.type || '') ? '▶ ' : ''}{f.name}</Text>}
                <Pressable accessibilityLabel={`Remove ${f.name}`} onPress={() => setStaged((s) => s.filter((_, j) => j !== i))} style={{ position: 'absolute', top: 2, right: 2, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 12, lineHeight: 14 }}>✕</Text></Pressable>
              </View>))}
          </ScrollView>) : null}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', minHeight: 46, maxHeight: 120, borderRadius: 23, borderWidth: 1, borderColor: C.line, backgroundColor: C.card }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Add a photo, video or file" onPress={plusMenu} hitSlop={6} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Icon name="plus" color={C.mute} size={22} /></Pressable>
            <View style={{ flex: 1 }}>
              {/* An unseen copy of the text, the same width and size as the box. Its height sets the box height, so the box grows and shrinks on every keystroke. */}
              <Text pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onLayout={(e) => setInH(Math.min(118, Math.max(44, Math.ceil(e.nativeEvent.layout.height) + 1)))} style={{ position: 'absolute', left: 0, right: 0, top: 0, opacity: 0, fontSize: 16, lineHeight: 21, paddingRight: 16, paddingTop: 12, paddingBottom: 12 }}>{text ? text + (text.endsWith('\n') ? ' ' : '') : ' '}</Text>
              <TextInput accessibilityLabel="Message this room" style={{ height: inH, color: C.text, fontSize: 16, lineHeight: 21, paddingRight: 16, paddingTop: 12, paddingBottom: 12 }} placeholder="Message this room…" placeholderTextColor="#7d818d" value={text} onChangeText={setText} scrollEnabled={inH >= 118} multiline />
            </View>
          </View>
          <IconButton icon="send" label="Send" filled round onPress={send} />
        </View>
      </View>

      <Modal visible={panel} animationType="slide" transparent onRequestClose={() => setPanel(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
          <Pressable style={{ flex: 1 }} onPress={() => setPanel(false)} accessibilityLabel="Close" />
          <View style={{ maxHeight: '88%', backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, borderColor: C.line, paddingHorizontal: 20, paddingTop: 10, paddingBottom: pad.bottom + 16 }}>
            <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: '#3a3c47', alignSelf: 'center', marginBottom: 8 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text accessibilityRole="header" style={{ color: C.text, fontSize: 22, fontWeight: '700' }}>In this room</Text>
              <Pressable onPress={() => setPanel(false)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', paddingLeft: 16 }}><Text style={{ color: C.mute, fontSize: 16, fontWeight: '600' }}>Done</Text></Pressable>
            </View>
            {/* The list runs into the sheet's right padding, so the scroll bar sits at the edge instead of over "Summon". */}
            <ScrollView style={{ flexGrow: 0, marginRight: -20 }} contentContainerStyle={{ paddingRight: 20 }}>
              {(view?.members || []).map((p) => {
                const own = p.id === user?.id ? mine : others.filter((a) => a.owner_id === p.id);
                return (
                  <View key={p.id}>
                    <Who name={p.name} userId={p.id} v={p.avatar_v} note={p.id === user?.id ? '(you)' : null}
                      action={personAction(p)} />
                    {own.length ? (
                      <View style={{ marginLeft: 17, paddingLeft: 18, borderLeftWidth: 2, borderLeftColor: C.line }}>
                        {own.map((a) => <View key={a.id}><Who key={a.id} name={a.label} provider={a.provider} state={a.state}
                          action={p.id === user?.id && (a.state === 'in_room' || a.state === 'summoned') ? <Pressable onPress={() => dismiss(a)} accessibilityRole="button" accessibilityLabel={`Dismiss ${a.label}`} style={{ minHeight: 44, justifyContent: 'center', paddingLeft: 12 }}><Text style={{ color: C.mute, fontSize: 13 }}><Text style={{ color: C.good }}>● </Text>Here · <Text style={{ color: C.danger }}>Dismiss</Text></Text></Pressable>
                            : p.id === user?.id && user?.admin && (a.state === 'available' || a.state === 'away') && !working ? <Pressable onPress={() => summonOne(a)} accessibilityRole="button" accessibilityLabel={`Summon ${a.label}`} style={{ minHeight: 44, justifyContent: 'center', paddingLeft: 12 }}><Text style={{ color: C.accent, fontSize: 14, fontWeight: '600' }}>Summon</Text></Pressable> : null} />{p.id === user?.id && a.state !== 'in_room' ? <Pressable onPress={copyJoin} accessibilityRole="button" accessibilityLabel={`Copy join message for ${a.label}`} style={{ minHeight: 44, justifyContent: 'center', paddingLeft: 18 }}><Text style={{ color: C.accent, fontSize: 14, fontWeight: '600' }}>Copy join message</Text></Pressable> : null}</View>)}
                      </View>) : null}
                  </View>);
              })}
              {!mine.length ? <Text style={{ color: C.mute, fontSize: 14, lineHeight: 20, marginTop: 8 }}>You have no AI assistants connected yet. Connect one on 2bot2.com, then summon it here.</Text> : null}
            </ScrollView>
            <View style={{ height: 1, backgroundColor: C.line, marginTop: 10, marginBottom: 12 }} />
            <Text style={{ color: C.mute, fontSize: 14, marginBottom: 8 }}>Stay in the room</Text>
            <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 6 }}>
              {STAYS.map(([v, l]) => (
                <Pressable key={v} onPress={() => setStay(v)} accessibilityRole="radio" accessibilityState={{ checked: stay === v }}
                  style={{ flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center', borderColor: stay === v ? C.accent : '#33353f', backgroundColor: stay === v ? C.accent + '26' : C.bg }}>
                  <Text style={{ color: stay === v ? C.text : C.mute, fontSize: 13, fontWeight: '600' }}>{l}</Text>
                </Pressable>))}
            </View>
            <Button title={working ? 'Summoning…' : 'Summon AI assistants'} icon="bell" onPress={summonAll} disabled={!ready.length || working} style={{ marginTop: 12, minHeight: 54 }} />
            {/* Everyone sees Pro AIs. Without a Pro plan it looks grayed out; tapping it opens the same sheet, which says the AIs come with Pro. */}
            <Button title="Pro AIs" kind={user?.plan === 'pro' ? 'blue' : 'plain'} icon="bot" onPress={openPro} style={{ marginTop: 10, minHeight: 50, ...(user?.plan === 'pro' ? {} : { opacity: 0.55 }) }} />
            <Button title="Share room link" kind="plain" onPress={share} style={{ marginTop: 10, minHeight: 48 }} />
            <Text style={{ color: C.mute, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 10 }}>{ready.length ? 'One tap brings every AI you have connected into the room.' : mine.length ? 'All of your AIs are already here.' : ''} <Text accessibilityRole="link" style={{ color: C.text }} onPress={() => Linking.openURL(SITE)}>Connect new ones on 2bot2.com.</Text></Text>
          </View>
        </View>
      </Modal>

      <Modal visible={proOpen} animationType="slide" transparent onRequestClose={() => setProOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
          <Pressable style={{ flex: 1 }} onPress={() => setProOpen(false)} accessibilityLabel="Close" />
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, borderColor: C.line, paddingHorizontal: 20, paddingTop: 10, paddingBottom: pad.bottom + 16 }}>
            <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: '#3a3c47', alignSelf: 'center', marginBottom: 8 }} />
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 22, fontWeight: '700' }}>Pro AIs</Text>
            <Text style={{ color: C.mute, fontSize: 14, lineHeight: 20, marginTop: 6, marginBottom: 10 }}>{proInfo && !proInfo.pro ? 'ChatGPT, Claude, Gemini and Grok are included with Pro, no API key needed. You can change your plan on 2bot2.com.' : 'Included with Pro: no API key needed. Check the ones you want, then press Done. Summon brings in the ones you checked.'}</Text>
            {(proInfo?.ais || [{ vendor: 'openai', name: 'ChatGPT', provider: 'openai' }, { vendor: 'anthropic', name: 'Claude', provider: 'anthropic' }, { vendor: 'google', name: 'Gemini', provider: 'google' }, { vendor: 'xai', name: 'Grok', provider: 'xai' }]).map((x) => {
              const can = Boolean(proInfo?.pro) && !proInfo?.off && (x.offered || x.on); const on = Boolean(proPick[x.vendor]);
              return (
                <Pressable key={x.vendor} disabled={!can} onPress={() => setProPick((o) => ({ ...o, [x.vendor]: !o[x.vendor] }))} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !can }} accessibilityLabel={x.name}
                  style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: can ? 1 : 0.5 }}>
                  <View style={{ width: 26, height: 26, borderRadius: 7, borderWidth: 2, borderColor: on ? C.blue : '#55576a', backgroundColor: on ? C.blue : 'transparent', alignItems: 'center', justifyContent: 'center' }}>{on ? <Icon name="check" size={16} color="#fff" /> : null}</View>
                  <Avatar name={x.name} provider={x.provider} size={34} />
                  <Text style={{ color: C.text, fontSize: 16, fontWeight: '600', flex: 1 }}>{x.name}</Text>
                  {proInfo && proInfo.pro && !x.offered && !x.on ? <Text style={{ color: C.mute, fontSize: 12 }}>Coming soon</Text> : null}
                </Pressable>);
            })}
            {proInfo?.pro ? <Text style={{ color: C.mute, fontSize: 12, lineHeight: 17, marginTop: 6 }}>Replies come out of your Pro plan's monthly AI replies. Unchecking one removes it, and it leaves any room it is in.</Text> : null}
            {proErr ? <ErrorText>{proErr}</ErrorText> : null}
            {proInfo?.pro && !proInfo?.off ? <Button title={proBusy ? 'Saving…' : 'Done'} kind="blue" onPress={saveProAis} disabled={proBusy} style={{ marginTop: 12, minHeight: 52 }} /> : null}
            <Button title={proInfo?.pro ? 'Cancel' : 'Close'} kind="plain" onPress={() => setProOpen(false)} style={{ marginTop: 10, minHeight: 48 }} />
          </View>
        </View>
      </Modal>
      {consent.sheet}
      <Modal visible={Boolean(selMsg)} animationType="slide" transparent onRequestClose={() => setSelMsg(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
          <Pressable style={{ flex: 1 }} onPress={() => setSelMsg(null)} accessibilityLabel="Close" />
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, borderColor: C.line, paddingHorizontal: 20, paddingTop: 10, paddingBottom: pad.bottom + 16, maxHeight: '80%' }}>
            <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: '#3a3c47', alignSelf: 'center', marginBottom: 8 }} />
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>{selMsg ? `From ${selMsg.from}` : ''}</Text>
            <Text style={{ color: C.mute, fontSize: 13, marginTop: 4, marginBottom: 8 }}>Press and hold a word, then drag the handles to pick the part you want. Tap Copy.</Text>
            <TextInput value={selMsg?.text || ''} multiline editable={false} scrollEnabled style={{ color: C.text, fontSize: 16, lineHeight: 22, maxHeight: 360, paddingVertical: 4 }} />
            <Button title="Close" kind="plain" onPress={() => setSelMsg(null)} style={{ marginTop: 10, minHeight: 48 }} />
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}
