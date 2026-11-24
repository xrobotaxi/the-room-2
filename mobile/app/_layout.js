import { useEffect, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Session } from '../lib/session';
import { get, loadCookie } from '../lib/api';
import { C } from '../lib/theme';

export default function Root() {
  const [user, setUser] = useState(undefined); // undefined = still checking, null = signed out
  const router = useRouter(); const seg = useSegments();
  useEffect(() => { (async () => { try { await loadCookie(); setUser((await get('/me')).user || null); } catch { setUser(null); } })(); }, []);
  useEffect(() => {
    if (user === undefined) return;
    const inAuth = seg[0] === '(auth)';
    if (!user && !inAuth) router.replace('/sign-in'); else if (user && inAuth) router.replace('/');
  }, [user, seg]);
  if (user === undefined) return <View style={{ flex: 1, backgroundColor: C.bg, justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View>;
  return (
    <Session.Provider value={{ user, setUser }}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text, contentStyle: { backgroundColor: C.bg }, headerShadowVisible: false }}>
        <Stack.Screen name="(auth)/sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="(app)/index" options={{ title: 'Rooms' }} />
        <Stack.Screen name="(app)/room/[id]" options={{ title: '' }} />
        <Stack.Screen name="(app)/settings" options={{ title: 'Settings' }} />
      </Stack>
    </Session.Provider>
  );
}
