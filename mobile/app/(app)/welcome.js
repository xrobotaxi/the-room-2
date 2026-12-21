// The welcome a new person sees once (testing accounts first): what 2Bot2 is, a choice between one AI (Plus) and a team of AIs (Pro),
// and the plan screen. Nothing is charged in a test build: the plan screen says so, and its button goes straight on.
import { useEffect, useState } from 'react';
import { View, Text, Pressable, ScrollView, Linking, Alert } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from '../../lib/theme';
import { SITE, get } from '../../lib/api';
import { Button, Icon } from '../../components/ui';
import { useSession } from '../../lib/session';
import { SKU, loadPlans, buy, restore } from '../../lib/purchases';
import { PRICE, PLUS_FEATURES, PRO_FEATURES, PRO_AIS, PLUS_FALLBACK, setMode, setWelcome } from '../../lib/plus';

const H = () => ({ color: C.text, fontWeight: '700', letterSpacing: -0.4 }); // read when drawn, so it follows the theme
// The step dots. Each one is a button: tap an earlier dot to go back, a later one to go forward.
const Dots = ({ n, k, go }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'center' }}>
    {Array.from({ length: n }, (_, i) => (
      <Pressable key={i} onPress={() => i !== k && go(i)} accessibilityRole="button" accessibilityLabel={`Step ${i + 1} of ${n}`} accessibilityState={{ selected: i === k }} hitSlop={8}
        style={{ height: 32, paddingHorizontal: 4, justifyContent: 'center' }}>
        <View style={{ width: i === k ? 22 : 8, height: 8, borderRadius: 4, backgroundColor: i === k ? C.text : C.line }} />
      </Pressable>))}
  </View>);
// The AI companies, as small labels.
const Chips = ({ names, more }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
    {names.map((n) => <Text key={n} maxFontSizeMultiplier={1.3} style={{ color: C.text, fontSize: 12, fontWeight: '600', paddingVertical: 5, paddingHorizontal: 10, borderRadius: 12, overflow: 'hidden', backgroundColor: C.bg, borderWidth: 1, borderColor: C.line }}>{n}</Text>)}
    {more ? <Text maxFontSizeMultiplier={1.3} style={{ color: C.mute, fontSize: 12, paddingVertical: 5, paddingHorizontal: 4 }}>{more}</Text> : null}
  </View>);
const Bubble = ({ who, color, text, mine }) => (
  <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%', backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 18, paddingVertical: 11, paddingHorizontal: 14, gap: 4 }}>
    <Text maxFontSizeMultiplier={1.15} style={{ color, fontSize: 12, fontWeight: '600' }}>{who}</Text><Text maxFontSizeMultiplier={1.15} style={{ color: C.text, fontSize: 14, lineHeight: 20 }}>{text}</Text>
  </View>);
const Tick = ({ children, dim }) => (
  <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><Icon name="check" size={17} color={dim ? C.mute : C.good} /><Text style={{ flex: 1, color: dim ? C.mute : C.text, fontSize: 15, lineHeight: 21 }}>{children}</Text></View>);

