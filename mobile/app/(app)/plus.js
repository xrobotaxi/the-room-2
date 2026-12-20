// Plus: one AI at a time. A text box, a model list beside it, and nothing to set up. Underneath it is a private room with one of
// 2Bot2's AIs in it, so messages go the same way as in a room; the person never sees it as one. A bot is the same screen with
// its own chat, a welcome line and starter prompts. Testing accounts first.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, TextInput, ScrollView, Modal, KeyboardAvoidingView, Platform, Alert, ActivityIndicator, Image, Keyboard } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import * as Speech from 'expo-speech';
import { File as FSFile, Paths } from 'expo-file-system';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get, post, uploadFile, BASE, authHeaders } from '../../lib/api';
import { C } from '../../lib/theme';
import { Icon, IconButton, Button, ErrorText } from '../../components/ui';
import { useAiConsent } from '../../components/AiConsent';
import { VoiceButton } from '../../components/VoiceButton';
import { RoomDemo } from '../../components/RoomDemo';
import { PRICE, PRO_FEATURES, TIER, getSharp, setSharp, setMode } from '../../lib/plus';

const rid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
// The three first-run tips, in order. `at` says which control each one points to.
const TIPS = [
  { at: 'model', title: 'Pick a model', text: 'One is already picked for you. Tap the model button any time to switch to another.' },
  { at: 'menu', title: 'Try a bot', text: 'Study Bot, Math Bot, Trip Bot and more are already set up. Open the menu to find them.' },
  { at: 'sharp', title: 'Sharpen my idea', text: 'Tap the wand and the AI asks you a few questions first, so the answer fits what you want.' },
  { at: 'add', title: 'Add, create, search, speak', text: 'Tap + to send a photo or a file, or to make an image or a short video. The globe looks things up on the web, and the microphone types what you say.' },
];

function Sheet({ open, onClose, children, pad }) {
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable onPress={onClose} accessibilityLabel="Close" style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} />
      <View style={{ maxHeight: '86%', backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, borderColor: C.line, paddingHorizontal: 18, paddingTop: 18, paddingBottom: pad + 16, marginTop: -28 }}>{children}</View>
    </Modal>);
}

