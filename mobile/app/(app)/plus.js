// Plus: one AI at a time. A text box, a model list beside it, and nothing to set up. Underneath it is a private room with one of
// 2Bot2's AIs in it, so messages go the same way as in a room; the person never sees it as one. A bot is the same screen with
// its own chat, a welcome line and starter prompts. Testing accounts first.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, TextInput, ScrollView, KeyboardAvoidingView, Platform, Alert, ActivityIndicator, Image, Keyboard, Share } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import * as Speech from 'expo-speech';
import { File as FSFile, Paths } from 'expo-file-system';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get, post, uploadFile, BASE, authHeaders } from '../../lib/api';
import { C } from '../../lib/theme';
import { Icon, IconButton, Button, Glow, ErrorText, barTop } from '../../components/ui';
import { Sheet } from '../../components/Sheet';
import ClearList from '../../components/ClearList';
import { Staged } from '../../components/Staged';
import { choose as pickFrom } from '../../lib/safety';
import { useAiConsent } from '../../components/AiConsent';
import { RoomDemo } from '../../components/RoomDemo';
import { SideMenu, SwitchButton, menuStaysOpen } from '../../components/SideMenu';
import { VideoScreen } from '../../components/VideoScreen';
import { Rich } from '../../components/Rich';
import { askForPush } from '../../lib/push';
import { SKU, loadPlans, buy } from '../../lib/purchases';
import { useSession } from '../../lib/session';
import { PRICE, PRO_FEATURES, TIER, getSharp, setSharp, setMode } from '../../lib/plus';

const rid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
// The one first-run tip. `at` says which control it points to.
const TIPS = [
  { at: 'add', title: 'Ask anything', text: 'Type a question and send it. Tap + to add a photo or a file, or to make an image or a short video. Bots and your past chats are in the menu.' },
];
// Things to try, shown on an empty chat. A tap sends it.
const STARTERS = ['Plan a 3-day trip to Lisbon for two', 'Explain how interest rates work, simply', 'Write a polite message asking for a refund', 'Give me three quick dinner ideas'];
const starterBox = () => ({ minHeight: 46, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: C.card, borderWidth: 1, borderColor: C.line });

// The chips above the message box, the same as in a Pro room.
function Chip({ title, on, onPress, role = 'switch', label }) {
  return (
    <Pressable onPress={onPress} accessibilityRole={role} accessibilityState={role === 'switch' ? { checked: on } : undefined} accessibilityLabel={label} hitSlop={6}
      style={({ pressed }) => ({ minHeight: 34, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, justifyContent: 'center', opacity: pressed ? 0.6 : 1, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent + '26' : C.card })}>
      <Text style={{ color: on ? C.text : C.mute, fontSize: 13, fontWeight: '500' }}>{title}</Text>
    </Pressable>
  );
}

// The two small buttons under a picture in the chat.
const PhotoAct = ({ icon, title, label, onPress }) => (
  <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={5}
    style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
    <Icon name={icon} size={16} /><Text style={{ color: C.text, fontSize: 13, fontWeight: '600' }}>{title}</Text>
  </Pressable>);