function PathCard({ title, tag, line, items, chips, more, on, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${title}, ${tag}. ${line}`}
      style={{ backgroundColor: C.card, borderWidth: on ? 2 : 1, borderColor: on ? C.accent : C.line, borderRadius: 20, padding: on ? 17 : 18, gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={[H(), { fontSize: 20 }]}>{title}</Text>
        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '600', paddingVertical: 4, paddingHorizontal: 10, borderRadius: 10, overflow: 'hidden', backgroundColor: on ? C.accent : C.bg, borderWidth: 1, borderColor: on ? C.accent : C.line }}>{tag}</Text>
      </View>
      <Text style={{ color: C.text, fontSize: 14, lineHeight: 20 }}>{line}</Text>
      {chips ? <Chips names={chips} more={more} /> : null}
      {items.map((x) => <Tick key={x} dim>{x}</Tick>)}
    </Pressable>);
}

export default function Welcome() {
  const router = useRouter(); const pad = useSafeAreaInsets();
  const { plans } = useLocalSearchParams(); // opened from Settings: straight to the plans, and Back returns there
  const [step, setStep] = useState(plans ? 2 : 0); const [pick, setPick] = useState('plus');
  // The companies and models Plus has right now, so the screens list them all.
  const [cat, setCat] = useState(null);
  useEffect(() => { get('/plus/models').then(setCat).catch(() => setCat(null)); }, []);
  const companies = cat?.companies?.length ? cat.companies : PLUS_FALLBACK;
  const modelCount = cat?.models?.length || 0;
  const plus = pick === 'plus';
  const { user, setUser } = useSession();
  // The real prices from the App Store, when the subscriptions exist there; the draft prices until then.
  const [store, setStore] = useState({}); const [yearly, setYearly] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { loadPlans().then(setStore); }, []);
  const go = async () => { await setMode(pick); await setWelcome(true); router.replace(plus ? '/plus?tips=1' : '/'); };
  const sku = plus ? (yearly ? SKU.plusYear : SKU.plusWeek) : SKU.proWeek;
  const start = async () => {
    setErr('');
    // Subscriptions not in the App Store yet: testing accounts carry on without paying; nobody else gets in.
    if (!store[sku]) { if (user?.beta) return go(); return setErr('Subscriptions are not available yet. Please try again soon.'); }
    setBusy(true);
    try { const u = await buy(sku); if (u) { setUser(u); await go(); } }
    catch (e) { setErr(e.message || 'The purchase did not go through.'); }
    setBusy(false);
  };
  const doRestore = async () => {
    setErr(''); setBusy(true);
    try { const u = await restore(); if (u?.app_plan && u.app_plan !== 'free') { setUser(u); await setMode(u.app_plan === 'pro' ? pick : 'plus'); await setWelcome(true); router.replace(u.app_plan === 'pro' && !plus ? '/' : '/plus'); } else Alert.alert('Nothing to restore', 'No active 2Bot2 subscription was found for this Apple ID.'); }
    catch (e) { setErr(e.message || 'Restore did not work.'); }
    setBusy(false);
  };
  const frame = { flex: 1, backgroundColor: C.bg, paddingTop: pad.top + 18, paddingBottom: pad.bottom + 16, paddingHorizontal: 22 };

  if (step === 0) return (
    <View style={[frame, { paddingTop: pad.top + 6, gap: 18 }]}>
      <Text maxFontSizeMultiplier={1.2} style={[H(), { fontSize: 22 }]}>2Bot2</Text>
      <View style={{ flex: 1, justifyContent: 'flex-start', paddingTop: 4, gap: 12, overflow: 'hidden' }}>
        <Bubble mine who="You" color={C.me} text="Plan a 3-day trip to Lisbon for two." />
        <Bubble who="Fast model" color={C.who[0]} text="Day 1: Alfama and the castle. Day 2: Belem and the riverfront. Day 3: a day trip to Sintra." />
        <Bubble who="A second AI" color={C.who[1]} text="Want it by budget? I can add prices, walking times and where to eat." />
      </View>
      <View style={{ gap: 10 }}>
        <Text accessibilityRole="header" maxFontSizeMultiplier={1.25} style={[H(), { fontSize: 36, lineHeight: 40 }]}>Every top AI.{'\n'}One app.</Text>
        <Text style={{ color: C.mute, fontSize: 16, lineHeight: 23 }}>Pick a model and start talking. Bring in a whole team of AIs when you are ready.</Text>
      </View>
      <Dots n={3} k={0} go={setStep} />
      <Button title="Get started" onPress={() => setStep(1)} style={{ borderRadius: 27, minHeight: 54 }} />
    </View>);

  if (step === 1) return (
    <View style={[frame, { gap: 16 }]}>
      <Text accessibilityRole="header" style={[H(), { fontSize: 30, lineHeight: 34 }]}>How do you want to use AI?</Text>
      <Text style={{ color: C.mute, fontSize: 15 }}>You can switch later.</Text>
      <ScrollView contentContainerStyle={{ gap: 14 }} accessibilityRole="radiogroup">
        <PathCard title="Just one AI" tag="Plus" on={plus} onPress={() => setPick('plus')} line="Pick a company, pick its model, and start talking. Nothing to set up."
          chips={companies} more={modelCount ? `${modelCount} models` : ''} items={['Fast, mid or top model, your choice', 'Ready-made bots, or build your own', 'Sharpen my idea']} />
        <PathCard title="A team of AIs" tag="Pro" on={!plus} onPress={() => setPick('pro')} line="Mix AIs from different companies in one chat, working together."
          chips={PRO_AIS} more="and more" items={PRO_FEATURES} />
      </ScrollView>
      <Dots n={3} k={1} go={setStep} />
      <Button title="Continue" onPress={() => setStep(2)} style={{ borderRadius: 27, minHeight: 54 }} />
    </View>);

  // The plan screen. The price that is billed is the largest text on it; the trial is the same size, never larger.
  const price = store[plus ? SKU.plusWeek : SKU.proWeek]?.price || (plus ? PRICE.plusWeek : PRICE.proWeek);
  const yearPrice = store[SKU.plusYear]?.price || PRICE.plusYear;
  const live = Boolean(store[sku]);
  return (
    <View style={[frame, { gap: 13 }]}>
      <Pressable onPress={() => (plans && router.canGoBack() ? router.back() : setStep(1))} accessibilityRole="button" accessibilityLabel="Back" hitSlop={6} style={{ width: 44, height: 44, marginLeft: -10, marginTop: -8, marginBottom: -10, alignItems: 'center', justifyContent: 'center' }}><Icon name="back" color={C.mute} /></Pressable>
      <View style={{ alignItems: 'center', gap: 2 }}>
        <Text accessibilityRole="header" style={[H(), { fontSize: 31 }]}>{plus ? '2Bot2 Plus' : '2Bot2 Pro'}</Text>
        <Text style={{ color: C.mute, fontSize: 15 }}>{plus ? 'The top AI models in one place' : 'A team of AIs in one chat'}</Text>
      </View>
      <ScrollView contentContainerStyle={{ gap: 13 }}>
        <View style={{ gap: 9, paddingHorizontal: 6, paddingVertical: 4 }}>
          {plus ? <Tick>{`${companies.length} AI companies${modelCount ? `, ${modelCount} models` : ''} in one list`}</Tick> : null}
          {(plus ? PLUS_FEATURES : PRO_FEATURES).map((x) => <Tick key={x}>{x}</Tick>)}
        </View>
        <View style={{ paddingHorizontal: 6 }}><Chips names={plus ? companies : PRO_AIS} more={plus ? '' : 'and more'} /></View>
        {plus && cat?.soon?.length ? <Text style={{ color: C.mute, fontSize: 12, paddingHorizontal: 6 }}>Coming soon: {cat.soon.join(', ')}</Text> : null}
        <Pressable onPress={() => setYearly(false)} accessibilityRole="radio" accessibilityState={{ checked: !yearly }} accessibilityLabel={`3-day free trial, then ${price} per week`}
          style={{ backgroundColor: C.card, borderWidth: 2, borderColor: !yearly ? C.accent : C.line, borderRadius: 18, paddingVertical: 13, paddingHorizontal: 16, gap: 2 }}>
          <Text style={[H(), { fontSize: 23 }]}>3-day free trial</Text>
          <Text style={[H(), { fontSize: 23 }]}>then {price} per week</Text>
        </Pressable>
        {plus ? <Pressable onPress={() => setYearly(true)} accessibilityRole="radio" accessibilityState={{ checked: yearly }} accessibilityLabel={`${yearPrice} per year, billed once a year, no trial`}
          style={{ backgroundColor: C.card, borderWidth: 2, borderColor: yearly ? C.accent : C.line, borderRadius: 18, paddingVertical: 13, paddingHorizontal: 16 }}>
          <Text style={[H(), { fontSize: 23 }]}>{yearPrice} per year</Text><Text style={{ color: C.mute, fontSize: 13 }}>billed once a year, no trial</Text>
        </Pressable> : null}
        {live ? null : <Text style={{ color: C.who[2], fontSize: 13, lineHeight: 18, textAlign: 'center' }}>Test build: nothing is charged, and these prices are drafts.</Text>}
        {err ? <Text accessibilityLiveRegion="polite" style={{ color: C.danger, fontSize: 14, textAlign: 'center' }}>{err}</Text> : null}
      </ScrollView>
      <Dots n={3} k={2} go={setStep} />
      <Button title={busy ? 'One moment…' : yearly && plus ? `Subscribe for ${yearPrice} a year` : 'Start 3-day trial'} onPress={start} disabled={busy} style={{ borderRadius: 27, minHeight: 54 }} />
      <Text style={{ color: C.mute, fontSize: 12, lineHeight: 17, textAlign: 'center' }}>{yearly && plus ? `${yearPrice} every year until you cancel.` : `3 days free, then ${price} every week until you cancel.`} Cancel anytime in Settings, at least a day before renewal.</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 22 }}>
        {[['Restore', doRestore], ['Terms of Use', () => Linking.openURL(SITE + '/terms')], ['Privacy Policy', () => Linking.openURL(SITE + '/privacy')]].map(([t, go]) => (
          <Pressable key={t} onPress={go} accessibilityRole="link" hitSlop={10}><Text style={{ color: C.mute, fontSize: 12, textDecorationLine: 'underline' }}>{t}</Text></Pressable>))}
      </View>
    </View>);
}