export default function Plus() {
  const router = useRouter(); const pad = useSafeAreaInsets(); const { bot, tips } = useLocalSearchParams(); const consent = useAiConsent();
  const botId = typeof bot === 'string' && bot ? bot : null;
  const [st, setSt] = useState(null); const [msgs, setMsgs] = useState([]); const [text, setText] = useState(''); const [err, setErr] = useState('');
  const [sharp, setSharpOn] = useState(false); const [picking, setPicking] = useState(false); const [proOpen, setProOpen] = useState(false);
  const [waiting, setWaiting] = useState(0); const [asking, setAsking] = useState(false); const [switching, setSwitching] = useState(false); const [tip, setTip] = useState(tips ? 0 : -1);
  const list = useRef(null);
  // Whether the keyboard is up: then the box sits right on it, with no room left for the home bar.
  const [kb, setKb] = useState(false);
  const input = useRef(null); const [focused, setFocused] = useState(false);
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
  const open = useCallback(async () => { try { setSt(await get('/plus' + (botId ? '?bot=' + encodeURIComponent(botId) : ''))); setErr(''); } catch (e) { setErr(e.message); } }, [botId]);
  useEffect(() => { open(); }, [open]);
  const room = st?.room_id;
  // New messages arrive by asking the server every few seconds while the chat is open. System lines (joins and the like) are not shown.
  const load = useCallback(async () => {
    if (!room) return;
    try {
      const v = await get(`/rooms/${room}`);
      const said = (v.messages || []).filter((m) => m.kind !== 'system');
      setAsking(Boolean(v.room?.sharpen)); // a Sharpen round is already going: the next message is an answer to it, not a new round
      setMsgs((old) => (JSON.stringify(old) === JSON.stringify(said) ? old : said));
      setWaiting((since) => (since && said.some((m) => m.kind === 'agent' && m.id > since) ? 0 : since));
    } catch (e) { setErr(e.message); }
  }, [room]);
  useEffect(() => { load(); const t = setInterval(load, 2500); return () => clearInterval(t); }, [load]);
  // Stop saying "Thinking" after a minute with no answer, so the screen never looks stuck.
  useEffect(() => { if (!waiting) return; const t = setTimeout(() => setWaiting(0), 120000); return () => clearTimeout(t); }, [waiting]);

  const tools = st?.tools || {};
  const addStaged = (items) => setStaged((x) => [...x, ...items].slice(0, 5));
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
  const addMenu = () => { Keyboard.dismiss(); Alert.alert('Add to this chat', undefined, [
    { text: 'Photo', onPress: pickMedia }, { text: 'Take a photo', onPress: pickCamera }, { text: 'File (PDF, Word, text)', onPress: pickFile },
    ...(tools.image?.on ? [{ text: 'Create an image', onPress: () => { setMake('image'); setStaged([]); } }] : []),
    ...(tools.video?.on ? [{ text: 'Create a video', onPress: () => { setMake('video'); setStaged([]); } }] : []),
    { text: 'Cancel', style: 'cancel' }]); };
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
    const last = msgs.reduce((mx, m) => Math.max(mx, m.id), 0);
    const b = botId ? { bot: botId } : {};
    setErr(''); setBusy(true);
    try {
      if (make) {
        // An image or a video: the words describe it. It arrives in the chat when it is ready.
        if (!t) { setBusy(false); return setErr(make === 'image' ? 'Say what the image should show.' : 'Say what the video should show.'); }
        setText('');
        await post('/plus/' + make, { ...b, prompt: t });
        setMake(null); setWaiting(last || 1);
      } else if (staged.length) {
        // Files go up one at a time; the words ride along with the first one, so the AI answers once with everything in hand.
        const files = staged; setText(''); setStaged([]);
        for (let i = 0; i < files.length; i++) await uploadFile(room, files[i], i === files.length - 1 ? t : '');
        setWaiting(last || 1);
      } else {
        setText('');
        const r = await post('/plus/say', { ...b, text: t, client_msg_id: rid(), ...(search && tools.search?.on ? { search: true } : {}), ...(sharp && !asking ? { sharpen: true } : {}) });
        setWaiting(r?.message?.id || last || 1);
        if (search) setSearch(false);
      }
      load(); open();
    } catch (e) { setErr(e.message); if (t) setText(t); }
    setBusy(false);
  };
  const choose = async (id) => {
    setPicking(false);
    if (id === st?.model) return;
    setSwitching(true);
    try { setSt(await post('/plus', { ...(botId ? { bot: botId } : {}), model: id })); setErr(''); } catch (e) { setErr(e.message); }
    setSwitching(false);
  };
  const toggleSharp = () => { const on = !sharp; setSharpOn(on); setSharp(on); };
  const toPro = () => Alert.alert('Not switched on yet', 'Upgrading comes with the App Store release. In this test build you can open the Pro view to look around.',
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Open Pro view', onPress: async () => { setProOpen(false); await setMode('pro'); router.replace('/'); } }]);

  const model = st?.models?.find((m) => m.id === st.model);
  const hl = tip >= 0 ? TIPS[tip].at : null;
  const ring = (k) => (hl === k ? { borderColor: '#fff', borderWidth: 2 } : null);
  // The box opens up while typing, while something is waiting to send, and during the first-run tips (which point at its buttons).
  const wide = kb || focused || picking || Boolean(text.trim()) || staged.length > 0 || Boolean(make) || tip >= 0;
  const addBtn = (
    <Pressable onPress={addMenu} accessibilityRole="button" accessibilityLabel="Add a photo or file, or create an image or video" hitSlop={4}
      style={[{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line, backgroundColor: C.bg }, ring('add')]}><Icon name="plus" size={19} /></Pressable>);
  const micBtn = tools.voice?.on ? <VoiceButton before={consent.ensure} onError={setErr} onText={(w) => { setErr(''); setText((old) => (old ? old.trimEnd() + ' ' : '') + w); }} /> : null;
  const sendBtn = busy ? <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View>
    : <IconButton icon="send" label={make ? 'Create' : 'Send'} round filled onPress={() => send()} />;
  const empty = !msgs.length;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingTop: pad.top + 4, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {botId
          ? <IconButton icon="back" label="Back to bots" round onPress={() => (router.canGoBack() ? router.back() : router.replace('/bots'))} />
          : <View style={[{ borderRadius: 24 }, ring('menu')]}><IconButton icon="menu" label="Bots and settings" round onPress={() => router.push('/bots')} /></View>}
        <View style={{ alignItems: 'center' }}>
          <Text accessibilityRole="header" style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>{st?.bot?.name || '2Bot2'}</Text>
          {model ? <Text numberOfLines={1} style={{ color: C.mute, fontSize: 12 }}>{st?.bot ? 'Bot · ' : ''}{model.name}</Text> : null}
        </View>
        <Pressable onPress={() => setProOpen(true)} accessibilityRole="button" accessibilityLabel="Several AIs in one chat, part of Pro"
          style={{ height: 44, paddingHorizontal: 12, borderRadius: 22, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Icon name="people" size={19} /><Icon name="lock" size={13} color={C.mute} />
        </Pressable>
      </View>

      <ScrollView ref={list} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 12, gap: 12, justifyContent: empty && !st?.bot ? 'center' : 'flex-start' }}>
        {!st && !err ? <ActivityIndicator color={C.accent} /> : null}
        {st && empty && !st.bot ? <Text accessibilityRole="header" style={{ color: C.text, fontSize: 26, fontWeight: '700', textAlign: 'center' }}>What can I help with?</Text> : null}
        {st?.bot && empty ? <>
          <View style={{ alignSelf: 'flex-start', maxWidth: '86%', backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 14, gap: 4 }}>
            <Text style={{ color: C.who[0], fontSize: 12, fontWeight: '600' }}>{st.bot.name}</Text><Text style={{ color: C.text, fontSize: 15, lineHeight: 21 }}>{st.bot.hello}</Text>
          </View>
          <Text style={{ color: C.mute, fontSize: 13, marginTop: 4 }}>Try one of these</Text>
          {st.bot.starters.map((s) => (
            <Pressable key={s} onPress={() => send(s)} accessibilityRole="button" style={{ minHeight: 46, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 16, backgroundColor: C.card, borderWidth: 1, borderColor: C.line }}>
              <Text style={{ color: C.text, fontSize: 14 }}>{s}</Text>
            </Pressable>))}
        </> : null}
        {msgs.map((m) => { const mine = m.kind === 'human'; const files = m.attachments || []; const plain = !/^Shared a (picture|file)/.test(m.text || ''); return (
          <View key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '88%', backgroundColor: mine ? C.line : C.card, borderWidth: 1, borderColor: C.line, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 14, gap: 3 }}>
            {mine ? null : <Text style={{ color: C.who[0], fontSize: 12, fontWeight: '600' }}>{st?.bot?.name || m.from}</Text>}
            {plain || !files.length ? <Text selectable style={{ color: C.text, fontSize: 15, lineHeight: 22 }}>{m.text}</Text> : null}
            {files.map((a) => (a.image
              ? <Pressable key={a.id} onPress={() => openAttachment(a)} accessibilityRole="imagebutton" accessibilityLabel={`Picture ${a.name}. Tap to save or share.`} style={{ marginTop: 4 }}>
                  <Image source={{ uri: BASE + a.url, headers: authHeaders() }} style={{ width: 240, height: 240, borderRadius: 14, backgroundColor: C.bg }} resizeMode="cover" /></Pressable>
              : <Pressable key={a.id} onPress={() => openAttachment(a)} accessibilityRole="button" accessibilityLabel={`${/\.mp4$/i.test(a.name) ? 'Video' : 'File'} ${a.name}. Tap to open.`}
                  style={{ marginTop: 4, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg }}>
                  <Icon name={/\.mp4$/i.test(a.name) ? 'film' : 'clip'} size={20} /><Text numberOfLines={1} style={{ flexShrink: 1, color: C.text, fontSize: 14, fontWeight: '600' }}>{/\.mp4$/i.test(a.name) ? 'Play or save video' : a.name}</Text>
                </Pressable>))}
            {!mine && plain && !files.length && (m.text || '').length > 40 && !/^Making your /.test(m.text) ? (
              <Pressable onPress={() => speak(m)} accessibilityRole="button" accessibilityLabel={speaking === m.id ? 'Stop reading aloud' : 'Read this reply aloud'} hitSlop={8}
                style={{ alignSelf: 'flex-start', marginTop: 4, height: 30, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon name={speaking === m.id ? 'stop' : 'speaker'} size={16} color={C.mute} /><Text style={{ color: C.mute, fontSize: 12, fontWeight: '600' }}>{speaking === m.id ? 'Stop' : 'Listen'}</Text>
              </Pressable>) : null}
          </View>); })}
        {waiting ? <View accessibilityLiveRegion="polite" style={{ alignSelf: 'flex-start', flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 6, paddingHorizontal: 4 }}><ActivityIndicator size="small" color={C.mute} /><Text style={{ color: C.mute, fontSize: 14 }}>Working on it</Text></View> : null}
      </ScrollView>

      {/* A first-run tip sits beside the control it is about; that control gets a white outline. */}
      {tip >= 0 ? (
        <View accessibilityViewIsModal style={[{ position: 'absolute', left: 18, right: 18, zIndex: 5, backgroundColor: '#fff', borderRadius: 20, paddingVertical: 15, paddingHorizontal: 18, gap: 5 }, hl === 'menu' ? { top: pad.top + 62 } : { bottom: pad.bottom + 150 }]}>
          <Text style={{ color: '#c0182b', fontSize: 12, fontWeight: '700' }}>STEP {tip + 1} OF {TIPS.length}</Text>
          <Text style={{ color: '#14151a', fontSize: 20, fontWeight: '700' }}>{TIPS[tip].title}</Text>
          <Text style={{ color: '#3d4150', fontSize: 14, lineHeight: 20 }}>{TIPS[tip].text}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
            <Pressable onPress={() => setTip(-1)} accessibilityRole="button" style={{ height: 44, justifyContent: 'center' }}><Text style={{ color: '#5a5f70', fontSize: 14, fontWeight: '600' }}>Skip tips</Text></Pressable>
            <Pressable onPress={() => setTip(tip + 1 < TIPS.length ? tip + 1 : -1)} accessibilityRole="button" style={{ height: 44, paddingHorizontal: 20, borderRadius: 22, backgroundColor: '#d31f33', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>{tip + 1 < TIPS.length ? 'Next' : 'Got it'}</Text>
            </Pressable>
          </View>
        </View>) : null}

      {/* The message box, like the Claude app: a slim bar (+, the text, mic, send) until you tap it. Then the text gets the
          full width and a row underneath holds +, the model, web search, Sharpen, mic and send. The text box stays the same
          element in both layouts, so the keyboard never drops while it changes. With the keyboard up it sits right on it. */}
      <View style={{ paddingHorizontal: 10, paddingBottom: kb ? 6 : pad.bottom + 6, gap: 4 }}>
        <ErrorText>{err}</ErrorText>
        <View style={{ backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: wide ? 22 : 28, paddingHorizontal: 6, paddingVertical: 6, gap: 6 }}>
          {make ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, paddingTop: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 12, borderRadius: 15, backgroundColor: C.accent }}>
                <Icon name={make === 'image' ? 'image' : 'film'} size={15} color={C.onAccent} /><Text style={{ color: C.onAccent, fontSize: 13, fontWeight: '700' }}>{make === 'image' ? 'Create an image' : 'Create a video'}</Text>
              </View>
              <Text style={{ flex: 1, color: C.mute, fontSize: 12 }}>{tools[make] ? `${Math.max(0, tools[make].daily - tools[make].used)} left today` : ''}{make === 'video' ? ' · takes a few minutes' : ''}</Text>
              <Pressable onPress={() => setMake(null)} accessibilityRole="button" accessibilityLabel="Cancel and go back to chatting" hitSlop={10} style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}><Icon name="x" size={18} color={C.mute} /></Pressable>
            </View>) : null}
          {staged.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 4, paddingTop: 2 }}>
              {staged.map((f, i) => (
                <Pressable key={f.uri + i} onPress={() => setStaged((x) => x.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel={`Remove ${f.name}`}
                  style={{ width: 64, height: 64, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: C.line, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}>
                  {f.image ? <Image source={{ uri: f.uri }} style={{ width: 64, height: 64 }} /> : <Text numberOfLines={3} style={{ color: C.mute, fontSize: 10, padding: 4, textAlign: 'center' }}>{f.name}</Text>}
                  <View style={{ position: 'absolute', top: 2, right: 2, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center' }}><Icon name="x" size={12} color="#fff" /></View>
                </Pressable>))}
            </ScrollView>) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {wide ? null : addBtn}
            <TextInput ref={input} value={text} onChangeText={setText} onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 350)} multiline accessibilityLabel="Message"
              placeholder={make === 'image' ? 'Describe the image' : make === 'video' ? 'Describe the video' : staged.length ? 'Ask about what you added' : search ? 'Search the web for' : sharp && !wide ? 'Ask anything · Sharpen is on' : 'Ask anything'} placeholderTextColor={C.mute}
              style={{ flex: 1, color: C.text, fontSize: 16, lineHeight: 21, maxHeight: wide ? 150 : 44, minHeight: wide ? 56 : 44, paddingHorizontal: wide ? 10 : 4, paddingTop: wide ? 8 : 11, paddingBottom: wide ? 6 : 11, textAlignVertical: 'top' }} />
            {wide ? null : micBtn}
            {wide ? null : sendBtn}
          </View>
          {wide ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              {addBtn}
              <Pressable onPress={() => setPicking(true)} disabled={!st || switching} accessibilityRole="button" accessibilityLabel={`Model: ${model ? `${model.name}, ${TIER[model.tier]?.[0] || ''}` : 'loading'}. Tap to change.`} hitSlop={4}
                style={[{ height: 36, flexShrink: 1, paddingHorizontal: 10, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg, flexDirection: 'row', alignItems: 'center', gap: 5 }, ring('model')]}>
                <Icon name="bolt" size={14} color={TIER[model?.tier]?.[1] || TIER.fast[1]} />
                <Text numberOfLines={1} style={{ flexShrink: 1, color: C.text, fontSize: 14, fontWeight: '600' }}>{switching ? 'Switching' : model ? model.name.replace(new RegExp('^' + model.company + ' '), '') : 'Model'}</Text>
                <Icon name="down" size={13} color={C.mute} />
              </Pressable>
              {tools.search?.on && !make ? (
                <Pressable onPress={() => setSearch(!search)} accessibilityRole="switch" accessibilityState={{ checked: search }} accessibilityLabel="Search the web for my next message" hitSlop={4}
                  style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: search ? C.accent : C.line, backgroundColor: search ? C.accent : C.bg }}>
                  <Icon name="globe" size={17} color={search ? C.onAccent : C.text} />
                </Pressable>) : null}
              {make ? null : (
                <Pressable onPress={toggleSharp} accessibilityRole="switch" accessibilityState={{ checked: sharp }} accessibilityLabel="Sharpen my idea. The AI asks a few questions first." hitSlop={4}
                  style={[{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: sharp ? C.accent : C.line, backgroundColor: sharp ? C.accent : C.bg }, ring('sharp')]}>
                  <Icon name="wand" size={17} color={sharp ? C.onAccent : C.text} />
                </Pressable>)}
              <View style={{ flexGrow: 1 }} />
              {micBtn}
              {sendBtn}
            </View>) : null}
          {wide && (search || sharp) && !make ? (
            <Text style={{ color: C.mute, fontSize: 12, paddingHorizontal: 10, paddingBottom: 2 }}>{[search ? 'Web search on for this message' : '', sharp ? 'Sharpen on: the AI asks a few questions first' : ''].filter(Boolean).join(' · ')}</Text>) : null}
        </View>
      </View>

      <Sheet open={picking} onClose={() => setPicking(false)} pad={pad.bottom}>
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 12 }}>Choose model</Text>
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
          <Pressable onPress={() => { setPicking(false); setProOpen(true); }} accessibilityRole="button" style={{ minHeight: 52, paddingHorizontal: 16, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: C.line, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Icon name="lock" size={16} color={C.mute} /><Text style={{ flex: 1, color: C.mute, fontSize: 14 }}>Use several models together</Text><Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }}>Pro</Text>
          </Pressable>
        </ScrollView>
      </Sheet>

      <Sheet open={proOpen} onClose={() => setProOpen(false)} pad={pad.bottom}>
        <ScrollView contentContainerStyle={{ gap: 12 }} showsVerticalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="lock" size={16} color={C.mute} /><Text style={{ color: C.mute, fontSize: 13, fontWeight: '600' }}>2Bot2 Pro</Text></View>
          <Text accessibilityRole="header" style={{ color: C.text, fontSize: 23, lineHeight: 27, fontWeight: '700' }}>Multiple AIs and collaborative tools are part of Pro</Text>
          {proOpen ? <RoomDemo /> : null}
          <View style={{ gap: 8 }}>
            {PRO_FEATURES.map((x) => (
              <View key={x} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Icon name="check" size={17} color={C.good} /><Text style={{ flex: 1, color: C.text, fontSize: 14, lineHeight: 20 }}>{x}</Text></View>))}
          </View>
          <View style={{ backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingVertical: 11, paddingHorizontal: 16 }}>
            <Text style={{ color: C.text, fontSize: 23, fontWeight: '700' }}>{PRICE.proWeek} per week</Text>
            <Text style={{ color: C.mute, fontSize: 13 }}>replaces your Plus plan, renews weekly until you cancel</Text>
          </View>
          <Button title="Upgrade to Pro" onPress={toPro} style={{ borderRadius: 27, minHeight: 54 }} />
          <Button title="Not now" kind="plain" onPress={() => setProOpen(false)} style={{ borderColor: 'transparent', minHeight: 44 }} />
        </ScrollView>
      </Sheet>
      {consent.sheet}
    </KeyboardAvoidingView>
  );
}
