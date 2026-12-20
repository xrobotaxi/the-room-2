// Bots: ready-made helpers on Plus. Each one is the same AI with a short script, a welcome line and starter prompts, in its own chat.
import { useCallback, useState } from 'react';
import { View, Text, Pressable, ScrollView, Alert, ActivityIndicator } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get } from '../../lib/api';
import { C } from '../../lib/theme';
import { Icon, IconButton, ErrorText } from '../../components/ui';

export default function Bots() {
  const router = useRouter(); const pad = useSafeAreaInsets();
  const [bots, setBots] = useState(null); const [err, setErr] = useState('');
  useFocusEffect(useCallback(() => { (async () => { try { setBots((await get('/plus')).bots || []); setErr(''); } catch (e) { setErr(e.message); setBots([]); } })(); }, []));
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
          <Text style={{ color: C.mute, fontSize: 15 }}>Already set up. Tap one and start.</Text>
        </View>
        <ErrorText>{err}</ErrorText>
        {bots === null ? <ActivityIndicator color={C.accent} /> : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 }}>
            <Pressable onPress={() => Alert.alert('Coming next', 'Building your own bot is not in this test build yet.')} accessibilityRole="button" accessibilityLabel="Build a bot. Set one up your way."
              style={[card, { backgroundColor: C.bg, borderStyle: 'dashed' }]}>
              <View style={dot}><Icon name="plus" size={17} /></View>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>Build a bot</Text><Text style={{ color: C.mute, fontSize: 13, lineHeight: 18 }}>Set one up your way.</Text>
            </Pressable>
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
