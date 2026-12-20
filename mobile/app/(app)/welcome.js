// The welcome a new person sees once (testing accounts first): what 2Bot2 is, a choice between one AI (Plus) and a team of AIs (Pro),
// and the plan screen. Nothing is charged in a test build: the plan screen says so, and its button goes straight on.
import { useState } from 'react';
import { View, Text, Pressable, ScrollView, Linking, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from '../../lib/theme';
import { SITE } from '../../lib/api';
import { Button, Icon } from '../../components/ui';
import { PRICE, PLUS_FEATURES, PRO_FEATURES, setMode, setWelcome } from '../../lib/plus';

const H = () => ({ color: C.text, fontWeight: '700', letterSpacing: -0.4 }); // read when drawn, so it follows the theme
const Dots = ({ n, k }) => <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'center' }}>{Array.from({ length: n }, (_, i) => <View key={i} style={{ width: i === k ? 22 : 6, height: 6, borderRadius: 3, backgroundColor: i === k ? C.text : C.line }} />)}</View>;
const Bubble = ({ who, color, text, mine }) => (
  <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%', backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 18, paddingVertical: 11, paddingHorizontal: 14, gap: 4 }}>
    <Text style={{ color, fontSize: 12, fontWeight: '600' }}>{who}</Text><Text style={{ color: C.text, fontSize: 14, lineHeight: 20 }}>{text}</Text>
  </View>);
const Tick = ({ children, dim }) => (
  <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Icon name="check" size={17} color={dim ? C.mute : C.good} /><Text style={{ flex: 1, color: dim ? C.mute : C.text, fontSize: 15, lineHeight: 21 }}>{children}</Text></View>);

