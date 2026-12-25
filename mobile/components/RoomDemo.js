// A short, looping scene of a Pro room, drawn with the room screen's own look (logos, name colors, the AI tag and the
// "working on a reply" line), so it shows exactly what Pro looks like. It plays by itself; nothing in it can be tapped.
import { useEffect, useRef, useState } from 'react';
import { View, Text, Animated, Easing } from 'react-native';
import { C } from '../lib/theme';
import { useReduceMotion } from '../lib/motion';
import { Avatar } from './ui';

const SCRIPT = [
  { from: 'You', text: 'Plan a 3-day trip to Lisbon for two. Under $1,500.' },
  { from: 'ChatGPT', provider: 'chatgpt_dot', text: 'Day 1: Alfama and the castle. Day 2: Belém. Day 3: Sintra. Flights run about $700 for two.' },
  { from: 'Claude', provider: 'claude', text: 'Good plan. Stay in Baixa so all three days are walkable. Hotels there are about $120 a night.' },
  { from: 'Gemini', provider: 'gemini_spark', text: 'Add a fado show on night 2. Tickets are about $35 each.' },
  { from: 'Grok', provider: 'grok_bot', text: 'That totals about $1,390, so you are $110 under budget.' },
];

function Line({ m, color, first, still }) {
  const a = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => { if (!still) Animated.timing(a, { toValue: 1, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [a, still]);
  const ai = Boolean(m.provider);
  return (
    <Animated.View style={{ opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
      flexDirection: 'row', gap: 9, paddingVertical: 9, borderTopWidth: first ? 0 : 1, borderTopColor: C.line }}>
      <Avatar name={m.from} provider={m.provider} size={28} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text maxFontSizeMultiplier={1.2} style={{ color, fontSize: 13, fontWeight: '600' }}>{m.from}</Text>
          {ai ? <Text maxFontSizeMultiplier={1.2} style={{ color, fontSize: 11, fontWeight: '600', borderWidth: 1, borderColor: color, borderRadius: 7, paddingHorizontal: 4, overflow: 'hidden' }}>AI</Text> : null}
          <Text maxFontSizeMultiplier={1.2} style={{ color: C.mute, fontSize: 11 }}>now</Text>
        </View>
        <Text maxFontSizeMultiplier={1.2} style={{ color: C.text, fontSize: 13, lineHeight: 18, marginTop: 2 }}>{m.text}</Text>
      </View>
    </Animated.View>);
}

export function RoomDemo({ height = 290 }) {
  const still = useReduceMotion(); // Reduce Motion: the finished conversation, not moving
  const [shown, setShown] = useState(0); const [typing, setTyping] = useState(null); const [round, setRound] = useState(0);
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (still) { setTyping(null); setShown(SCRIPT.length); return; }
    // The person asks, then each AI "works on a reply" for a moment and answers. After a pause the scene starts again.
    const t = [];
    let at = 500;
    t.push(setTimeout(() => setShown(1), at));
    for (let i = 1; i < SCRIPT.length; i++) {
      at += 900; t.push(setTimeout(() => setTyping(SCRIPT[i].from), at));
      at += 1300; t.push(setTimeout(() => { setTyping(null); setShown(i + 1); }, at));
    }
    at += 3200;
    t.push(setTimeout(() => Animated.timing(fade, { toValue: 0, duration: 450, useNativeDriver: true }).start(() => {
      setShown(0); setRound((r) => r + 1); fade.setValue(1);
    }), at));
    return () => t.forEach(clearTimeout);
  }, [round, fade, still]);
  const colorOf = (m) => (m.provider ? C.who[SCRIPT.filter((x) => x.provider).indexOf(m) % C.who.length] : C.me);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="A Pro room: you ask once, and ChatGPT, Claude, Gemini and Grok each answer and build on each other."
      style={{ height, borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.bg, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line, backgroundColor: C.bar || C.card }}>
        <Text maxFontSizeMultiplier={1.2} style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>Lisbon trip</Text>
        <View style={{ flexDirection: 'row' }}>
          {SCRIPT.filter((m) => m.provider).map((m, i) => <View key={m.from} style={{ marginLeft: i ? -7 : 0 }}><Avatar name={m.from} provider={m.provider} size={22} /></View>)}
        </View>
      </View>
      <Animated.View style={{ flex: 1, opacity: fade, justifyContent: 'flex-end', paddingHorizontal: 14, paddingBottom: 6, overflow: 'hidden' }}>
        {SCRIPT.slice(0, shown).map((m, i) => <Line key={round + ':' + i} m={m} color={colorOf(m)} first={i === 0} still={still} />)}
        <Text maxFontSizeMultiplier={1.2} style={{ color: C.mute, fontSize: 12, height: 20, paddingTop: 3 }}>{typing ? `${typing} is working on a reply…` : ''}</Text>
      </Animated.View>
    </View>);
}
