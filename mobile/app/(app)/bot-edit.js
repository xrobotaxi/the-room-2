// Build a bot: the person names it, says what it is for, picks a tone, and adds their own rules. Optional: a welcome line and
// up to three starter prompts. The bot is the same AI with these settings added to its instructions, in its own chat.
import { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, KeyboardAvoidingView, Platform, Alert, ActivityIndicator } from 'react-native';
import { useRouter, useLocalSearchParams, useNavigation, usePreventRemove } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get, post, del } from '../../lib/api';
import { C } from '../../lib/theme';
import { Icon, IconButton, Button, Glow, ErrorText, barTop } from '../../components/ui';

const TONES = ['Friendly', 'Professional', 'Short and direct', 'Patient teacher', 'Funny'];
// Ideas to start from, so the page is never blank. Each fills the form; the person can change every word.
const IDEAS = [
  { name: 'Meal Bot', purpose: 'Plans simple dinners for my family for the week and writes the shopping list.', tone: 'Friendly', rules: 'Keep every meal under 30 minutes. Always ask about allergies first.', hello: 'How many people are you cooking for this week, and is there anything nobody eats?', starters: ['Plan five dinners', 'Make my shopping list', 'What can I cook with chicken and rice?'] },
  { name: 'Interview Bot', purpose: 'Helps me practice for job interviews by asking questions one at a time and telling me how to improve my answers.', tone: 'Professional', rules: 'Ask one question at a time. Be honest about weak answers.', hello: 'Which job are you interviewing for? I will ask the questions they are likely to ask.', starters: ['Start a practice interview', 'Help me answer "tell me about yourself"', 'Questions I should ask them'] },
  { name: 'Money Bot', purpose: 'Helps me build a monthly budget and find places to cut spending.', tone: 'Short and direct', rules: 'Do not give investment advice. Use simple tables.', hello: 'Tell me what comes in each month and your biggest bills, and I will lay out a budget.', starters: ['Build my monthly budget', 'Where can I cut back?', 'Plan to pay off a card'] },
];

function Field({ label, hint, value, onChangeText, max, lines = 1, placeholder, bad }) {
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{label}</Text><Text style={{ color: C.mute, fontSize: 12 }}>{value.length}/{max}</Text>
      </View>
      {hint ? <Text style={{ color: C.mute, fontSize: 13, lineHeight: 18 }}>{hint}</Text> : null}
      <TextInput value={value} onChangeText={(v) => onChangeText(v.slice(0, max))} placeholder={placeholder} placeholderTextColor={C.hint} multiline={lines > 1} accessibilityLabel={label}
        style={{ color: C.text, fontSize: 16, lineHeight: 22, minHeight: lines > 1 ? 22 * lines + 24 : 50, textAlignVertical: 'top', backgroundColor: C.card, borderWidth: 1, borderColor: bad ? C.danger : C.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 }} />
      <ErrorText>{bad}</ErrorText>
    </View>);
}

