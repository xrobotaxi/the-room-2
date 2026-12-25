// An AI's answer, drawn with its headings, lists, bold words and code instead of the raw marks (**, #, `).
import { View, Text } from 'react-native';
import { C } from '../lib/theme';
import { blocks } from '../lib/rich';

export function Rich({ text, color = C.text, ...rest }) {
  const base = { color, fontSize: 16, lineHeight: 23 };
  const run = (ss) => ss.map((s, i) => <Text key={i} style={s.b ? { fontWeight: '700' } : s.c ? { fontFamily: 'Menlo', fontSize: 14 } : null}>{s.t}</Text>);
  return (
    <View style={{ gap: 3 }}>
      {blocks(text).map((b, i) => (
        b.type === 'code' ? <Text key={i} {...rest} style={[base, { fontFamily: 'Menlo', fontSize: 14, lineHeight: 20, backgroundColor: C.bg, borderRadius: 8, padding: 8, overflow: 'hidden' }]}>{b.t}</Text>
        : b.type === 'li' ? <View key={i} style={{ flexDirection: 'row', gap: 8 }}><Text style={[base, { color: C.mute }]}>{b.mark}</Text><Text {...rest} style={[base, { flex: 1 }]}>{run(b.spans)}</Text></View>
        : !b.spans.length ? <View key={i} style={{ height: 8 }} />
        : <Text key={i} {...rest} accessibilityRole={b.type === 'h' ? 'header' : rest.accessibilityRole} style={[base, b.type === 'h' ? { fontSize: 18, fontWeight: '700', marginTop: 4 } : null]}>{run(b.spans)}</Text>))}
    </View>
  );
}
