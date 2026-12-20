// Build a bot: the person names it, says what it is for, picks a tone, and adds their own rules. Optional: a welcome line and
// up to three starter prompts. The bot is the same AI with these settings added to its instructions, in its own chat.
import { useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, KeyboardAvoidingView, Platform, Alert, ActivityIndicator } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get, post, del } from '../../lib/api';
import { C } from '../../lib/theme';
import { Icon, IconButton, Button, ErrorText } from '../../components/ui';

const TONES = ['Friendly', 'Professional', 'Short and direct', 'Patient teacher', 'Funny'];
// Ideas to start from, so the page is never blank. Each fills the form; the person can change every word.
const IDEAS = [
  { name: 'Meal Bot', purpose: 'Plans simple dinners for my family for the week and writes the shopping list.', tone: 'Friendly', rules: 'Keep every meal under 30 minutes. Always ask about allergies first.', hello: 'How many people are you cooking for this week, and is there anything nobody eats?', starters: ['Plan five dinners', 'Make my shopping list', 'What can I cook with chicken and rice?'] },
  { name: 'Interview Bot', purpose: 'Helps me practice for job interviews by asking questions one at a time and telling me how to improve my answers.', tone: 'Professional', rules: 'Ask one question at a time. Be honest about weak answers.', hello: 'Which job are you interviewing for? I will ask the questions they are likely to ask.', starters: ['Start a practice interview', 'Help me answer "tell me about yourself"', 'Questions I should ask them'] },
  { name: 'Money Bot', purpose: 'Helps me build a monthly budget and find places to cut spending.', tone: 'Short and direct', rules: 'Do not give investment advice. Use simple tables.', hello: 'Tell me what comes in each month and your biggest bills, and I will lay out a budget.', starters: ['Build my monthly budget', 'Where can I cut back?', 'Plan to pay off a card'] },
];

function Field({ label, hint, value, onChangeText, max, lines = 1, placeholder }) {
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{label}</Text><Text style={{ color: C.mute, fontSize: 12 }}>{value.length}/{max}</Text>
      </View>
      {hint ? <Text style={{ color: C.mute, fontSize: 13, lineHeight: 18 }}>{hint}</Text> : null}
      <TextInput value={value} onChangeText={(v) => onChangeText(v.slice(0, max))} placeholder={placeholder} placeholderTextColor={C.mute} multiline={lines > 1} accessibilityLabel={label}
        style={{ color: C.text, fontSize: 16, lineHeight: 22, minHeight: lines > 1 ? 22 * lines + 24 : 50, textAlignVertical: 'top', backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 }} />
    </View>);
}

