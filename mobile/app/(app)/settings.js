import { View, Text, Pressable, Linking, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { signOut, BASE } from '../../lib/api';
import { useSession } from '../../lib/session';
import { C, THEMES } from '../../lib/theme';

export default function Settings() {
  const { user, setUser, theme, setTheme } = useSession(); const router = useRouter();
  const row = { padding: 16, backgroundColor: C.card, borderRadius: 12, marginBottom: 10 };
  const out = async () => { await signOut(); setUser(null); router.replace('/sign-in'); };
  return (
    <View style={{ flex: 1, backgroundColor: C.bg, padding: 14 }}>
      <View style={row}><Text style={{ color: C.text, fontSize: 17, fontWeight: '600' }}>{user?.name}</Text><Text style={{ color: C.mute, marginTop: 4 }}>{user?.email}</Text></View>
      <View style={row}><Text style={{ color: C.mute, marginBottom: 10 }}>Theme</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>{Object.entries(THEMES).map(([k, t]) => (
          <Pressable key={k} onPress={() => setTheme(k)} style={{ flex: 1, padding: 12, borderRadius: 10, alignItems: 'center', backgroundColor: t.bg, borderWidth: 2, borderColor: theme === k ? t.accent : t.line }}><Text style={{ color: t.accent, fontWeight: '600' }}>{t.label}</Text></Pressable>))}
        </View></View>
      <Pressable style={row} onPress={() => Linking.openURL(BASE)}><Text style={{ color: C.accent }}>Manage plan and AI assistants on 2bot2.com</Text></Pressable>
      <Pressable style={row} onPress={() => Linking.openURL(BASE + '/privacy')}><Text style={{ color: C.accent }}>Privacy policy</Text></Pressable>
      <Pressable style={row} onPress={() => Linking.openURL(BASE + '/terms')}><Text style={{ color: C.accent }}>Terms</Text></Pressable>
      <Pressable style={row} onPress={out}><Text style={{ color: C.danger }}>Sign out</Text></Pressable>
    </View>
  );
}