export default function BotEdit() {
  const router = useRouter(); const pad = useSafeAreaInsets(); const { id } = useLocalSearchParams();
  const botId = typeof id === 'string' && id ? id : null; const [tries, setTries] = useState(0);
  const [name, setName] = useState(''); const [purpose, setPurpose] = useState(''); const [tone, setTone] = useState(''); const [rules, setRules] = useState('');
  const [hello, setHello] = useState(''); const [starters, setStarters] = useState(['', '', '']);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [ready, setReady] = useState(!botId);
  const [bad, setBad] = useState({}); const scroll = useRef(null); const nav = useNavigation();
  // What the form held when it was last loaded, filled from an idea or saved. Anything different is the person's own typing, so it is not thrown away without asking.
  const now = JSON.stringify([name, purpose, tone, rules, hello, starters]); const [saved, setSaved] = useState(JSON.stringify(['', '', '', '', '', ['', '', '']]));
  const changed = ready && now !== saved; const [leave, setLeave] = useState(null); // leave: where to go once the form may close
  usePreventRemove(changed && !leave, ({ data }) => Alert.alert(botId ? 'Leave without saving?' : 'Leave this bot?', botId ? 'Your changes to this bot will be lost.' : 'What you wrote will be lost.', [
    { text: 'Keep editing', style: 'cancel' }, { text: 'Leave', style: 'destructive', onPress: () => setLeave(() => () => nav.dispatch(data.action)) }]));
  useEffect(() => { if (leave) leave(); }, [leave]);
  const fill = (b) => {
    const s = [0, 1, 2].map((i) => b.starters?.[i] || ''); setBad({}); setErr('');
    setName(b.name || ''); setPurpose(b.purpose || ''); setTone(b.tone || ''); setRules(b.rules || ''); setHello(b.hello || ''); setStarters(s);
    setSaved(JSON.stringify([b.name || '', b.purpose || '', b.tone || '', b.rules || '', b.hello || '', s]));
  };
  const useIdea = (x) => (changed ? Alert.alert(`Use ${x.name}?`, 'It replaces what you wrote in this form.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Replace', style: 'destructive', onPress: () => fill(x) }]) : fill(x));
  useEffect(() => { if (!botId) return; (async () => { try { fill((await get('/plus/bots/' + botId)).bot); setReady(true); } catch (e) { setErr(e.message); } })(); }, [botId, tries]);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/bots'));
  const save = async () => {
    const b = { name: name.trim().length < 2 ? 'Give the bot a name of at least 2 letters.' : '', purpose: purpose.trim().length < 10 ? 'Say what the bot is for, in a sentence or two.' : '' };
    setBad(b); setErr('');
    if (b.name || b.purpose) return scroll.current?.scrollTo({ y: 0, animated: true }); // both boxes are at the top, the button is at the bottom
    setBusy(true);
    try {
      const r = await post('/plus/bots' + (botId ? '/' + botId : ''), { name, purpose, tone, rules, hello, starters });
      const to = { pathname: '/plus', params: { bot: r.bot.id } }; // read here, inside the try
      setLeave(() => () => router.replace(to));
    } catch (e) { setErr(e.message); setBusy(false); }
  };
  const remove = () => Alert.alert(`Delete ${name || 'this bot'}?`, 'The bot and its chat are removed. This cannot be undone.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => { try { await del('/plus/bots/' + botId); setLeave(() => () => router.replace('/bots')); } catch (e) { setErr(e.message); } } }]);
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <Glow />
      <View style={{ paddingTop: barTop(pad), paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="back" label="Back to bots" round onPress={back} />
        {botId ? <IconButton icon="trash" label="Delete this bot" round onPress={remove} /> : <View style={{ width: 44 }} />}
      </View>
      {!ready ? <View style={{ padding: 24, gap: 14 }}>{err ? <><ErrorText>{err}</ErrorText><Button title="Try again" kind="plain" onPress={() => { setErr(''); setTries(tries + 1); }} /></> : <ActivityIndicator color={C.accent} />}</View> : (
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: pad.bottom + 28, gap: 18 }}>
          <View style={{ gap: 2 }}>
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 30, fontWeight: '700', letterSpacing: -0.4 }}>{botId ? 'Edit your bot' : 'Build a bot'}</Text>
            <Text style={{ color: C.mute, fontSize: 15, lineHeight: 21 }}>Tell it what to do and how to behave. It gets its own chat.</Text>
          </View>
          {!botId ? (
            <View style={{ gap: 8 }}>
              <Text style={{ color: C.mute, fontSize: 13 }}>Start from an idea</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {IDEAS.map((x) => (
                  <Pressable key={x.name} onPress={() => useIdea(x)} accessibilityRole="button" accessibilityLabel={`Fill in the form for a ${x.name}`}
                    style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, justifyContent: 'center' }}>
                    <Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }}>{x.name}</Text>
                  </Pressable>))}
              </View>
            </View>) : null}
          <Field label="Name" bad={bad.name} value={name} onChangeText={(v) => { setName(v); setBad((b) => ({ ...b, name: '' })); }} max={30} placeholder="Gym Bot" />
          <Field label="What is it for?" hint="One or two sentences. This is the main thing the bot goes by." bad={bad.purpose} value={purpose} onChangeText={(v) => { setPurpose(v); setBad((b) => ({ ...b, purpose: '' })); }} max={1200} lines={3} placeholder="Plans my workouts for the week around my schedule." />
          <View style={{ gap: 8 }}>
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>How should it talk?</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {TONES.map((t) => { const on = tone === t; return (
                <Pressable key={t} onPress={() => setTone(on ? '' : t)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                  style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: on ? C.accent : C.line, backgroundColor: on ? C.accent : C.card, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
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
              <TextInput key={i} value={starters[i]} onChangeText={(v) => setStarters((s) => s.map((x, j) => (j === i ? v.slice(0, 80) : x)))} placeholder={['Plan my week', 'Leg day', 'A quick 15-minute workout'][i]} placeholderTextColor={C.hint} accessibilityLabel={`Starter prompt ${i + 1}`}
                style={{ color: C.text, fontSize: 15, minHeight: 48, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14 }} />))}
          </View>
          <Text style={{ color: C.mute, fontSize: 13, lineHeight: 18 }}>Your rules shape the bot. They cannot switch off 2Bot2's own safety rules.</Text>
          <ErrorText>{err}</ErrorText>
          <Button title={busy ? 'Saving' : botId ? 'Save changes' : 'Create bot'} onPress={save} disabled={busy} style={{ borderRadius: 27, minHeight: 54 }} />
        </ScrollView>)}
    </KeyboardAvoidingView>
  );
}
