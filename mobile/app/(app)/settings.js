import { useEffect, useState } from 'react';
import { View, Text, Pressable, Linking, ScrollView, Alert, Platform, Switch, Modal } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as WebBrowser from 'expo-web-browser';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get, post, signOut, SITE } from '../../lib/api';
import { useSession } from '../../lib/session';
import { C, THEMES } from '../../lib/theme';
import { Avatar, IconButton, Button, Glow, Label, barTop } from '../../components/ui';
import { getMode, setMode, setWelcome } from '../../lib/plus';
import { restore } from '../../lib/purchases';

const PLAN = { free: 'FREE', plus: 'PLUS', pro: 'PRO' };

// role: "link" when it opens the site, Mail or the App Store; otherwise it is a button.
function Row({ title, hint, onPress, first, role = 'button' }) {
  return (
    <Pressable onPress={onPress} accessibilityRole={role} accessibilityLabel={hint === '›' ? title : `${title}, ${hint}`} style={({ pressed }) => ({ minHeight: 50, paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'center', columnGap: 12, alignItems: 'center', justifyContent: 'space-between', borderTopWidth: first ? 0 : 1, borderTopColor: C.line, backgroundColor: pressed ? C.line : 'transparent' })}>
      <Text style={{ color: C.text, fontSize: 16 }}>{title}</Text><Text style={{ color: C.mute, fontSize: 15 }}>{hint}</Text>
    </Pressable>
  );
}
// An on/off setting: the phone's own switch.
function Toggle({ title, on, onChange, first }) {
  return (
    <View style={{ minHeight: 50, paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: first ? 0 : 1, borderTopColor: C.line }}>
      <Text accessible={false} style={{ flex: 1, color: C.text, fontSize: 16 }}>{title}</Text>
      <Switch value={Boolean(on)} onValueChange={onChange} accessibilityLabel={title} trackColor={{ true: C.good, false: C.edge }} ios_backgroundColor={C.edge} />
    </View>
  );
}