export default function Plus() {
  const router = useRouter(); const pad = useSafeAreaInsets(); const { bot, tips, chat } = useLocalSearchParams(); const consent = useAiConsent();
  const botId = typeof bot === 'string' && bot ? bot : null;
  const [st, setSt] = useState(null); const [msgs, setMsgs] = useState([]); const [text, setText] = useState(''); const [err, setErr] = useState('');
  // lost: the check for new messages failed. Kept apart from err, so it clears itself when the connection is back and never wipes a message about something you did.
  const [lost, setLost] = useState(''); const [slow, setSlow] = useState(false);
  const [sharp, setSharpOn] = useState(false); const [picking, setPicking] = useState(false); const [proOpen, setProOpen] = useState(false); const [playing, setPlaying] = useState(null); const { user, setUser } = useSession(); const hasPro = user?.plan === 'pro'; const [menu, setMenu] = useState(menuStaysOpen);
  const [sharing, setSharing] = useState(false); const [shareErr, setShareErr] = useState('');
  const [waiting, setWaiting] = useState(0); const [asking, setAsking] = useState(false); const [switching, setSwitching] = useState(false); const [tip, setTip] = useState(tips ? 0 : -1);
  const list = useRef(null); const stick = useRef(true); // stick: you are at the bottom, so a new message may pull the chat down. Scrolled up to read, it stays put.
  // pending: your message, shown at once while it is on its way. waitFor: what the wait is for, in words.
  const [pending, setPending] = useState(''); const [waitFor, setWaitFor] = useState(''); const [recent, setRecent] = useState([]);
  useEffect(() => { if (!botId) get('/plus/chats').then((r) => setRecent((r.chats || []).filter((c) => !c.bot))).catch(() => {}); }, [botId]);
  const openChat = (c) => { chatRef.current = c.id; setMsgs([]); open(); };
  // Whether the keyboard is up: then the box sits right on it, with no room left for the home bar.
  const [kb, setKb] = useState(false);
  const [inH, setInH] = useState(44);
  useEffect(() => {
    const a = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKb(true));
    const b = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  // Extras: files waiting to be sent, what the text box is for right now (a message, an image or a video), web search for the
  // next message, and which reply is being read aloud.
  const [staged, setStaged] = useState([]); const [make, setMake] = useState(null); const [search, setSearch] = useState(false); const [busy, setBusy] = useState(false); const [speaking, setSpeaking] = useState(0);
  useEffect(() => () => { Speech.stop(); }, []);
  useEffect(() => { getSharp().then(setSharpOn); }, []);
  // Open the chat. The server makes it the first time and puts the chosen model in it; calling again changes nothing.
  // Which chat this is. It starts as the one asked for (from Chat history or a notification), else the one used last;
  // once open, the screen stays on that chat until New chat is tapped.
  const chatRef = useRef(typeof chat === 'string' && chat ? chat : null);
  const open = useCallback(async () => {
    try {
      const r = await get('/plus?' + (chatRef.current ? 'chat=' + encodeURIComponent(chatRef.current) : botId ? 'bot=' + encodeURIComponent(botId) : ''));
      chatRef.current = r.room_id; setSt(r); setErr('');
    } catch (e) { setErr(e.message); }
  }, [botId]);
  // Being here is being in Plus, however you came (the menu in the Pro rooms opens chats and bots too), so the app reopens here.
  useEffect(() => { setMode('plus'); }, []);
  const newChat = async () => {
    try { const r = await post('/plus/new', botId ? { bot: botId } : {}); chatRef.current = r.room_id; setMsgs([]); setWaiting(0); setSlow(false); setText(''); setStaged([]); setMake(null); setSt(r); setErr(''); }
    catch (e) { setErr(e.message); }
  };
  useEffect(() => { open(); }, [open]);
  const room = st?.room_id;
  // Invite coworkers into this chat (only offered when the server sends `share`, which is testing accounts for now).
  const guests = st?.share?.people || [];
  const openSharing = () => { Keyboard.dismiss(); setShareErr(''); setSharing(true); open(); };
  const sendInvite = async () => {
    setShareErr('');
    try { const r = await post(`/rooms/${room}/invite-link`, {}); await Share.share({ message: `Join my AI chat on 2Bot2: ${r.url}` }); }
    catch (e) { if (e.message) setShareErr(e.message); }
  };
  const removeGuest = (g) => Alert.alert(`Remove ${g.name}?`, 'They lose access to this chat. Invite links you already sent stop working.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: async () => { setShareErr(''); try { await post(`/rooms/${room}/members/${g.id}/remove`, {}); await open(); } catch (e) { setShareErr(e.message); } } },
  ]);
  // New messages arrive by asking the server every few seconds while the chat is open. System lines (joins and the like) are not shown.
  const load = useCallback(async () => {
    if (!room) return;
    try {
      const v = await get(`/rooms/${room}`);
      const said = (v.messages || []).filter((m) => m.kind !== 'system');
      setAsking(Boolean(v.room?.sharpen)); // a Sharpen round is already going: the next message is an answer to it, not a new round
      setMsgs((old) => (JSON.stringify(old) === JSON.stringify(said) ? old : said));
      setWaiting((since) => (since && said.some((m) => m.kind === 'agent' && m.id > since) ? 0 : since)); setLost('');
      if (said[said.length - 1]?.kind === 'agent') setSlow(false);
    } catch (e) { setLost(e.message); }
  }, [room]);
  useEffect(() => { load(); const t = setInterval(load, 2500); return () => clearInterval(t); }, [load]);
  // After two minutes with no answer, stop saying "Working on it" and say what is going on instead.
  useEffect(() => { if (!waiting) return; setSlow(false); const t = setTimeout(() => { setWaiting(0); setSlow(true); }, 120000); return () => clearTimeout(t); }, [waiting]);

  const tools = st?.tools || {};
  const addStaged = (items) => { const over = staged.length + items.length - 5; setErr(over > 0 ? `You can send 5 at a time, so ${over} ${over === 1 ? 'was' : 'were'} left out.` : ''); setStaged([...staged, ...items].slice(0, 5)); };
  // Photos waiting in the box, or one picked from the chat with Edit or Animate under it ({ id, url }): Create image then edits
  // them, and Create video starts from the first one.
  const photos = staged.filter((f) => f.image);
  const making = make === 'image' || make === 'video';
  const fromPhoto = making && photos.length > 0;
  const startMake = (kind) => { setErr(''); setMake(kind); setStaged((x) => x.filter((f) => f.image).slice(0, kind === 'video' ? 1 : 3)); };
  const cancelMake = () => { setMake(null); setStaged((x) => x.filter((f) => !f.id)); }; // a photo already in the chat leaves the box
  const useChatPhoto = (kind, a) => { setErr(''); setMake(kind); setStaged([{ id: a.id, uri: BASE + a.url, headers: authHeaders(), name: a.name, image: true }]); };
  const pickMedia = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { setErr('Allow photo access in Settings to send pictures.'); return; }
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 0.7, selectionLimit: 3 });
      if (r.canceled) return;
      addStaged(r.assets.map((a, i) => ({ uri: a.uri, size: a.fileSize, type: a.mimeType || 'image/jpeg', name: a.fileName || `photo-${Date.now()}-${i}.jpg`, image: true })));
    } catch (e) { setErr(e.message); }
  };
  const pickCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) { setErr('Allow camera access in Settings to take a picture.'); return; }
      const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 });
      if (r.canceled) return;
      addStaged(r.assets.map((a) => ({ uri: a.uri, size: a.fileSize, type: a.mimeType || 'image/jpeg', name: a.fileName || `photo-${Date.now()}.jpg`, image: true })));
    } catch (e) { setErr(e.message); }
  };
  const pickFile = async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
      if (r.canceled) return;
      addStaged(r.assets.map((a) => ({ uri: a.uri, size: a.size, type: a.mimeType, name: a.name, image: /^image\//.test(a.mimeType || '') })));
    } catch (e) { setErr(e.message); }
  };
  // The + button: send something of yours, or have something made.
  const addMenu = () => {
    Keyboard.dismiss();
    const acts = [['Photo', pickMedia], ['Take a photo', pickCamera], ['File (PDF, Word, text)', pickFile],
      ...(tools.image?.on ? [['Create an image', () => startMake('image')]] : []),
      ...(tools.video?.on ? [['Create a video', () => startMake('video')]] : []),
      ['Summarize a link', () => { setStaged([]); setMake('link'); }]];
    pickFrom('Add to this chat', undefined, acts.map((a) => a[0]), (i) => acts[i][1]());
  };
  const openAttachment = async (a) => {
    try {
      const dest = new FSFile(Paths.cache, `${Date.now()}-${a.name}`);
      const f = await FSFile.downloadFileAsync(BASE + a.url, dest, { headers: authHeaders() });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(f.uri); else setErr('This file cannot be opened on this phone.');
    } catch (e) { setErr('That file did not open. ' + (e.message || '')); }
  };
  const speak = (m) => {
    Speech.stop();
    if (speaking === m.id) return setSpeaking(0);
    setSpeaking(m.id);
    Speech.speak(String(m.text).replace(/[*_#`>]/g, '').slice(0, 3900), { onDone: () => setSpeaking(0), onStopped: () => setSpeaking(0), onError: () => setSpeaking(0) });
  };

  const send = async (words) => {
    const t = String(words ?? text).trim();
    if ((!t && !staged.length) || !room || busy) return;
    if (!(await consent.ensure())) return;
    stick.current = true;
    const last = msgs.reduce((mx, m) => Math.max(mx, m.id), 0);
    const b = { chat: room };
    setErr(''); setBusy(true);
    try {
      if (making) {
        // An image or a video: the words describe it. It arrives in the chat when it is ready.
        if (!t) { setBusy(false); return setErr(fromPhoto ? (make === 'image' ? 'Say what to change in the photo.' : 'Say what should happen in the video.') : make === 'image' ? 'Say what the image should show.' : 'Say what the video should show.'); }
        const t0 = tools[make];
        if (t0 && t0.used >= t0.daily) { setBusy(false); return setErr(`You have used today's ${t0.daily} ${make}s. They come back tomorrow.`); }
        setText('');
        // A photo from the phone goes up first; one already in the chat is named by its id. If the request then fails, a retry uses the uploaded copy.
        const ids = [];
        for (const f of photos.slice(0, make === 'video' ? 1 : 3)) {
          if (!f.id) { const r = await uploadFile(room, f, '', true); f.id = r.message?.attachments?.[0]?.id; }
          if (f.id) ids.push(f.id);
        }
        await post('/plus/' + make, { ...b, prompt: t, ...(ids.length ? { photos: ids } : {}) });
        setStaged([]); setMake(null); setWaitFor(make === 'video' ? 'Making your video. This takes a few minutes.' : 'Making your image'); setWaiting(last || 1);
      } else if (staged.length && make !== 'link') {
        // Files go up one at a time; the words ride along with the first one, so the AI answers once with everything in hand.
        const files = staged; setText(''); setStaged([]);
        for (let i = 0; i < files.length; i++) { try { await uploadFile(room, files[i], i === files.length - 1 ? t : ''); } catch (e) { setStaged(files.slice(i)); throw e; } } // what did not go up stays in the box
        setWaitFor(''); setWaiting(last || 1);
      } else {
        // A link: the server opens it (or watches the YouTube video) and hands the AI what it says.
        if (make === 'link' && !/https?:\/\//i.test(t)) { setBusy(false); return setErr('Paste the full link, starting with https://'); }
        setText(''); setPending(t); setWaitFor(make === 'link' ? 'Reading that link' : search && tools.search?.on ? 'Searching the web' : ''); if (make === 'link') setMake(null);
        const r = await post('/plus/say', { ...b, text: t, client_msg_id: rid(), ...(search && tools.search?.on ? { search: true } : {}), ...(sharp && !asking ? { sharpen: true } : {}) });
        setWaiting(r?.message?.id || last || 1);
        if (search) setSearch(false);
      }
      await load(); setPending(''); open(); askForPush(); // the first message sent is when the phone asks about notifications
    } catch (e) { setPending(''); setErr(e.message); if (t) setText(t); }
    setBusy(false);
  };
  const choose = async (id) => {
    setPicking(false);
    if (id === st?.model) return;
    setSwitching(true);
    try { setSt(await post('/plus', { chat: room, model: id })); setErr(''); } catch (e) { setErr(e.message); }
    setSwitching(false);
  };
  const toggleSharp = () => { const on = !sharp; setSharpOn(on); setSharp(on); };
  // Upgrade to Pro: the App Store sale when the subscription exists there. Until then, testing accounts can open the Pro view to look around.
  const [proPrice, setProPrice] = useState(null);
  useEffect(() => { loadPlans().then((p) => setProPrice(p[SKU.proWeek]?.price || null)); }, []);
  const toPro = async () => {
    if (!proPrice && !user?.beta) return Alert.alert('Pro did not load', 'The App Store did not show this plan just now, so nothing was charged. Check your internet and try again.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Try again', onPress: () => loadPlans().then((p) => setProPrice(p[SKU.proWeek]?.price || null)) }]);
    if (!proPrice) return Alert.alert('Not switched on yet', 'Upgrading comes with the App Store release. In this test build you can open the Pro view to look around.',
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Open Pro view', onPress: async () => { setProOpen(false); await setMode('pro'); router.replace('/'); } }]);
    try { const u = await buy(SKU.proWeek); if (u) { setUser(u); setProOpen(false); await setMode('pro'); router.replace('/'); } }
    catch (e) { Alert.alert('The purchase did not go through', e.message || 'Please try again.'); }
  };

  const openRooms = async () => { await setMode('pro'); router.replace('/'); };
  const model = st?.models?.find((m) => m.id === st.model);
  const hl = tip >= 0 ? TIPS[tip].at : null;
  const ring = (k) => (hl === k ? { borderColor: '#fff', borderWidth: 2 } : null);
  const empty = !msgs.length && !pending;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <Glow />
      <View style={{ paddingTop: barTop(pad), paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ width: 96, flexDirection: 'row', gap: 8 }}>
          {botId
            ? <IconButton icon="back" label="Back to bots" round onPress={() => (router.canGoBack() ? router.back() : router.replace('/bots'))} />
            : <View style={[{ borderRadius: 24 }, ring('menu')]}><IconButton icon="menu" label="Menu" round onPress={() => setMenu(true)} /></View>}
          {msgs.length ? <IconButton icon="pen" label="New chat" round onPress={newChat} /> : null}
        </View>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text accessibilityRole="header" numberOfLines={1} style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>{st?.bot?.name || '2Bot2'}</Text>
          {model ? <Text numberOfLines={1} style={{ color: C.mute, fontSize: 12 }}>{st?.bot ? 'Bot · ' : ''}{model.name}</Text> : null}
        </View>
        {/* Right: the Plus/Pro switch. With Pro it opens your rooms; without it, the upgrade screen. */}
        <View style={{ width: 96, alignItems: 'flex-end' }}>
          <SwitchButton to="pro" locked={!hasPro} onPress={() => (hasPro ? openRooms() : setProOpen(true))} />
        </View>
      </View>

      {st?.share ? (
        <Pressable onPress={openSharing} accessibilityRole="button" accessibilityLabel={guests.length ? 'Shared chat. See who is in it' : 'Invite a coworker to this chat'}
          style={({ pressed }) => ({ alignSelf: 'center', minHeight: 44, marginTop: 4, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: C.line, flexDirection: 'row', alignItems: 'center', gap: 8, opacity: pressed ? 0.6 : 1 })}>
          <Icon name="people" size={16} color={C.mute} />
          <Text numberOfLines={1} style={{ color: C.text, fontSize: 14, fontWeight: '600', maxWidth: 260 }}>{guests.length ? `Shared with ${guests.map((g) => g.name).join(', ')}` : 'Invite a coworker'}</Text>
        </Pressable>) : null}

      <ClearList>
      <ScrollView ref={list} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" onContentSizeChange={() => { if (stick.current) list.current?.scrollToEnd({ animated: true }); }} scrollEventThrottle={100}
        onScroll={(e) => { const n = e.nativeEvent; stick.current = n.contentOffset.y + n.layoutMeasurement.height > n.contentSize.height - 140; }}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 12, gap: 12, justifyContent: empty && !st?.bot ? 'center' : 'flex-start' }}>
        {st ? null : err ? <Button title="Try again" kind="plain" onPress={() => { setErr(''); open(); }} /> : <ActivityIndicator color={C.accent} />}
        {st && empty && !st.bot ? <>
          <Text accessibilityRole="header" style={{ color: C.text, fontSize: 26, fontWeight: '700', textAlign: 'center', marginBottom: 6 }}>What can I help with?</Text>
          {STARTERS.map((s) => <Pressable key={s} onPress={() => send(s)} accessibilityRole="button" style={starterBox()}><Text style={{ color: C.text, fontSize: 15 }}>{s}</Text></Pressable>)}
          {recent.some((c) => c.id !== room) ? <Text style={{ color: C.mute, fontSize: 13, marginTop: 10 }}>Pick up where you left off</Text> : null}
          {recent.filter((c) => c.id !== room).slice(0, 3).map((c) => (
            <Pressable key={c.id} onPress={() => openChat(c)} accessibilityRole="button" accessibilityLabel={`Open the chat ${c.title}`} style={[starterBox(), { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
              <Icon name="book" size={17} color={C.mute} /><Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: 15 }}>{c.title}</Text>
            </Pressable>))}
        </> : null}
        {st?.bot && empty ? <>
          <View style={{ alignSelf: 'flex-start', maxWidth: '86%', backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 14, gap: 4 }}>
            <Text style={{ color: C.who[0], fontSize: 12, fontWeight: '600' }}>{st.bot.name}</Text><Text style={{ color: C.text, fontSize: 16, lineHeight: 23 }}>{st.bot.hello}</Text>
          </View>
          <Text style={{ color: C.mute, fontSize: 13, marginTop: 4 }}>Try one of these</Text>
          {st.bot.starters.map((s) => (
            <Pressable key={s} onPress={() => send(s)} accessibilityRole="button" style={starterBox()}>
              <Text style={{ color: C.text, fontSize: 14 }}>{s}</Text>
            </Pressable>))}
        </> : null}
        {msgs.map((m) => { const mine = m.kind === 'human' && (!m.sender_id || m.sender_id === user?.id); const files = m.attachments || []; const plain = !/^Shared a (picture|file)/.test(m.text || ''); return (
          <View key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '88%', backgroundColor: mine ? C.line : C.card, borderWidth: 1, borderColor: C.line, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 14, gap: 3 }}>
            {mine ? null : <Text style={{ color: C.who[0], fontSize: 12, fontWeight: '600' }}>{m.kind === 'human' ? m.from : st?.bot?.name || m.from}</Text>}
            {plain || !files.length ? (mine ? <Text selectable style={{ color: C.text, fontSize: 16, lineHeight: 23 }}>{m.text}</Text> : <Rich selectable text={m.text} />) : null}
            {files.map((a) => (a.image
              ? <View key={a.id} style={{ marginTop: 4, gap: 6 }}>
                  <Pressable onPress={() => setPlaying(a)} accessibilityRole="imagebutton" accessibilityLabel={`Picture ${a.name}. Tap to see it full size.`}>
                    <Image source={{ uri: BASE + a.url, headers: authHeaders() }} style={{ width: 240, height: 240, borderRadius: 14, backgroundColor: C.bg }} resizeMode="cover" /></Pressable>
                  {/\.gif$/i.test(a.name) ? null : <View style={{ flexDirection: 'row', gap: 8 }}>
                    {tools.image?.on ? <PhotoAct icon="wand" title="Edit" label="Edit this photo" onPress={() => useChatPhoto('image', a)} /> : null}
                    {tools.video?.on ? <PhotoAct icon="film" title="Animate" label="Turn this photo into a video" onPress={() => useChatPhoto('video', a)} /> : null}
                  </View>}
                </View>
              : /\.(mp4|mov|m4v)$/i.test(a.name)
                ? <Pressable key={a.id} onPress={() => setPlaying(a)} accessibilityRole="button" accessibilityLabel="Play the video"
                    style={{ marginTop: 4, width: 240, height: 150, borderRadius: 14, backgroundColor: '#000', borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                    <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}><Icon name="play" size={26} color={C.onAccent} /></View>
                    <Text style={{ color: '#fff', fontSize: 13, fontWeight: '600' }}>Play video</Text>
                  </Pressable>
                : <Pressable key={a.id} onPress={() => openAttachment(a)} accessibilityRole="button" accessibilityLabel={`File ${a.name}. Tap to open.`}
                    style={{ marginTop: 4, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg }}>
                    <Icon name="clip" size={20} /><Text numberOfLines={1} style={{ flexShrink: 1, color: C.text, fontSize: 14, fontWeight: '600' }}>{a.name}</Text>
                  </Pressable>))}
            {!mine && plain && !files.length && (m.text || '').length > 40 && !/^(Making your |Watching that video)/.test(m.text) ? (
              <Pressable onPress={() => speak(m)} accessibilityRole="button" accessibilityLabel={speaking === m.id ? 'Stop reading aloud' : 'Read this reply aloud'} hitSlop={8}
                style={{ alignSelf: 'flex-start', marginTop: 4, minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon name={speaking === m.id ? 'stop' : 'speaker'} size={16} color={C.mute} /><Text style={{ color: C.mute, fontSize: 12, fontWeight: '600' }}>{speaking === m.id ? 'Stop' : 'Listen'}</Text>
              </Pressable>) : null}
          </View>); })}
        {pending ? <View accessibilityLabel={`Sending: ${pending}`} style={{ alignSelf: 'flex-end', maxWidth: '88%', backgroundColor: C.line, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 14, opacity: 0.6 }}><Text style={{ color: C.text, fontSize: 16, lineHeight: 23 }}>{pending}</Text></View> : null}
        {waiting ? <View accessibilityLiveRegion="polite" style={{ alignSelf: 'flex-start', flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 6, paddingHorizontal: 4 }}><ActivityIndicator size="small" color={C.mute} /><Text style={{ flexShrink: 1, color: C.mute, fontSize: 14 }}>{waitFor || `${st?.bot?.name || model?.name || 'The AI'} is working on it`}</Text></View>
          : slow ? <Text accessibilityLiveRegion="polite" style={{ color: C.mute, fontSize: 14, lineHeight: 20, paddingHorizontal: 4 }}>No answer yet. If one arrives it will show up here, or you can ask again.</Text> : null}
      </ScrollView>
      </ClearList>

      {/* A first-run tip sits beside the control it is about; that control gets a white outline. */}
      {tip >= 0 ? (
        <View accessibilityViewIsModal style={[{ position: 'absolute', left: 18, right: 18, zIndex: 5, backgroundColor: '#fff', borderRadius: 20, paddingVertical: 15, paddingHorizontal: 18, gap: 5 }, hl === 'menu' ? { top: pad.top + 62 } : { bottom: pad.bottom + 150 }]}>
          {TIPS.length > 1 ? <Text style={{ color: '#c0182b', fontSize: 12, fontWeight: '700' }}>STEP {tip + 1} OF {TIPS.length}</Text> : null}
          <Text style={{ color: '#14151a', fontSize: 20, fontWeight: '700' }}>{TIPS[tip].title}</Text>
          <Text style={{ color: '#3d4150', fontSize: 14, lineHeight: 20 }}>{TIPS[tip].text}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
            {TIPS.length > 1 ? <Pressable onPress={() => setTip(-1)} accessibilityRole="button" style={{ height: 44, justifyContent: 'center' }}><Text style={{ color: '#5a5f70', fontSize: 14, fontWeight: '600' }}>Skip tips</Text></Pressable> : <View />}
            <Pressable onPress={() => setTip(tip + 1 < TIPS.length ? tip + 1 : -1)} accessibilityRole="button" style={{ height: 44, paddingHorizontal: 20, borderRadius: 22, backgroundColor: '#d31f33', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>{tip + 1 < TIPS.length ? 'Next' : 'Got it'}</Text>
            </Pressable>
          </View>
        </View>) : null}

      {/* The message bar, the same as in a Pro room: a row of chips (Sharpen my idea, the model, web search; making an image or a video and
          summarizing a link are under +), then the text box with + inside it and the Send button beside it. Dictation is the keyboard's own microphone. */}
      <View style={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: kb ? 6 : pad.bottom + 10, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg, gap: 8 }}>
        <ErrorText>{err || lost}</ErrorText>
        {make ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Chip title={make === 'link' ? 'Summarize a link' : fromPhoto ? (make === 'image' ? 'Edit this photo' : 'Photo to video') : make === 'image' ? 'Create an image' : 'Create a video'} on onPress={cancelMake} />
            <Text style={{ flex: 1, color: C.mute, fontSize: 12 }}>{make === 'link' ? 'A web page or a YouTube video' : tools[make] ? `${Math.max(0, tools[make].daily - tools[make].used)} left today` : ''}{make === 'video' ? ' · takes a few minutes' : ''}</Text>
            <Pressable onPress={cancelMake} accessibilityRole="button" accessibilityLabel="Cancel and go back to chatting" hitSlop={10} style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}><Icon name="x" size={18} color={C.mute} /></Pressable>
          </View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
            {photos.length && tools.image?.on ? <Chip title="Edit photo" on={false} role="button" onPress={() => startMake('image')} /> : null}
            {photos.length && tools.video?.on ? <Chip title="Photo to video" on={false} role="button" onPress={() => startMake('video')} /> : null}
            <View style={[{ borderRadius: 19 }, ring('sharp')]}><Chip title="Sharpen my idea" on={sharp} onPress={toggleSharp} /></View>
            <View style={[{ borderRadius: 19 }, ring('model')]}>
              <Chip title={switching ? 'Switching…' : model ? `${model.name} ▾` : 'Model ▾'} on={false} onPress={() => setPicking(true)} role="button"
                label={`Model: ${model ? `${model.name}, ${TIER[model.tier]?.[0] || ''}` : 'loading'}. Tap to change.`} />
            </View>
            {tools.search?.on ? <Chip title="Web search" on={search} onPress={() => setSearch(!search)} /> : null}
          </ScrollView>
        )}
        <Staged files={staged} onRemove={(i) => setStaged((x) => x.filter((_, j) => j !== i))} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', minHeight: 46, maxHeight: 120, borderRadius: 23, borderWidth: 1, borderColor: C.line, backgroundColor: C.card }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Add a photo or file, or create an image or video" onPress={addMenu} hitSlop={6}
              style={[{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 }, ring('add')]}><Icon name="plus" color={C.mute} size={22} /></Pressable>
            <View style={{ flex: 1 }}>
              {/* An unseen copy of the text sets the box height, so the box grows and shrinks as you type (as in a room). */}
              <Text pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onLayout={(e) => setInH(Math.min(118, Math.max(44, Math.ceil(e.nativeEvent.layout.height) + 1)))} style={{ position: 'absolute', left: 0, right: 0, top: 0, opacity: 0, fontSize: 16, lineHeight: 21, paddingRight: 16, paddingTop: 12, paddingBottom: 12 }}>{text ? text + (text.endsWith('\n') ? ' ' : '') : ' '}</Text>
              <TextInput accessibilityLabel="Message" style={{ height: inH, color: C.text, fontSize: 16, lineHeight: 21, paddingRight: 16, paddingTop: 12, paddingBottom: 12 }}
                placeholder={make === 'link' ? 'Paste a link…' : fromPhoto ? (make === 'image' ? 'What should change?' : 'How should it move?') : make === 'image' ? 'Describe the image…' : make === 'video' ? 'Describe the video…' : staged.length ? 'Ask about what you added…' : search ? 'Search the web for…' : 'Ask anything…'}
                placeholderTextColor={C.hint} value={text} onChangeText={setText} scrollEnabled={inH >= 118} multiline />
            </View>
          </View>
          {busy ? <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View> : <IconButton icon="send" label={making ? 'Create' : 'Send'} filled round disabled={!room || (!making && !text.trim() && !staged.length)} onPress={() => send()} />}
        </View>
      </View>

      <Sheet open={picking} onClose={() => setPicking(false)} title="Choose model">
        <ScrollView contentContainerStyle={{ gap: 10 }}>
          <Text style={{ color: C.mute, fontSize: 13, lineHeight: 18, paddingHorizontal: 6 }}>Fast answers quickest. Top is the most capable and takes longer.</Text>
          {[...new Set((st?.models || []).map((m) => m.company))].map((co) => (
            <View key={co} style={{ gap: 6 }}>
              <Text accessibilityRole="header" style={{ color: C.text, fontSize: 15, fontWeight: '700', paddingHorizontal: 6, marginTop: 4 }}>{co}</Text>
              <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 18, overflow: 'hidden', backgroundColor: C.bg }}>
                {st.models.filter((m) => m.company === co).map((m, i) => (
                  <Pressable key={m.id} onPress={() => choose(m.id)} accessibilityRole="radio" accessibilityState={{ checked: m.id === st.model }} accessibilityLabel={`${m.name}, ${TIER[m.tier]?.[0] || ''}`}
                    style={{ minHeight: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
                    <Text style={{ flex: 1, color: C.text, fontSize: 16 }}>{m.name}</Text>
                    <Text style={{ color: TIER[m.tier]?.[1] || C.mute, fontSize: 12, fontWeight: '600' }}>{TIER[m.tier]?.[0] || ''}</Text>
                    <View style={{ width: 20 }}>{m.id === st.model ? <Icon name="check" size={20} color={C.who[0]} /> : null}</View>
                  </Pressable>))}
              </View>
            </View>))}
          {st?.soon?.length ? <>
            <Text style={{ color: C.mute, fontSize: 13, paddingHorizontal: 6 }}>Coming soon</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {st.soon.map((n) => <Text key={n} style={{ color: C.mute, fontSize: 13, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: C.line }}>{n}</Text>)}
            </View>
          </> : null}
          {/* With Pro this opens your rooms; without it, the upgrade screen. */}
          <Pressable onPress={() => { setPicking(false); if (hasPro) openRooms(); else setProOpen(true); }} accessibilityRole="button" accessibilityLabel={hasPro ? 'Use several models together. Open Pro rooms' : 'Use several models together, part of Pro'}
            style={({ pressed }) => ({ minHeight: 52, paddingHorizontal: 16, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: C.line, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.6 : 1 })}>
            <Icon name={hasPro ? 'people' : 'lock'} size={16} color={C.mute} /><Text style={{ flex: 1, color: C.mute, fontSize: 14 }}>Use several models together</Text><Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }}>{hasPro ? 'Open rooms' : 'Pro'}</Text>
          </Pressable>
        </ScrollView>
      </Sheet>

      {/* The price and both buttons stay in view; only the part above them scrolls. */}
      <Sheet open={proOpen} onClose={() => setProOpen(false)} title="Multiple AIs and collaborative tools are part of Pro"
        footer={<>
          <View style={{ backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingVertical: 11, paddingHorizontal: 16, marginBottom: 12 }}>
            <Text style={{ color: C.text, fontSize: 23, fontWeight: '700' }}>{proPrice || PRICE.proWeek} per week</Text>
            <Text style={{ color: C.mute, fontSize: 13 }}>{user?.plan === 'plus' ? 'Replaces your Plus plan. ' : ''}Renews weekly until you cancel.</Text>
          </View>
          <Button title="Upgrade to Pro" onPress={toPro} style={{ borderRadius: 27, minHeight: 54 }} />
          <Button title="Not now" kind="plain" onPress={() => setProOpen(false)} style={{ borderColor: 'transparent', minHeight: 44, marginTop: 4 }} />
        </>}>
        <ScrollView contentContainerStyle={{ gap: 12 }}>
          {proOpen ? <RoomDemo /> : null}
          <View style={{ gap: 8 }}>
            {PRO_FEATURES.map((x) => (
              <View key={x} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Icon name="check" size={17} color={C.good} /><Text style={{ flex: 1, color: C.text, fontSize: 14, lineHeight: 20 }}>{x}</Text></View>))}
          </View>
        </ScrollView>
      </Sheet>
      <Sheet open={sharing} onClose={() => setSharing(false)} title="Invite a coworker"
        footer={<Button title="Send invite link" onPress={sendInvite} style={{ borderRadius: 27, minHeight: 54 }} />}>
        <ScrollView contentContainerStyle={{ gap: 12 }}>
          <Text style={{ color: C.text, fontSize: 15, lineHeight: 22 }}>They chat with the same AI here. Its replies count against your plan.</Text>
          <Text style={{ color: C.mute, fontSize: 14, lineHeight: 20 }}>They see everything in this chat, including files, and none of your other chats. A free account is enough. The link works for 7 days.</Text>
          {guests.map((g) => (
            <View key={g.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
              <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: 16 }}>{g.name}</Text>
              <Button title="Remove" kind="plain" onPress={() => removeGuest(g)} />
            </View>))}
          {shareErr ? <ErrorText>{shareErr}</ErrorText> : null}
        </ScrollView>
      </Sheet>
      <VideoScreen file={playing} onClose={() => setPlaying(null)} onSave={openAttachment} />
      <SideMenu open={menu} onClose={() => setMenu(false)} onPro={() => setProOpen(true)} onNewChat={newChat} />
      {consent.sheet}
    </KeyboardAvoidingView>
  );
}
