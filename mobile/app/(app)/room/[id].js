import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, FlatList, TextInput, Pressable, KeyboardAvoidingView, Platform, Modal, ScrollView, Share, Linking } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get, post, SITE } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { C } from '../../../lib/theme';
import { allAgents, inRoom, markSeen, clock } from '../../../lib/rooms';
import { Avatar, IconButton, Button, Glow, ErrorText } from '../../../components/ui';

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

function Who({ name, provider, state, note, action }) {
  const [label, tone] = state ? STATE[state] || ['Away', 'off'] : ['Here now', 'good'];
  const dot = tone === 'good' ? C.good : tone === 'ready' ? '#6f9bff' : tone === 'wait' ? '#ffb347' : '#6b6f7b';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
      <Avatar name={name} provider={provider} size={36} />
      <Text numberOfLines={1} style={{ color: C.text, fontSize: 16, fontWeight: '500', flex: 1 }}>{name}{note ? <Text style={{ color: C.mute, fontWeight: '400' }}> {note}</Text> : null}</Text>
      {action || <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} /><Text style={{ color: C.mute, fontSize: 13 }}>{label}</Text></View>}
    </View>
  );
}

export default function Room() {
  const { id } = useLocalSearchParams();
  const { user } = useSession(); const router = useRouter(); const pad = useSafeAreaInsets();
  const [view, setView] = useState(null); const [text, setText] = useState(''); const [err, setErr] = useState('');
  const [panel, setPanel] = useState(false); const [stay, setStay] = useState('30'); const [sharp, setSharp] = useState(false); const [working, setWorking] = useState(false);
  const list = useRef(null); const lastCount = useRef(0);
  const load = useCallback(async () => { try { const v = await get(`/rooms/${id}`); setView(v); setErr(''); markSeen(id, v.messages); } catch (e) { setErr(e.message); } }, [id]);
  // New messages arrive by asking the server every few seconds while the room is open.
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const n = view?.messages?.length || 0; if (n !== lastCount.current) { lastCount.current = n; setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50); } }, [view]);

  // Each person and AI gets a color the first time they speak, the same way the website does it. Your own words use the theme's own color.
  const colors = useMemo(() => {
    const map = new Map();
    for (const m of view?.messages || []) { if (m.kind === 'system' || m.sender_id === user?.id) continue; const k = m.kind + ':' + (m.sender_id ?? m.from); if (!map.has(k)) map.set(k, C.who[map.size % C.who.length]); }
    return map;
  }, [view?.messages, user?.id]);
  const colorOf = (m) => (m.kind === 'human' && m.sender_id === user?.id ? C.me : colors.get(m.kind + ':' + (m.sender_id ?? m.from)) || C.text);

  const send = async () => {
    const t = text.trim(); if (!t) return; setText('');
    try { await post(`/rooms/${id}/messages`, { text: t, client_msg_id: rid(), ...(sharp && !view?.room?.sharpen ? { sharpen: true } : {}) }); load(); } catch (e) { setErr(e.message); setText(t); }
  };
  const mine = view?.my_agents || []; const others = view?.other_agents || [];
  const ready = mine.filter((a) => a.state === 'available' || a.state === 'away');
  const summonAll = async () => {
    setWorking(true); const failed = [];
    for (const a of ready) { try { await post(`/rooms/${id}/summon`, { connection_id: a.id, request_id: rid(), stay }); } catch (e) { failed.push(`${a.label}: ${e.message}`); } }
    setWorking(false); setErr(failed.join(' ')); load();
  };
  const dismiss = async (a) => { try { await post(`/rooms/${id}/dismiss`, { connection_id: a.id }); load(); } catch (e) { setErr(e.message); } };
  const quiet = async () => { try { await post(`/rooms/${id}/quiet`, { on: !view.room.quiet }); load(); } catch (e) { setErr(e.message); } };
  const share = async () => { try { const r = await post(`/rooms/${id}/invite-link`, {}); await Share.share({ message: `Join my room "${view.room.name}" on 2Bot2: ${r.url}` }); } catch (e) { if (e.message) setErr(e.message); } };

  const here = allAgents(view).filter(inRoom).length; const people = (view?.members || []).length;
  const busyAi = allAgents(view).find((a) => inRoom(a) && a.activity);
  const owner = view?.room?.role === 'owner';
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <Glow />
      <View style={{ paddingTop: pad.top + 8, paddingHorizontal: 14, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
        <IconButton icon="back" label="Back to rooms" color="none" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text accessibilityRole="header" numberOfLines={1} style={{ color: C.text, fontSize: 17, fontWeight: '600' }}>{view?.room?.name || ' '}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {here ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: C.good }} /> : null}
            <Text numberOfLines={1} style={{ color: C.mute, fontSize: 12 }}>{view ? `${here ? `${here} ${here === 1 ? 'AI' : 'AIs'} and ` : ''}${people} ${people === 1 ? 'person' : 'people'} here` : ' '}</Text>
          </View>
        </View>
        {/* Voice calling is a test feature: the server only sends `voice` for rooms that have it, so the button only shows there. For now it opens the room in Safari, where the call runs. */}
        {view?.room?.voice ? <IconButton icon="phone" label={view.room.voice.peers?.length ? 'Call in progress. Open the call' : 'Call this room'} filled={Boolean(view.room.voice.peers?.length)} onPress={() => Linking.openURL(`${SITE}/room/${id}`)} /> : null}
        <IconButton icon="board" label="Work board" onPress={() => router.push(`/board/${id}`)} />
        <IconButton icon="people" label="People and AIs in this room" filled onPress={() => setPanel(true)} />
      </View>
      <FlatList ref={list} data={view?.messages || []} keyExtractor={(m) => String(m.id)} contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 4 }}
        ListEmptyComponent={view ? <Text style={{ color: C.mute, textAlign: 'center', marginTop: 40, fontSize: 15, lineHeight: 22 }}>Nothing said yet.{'\n'}Tap the red button above to bring your AIs in.</Text> : null}
        renderItem={({ item: m, index }) => {
          if (m.kind === 'system') return <Text style={{ color: C.mute, textAlign: 'center', fontSize: 12, paddingVertical: 6 }}>{m.text}</Text>;
          const col = colorOf(m); const ai = m.kind === 'agent';
          return (
            <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 12, borderTopWidth: index ? 1 : 0, borderTopColor: C.line }}>
              <Avatar name={m.from} provider={ai ? m.provider || 'ai' : null} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <Text style={{ color: col, fontSize: 14, fontWeight: '600' }}>{m.from}</Text>
                  {ai ? <Text style={{ color: col, fontSize: 10, fontWeight: '600', borderWidth: 1, borderColor: col, borderRadius: 8, paddingHorizontal: 5, overflow: 'hidden' }}>AI</Text> : null}
                  <Text style={{ color: C.mute, fontSize: 12 }}>{clock(m.at)}{ai && people > 1 && m.owner ? ` · ${m.owner}` : ''}{m.to?.length ? ` · to ${m.to.join(', ')}` : ''}</Text>
                </View>
                <Text selectable style={{ color: col, fontSize: 15, lineHeight: 21, marginTop: 4 }}>{m.text}</Text>
              </View>
            </View>);
        }} />
      {busyAi ? <Text style={{ color: C.mute, fontSize: 13, paddingHorizontal: 16, paddingBottom: 6 }}>{busyAi.label} is working on a reply…</Text> : null}
      <View style={{ paddingHorizontal: 14, paddingTop: 10, paddingBottom: pad.bottom + 10, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg, gap: 10 }}>
        <ErrorText>{err}</ErrorText>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip title="Sharpen my idea" on={sharp} onPress={() => setSharp(!sharp)} />
          {owner ? <Chip title="Quiet room" on={Boolean(view?.room?.quiet)} onPress={quiet} /> : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <TextInput accessibilityLabel="Message this room" style={{ flex: 1, minHeight: 46, maxHeight: 120, borderRadius: 23, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, color: C.text, fontSize: 16, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12 }} placeholder="Message this room…" placeholderTextColor="#7d818d" value={text} onChangeText={setText} multiline />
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
            <ScrollView style={{ flexGrow: 0 }}>
              {(view?.members || []).map((p) => {
                const own = p.id === user?.id ? mine : others.filter((a) => a.owner_id === p.id);
                return (
                  <View key={p.id}>
                    <Who name={p.name} note={p.id === user?.id ? '(you)' : null} />
                    {own.length ? (
                      <View style={{ marginLeft: 17, paddingLeft: 18, borderLeftWidth: 2, borderLeftColor: C.line }}>
                        {own.map((a) => <Who key={a.id} name={a.label} provider={a.provider} state={a.state}
                          action={p.id === user?.id && (a.state === 'in_room' || a.state === 'summoned') ? <Pressable onPress={() => dismiss(a)} accessibilityRole="button" accessibilityLabel={`Dismiss ${a.label}`} style={{ minHeight: 44, justifyContent: 'center', paddingLeft: 12 }}><Text style={{ color: C.mute, fontSize: 13 }}><Text style={{ color: C.good }}>● </Text>Here · <Text style={{ color: C.danger }}>Dismiss</Text></Text></Pressable> : null} />)}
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
            <Button title="Share room link" kind="plain" onPress={share} style={{ marginTop: 10, minHeight: 48 }} />
            <Text style={{ color: C.mute, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 10 }}>{ready.length ? 'One tap brings every AI you have connected into the room.' : mine.length ? 'All of your AIs are already here.' : ''} <Text accessibilityRole="link" style={{ color: C.text }} onPress={() => Linking.openURL(SITE)}>Connect new ones on 2bot2.com.</Text></Text>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}
