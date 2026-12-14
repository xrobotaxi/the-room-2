// Tells people a newer app is waiting. A small bar at the top (can be dismissed), or a full screen when this old version must update.
import { useEffect, useState } from 'react';
import { View, Text, Pressable, Linking, AppState, Modal } from 'react-native';
import { C } from '../lib/theme';
import { checkForUpdate, shouldNudge, dismissNudge } from '../lib/update';

export default function UpdateNotice({ user }) {
  const [u, setU] = useState(null);
  const [hidden, setHidden] = useState(false);
  // For now only owner accounts see the gentle notice (a new feature goes to the owner first). The required screen is for everyone, but only if the site says so.
  const run = async () => { const r = await checkForUpdate(); if (r.required) setU(r); else if (r.latest && user?.admin && await shouldNudge(r.latest)) { setHidden(false); setU(r); } else setU(null); };
  useEffect(() => {
    run();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') run(); });
    return () => sub.remove();
  }, [user?.id]);
  if (!u) return null;
  const open = () => u.url && Linking.openURL(u.url).catch(() => {});
  if (u.required) {
    return (
      <Modal visible animationType="fade" statusBarTranslucent>
        <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
          <Text style={{ color: C.text, fontSize: 24, fontWeight: '700', textAlign: 'center' }}>Please update 2Bot2</Text>
          <Text style={{ color: C.mute, fontSize: 16, textAlign: 'center', marginTop: 12, lineHeight: 22 }}>This version is too old to keep working. Update from the App Store to continue. Your rooms and messages are safe.</Text>
          <Pressable onPress={open} style={{ marginTop: 28, height: 52, borderRadius: 14, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' }}>
            <Text style={{ color: C.onAccent, fontSize: 17, fontWeight: '700' }}>Update</Text>
          </Pressable>
        </View>
      </Modal>
    );
  }
  if (hidden) return null;
  return (
    <View style={{ position: 'absolute', left: 12, right: 12, bottom: 28, zIndex: 50, backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>Update available</Text>
        <Text style={{ color: C.mute, fontSize: 13, marginTop: 2 }}>Version {u.latest} is ready in the App Store.</Text>
      </View>
      <Pressable onPress={open} style={{ paddingHorizontal: 16, height: 38, borderRadius: 10, backgroundColor: C.accent, justifyContent: 'center' }}>
        <Text style={{ color: C.onAccent, fontWeight: '700' }}>Update</Text>
      </Pressable>
      <Pressable onPress={() => { dismissNudge(u.latest); setHidden(true); }} hitSlop={10}><Text style={{ color: C.mute, fontSize: 20 }}>×</Text></Pressable>
    </View>
  );
}
