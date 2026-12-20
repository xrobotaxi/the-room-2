// Bots: ready-made helpers on Plus. Each one is the same AI with a short script, a welcome line and starter prompts, in its own chat.
import { useCallback, useState } from 'react';
import { View, Text, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get } from '../../lib/api';
import { C } from '../../lib/theme';
import { Icon, IconButton, ErrorText } from '../../components/ui';

export default function Bots() {
  const router = useRouter(); const pad = useSafeAreaInsets();
  const [bots, setBots] = useState(null); const [mine, setMine] = useState([]); const [err, setErr] = useState('');
  useFocusEffect(useCallback(() => { (async () => { try { const r = await get('/plus'); setBots(r.bots || []); setMine(r.my_bots || []); setErr(''); } catch (e) { setErr(e.message); setBots([]); } })(); }, []));
  const card = { width: '48.5%', minHeight: 116, borderRadius: 18, padding: 14, gap: 6, borderWidth: 1, borderColor: C.line, backgroundColor: C.card };
  const dot = { width: 34, height: 34, borderRadius: 17, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' };
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingTop: pad.top + 4, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="back" label="Back to chat" round onPress={() => (router.canGoBack() ? router.back() : router.replace('/plus'))} />
        <IconButton icon="gear" label="Settings" round onPress={() => router.push('/settings')} />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: pad.bottom + 24, gap: 12 }}>
        <View style={{ gap: 2, paddingHorizontal: 2 }}>
          <Text accessibilityRole="header" style={{ color: C.text, fontSize: 32, fontWeight: '700', letterSpacing: -0.4 }}>Bots</Text>
          <Text style={{ color: C.mute, fontSize: 15 }}>Tap one and start, or build your own.</Text>
        </View>
        <ErrorText>{err}</ErrorText>
        {bots === null ? <ActivityIndicator color={C.accent} /> : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 }}>
            <Pressable onPress={() => router.push('/bot-edit')} accessibilityRole="button" accessibilityLabel="Build a bot. Set one up your way."
              style={[card, { backgroundColor: C.bg, borderStyle: 'dashed' }]}>
              <View style={dot}><Icon name="plus" size={17} /></View>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>Build a bot</Text><Text style={{ color: C.mute, fontSize: 13, lineHeight: 18 }}>Set one up your way.</Text>
            </Pressable>
            {mine.map((b) => (
              <Pressable key={b.id} onPress={() => router.push({ pathname: '/plus', params: { bot: b.id } })} accessibilityRole="button" accessibilityLabel={`${b.name}, a bot you built. ${b.blurb}`} style={[card, { borderColor: C.who[0] }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <View style={dot}><Icon name="bolt" size={17} color={C.who[0]} /></View>
                  <Pressable onPress={() => router.push({ pathname: '/bot-edit', params: { id: b.id } })} accessibilityRole="button" accessibilityLabel={`Edit ${b.name}`} hitSlop={10} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}><Icon name="pen" size={16} color={C.mute} /></Pressable>
                </View>
                <Text numberOfLines={1} style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{b.name}</Text><Text numberOfLines={2} style={{ color: C.mute, fontSize: 13, lineHeight: 18 }}>{b.blurb}</Text>
              </Pressable>))}
            {bots.map((b) => (
              <Pressable key={b.id} onPress={() => router.push({ pathname: '/plus', params: { bot: b.id } })} accessibilityRole="button" accessibilityLabel={`${b.name}. ${b.blurb}`} style={card}>
                <View style={dot}><Icon name={b.icon} size={17} /></View>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{b.name}</Text><Text style={{ color: C.mute, fontSize: 13, lineHeight: 18 }}>{b.blurb}</Text>
              </Pressable>))}
          </View>)}
      </ScrollView>
    </View>
  );
}