// Privacy: the word filter for everyone; the AI permission and blocked people only where there are rooms (they mean nothing in a
// one-AI chat); reports for admins. Only when user.safety is on.
function Safety({ user, setUser, card, rooms }) {
  const router = useRouter(); const [blocked, setBlocked] = useState(null);
  const merge = (r) => setUser((u) => ({ ...u, ...r }));
  // The switch moves at once; if the server says no, it goes back.
  const setConsent = async (on) => { merge({ ai_consent: on }); try { merge(await post('/ai-consent', { on })); } catch (e) { merge({ ai_consent: !on }); Alert.alert("Couldn't change that", e.message); } };
  const toggleConsent = () => {
    if (!user.ai_consent) return setConsent(true);
    Alert.alert('Stop sharing with AIs?', 'AIs will not get your messages, and the app asks again before you summon one.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Turn off', style: 'destructive', onPress: () => setConsent(false) }]);
  };
  const setWords = async (on) => { merge({ word_filter: on }); try { merge(await post('/word-filter', { on })); } catch (e) { merge({ word_filter: !on }); Alert.alert("Couldn't change that", e.message); } };
  const openBlocked = async () => { try { setBlocked((await get('/blocks')).blocks || []); } catch (e) { Alert.alert("Couldn't load blocked people", e.message); } };
  const unblock = async (b) => { try { await post(`/blocks/${b.id}/remove`); setBlocked((l) => l.filter((x) => x.id !== b.id)); } catch (e) { Alert.alert("Couldn't unblock", e.message); } };
  return (
    <>
      <Label>Privacy</Label>
      <View style={[card, { overflow: 'hidden' }]}>
        <Toggle first title="Hide offensive words" on={user.word_filter} onChange={setWords} />
        {rooms ? <Toggle title="Share rooms with AIs" on={user.ai_consent} onChange={toggleConsent} /> : null}
        {rooms ? <Row title="Blocked people" hint="›" onPress={openBlocked} /> : null}
        {user.admin ? <Row title="Reports" hint={user.reports_open ? `${user.reports_open} open` : 'None open'} onPress={() => router.push('/reports')} /> : null}
      </View>
      <Modal visible={blocked !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setBlocked(null)}>
        <View style={{ flex: 1, backgroundColor: C.bg, padding: 20, gap: 12 }}>
          <Text accessibilityRole="header" style={{ color: C.text, fontSize: 22, fontWeight: '700' }}>Blocked people</Text>
          {blocked?.length ? null : <Text style={{ color: C.mute, fontSize: 15 }}>You haven't blocked anyone.</Text>}
          <ScrollView contentContainerStyle={{ gap: 8 }}>
            {(blocked || []).map((b) => (
              <View key={b.id} style={[card, { paddingHorizontal: 16, minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
                <Text numberOfLines={1} style={{ color: C.text, fontSize: 16, flex: 1 }}>{b.name}</Text>
                <Pressable onPress={() => unblock(b)} accessibilityRole="button" accessibilityLabel={`Unblock ${b.name}`} style={{ minHeight: 44, justifyContent: 'center', paddingLeft: 12 }}><Text style={{ color: C.link, fontSize: 15, fontWeight: '600' }}>Unblock</Text></Pressable>
              </View>))}
          </ScrollView>
          <Button title="Done" kind="plain" onPress={() => setBlocked(null)} style={{ minHeight: 50 }} />
        </View>
      </Modal>
    </>
  );
}

export default function Settings() {
  const { user, setUser, theme, setTheme } = useSession(); const router = useRouter(); const pad = useSafeAreaInsets();
  const pro = user?.plan === 'pro';
  const out = async () => { await signOut(); setUser(null); router.replace('/sign-in'); };
  // Account deletion, in the app. Apple requires this for apps with accounts. Same server route the website uses.
  const runDelete = async (password) => {
    try { await post('/account/delete', { password }); } catch (e) { return Alert.alert("Couldn't delete your account", e.message); }
    await signOut(); setUser(null); router.replace('/sign-in');
  };
  // Deleting the account does not stop Apple from charging for a subscription, so the last question says so.
  const gone = `Your rooms, messages and connected AIs are removed. This cannot be undone.${user?.app_plan && user.app_plan !== 'free' ? "\n\nThis does not cancel your App Store subscription. To stop paying, cancel it in your iPhone's Settings, under your name, then Subscriptions." : ''}`;
  const deleteAccount = async () => {
    let check;
    try { check = await get('/account/delete-check'); } catch (e) { return Alert.alert("Couldn't check your account", e.message); }
    if (check.blockers?.length) {
      const names = check.blockers.map((b) => `"${b.name}"`).join(', ');
      return Alert.alert('Delete your rooms first', `These rooms have other people in them: ${names}. Delete each one, or ask people to leave, then try again.`);
    }
    const finish = async () => { await signOut(); setUser(null); router.replace('/sign-in'); };
    const passwordDelete = () => Alert.prompt('Confirm with your password', '', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: (pw) => runDelete(String(pw ?? '')) },
    ], 'secure-text');
    // Apple accounts confirm with a fresh Sign in with Apple. An account that also has a password can use either.
    const appleDelete = async () => {
      try {
        const c = await AppleAuthentication.signInAsync({ requestedScopes: [] });
        await post('/account/delete', { identity_token: c.identityToken });
        await finish();
      } catch (e) {
        if (e?.code === 'ERR_REQUEST_CANCELED') return;
        Alert.alert("Couldn't delete your account", e?.message || 'Try again, or finish on 2bot2.com.');
      }
    };
    // Google accounts confirm with a fresh Google sign-in: the same secure sheet as signing in, which hands back a one-use code.
    const googleDelete = async () => {
      try {
        const r = await WebBrowser.openAuthSessionAsync(SITE + '/auth/google/start?for=app', 'twobot2://auth');
        if (r.type !== 'success') return;
        const code = new URL(r.url).searchParams.get('code');
        if (!code) return Alert.alert("Couldn't delete your account", 'Google did not confirm. Please try again.');
        await post('/account/delete', { google_code: code });
        await finish();
      } catch (e) { Alert.alert("Couldn't delete your account", e?.message || 'Try again, or finish on 2bot2.com.'); }
    };
    if (Platform.OS !== 'ios') {
      if (!user?.has_password) return Alert.alert('Finish on the website', 'Accounts without a password confirm deletion on 2bot2.com.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Open 2bot2.com', onPress: () => Linking.openURL(SITE) }]);
      return Alert.alert('Delete your account?', gone, [{ text: 'Cancel', style: 'cancel' }, { text: 'Continue', style: 'destructive', onPress: passwordDelete }]);
    }
    const choices = [{ text: 'Cancel', style: 'cancel' }];
    if (user?.has_password) choices.push({ text: 'Use password', onPress: passwordDelete });
    // An account made with Google (no password, no Apple sign-in) confirms with Google. Apple is offered only to accounts that use it.
    if (user?.has_apple === false && !user?.has_password && check.google) choices.push({ text: 'Confirm with Google', style: 'destructive', onPress: googleDelete });
    else if (user?.has_apple !== false) choices.push({ text: 'Confirm with Apple', style: 'destructive', onPress: appleDelete });
    Alert.alert('Delete your account?', gone, choices);
  };
  const pick = (k) => setTheme(k); // every theme is open to everyone in the app
  // Accounts on the new layout have the menu (themes and Connect an AI are there); everyone else has only this screen.
  const menu = Boolean(user?.plus_preview);
  const [mode, setM] = useState('pro'); useEffect(() => { if (menu) getMode().then(setM); }, [menu]);
  const rooms = !menu || pro || mode === 'pro';
  // Where the plan is managed depends on where it was bought: the App Store, the site, or (no plan yet) the plans screen.
  const store = user?.app_plan && user.app_plan !== 'free'; const paid = user?.plan && user.plan !== 'free';
  const plan = store ? { title: 'Manage your plan', hint: 'App Store', role: 'link', go: () => Linking.openURL('https://apps.apple.com/account/subscriptions') }
    : paid || !menu ? { title: 'Manage your plan', hint: 'Opens the site', role: 'link', go: () => Linking.openURL(SITE + '/pricing') }
    : { title: 'See plans', hint: '›', go: () => router.push('/welcome?plans=1') };
  const [busy, setBusy] = useState(false);
  const restoreNow = async () => {
    if (busy) return; setBusy(true);
    try {
      const u = await restore();
      if (u?.app_plan && u.app_plan !== 'free') { setUser(u); Alert.alert('Restored', `Your ${u.app_plan === 'pro' ? 'Pro' : 'Plus'} plan is back on this account.`); }
      else Alert.alert('Nothing to restore', 'This Apple ID has no active 2Bot2 subscription.');
    } catch (e) { Alert.alert("Couldn't restore", e?.message || 'Please try again.'); }
    setBusy(false);
  };
  const card = { borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: 16 };
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Glow />
      <View style={{ paddingTop: barTop(pad), paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <IconButton icon="back" label="Back" color="none" onPress={() => (router.canGoBack() ? router.back() : router.replace(mode === 'plus' ? '/plus' : '/'))} />
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.4 }}>Settings</Text>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: pad.bottom + 24, gap: 10 }}>
        <View style={[card, { paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
          <Avatar name={user?.name} userId={user?.id} v={user?.avatar_v} size={46} />
          <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{user?.name}</Text><Text numberOfLines={1} style={{ color: C.mute, fontSize: 13 }}>{user?.email}</Text></View>
          <Text style={{ fontSize: 12, fontWeight: '700', letterSpacing: 0.7, borderRadius: 8, paddingVertical: 3, paddingHorizontal: 9, overflow: 'hidden', backgroundColor: pro ? C.blue : C.line, color: '#fff' }}>{PLAN[user?.plan] || 'FREE'}</Text>
        </View>
        <Label>Plan</Label>
        <View style={[card, { overflow: 'hidden' }]}>
          <Row first title={plan.title} hint={plan.hint} role={plan.role} onPress={plan.go} />
          {menu ? <Row title="Restore purchases" hint={busy ? 'Checking…' : '›'} onPress={restoreNow} /> : null}
        </View>
        {menu ? null : <>
        <Label>Look</Label>
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 10 }}>
          {Object.entries(THEMES).map(([k, t]) => { const on = theme === k; const locked = false; return (
            <Pressable key={k} onPress={() => pick(k)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${t.label}${locked ? ', needs Pro' : ''}`}
              style={{ flex: 1, minHeight: 108, borderRadius: 14, padding: 10, gap: 6, backgroundColor: t.bg, borderWidth: 2, borderColor: on ? t.accent : t.line, opacity: locked ? 0.6 : 1 }}>
              <View style={{ height: 8, borderRadius: 4, width: '70%', backgroundColor: t.card }} /><View style={{ height: 8, borderRadius: 4, width: '90%', backgroundColor: t.line }} /><View style={{ height: 8, borderRadius: 4, width: '50%', backgroundColor: t.accent }} />
              <Text style={{ color: t.text, fontSize: 14, fontWeight: '600', marginTop: 'auto' }}>{t.label}</Text>
              <Text style={{ color: on ? t.me : t.mute, fontSize: 12, fontWeight: '500' }}>{on ? 'Selected' : locked ? 'Pro' : 'Tap to use'}</Text>
            </Pressable>); })}
        </View>
        </>}
        {user?.safety ? <Safety user={user} setUser={setUser} card={card} rooms={rooms} /> : null}
        <Label>Help</Label>
        <View style={[card, { overflow: 'hidden' }]}>
          <Row first title="Contact support" hint="support@2bot2.com" role="link" onPress={() => Linking.openURL('mailto:support@2bot2.com')} />
          {menu ? null : <Row title="Connect an AI" hint="Setup guides" role="link" onPress={() => Linking.openURL(SITE + '/docs')} />}
          <Row title="Privacy policy" hint="›" role="link" onPress={() => Linking.openURL(SITE + '/privacy')} />
          <Row title="Terms" hint="›" role="link" onPress={() => Linking.openURL(SITE + '/terms')} />
        </View>
        {user?.beta ? <>
          <Label>Plus and Pro · test build</Label>
          <View style={[card, { overflow: 'hidden' }]}>
            <Row first title="Open the Plus view" hint="One AI" onPress={async () => { await setMode('plus'); router.replace('/plus'); }} />
            <Row title="Open the Pro view" hint="Rooms" onPress={async () => { await setMode('pro'); router.replace('/'); }} />
            <Row title="Show the welcome again" hint="›" onPress={async () => { await setWelcome(false); router.replace('/welcome'); }} />
          </View>
        </> : null}
        <Button title="Sign out" kind="danger" onPress={out} style={{ marginTop: 6, minHeight: 50 }} />
        <Pressable onPress={deleteAccount} accessibilityRole="button" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: C.mute, fontSize: 15 }}>Delete my account</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}
