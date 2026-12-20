// Plus: one AI at a time. A text box, a model list beside it, and nothing to set up. Underneath it is a private room with one of
// 2Bot2's AIs in it, so messages go the same way as in a room; the person never sees it as one. A bot is the same screen with
// its own chat, a welcome line and starter prompts. Testing accounts first.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, TextInput, ScrollView, Modal, KeyboardAvoidingView, Platform, Alert, ActivityIndicator } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get, post } from '../../lib/api';
import { C } from '../../lib/theme';
import { Icon, IconButton, Button, ErrorText } from '../../components/ui';
import { useAiConsent } from '../../components/AiConsent';
import { PRICE, PRO_FEATURES, TIER, getSharp, setSharp, setMode } from '../../lib/plus';

const rid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
// The three first-run tips, in order. `at` says which control each one points to.
const TIPS = [
  { at: 'model', title: 'Pick a model', text: 'One is already picked for you. Tap the model button any time to switch to another.' },
  { at: 'menu', title: 'Try a bot', text: 'Study Bot, Math Bot, Trip Bot and more are already set up. Open the menu to find them.' },
  { at: 'sharp', title: 'Sharpen my idea', text: 'Turn this on and the AI asks you a few questions first, so the answer fits what you want.' },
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
  useEffect(() => { if (!waiting) return; const t = setTimeout(() => setWaiting(0), 60000); return () => clearTimeout(t); }, [waiting]);

  const send = async (words) => {
    const t = String(words ?? text).trim();
    if (!t || !room) return;
    if (!(await consent.ensure())) return;
    setText(''); setErr('');
    const last = msgs.reduce((mx, m) => Math.max(mx, m.id), 0);
    try { const r = await post(`/rooms/${room}/messages`, { text: t, client_msg_id: rid(), ...(sharp && !asking ? { sharpen: true } : {}) }); setWaiting(r?.message?.id || last || 1); load(); }
    catch (e) { setErr(e.message); setText(t); }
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
  const empty = !msgs.length;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingTop: pad.top + 4, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {botId
          ? <IconButton icon="back" label="Back to bots" round onPress={() => (router.canGoBack() ? router.back() : router.replace('/bots'))} />
          : <View style={[{ borderRadius: 24 }, ring('menu')]}><IconButton icon="menu" label="Bots and settings" round onPress={() => router.push('/bots')} /></View>}
        <View style={{ alignItems: 'center' }}>
          <Text accessibilityRole="header" style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>{st?.bot?.name || '2Bot2'}</Text>
          {st?.bot ? <Text style={{ color: C.mute, fontSize: 12 }}>Bot</Text> : null}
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
        {msgs.map((m) => { const mine = m.kind === 'human'; return (
          <View key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '88%', backgroundColor: mine ? C.line : C.card, borderWidth: 1, borderColor: C.line, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 14, gap: 3 }}>
            {mine ? null : <Text style={{ color: C.who[0], fontSize: 12, fontWeight: '600' }}>{st?.bot?.name || m.from}</Text>}
            <Text selectable style={{ color: C.text, fontSize: 15, lineHeight: 22 }}>{m.text}</Text>
          </View>); })}
        {waiting ? <View accessibilityLiveRegion="polite" style={{ alignSelf: 'flex-start', flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 6, paddingHorizontal: 4 }}><ActivityIndicator size="small" color={C.mute} /><Text style={{ color: C.mute, fontSize: 14 }}>Thinking</Text></View> : null}
      </ScrollView>

      {/* A first-run tip sits beside the control it is about; that control gets a white outline. */}
      {tip >= 0 ? (
        <View accessibilityViewIsModal style={[{ position: 'absolute', left: 18, right: 18, zIndex: 5, backgroundColor: '#fff', borderRadius: 20, paddingVertical: 15, paddingHorizontal: 18, gap: 5 }, hl === 'menu' ? { top: pad.top + 62 } : { bottom: pad.bottom + 196 }]}>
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

      <View style={{ paddingHorizontal: 12, paddingBottom: pad.bottom + 8, gap: 6 }}>
        <ErrorText>{err}</ErrorText>
        <View style={{ backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 24, padding: 12, gap: 10 }}>
          <TextInput value={text} onChangeText={setText} placeholder="Ask anything" placeholderTextColor={C.mute} multiline accessibilityLabel="Message"
            style={{ color: C.text, fontSize: 16, lineHeight: 22, maxHeight: 130, minHeight: 28, paddingHorizontal: 6, paddingTop: 4 }} />
          <Pressable onPress={toggleSharp} accessibilityRole="switch" accessibilityState={{ checked: sharp }} accessibilityLabel="Sharpen my idea. The AI asks a few questions first."
            style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4, paddingVertical: 2, borderRadius: 14, borderWidth: 2, borderColor: 'transparent' }, ring('sharp')]}>
            <View style={{ width: 40, height: 24, borderRadius: 12, backgroundColor: sharp ? C.accent : C.line, justifyContent: 'center' }}>
              <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: '#fff', marginLeft: sharp ? 19 : 3 }} />
            </View>
            <View style={{ flex: 1 }}><Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }}>Sharpen my idea</Text><Text style={{ color: C.mute, fontSize: 12 }}>The AI asks a few questions first</Text></View>
          </Pressable>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable onPress={() => setPicking(true)} disabled={!st || switching} accessibilityRole="button" accessibilityLabel={`Model: ${model?.name || 'loading'}. Tap to change.`}
              style={[{ height: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg, flexDirection: 'row', alignItems: 'center', gap: 6 }, ring('model')]}>
              <Icon name="bolt" size={16} color={TIER[model?.tier]?.[1] || TIER.fast[1]} />
              <Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }}>{switching ? 'Switching' : model?.name || 'Model'}</Text>
              <Icon name="down" size={15} color={C.mute} />
            </Pressable>
            <View style={{ flex: 1 }} />
            <IconButton icon="send" label="Send" round filled onPress={() => send()} />
          </View>
        </View>
      </View>

      <Sheet open={picking} onClose={() => setPicking(false)} pad={pad.bottom}>
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 12 }}>Choose model</Text>
        <ScrollView contentContainerStyle={{ gap: 10 }}>
          <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 18, overflow: 'hidden', backgroundColor: C.bg }}>
            {(st?.models || []).map((m, i) => (
              <Pressable key={m.id} onPress={() => choose(m.id)} accessibilityRole="radio" accessibilityState={{ checked: m.id === st.model }}
                style={{ minHeight: 54, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
                <Text style={{ flex: 1, color: C.text, fontSize: 16 }}>{m.name}</Text>
                <Text style={{ color: TIER[m.tier]?.[1] || C.mute, fontSize: 12, fontWeight: '600' }}>{TIER[m.tier]?.[0] || ''}</Text>
                <View style={{ width: 20 }}>{m.id === st.model ? <Icon name="check" size={20} color={C.who[0]} /> : null}</View>
              </Pressable>))}
          </View>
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
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="lock" size={16} color={C.mute} /><Text style={{ color: C.mute, fontSize: 13, fontWeight: '600' }}>2Bot2 Pro</Text></View>
          <Text accessibilityRole="header" style={{ color: C.text, fontSize: 23, lineHeight: 27, fontWeight: '700' }}>Multiple AIs and collaborative tools are part of Pro</Text>
          <View style={{ gap: 8 }}>
            {['Add more than 15 AIs to one room', ...PRO_FEATURES.slice(1)].map((x) => (
              <View key={x} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Icon name="check" size={17} color={C.good} /><Text style={{ flex: 1, color: C.text, fontSize: 14, lineHeight: 20 }}>{x}</Text></View>))}
          </View>
          <View style={{ backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingVertical: 11, paddingHorizontal: 16 }}>
            <Text style={{ color: C.text, fontSize: 23, fontWeight: '700' }}>{PRICE.proWeek} per week</Text>
            <Text style={{ color: C.mute, fontSize: 13 }}>replaces your Plus plan, renews weekly until you cancel</Text>
          </View>
          <Button title="Upgrade to Pro" onPress={toPro} style={{ borderRadius: 27, minHeight: 54 }} />
          <Button title="Not now" kind="plain" onPress={() => setProOpen(false)} style={{ borderColor: 'transparent', minHeight: 44 }} />
        </View>
      </Sheet>
      {consent.sheet}
    </KeyboardAvoidingView>
  );
}