function PathCard({ title, tag, line, items, on, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${title}, ${tag}. ${line}`}
      style={{ backgroundColor: C.card, borderWidth: on ? 2 : 1, borderColor: on ? C.accent : C.line, borderRadius: 20, padding: on ? 17 : 18, gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={[H(), { fontSize: 20 }]}>{title}</Text>
        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '600', paddingVertical: 4, paddingHorizontal: 10, borderRadius: 10, overflow: 'hidden', backgroundColor: on ? C.accent : C.bg, borderWidth: 1, borderColor: on ? C.accent : C.line }}>{tag}</Text>
      </View>
      <Text style={{ color: C.text, fontSize: 14, lineHeight: 20 }}>{line}</Text>
      {items.map((x) => <Tick key={x} dim>{x}</Tick>)}
    </Pressable>);
}

export default function Welcome() {
  const router = useRouter(); const pad = useSafeAreaInsets();
  const [step, setStep] = useState(0); const [pick, setPick] = useState('plus');
  const plus = pick === 'plus';
  const start = async () => { await setMode(pick); await setWelcome(true); router.replace(plus ? '/plus?tips=1' : '/'); };
  const frame = { flex: 1, backgroundColor: C.bg, paddingTop: pad.top + 18, paddingBottom: pad.bottom + 16, paddingHorizontal: 22 };

  if (step === 0) return (
    <View style={[frame, { gap: 22 }]}>
      <Text style={[H(), { fontSize: 22 }]}>2Bot2</Text>
      <View style={{ flex: 1, justifyContent: 'center', gap: 12 }}>
        <Bubble mine who="You" color={C.me} text="Plan a 3-day trip to Lisbon for two." />
        <Bubble who="Fast model" color={C.who[0]} text="Day 1: Alfama and the castle. Day 2: Belem and the riverfront. Day 3: a day trip to Sintra." />
        <Bubble who="A second AI" color={C.who[1]} text="Want it by budget? I can add prices, walking times and where to eat." />
      </View>
      <View style={{ gap: 10 }}>
        <Text accessibilityRole="header" style={[H(), { fontSize: 36, lineHeight: 40 }]}>Every top AI.{'\n'}One app.</Text>
        <Text style={{ color: C.mute, fontSize: 16, lineHeight: 23 }}>Pick a model and start talking. Bring in a whole team of AIs when you are ready.</Text>
      </View>
      <Dots n={3} k={0} />
      <Button title="Get started" onPress={() => setStep(1)} style={{ borderRadius: 27, minHeight: 54 }} />
    </View>);

  if (step === 1) return (
    <View style={[frame, { gap: 16 }]}>
      <Text accessibilityRole="header" style={[H(), { fontSize: 30, lineHeight: 34 }]}>How do you want to use AI?</Text>
      <Text style={{ color: C.mute, fontSize: 15 }}>You can switch later.</Text>
      <ScrollView contentContainerStyle={{ gap: 14 }} accessibilityRole="radiogroup">
        <PathCard title="Just one AI" tag="Plus" on={plus} onPress={() => setPick('plus')} line="Pick a model from the list and start talking. Nothing to set up."
          items={['The top models in one list', 'Ready-made bots', 'Sharpen my idea']} />
        <PathCard title="A team of AIs" tag="Pro" on={!plus} onPress={() => setPick('pro')} line="Mix models like ChatGPT, Claude and Gemini in one chat, working together."
          items={['Add more than 15 AIs to one room', 'Connect your own AIs', 'Super Collab, Team Research, Work board', 'Everything in Plus']} />
      </ScrollView>
      <Dots n={3} k={1} />
      <Button title="Continue" onPress={() => setStep(2)} style={{ borderRadius: 27, minHeight: 54 }} />
    </View>);

  // The plan screen. The price that is billed is the largest text on it; the trial is the same size, never larger.
  const price = plus ? PRICE.plusWeek : PRICE.proWeek;
  return (
    <View style={[frame, { gap: 13 }]}>
      <Pressable onPress={() => setStep(1)} accessibilityRole="button" accessibilityLabel="Back" hitSlop={6} style={{ width: 44, height: 44, marginLeft: -10, marginTop: -8, marginBottom: -10, alignItems: 'center', justifyContent: 'center' }}><Icon name="back" color={C.mute} /></Pressable>
      <View style={{ alignItems: 'center', gap: 2 }}>
        <Text accessibilityRole="header" style={[H(), { fontSize: 31 }]}>{plus ? '2Bot2 Plus' : '2Bot2 Pro'}</Text>
        <Text style={{ color: C.mute, fontSize: 15 }}>{plus ? 'The top AI models in one place' : 'A team of AIs in one chat'}</Text>
      </View>
      <ScrollView contentContainerStyle={{ gap: 13 }}>
        <View style={{ gap: 9, paddingHorizontal: 6, paddingVertical: 4 }}>{(plus ? PLUS_FEATURES : PRO_FEATURES).map((x) => <Tick key={x}>{x}</Tick>)}</View>
        <View style={{ backgroundColor: C.card, borderWidth: 2, borderColor: C.accent, borderRadius: 18, paddingVertical: 13, paddingHorizontal: 16, gap: 2 }}>
          <Text style={[H(), { fontSize: 23 }]}>3-day free trial</Text>
          <Text style={[H(), { fontSize: 23 }]}>then {price} per week</Text>
        </View>
        {plus ? <View style={{ backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 18, paddingVertical: 13, paddingHorizontal: 16 }}>
          <Text style={[H(), { fontSize: 23 }]}>{PRICE.plusYear} per year</Text><Text style={{ color: C.mute, fontSize: 13 }}>billed once a year, no trial</Text>
        </View> : null}
        <Text style={{ color: C.who[2], fontSize: 13, lineHeight: 18, textAlign: 'center' }}>Test build: nothing is charged, and these prices are drafts.</Text>
      </ScrollView>
      <Button title="Start 3-day trial" onPress={start} style={{ borderRadius: 27, minHeight: 54 }} />
      <Text style={{ color: C.mute, fontSize: 12, lineHeight: 17, textAlign: 'center' }}>3 days free, then {price} every week until you cancel. Cancel anytime in Settings, at least a day before renewal.</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 22 }}>
        {[['Restore', () => Alert.alert('Not switched on yet', 'Purchases come with the App Store release.')], ['Terms of Use', () => Linking.openURL(SITE + '/terms')], ['Privacy Policy', () => Linking.openURL(SITE + '/privacy')]].map(([t, go]) => (
          <Pressable key={t} onPress={go} accessibilityRole="link" hitSlop={10}><Text style={{ color: C.mute, fontSize: 12, textDecorationLine: 'underline' }}>{t}</Text></Pressable>))}
      </View>
    </View>);
}
