// The pictures and files waiting above the message box until Send, in a Plus chat and in a room.
import { View, Text, Image, Pressable, ScrollView } from 'react-native';
import { C } from '../lib/theme';
import { Icon } from './ui';

export function Staged({ files, onRemove }) {
  if (!files.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
      {files.map((f, i) => (
        <View key={f.uri + i} style={{ width: 72, height: 72, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, justifyContent: 'flex-end', overflow: 'hidden' }}>
          {f.image ? <Image source={{ uri: f.uri, ...(f.headers ? { headers: f.headers } : {}) }} accessibilityLabel={f.name} style={{ position: 'absolute', width: 72, height: 72 }} />
            : <Text numberOfLines={2} maxFontSizeMultiplier={1.3} style={{ color: C.mute, fontSize: 11, paddingHorizontal: 5, paddingBottom: 5, textAlign: 'center' }}>{/^video\//.test(f.type || '') ? '▶ ' : ''}{f.name}</Text>}
          {/* The round mark is small; the part that takes the tap is 44 points. */}
          <Pressable onPress={() => onRemove(i)} accessibilityRole="button" accessibilityLabel={`Remove ${f.name}`} style={{ position: 'absolute', top: 0, right: 0, width: 44, height: 44, alignItems: 'flex-end', padding: 4 }}>
            <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' }}><Icon name="x" size={14} color="#fff" /></View>
          </Pressable>
        </View>))}
    </ScrollView>
  );
}
