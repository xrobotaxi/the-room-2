import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, SectionList, Pressable, TextInput, RefreshControl, KeyboardAvoidingView, Platform, Alert, Modal, ActivityIndicator, useWindowDimensions } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get, post } from '../../lib/api';
import { useSession } from '../../lib/session';
import { C } from '../../lib/theme';
import { summarize, when } from '../../lib/rooms';
import { setBadge } from '../../lib/push';
import { choose } from '../../lib/safety';
import { getMode, seenWelcome, setMode } from '../../lib/plus';
import { SideMenu, SwitchButton, menuStaysOpen } from '../../components/SideMenu';
import { Avatar, Button, Glow, Label, ErrorText, IconButton, barTop } from '../../components/ui';

// One matching message from the search: room, who said it, when, and the words around the match with the match in bold.
const Hit = ({ h, q, onPress }) => {
  const i = h.snippet.toLowerCase().indexOf(q.toLowerCase());
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${h.room}, ${h.from} said: ${h.snippet}`} style={{ padding: 14, borderRadius: 16, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, gap: 4 }}>
      <Text numberOfLines={1} style={{ color: C.mute, fontSize: 12 }}><Text style={{ color: C.text, fontWeight: '700' }}>{h.room}</Text> · {h.from} · {when(h.at)}</Text>
      <Text numberOfLines={3} style={{ color: C.mute, fontSize: 14, lineHeight: 20 }}>{i < 0 ? h.snippet : <>{h.snippet.slice(0, i)}<Text style={{ color: C.text, fontWeight: '700' }}>{h.snippet.slice(i, i + q.length)}</Text>{h.snippet.slice(i + q.length)}</>}</Text>
    </Pressable>);
};

// The colored square beside each room: its first letter, in one of the room colors.
const Tile = ({ name, i }) => {
  const col = C.who[i % C.who.length];
  return <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: col + '2b', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: col, fontWeight: '700', fontSize: 17 }}>{(name || '?').trim().charAt(0).toUpperCase()}</Text></View>;
};

export default function Rooms() {
  const router = useRouter(); const { user } = useSession(); const pad = useSafeAreaInsets();
  const big = useWindowDimensions().fontScale >= 1.4; // very large text: the square goes and the time moves under the name, so the name is not cut off
  const [menu, setMenu] = useState(menuStaysOpen);
  const [list, setRooms] = useState(null); const rooms = list || []; const [info, setInfo] = useState({}); const [pulling, setPulling] = useState(false); const [err, setErr] = useState('');
  const [q, setQ] = useState(''); const [adding, setAdding] = useState(false); const [name, setName] = useState(''); const [addErr, setAddErr] = useState('');
  // Plus and Pro (testing accounts first): a new person sees the welcome once; someone who chose Plus opens on the one-AI chat, not the rooms.
  const [gate, setGate] = useState(user?.plus_preview ? null : 'rooms');
  useEffect(() => { if (!user?.plus_preview) return; (async () => { if (!(await seenWelcome())) router.replace('/welcome'); else if ((await getMode()) === 'plus') router.replace('/plus'); else setGate('rooms'); })(); }, [user?.plus_preview]);
  const load = useCallback(async () => {
    try {
      const list = (await get('/rooms')).rooms || []; setRooms(list); setErr('');
      // Fill in each room's latest line and who is there. The list shows at once; these arrive a moment later.
      list.slice(0, 15).forEach(async (r) => { try { const s = await summarize(await get(`/rooms/${r.id}`), user?.id); setInfo((old) => { const n = { ...old, [r.id]: s }; setBadge(Object.values(n).reduce((t, x) => t + (x?.unread || 0), 0)); return n; }); } catch { /* the row just stays plain */ } });
    } catch (e) { setErr(e.message); }
  }, [user?.id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  // The ••• on a room (or holding the room) leaves it if it was shared with you, or deletes it if you made it (the site asks for the name, so does this).
  const manage = (r) => {
    const reload = async () => { try { setRooms((await get('/rooms')).rooms || []); setErr(''); } catch (e) { setErr(e.message); } };
    if (r.role !== 'owner') {
      Alert.alert(`Leave "${r.name}"?`, 'You will no longer see it. The owner can invite you back.', [{ text: 'Cancel', style: 'cancel' },
        { text: 'Leave room', style: 'destructive', onPress: async () => { try { await post(`/rooms/${r.id}/leave`, {}); await reload(); } catch (e) { setErr(e.message); } } }]);
      return;
    }
    Alert.prompt(`Delete "${r.name}"?`, 'This erases the room and all its messages for everyone, and cannot be undone. Type the room name to confirm.',
      [{ text: 'Cancel', style: 'cancel' },
       { text: 'Delete room', style: 'destructive', onPress: async (typed) => { try { await post(`/rooms/${r.id}/delete`, { name: typed || '' }); await reload(); } catch (e) { setErr(e.message); } } }], 'plain-text', '', 'default');
  };
  const closeAdd = () => { setAdding(false); setName(''); setAddErr(''); };
  const creating = useRef(false); // a double tap on Create makes one room, not two
  const create = async () => { const n = name.trim(); if (!n || creating.current) return; creating.current = true; try { const r = await post('/rooms', { name: n }); closeAdd(); router.push(`/room/${r.room.id}`); } catch (e) { setAddErr(e.message); } creating.current = false; };

  // Typing 2 or more letters also looks inside the messages of every room you are in, like the website does.
  const [hits, setHits] = useState([]); const [hitNote, setHitNote] = useState('');
  useEffect(() => {
    const term = q.trim(); setHitNote('');
    if (term.length < 2) { setHits([]); return; }
    let live = true;
    const t = setTimeout(async () => { try { const r = await post('/search', { q: term }); if (live) setHits(r.results || []); } catch (e) { if (live) { setHits([]); setHitNote(/pro|plan|plus/i.test(e.message || '') ? 'Searching inside messages comes with Pro.' : ''); } } }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const shown = rooms.map((r, i) => ({ ...r, i })).filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()));
  const sections = [{ title: 'Your rooms', data: shown.filter((r) => r.role === 'owner') }, { title: 'Shared with you', data: shown.filter((r) => r.role !== 'owner') }].concat([{ title: 'In messages', data: hits.map((h) => ({ ...h, hit: true })) }]).filter((s) => s.data.length);
  if (!gate) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Glow />
      {/* Left: the menu. Middle: Rooms. Right: the Plus/Pro switch (to the one-AI chat), or your settings before Plus is open to you. */}
      <View style={{ paddingTop: barTop(pad), paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="menu" label="Menu" round onPress={() => setMenu(true)} />
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.5 }}>Rooms</Text>
        {user?.plus_preview
          ? <SwitchButton to="plus" onPress={async () => { await setMode('plus'); router.replace('/plus'); }} />
          : <Pressable onPress={() => router.push('/settings')} accessibilityRole="button" accessibilityLabel="Your account and settings"
              style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }}>
              <Avatar name={user?.name} userId={user?.id} v={user?.avatar_v} size={42} />
            </Pressable>}
      </View>
      <View style={{ paddingHorizontal: 20, paddingTop: 16, gap: 8 }}>
        <TextInput accessibilityLabel="Search rooms and messages" style={{ minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, color: C.text, fontSize: 16, paddingHorizontal: 14, paddingVertical: 8 }} placeholder="Search rooms and messages" placeholderTextColor={C.hint} value={q} onChangeText={setQ} autoCorrect={false} />
        <ErrorText>{err}</ErrorText>
        {hitNote ? <Text style={{ color: C.mute, fontSize: 13 }}>{hitNote}</Text> : null}
      </View>
      <SectionList sections={sections} keyExtractor={(r) => (r.hit ? 'm' + r.id : r.id)} stickySectionHeadersEnabled={false} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16, gap: 10 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); try { await load(); } finally { setPulling(false); } }} tintColor={C.accent} />}
        ListEmptyComponent={list ? <Text style={{ color: C.mute, textAlign: 'center', marginTop: 40, fontSize: 15 }}>{rooms.length ? 'No room or message matches that.' : 'No rooms yet. Tap New room to make your first one.'}</Text>
          : err ? <Button title="Try again" kind="plain" onPress={load} style={{ marginTop: 24 }} /> : <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} />}
        renderSectionHeader={({ section }) => <Label style={{ marginBottom: 2 }}>{section.title}</Label>}
        renderItem={({ item: r }) => { if (r.hit) return <Hit h={r} q={q.trim()} onPress={() => router.push(`/room/${r.room_id}?m=${r.id}`)} />; const s = info[r.id]; return (
          <View style={{ flexDirection: 'row', borderRadius: 16, overflow: 'hidden', backgroundColor: C.card, borderWidth: 1, borderColor: s?.live ? '#3b6fe0' : C.line }}>
          <Pressable onPress={() => router.push(`/room/${r.id}`)} onLongPress={() => manage(r)} delayLongPress={450} accessibilityRole="button" accessibilityLabel={`${r.name}${s?.live ? ', open now' : ''}${s?.unread ? `, ${s.unread} new` : ''}`}
            style={({ pressed }) => ({ flex: 1, minWidth: 0, flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 14, paddingLeft: 14, backgroundColor: pressed ? C.line : 'transparent' })}>
            {big ? null : <Tile name={r.name} i={r.i} />}
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text numberOfLines={2} style={{ color: C.text, fontSize: 16, fontWeight: '600', flexShrink: 1 }}>{r.name}</Text>
                {s?.live ? <View accessibilityLabel="Open now" style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: 'rgba(77,141,255,0.2)', alignItems: 'center', justifyContent: 'center' }}><View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#4d8dff' }} /></View> : null}
              </View>
              <Text numberOfLines={1} style={{ color: C.mute, fontSize: 14, marginTop: 2 }}>{s?.last ? `${s.last.who}: ${s.last.text}` : r.role === 'owner' ? 'Nothing said yet' : `${r.owner_name}'s room`}</Text>
              {big && s?.last ? <Text style={{ color: C.mute, fontSize: 12, marginTop: 2 }}>{when(s.last.at)}</Text> : null}
              {s?.ais.length ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
                  {s.ais.slice(0, 5).map((a, k) => <View key={a.id} style={{ marginLeft: k ? -6 : 0 }}><Avatar name={a.name} provider={a.provider} size={22} /></View>)}
                  <Text style={{ color: C.mute, fontSize: 12, marginLeft: 8 }}>{s.ais.length} {s.ais.length === 1 ? 'AI' : 'AIs'} · {s.people > 1 ? `${s.people} people` : 'just you'}</Text>
                </View>) : null}
            </View>
            <View style={{ alignItems: 'flex-end', gap: 8, alignSelf: 'flex-start' }}>
              {!big && s?.last ? <Text style={{ color: C.mute, fontSize: 12 }}>{when(s.last.at)}</Text> : null}
              {s?.unread ? <View style={{ minWidth: 22, minHeight: 22, paddingHorizontal: 6, borderRadius: 14, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.onAccent, fontSize: 12, fontWeight: '700' }}>{s.unread > 99 ? '99+' : s.unread}</Text></View> : null}
            </View>
          </Pressable>
          {/* Beside the row, not inside it: VoiceOver cannot reach a button that sits inside a button. */}
          <Pressable onPress={() => choose(r.name, undefined, [r.role === 'owner' ? 'Delete room' : 'Leave room'], () => manage(r), 0)} accessibilityRole="button" accessibilityLabel={`More for ${r.name}`}
            style={({ pressed }) => ({ width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}><Text allowFontScaling={false} style={{ color: C.mute, fontSize: 16, fontWeight: '700' }}>•••</Text></Pressable>
          </View>); }} />
      <View style={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: pad.bottom + 12, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bar }}>
        <Button title="New room" icon="plus" onPress={() => setAdding(true)} />
      </View>
      <Modal visible={adding} transparent animationType="fade" onRequestClose={closeAdd}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 20, gap: 14 }}>
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 20, fontWeight: '700' }}>New room</Text>
            <TextInput accessibilityLabel="Room name" autoFocus style={{ height: 50, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg, color: C.text, fontSize: 16, paddingHorizontal: 16 }} placeholder="What is this room for?" placeholderTextColor={C.hint} value={name} onChangeText={(v) => { setName(v); setAddErr(''); }} onSubmitEditing={create} returnKeyType="done" maxLength={80} />
            <ErrorText>{addErr}</ErrorText>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="Cancel" kind="plain" onPress={closeAdd} style={{ flex: 1 }} />
              <Button title="Create" onPress={create} disabled={!name.trim()} style={{ flex: 1 }} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <SideMenu mode="pro" open={menu} onClose={() => setMenu(false)} />
    </View>
  );
}
