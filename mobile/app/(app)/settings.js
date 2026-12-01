import { View, Text, Pressable, Linking, ScrollView, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { signOut, SITE } from '../../lib/api';
import { useSession } from '../../lib/session';
import { C, THEMES, PRO_THEMES } from '../../lib/theme';
import { IconButton, Button, Glow, Label } from '../../components/ui';

const PLAN = { free: 'FREE', plus: 'PLUS', pro: 'PRO' };

function Row({ title, hint, onPress, first }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="link" style={{ minHeight: 50, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: first ? 0 : 1, borderTopColor: C.line }}>
      <Text style={{ color: C.text, fontSize: 16 }}>{title}</Text><Text style={{ color: C.mute, fontSize: 15 }}>{hint}</Text>
    </Pressable>
  );
}

export default function Settings() {
  const { user, setUser, theme, setTheme } = useSession(); const router = useRouter(); const pad = useSafeAreaInsets();
  const pro = user?.plan === 'pro';
  const out = async () => { await signOut(); setUser(null); router.replace('/sign-in'); };
  const pick = (k) => { if (PRO_THEMES.includes(k) && !pro) return Alert.alert('Themes come with Pro', 'You can change your plan on 2bot2.com.'); setTheme(k); };
  const card = { borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: 16 };
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Glow />
      <View style={{ paddingTop: Math.max(pad.top - 14, 10), paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <IconButton icon="back" label="Back to rooms" color="none" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.4 }}>Settings</Text>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: pad.bottom + 24, gap: 10 }}>
        <View style={[card, { paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
          <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: '#3a3d48', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontWeight: '600', fontSize: 18 }}>{(user?.name || '?').trim().charAt(0).toUpperCase()}</Text></View>
          <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{user?.name}</Text><Text numberOfLines={1} style={{ color: C.mute, fontSize: 13 }}>{user?.email}</Text></View>
          <Text style={{ fontSize: 12, fontWeight: '700', letterSpacing: 0.7, borderRadius: 8, paddingVertical: 3, paddingHorizontal: 9, overflow: 'hidden', backgroundColor: pro ? C.blue : C.line, color: '#fff' }}>{PLAN[user?.plan] || 'FREE'}</Text>
        </View>
        <Label>{pro ? 'Look' : 'Look · themes come with Pro'}</Label>
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 10 }}>
          {Object.entries(THEMES).map(([k, t]) => { const on = theme === k; const locked = PRO_THEMES.includes(k) && !pro; return (
            <Pressable key={k} onPress={() => pick(k)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${t.label}${locked ? ', needs Pro' : ''}`}
              style={{ flex: 1, minHeight: 108, borderRadius: 14, padding: 10, gap: 6, backgroundColor: t.bg, borderWidth: 2, borderColor: on ? t.accent : t.line, opacity: locked ? 0.6 : 1 }}>
              <View style={{ height: 8, borderRadius: 4, width: '70%', backgroundColor: t.card }} /><View style={{ height: 8, borderRadius: 4, width: '90%', backgroundColor: t.line }} /><View style={{ height: 8, borderRadius: 4, width: '50%', backgroundColor: t.accent }} />
              <Text style={{ color: t.text, fontSize: 14, fontWeight: '600', marginTop: 'auto' }}>{t.label}</Text>
              <Text style={{ color: on ? t.accent === '#d31f33' ? '#ff8791' : t.accent : t.mute, fontSize: 12, fontWeight: '500' }}>{on ? 'Selected' : locked ? 'Pro' : 'Tap to use'}</Text>
            </Pressable>); })}
        </View>
        <Label>On 2bot2.com</Label>
        <View style={[card, { overflow: 'hidden' }]}>
          <Row first title="Manage your plan" hint="Opens the site" onPress={() => Linking.openURL(SITE + '/pricing')} />
          <Row title="Connect an AI" hint="Setup guides" onPress={() => Linking.openURL(SITE + '/docs')} />
          <Row title="Privacy policy" hint="›" onPress={() => Linking.openURL(SITE + '/privacy')} />
          <Row title="Terms" hint="›" onPress={() => Linking.openURL(SITE + '/terms')} />
          <Row title="Delete my account" hint="Opens the site" onPress={() => Linking.openURL(SITE)} />
        </View>
        <Button title="Sign out" kind="danger" onPress={out} style={{ marginTop: 6, minHeight: 50 }} />
      </ScrollView>
    </View>
  );
}