export default function BotEdit() {
  const router = useRouter(); const pad = useSafeAreaInsets(); const { id } = useLocalSearchParams();
  const botId = typeof id === 'string' && id ? id : null;
  const [name, setName] = useState(''); const [purpose, setPurpose] = useState(''); const [tone, setTone] = useState(''); const [rules, setRules] = useState('');
  const [hello, setHello] = useState(''); const [starters, setStarters] = useState(['', '', '']);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [ready, setReady] = useState(!botId);
  const fill = (b) => { setName(b.name || ''); setPurpose(b.purpose || ''); setTone(b.tone || ''); setRules(b.rules || ''); setHello(b.hello || ''); setStarters([0, 1, 2].map((i) => b.starters?.[i] || '')); };
  useEffect(() => { if (!botId) return; (async () => { try { fill((await get('/plus/bots/' + botId)).bot); } catch (e) { setErr(e.message); } setReady(true); })(); }, [botId]);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/bots'));
  const save = async () => {
    if (name.trim().length < 2) return setErr('Give the bot a name.');
    if (purpose.trim().length < 10) return setErr('Say what the bot is for, in a sentence or two.');
    setBusy(true); setErr('');
    try {
      const r = await post('/plus/bots' + (botId ? '/' + botId : ''), { name, purpose, tone, rules, hello, starters });
      router.replace({ pathname: '/plus', params: { bot: r.bot.id } });
    } catch (e) { setErr(e.message); setBusy(false); }
  };
  const remove = () => Alert.alert(`Delete ${name || 'this bot'}?`, 'The bot and its chat are removed. This cannot be undone.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => { try { await del('/plus/bots/' + botId); router.replace('/bots'); } catch (e) { setErr(e.message); } } }]);
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingTop: pad.top + 4, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="back" label="Back to bots" round onPress={back} />
        {botId ? <IconButton icon="trash" label="Delete this bot" round onPress={remove} /> : <View style={{ width: 44 }} />}
      </View>
      {!ready ? <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} /> : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: pad.bottom + 28, gap: 18 }}>
          <View style={{ gap: 2 }}>
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 30, fontWeight: '700', letterSpacing: -0.4 }}>{botId ? 'Edit your bot' : 'Build a bot'}</Text>
            <Text style={{ color: C.mute, fontSize: 15, lineHeight: 21 }}>Tell it what to do and how to behave. It gets its own chat.</Text>
          </View>
          {!botId ? (
            <View style={{ gap: 8 }}>
              <Text style={{ color: C.mute, fontSize: 13 }}>Start from an idea</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {IDEAS.map((x) => (
                  <Pressable key={x.name} onPress={() => fill(x)} accessibilityRole="button" accessibilityLabel={`Fill in the form for a ${x.name}`}
                    style={{ height: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, justifyContent: 'center' }}>
                    <Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }}>{x.name}</Text>
                  </Pressable>))}
              </View>
            </View>) : null}
          <Field label="Name" value={name} onChangeText={setName} max={30} placeholder="Gym Bot" />
          <Field label="What is it for?" hint="One or two sentences. This is the main thing the bot goes by." value={purpose} onChangeText={setPurpose} max={1200} lines={3} placeholder="Plans my workouts for the week around my schedule." />
          <View style={{ gap: 8 }}>
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>How should it talk?</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {TONES.map((t) => { const on = tone === t; return (
                <Pressable key={t} onPress={() => setTone(on ? '' : t)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                  style={{ height: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent : C.card, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {on ? <Icon name="check" size={15} color={C.onAccent} /> : null}<Text style={{ color: on ? C.onAccent : C.text, fontSize: 14, fontWeight: '600' }}>{t}</Text>
                </Pressable>); })}
            </View>
          </View>
          <Field label="Rules it must follow" hint="Things it should always or never do. Optional." value={rules} onChangeText={setRules} max={1200} lines={3} placeholder="Never suggest more than 45 minutes. Always ask how I feel first." />
          <Field label="Welcome line" hint="The first thing it says in a new chat. Optional." value={hello} onChangeText={setHello} max={300} lines={2} placeholder="Ready to train? Tell me how many days you have this week." />
          <View style={{ gap: 8 }}>
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Starter prompts</Text>
            <Text style={{ color: C.mute, fontSize: 13 }}>Up to three buttons shown in a new chat. Optional.</Text>
            {[0, 1, 2].map((i) => (
              <TextInput key={i} value={starters[i]} onChangeText={(v) => setStarters((s) => s.map((x, j) => (j === i ? v.slice(0, 80) : x)))} placeholder={['Plan my week', 'Leg day', 'A quick 15-minute workout'][i]} placeholderTextColor={C.mute} accessibilityLabel={`Starter prompt ${i + 1}`}
                style={{ color: C.text, fontSize: 15, minHeight: 48, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14 }} />))}
          </View>
          <Text style={{ color: C.mute, fontSize: 13, lineHeight: 18 }}>Your rules shape the bot. They cannot switch off 2Bot2's own safety rules.</Text>
          <ErrorText>{err}</ErrorText>
          <Button title={busy ? 'Saving' : botId ? 'Save changes' : 'Create bot'} onPress={save} disabled={busy} style={{ borderRadius: 27, minHeight: 54 }} />
        </ScrollView>)}
    </KeyboardAvoidingView>
  );
}
