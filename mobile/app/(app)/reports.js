// The owner's list of reported messages (Apple asks that reports are acted on within 24 hours). Admins only.
import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Alert, RefreshControl } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get, post } from '../../lib/api';
import { useSession } from '../../lib/session';
import { C } from '../../lib/theme';
import { IconButton, Button, Glow, ErrorText, barTop } from '../../components/ui';

const when = (iso) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function Reports() {
  const { user, setUser } = useSession(); const router = useRouter(); const pad = useSafeAreaInsets();
  const [list, setList] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [pulling, setPulling] = useState(false);
  const load = useCallback(async () => {
    try { setList((await get('/admin/reports')).reports || []); setErr(''); } catch (e) { setErr(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const decide = (r, action) => {
    const go = async () => {
      setBusy(true);
      try {
        const out = await post(`/admin/reports/${r.id}`, { action });
        setList(out.reports || []); setUser((u) => ({ ...u, reports_open: (out.reports || []).length }));
      } catch (e) { Alert.alert("Couldn't save that", e.message); }
      setBusy(false);
    };
    if (action === 'keep') return go();
    Alert.alert('Remove this message?', 'It is deleted from the room for everyone. This cannot be undone.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: go }]);
  };
  const card = { borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: 16, padding: 16, gap: 6 };
  if (user && !user.admin) return null;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Glow />
      <View style={{ paddingTop: barTop(pad), paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <IconButton icon="back" label="Back to settings" color="none" onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} />
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.4 }}>Reports</Text>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: pad.bottom + 24, gap: 10 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await load(); setPulling(false); }} tintColor={C.mute} />}>
        {err ? <ErrorText>{err}</ErrorText> : null}
        {list && !list.length ? <Text style={{ color: C.mute, fontSize: 15 }}>No open reports. Pull down to check again.</Text> : null}
        {(list || []).map((r) => (
          <View key={r.id} style={card}>
            <Text style={{ color: C.mute, fontSize: 13 }}>{r.reason_text} · {r.room} · {when(r.at)}</Text>
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{r.from}{r.ai ? ' (AI)' : ''}</Text>
            <Text selectable style={{ color: C.text, fontSize: 15, lineHeight: 21 }}>{r.text || '(no text)'}</Text>
            <Text style={{ color: C.mute, fontSize: 13 }}>Reported by {r.reported_by}{r.still_there ? '' : ' · message already gone'}</Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <Button title="Remove message" kind="danger" disabled={busy} onPress={() => decide(r, 'remove')} style={{ flex: 1, minHeight: 46 }} />
              <Button title="Keep" kind="plain" disabled={busy} onPress={() => decide(r, 'keep')} style={{ flex: 1, minHeight: 46 }} />
            </View>
          </View>))}
      </ScrollView>
    </View>
  );
}
