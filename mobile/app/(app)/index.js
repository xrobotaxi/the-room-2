import { useCallback, useState } from 'react';
import { View, Text, FlatList, Pressable, TextInput, RefreshControl } from 'react-native';
import { useRouter, useFocusEffect, Stack } from 'expo-router';
import { get, post } from '../../lib/api';
import { C } from '../../lib/theme';

export default function Rooms() {
  const router = useRouter();
  const [rooms, setRooms] = useState([]); const [busy, setBusy] = useState(false); const [name, setName] = useState(''); const [err, setErr] = useState('');
  const load = useCallback(async () => { setBusy(true); try { setRooms((await get('/rooms')).rooms || []); setErr(''); } catch (e) { setErr(e.message); } finally { setBusy(false); } }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const create = async () => { if (!name.trim()) return; try { const r = await post('/rooms', { name: name.trim() }); setName(''); router.push(`/room/${r.room.id}`); } catch (e) { setErr(e.message); } };
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Stack.Screen options={{ headerRight: () => <Pressable onPress={() => router.push('/settings')}><Text style={{ color: C.accent, fontSize: 16 }}>Settings</Text></Pressable> }} />
      <View style={{ flexDirection: 'row', gap: 8, padding: 14 }}>
        <TextInput style={{ flex: 1, backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 10, color: C.text, padding: 12 }} placeholder="New room name" placeholderTextColor={C.mute} value={name} onChangeText={setName} onSubmitEditing={create} />
        <Pressable onPress={create} style={{ backgroundColor: C.accent, borderRadius: 10, paddingHorizontal: 16, justifyContent: 'center' }}><Text style={{ color: '#fff', fontWeight: '600' }}>Create</Text></Pressable>
      </View>
      {!!err && <Text style={{ color: C.danger, paddingHorizontal: 14 }}>{err}</Text>}
      <FlatList data={rooms} keyExtractor={(r) => r.id} refreshControl={<RefreshControl refreshing={busy} onRefresh={load} tintColor={C.accent} />}
        ListEmptyComponent={!busy && <Text style={{ color: C.mute, textAlign: 'center', marginTop: 40 }}>No rooms yet. Create one above.</Text>}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`/room/${item.id}`)} style={{ marginHorizontal: 14, marginBottom: 10, padding: 16, backgroundColor: C.card, borderRadius: 12, borderColor: C.line, borderWidth: 1 }}>
            <Text style={{ color: C.text, fontSize: 17, fontWeight: '600' }}>{item.name}</Text>
            {!!item.role && <Text style={{ color: C.mute, marginTop: 4 }}>{item.role === 'owner' ? 'Your room' : 'Shared with you'}</Text>}
          </Pressable>
        )} />
    </View>
  );
}
