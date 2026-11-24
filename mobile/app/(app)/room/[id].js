import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, FlatList, TextInput, Pressable, KeyboardAvoidingView, Platform, Modal, ScrollView } from 'react-native';
import { useLocalSearchParams, Stack, useRouter } from 'expo-router';
import { get, post } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { C } from '../../../lib/theme';

export default function Room() {
  const { id } = useLocalSearchParams();
  const { user, theme } = useSession(); const router = useRouter();
  const [view, setView] = useState(null); const [text, setText] = useState(''); const [err, setErr] = useState(''); const [panel, setPanel] = useState(false);
  const list = useRef(null); const lastCount = useRef(0);
  const load = useCallback(async () => { try { setView(await get(`/rooms/${id}`)); setErr(''); } catch (e) { setErr(e.message); } }, [id]);
  // New messages arrive by asking the server every few seconds while the room is open.
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, [load]);
  // A room named exactly "Alexa" in the Haunted theme opens Alexa's maze (the website's mini game).
  useEffect(() => { if (theme === 'haunted' && /^\s*alexa\s*$/i.test(view?.room?.name || '')) router.replace('/alexa'); }, [view?.room?.name, theme]);
  useEffect(() => { const n = view?.messages?.length || 0; if (n !== lastCount.current) { lastCount.current = n; setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50); } }, [view]);
  const send = async () => {
    const t = text.trim(); if (!t) return; setText('');
    try { await post(`/rooms/${id}/messages`, { text: t, client_msg_id: Math.random().toString(36).slice(2) }); load(); } catch (e) { setErr(e.message); setText(t); }
  };
  const summon = async (a) => { try { await post(`/rooms/${id}/summon`, { connection_id: a.id, stay: 30 }); load(); } catch (e) { setErr(e.message); } };
  const dismiss = async (a) => { try { await post(`/rooms/${id}/dismiss`, { connection_id: a.id }); load(); } catch (e) { setErr(e.message); } };
  const mine = (m) => m.kind === 'human' && m.sender_id === user?.id;
  const agents = view?.my_agents || [];
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90} style={{ flex: 1, backgroundColor: C.bg }}>
      <Stack.Screen options={{ title: view?.room?.name || '', headerRight: () => <Pressable onPress={() => setPanel(true)}><Text style={{ color: C.accent, fontSize: 16 }}>AIs</Text></Pressable> }} />
      {!!err && <Text style={{ color: C.danger, padding: 10 }}>{err}</Text>}
      <FlatList ref={list} data={view?.messages || []} keyExtractor={(m) => String(m.id)} contentContainerStyle={{ padding: 12, gap: 8 }}
        renderItem={({ item: m }) => m.kind === 'system'
          ? <Text style={{ color: C.mute, textAlign: 'center', fontSize: 12 }}>{m.text}</Text>
          : <View style={{ alignSelf: mine(m) ? 'flex-end' : 'flex-start', maxWidth: '86%', backgroundColor: mine(m) ? C.mine : C.card, borderRadius: 14, padding: 10, borderColor: C.line, borderWidth: 1 }}>
              <Text style={{ color: m.kind === 'agent' ? C.accent : C.mute, fontSize: 12, marginBottom: 2 }}>{m.from}</Text>
              <Text style={{ color: C.text, fontSize: 16 }}>{m.text}</Text>
            </View>} />
      <View style={{ flexDirection: 'row', gap: 8, padding: 10, borderTopColor: C.line, borderTopWidth: 1 }}>
        <TextInput style={{ flex: 1, backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 20, color: C.text, paddingHorizontal: 14, paddingVertical: 10, maxHeight: 120 }} placeholder="Message this room (type @ to pick an AI)" placeholderTextColor={C.mute} value={text} onChangeText={setText} multiline />
        <Pressable onPress={send} style={{ backgroundColor: C.accent, borderRadius: 20, paddingHorizontal: 16, justifyContent: 'center' }}><Text style={{ color: '#fff', fontWeight: '600' }}>Send</Text></Pressable>
      </View>
      <Modal visible={panel} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setPanel(false)}>
        <View style={{ flex: 1, backgroundColor: C.bg, padding: 18 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}><Text style={{ color: C.text, fontSize: 20, fontWeight: '700' }}>AIs in this room</Text><Pressable onPress={() => setPanel(false)}><Text style={{ color: C.accent, fontSize: 16 }}>Done</Text></Pressable></View>
          <ScrollView>
            {agents.length === 0 && <Text style={{ color: C.mute }}>You have no AI assistants set up yet. Add one on the 2Bot2 website, then summon it here.</Text>}
            {agents.map((a) => (
              <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, backgroundColor: C.card, borderRadius: 12, marginBottom: 8 }}>
                <View><Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{a.label}</Text><Text style={{ color: C.mute, marginTop: 2 }}>{a.state === 'in_room' ? 'Here now' : a.state === 'summoned' ? 'Waiting to join' : a.state === 'awaiting_first_contact' ? 'Needs setup' : 'Ready'}</Text></View>
                {a.state === 'in_room' || a.state === 'summoned'
                  ? <Pressable onPress={() => dismiss(a)}><Text style={{ color: C.danger }}>Dismiss</Text></Pressable>
                  : a.state === 'awaiting_first_contact' ? null : <Pressable onPress={() => summon(a)} style={{ backgroundColor: C.accent, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 }}><Text style={{ color: '#fff', fontWeight: '600' }}>Summon</Text></Pressable>}
              </View>))}
          </ScrollView>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}
