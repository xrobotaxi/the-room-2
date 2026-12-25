// Chat history: every Plus chat, newest first, named by its first message. Search looks inside the messages.
// Tap a chat to open it; the bin deletes it.
import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, FlatList, Alert, ActivityIndicator } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get, post, del } from '../../lib/api';
import { C } from '../../lib/theme';
import { when } from '../../lib/rooms';
import { Icon, IconButton, Button, Glow, ErrorText, barTop } from '../../components/ui';

export default function Chats() {
  const router = useRouter(); const pad = useSafeAreaInsets();
  const [chats, setChats] = useState(null); const [q, setQ] = useState(''); const [err, setErr] = useState('');
  const load = useCallback(async (term) => {
    try { setChats((await get('/plus/chats' + (term ? '?q=' + encodeURIComponent(term) : ''))).chats || []); setErr(''); }
    catch (e) { setErr(e.message); } // the list stays as it was: a failed load must not read as "No chats yet"
  }, []);
  useFocusEffect(useCallback(() => { load(q.trim()); }, [])); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => load(q.trim()), 300); return () => clearTimeout(t); }, [q, load]);
  const openChat = (c) => router.replace({ pathname: '/plus', params: { chat: c.id, ...(c.bot ? { bot: c.bot.id } : {}) } });
  const fresh = async () => { try { const r = await post('/plus/new', {}); router.replace({ pathname: '/plus', params: { chat: r.room_id } }); } catch (e) { setErr(e.message); } };
  const remove = (c) => Alert.alert('Delete this chat?', `"${c.title}" and everything in it is removed. This cannot be undone.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => { try { await del('/plus/chats/' + c.id); setChats((x) => (x || []).filter((y) => y.id !== c.id)); } catch (e) { setErr(e.message); } } }]);
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Glow />
      <View style={{ paddingTop: barTop(pad), paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <IconButton icon="back" label="Back to the chat" round onPress={() => (router.canGoBack() ? router.back() : router.replace('/plus'))} />
        <Text accessibilityRole="header" style={{ flex: 1, color: C.text, fontSize: 24, fontWeight: '700', letterSpacing: -0.3 }}>Chat history</Text>
      </View>
      <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
        <TextInput value={q} onChangeText={setQ} placeholder="Search your chats" placeholderTextColor={C.hint} autoCorrect={false} accessibilityLabel="Search your chats" clearButtonMode="while-editing"
          style={{ height: 46, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, color: C.text, fontSize: 16, paddingHorizontal: 14 }} />
        <ErrorText>{err}</ErrorText>
      </View>
      {chats === null ? <View style={{ flex: 1, padding: 24 }}>{err ? <Button title="Try again" kind="plain" onPress={() => load(q.trim())} /> : <ActivityIndicator color={C.accent} />}</View> : (
        <FlatList data={chats} keyExtractor={(c) => c.id} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 16, gap: 8 }}
          ListEmptyComponent={<Text style={{ color: C.mute, textAlign: 'center', marginTop: 40, fontSize: 15, lineHeight: 21 }}>{q.trim() ? 'No chat mentions that.' : 'No chats yet. Start one and it will show up here.'}</Text>}
          renderItem={({ item: c }) => (
            <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.card }}>
              <Pressable onPress={() => openChat(c)} accessibilityRole="button" accessibilityLabel={`${c.title}${c.bot ? ', ' + c.bot.name : ''}, ${when(c.at)}`} style={{ flex: 1, minWidth: 0, paddingVertical: 12, paddingLeft: 14, gap: 3 }}>
                <Text numberOfLines={1} style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{c.title}</Text>
                {c.snippet ? <Text numberOfLines={2} style={{ color: C.mute, fontSize: 13, lineHeight: 18 }}>{c.snippet}</Text> : null}
                <Text numberOfLines={1} style={{ color: C.mute, fontSize: 12 }}>{c.bot ? c.bot.name + ' · ' : ''}{when(c.at)}</Text>
              </Pressable>
              <Pressable onPress={() => remove(c)} accessibilityRole="button" accessibilityLabel={`Delete the chat ${c.title}`} hitSlop={6} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="trash" size={18} color={C.mute} />
              </Pressable>
            </View>)} />)}
      <View style={{ paddingHorizontal: 16, paddingBottom: pad.bottom + 12, paddingTop: 8 }}>
        <Button title="New chat" icon="plus" onPress={fresh} style={{ borderRadius: 27, minHeight: 54 }} />
      </View>
    </View>
  );
}
