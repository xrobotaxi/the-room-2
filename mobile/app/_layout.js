import { useEffect, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { Stack, useRouter, useSegments, ThemeProvider, DarkTheme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Session } from '../lib/session';
import { get, loadCookie } from '../lib/api';
import { C, loadTheme, saveTheme, PRO_THEMES } from '../lib/theme';

export default function Root() {
  const [user, setUser] = useState(undefined); // undefined = still checking, null = signed out
  const [theme, setThemeName] = useState(null);
  const setTheme = async (n) => setThemeName(await saveTheme(n));
  const router = useRouter(); const seg = useSegments();
  useEffect(() => { (async () => { setThemeName(await loadTheme()); try { await loadCookie(); setUser((await get('/me')).user || null); } catch { setUser(null); } })(); }, []);
  // Themes come with Pro. Someone who is no longer on Pro goes back to the standard look.
  useEffect(() => { if (user && user.plan !== 'pro' && PRO_THEMES.includes(theme)) setTheme('standard'); }, [user, theme]);
  useEffect(() => {
    if (user === undefined || !theme) return;
    const inAuth = seg[0] === '(auth)';
    if (!user && !inAuth) router.replace('/sign-in'); else if (user && inAuth) router.replace('/');
  }, [user, seg, theme]);
  if (user === undefined || !theme) return <View style={{ flex: 1, backgroundColor: C.bg, justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View>;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
    <Session.Provider key={theme} value={{ user, setUser, theme, setTheme }}>
      <StatusBar style="light" />
      {/* The screens slide over a backdrop; without this it is the light default and flashes white at the edge. */}
      <ThemeProvider value={{ ...DarkTheme, colors: { ...DarkTheme.colors, background: C.bg, card: C.bg, border: C.line } }}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }} />
      </ThemeProvider>
    </Session.Provider>
    </View>
  );
}
