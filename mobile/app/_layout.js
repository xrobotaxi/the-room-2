import { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { Stack, useRouter, useSegments, ThemeProvider, DarkTheme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { Session } from '../lib/session';
import { registerForPush } from '../lib/push';
import { get, loadCookie } from '../lib/api';
import { C, loadTheme, saveTheme } from '../lib/theme';
import { restore } from '../lib/purchases';
import { CallProvider } from '../components/CallHost';
import UpdateNotice from '../components/UpdateNotice';
import { Button } from '../components/ui';

export default function Root() {
  const [user, setUser] = useState(undefined); // undefined = still checking, null = signed out
  const [theme, setThemeName] = useState(null);
  const setTheme = async (n) => setThemeName(await saveTheme(n));
  const router = useRouter(); const seg = useSegments();
  // Not reaching the server is not the same as being signed out: say so and offer another try, instead of showing the sign-in screen.
  const [down, setDown] = useState('');
  const check = async () => { setDown(''); try { setUser((await get('/me')).user || null); } catch (e) { if (e.status === 401) setUser(null); else setDown(e.message); } };
  useEffect(() => { (async () => { setThemeName(await loadTheme()); await loadCookie().catch(() => {}); check(); })(); }, []);
  // Themes come with Pro. Someone who is no longer on Pro goes back to the standard look.
  // Signed in: register this phone for notifications. Tapping an alert opens that room.
  useEffect(() => { if (user) registerForPush(false); }, [user?.id]); // no question at sign-in: it is asked after the first message (askForPush)
  // Each time the app opens signed in, quietly tell the server about any App Store subscription this Apple ID holds (renewals included).
  useEffect(() => { if (user) restore({ quiet: true }).then((u) => { if (u) setUser(u); }); }, [user?.id]);
  useEffect(() => {
    // A Plus chat's notification opens the Plus chat (or that bot's chat); any other opens its room.
    const open = (r) => {
      const d = r?.notification?.request?.content?.data || {};
      if (d.plus) return router.push({ pathname: '/plus', params: { ...(d.bot ? { bot: String(d.bot) } : {}), ...(d.room ? { chat: String(d.room) } : {}) } });
      if (d.room) router.push(`/room/${d.room}`);
    };
    Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);
  // Every theme is open to everyone in the app, so nobody is switched back to Standard.
  useEffect(() => {
    if (user === undefined || !theme) return;
    const inAuth = seg[0] === '(auth)';
    if (!user && !inAuth) router.replace('/sign-in'); else if (user && inAuth) router.replace('/');
  }, [user, seg, theme]);
  if (down && theme) return (
    <View style={{ flex: 1, backgroundColor: C.bg, justifyContent: 'center', padding: 32, gap: 20 }}>
      <Text accessibilityRole="alert" style={{ color: C.text, fontSize: 17, lineHeight: 24, textAlign: 'center' }}>{down}</Text>
      <Button title="Try again" onPress={check} />
    </View>);
  if (user === undefined || !theme) return <View style={{ flex: 1, backgroundColor: C.bg, justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View>;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
    <Session.Provider key={theme} value={{ user, setUser, theme, setTheme }}>
      <StatusBar style="light" />
      {/* The screens slide over a backdrop; without this it is the light default and flashes white at the edge. */}
      <ThemeProvider value={{ ...DarkTheme, colors: { ...DarkTheme.colors, background: C.bg, card: C.bg, border: C.line } }}>
      {/* A voice call lives above the screens, so it keeps going while you move around the app. */}
      <CallProvider user={user}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }} />
      </CallProvider>
      {user ? <UpdateNotice user={user} /> : null}
      </ThemeProvider>
    </Session.Provider>
    </View>
  );
}
