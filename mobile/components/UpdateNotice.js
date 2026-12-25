// Tells people a newer app is waiting. A small bar at the top (can be dismissed), or a full screen when this old version must update.
import { useEffect, useState } from 'react';
import { View, Text, Linking, AppState, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from '../lib/theme';
import { Button, IconButton, barTop } from './ui';
import { checkForUpdate, shouldNudge, dismissNudge } from '../lib/update';

export default function UpdateNotice({ user }) {
  const pad = useSafeAreaInsets(); const [u, setU] = useState(null);
  const [hidden, setHidden] = useState(false);
  // Everyone gets the gentle notice (back after 3 days if dismissed). The full-screen one shows only if the site says this version is too old.
  const run = async () => { const r = await checkForUpdate(); if (r.required) setU(r); else if (r.latest && (r.test || await shouldNudge(r.latest))) { setHidden(false); setU(r); } else setU(null); };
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
          <Text accessibilityRole="header" style={{ color: C.text, fontSize: 24, fontWeight: '700', textAlign: 'center' }}>Please update 2Bot2</Text>
          <Text style={{ color: C.mute, fontSize: 16, textAlign: 'center', marginTop: 12, lineHeight: 22 }}>This version is too old to keep working. Update from the App Store to continue. Your rooms and messages are safe.</Text>
          <Button title="Update" onPress={open} style={{ marginTop: 28, alignSelf: 'stretch' }} />
        </View>
      </Modal>
    );
  }
  if (hidden) return null;
  // Under the top bar, so it covers neither the top buttons nor the message box and the main button at the bottom.
  return (
    <View accessibilityRole="alert" style={{ position: 'absolute', left: 12, right: 12, top: barTop(pad) + 52, zIndex: 50, backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 16, paddingVertical: 10, paddingLeft: 14, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>Update available</Text>
        <Text style={{ color: C.mute, fontSize: 13, marginTop: 2 }}>Version {u.latest} is ready in the App Store.</Text>
      </View>
      <Button title="Update" onPress={open} style={{ minHeight: 44, borderRadius: 12 }} />
      <IconButton icon="x" label="Not now" color="none" onPress={() => { dismissNudge(u.latest); setHidden(true); }} />
    </View>
  );
}
