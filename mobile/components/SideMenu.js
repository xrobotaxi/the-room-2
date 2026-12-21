// The Plus chat's menu. It slides in from the left, under the menu button: your account, the chat and bots, Pro,
// the themes (open to everyone), the links from Settings, and Sign out.
import { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, Modal, Animated, Easing, Dimensions, Linking } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, THEMES } from '../lib/theme';
import { SITE, signOut } from '../lib/api';
import { useSession } from '../lib/session';
import { setMode, setWelcome } from '../lib/plus';
import { Avatar, Icon, IconButton } from './ui';

const PLAN = { free: 'FREE', plus: 'PLUS', pro: 'PRO' };
// Changing the theme redraws the whole app, which would close the menu. This remembers to show it again, already open.
let stayOpen = false;
export const menuStaysOpen = () => { const v = stayOpen; stayOpen = false; return v; };

function Item({ icon, title, hint, onPress, danger, first }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={hint ? `${title}. ${hint}` : title}
      style={({ pressed }) => ({ minHeight: 50, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: first ? 0 : 1, borderTopColor: C.line, backgroundColor: pressed ? C.line : 'transparent' })}>
      {icon ? <Icon name={icon} size={19} color={danger ? C.danger : C.text} /> : null}
      <Text style={{ flex: 1, color: danger ? C.danger : C.text, fontSize: 16 }}>{title}</Text>
      {hint ? <Text style={{ color: C.mute, fontSize: 13 }}>{hint}</Text> : null}
    </Pressable>);
}
const Group = ({ title, children }) => (
  <View style={{ gap: 6 }}>
    {title ? <Text style={{ color: C.mute, fontSize: 12, fontWeight: '700', letterSpacing: 0.6, paddingHorizontal: 4 }}>{title.toUpperCase()}</Text> : null}
    <View style={{ borderWidth: 1, borderColor: C.line, backgroundColor: C.card, borderRadius: 16, overflow: 'hidden' }}>{children}</View>
  </View>);

export function SideMenu({ open, onClose, onPro, onNewChat, mode = 'plus' }) {
  const router = useRouter(); const pad = useSafeAreaInsets();
  const { user, setUser, theme, setTheme } = useSession();
  const width = Dimensions.get('window').width; // the whole screen
  const x = useRef(new Animated.Value(open ? 0 : -width)).current; // already open after a theme change: no slide
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) { setShown(true); Animated.timing(x, { toValue: 0, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }
    else Animated.timing(x, { toValue: -width, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => setShown(false));
  }, [open, x, width]);
  const dim = x.interpolate({ inputRange: [-width, 0], outputRange: [0, 0.55] });
  const go = (fn) => () => { onClose(); setTimeout(fn, 220); };
  const pro = user?.plan === 'pro';
  const out = async () => { await signOut(); setUser(null); router.replace('/sign-in'); };
  return (
    <Modal visible={shown} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#000', opacity: dim }} />
      <Pressable onPress={onClose} accessibilityLabel="Close the menu" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <Animated.View accessibilityViewIsModal style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width, transform: [{ translateX: x }], backgroundColor: C.bg, }}>
        <ScrollView contentContainerStyle={{ paddingTop: pad.top + 4, paddingBottom: pad.bottom + 20, paddingHorizontal: 14, gap: 16 }}>
          {/* Back, in the same spot as the menu button, so it closes where it opened. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: -8 }}>
            <IconButton icon="back" label={mode === 'pro' ? 'Back to rooms' : 'Back to the chat'} round onPress={onClose} />
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 24, fontWeight: '700', letterSpacing: -0.3 }}>Menu</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 }}>
            <Avatar name={user?.name} userId={user?.id} v={user?.avatar_v} size={44} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>{user?.name}</Text>
              <Text numberOfLines={1} style={{ color: C.mute, fontSize: 13 }}>{user?.email}</Text>
            </View>
            <Text style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.7, borderRadius: 8, paddingVertical: 3, paddingHorizontal: 8, overflow: 'hidden', backgroundColor: pro ? C.blue : C.line, color: '#fff' }}>{PLAN[user?.plan] || 'FREE'}</Text>
          </View>

          {mode === 'pro' ? (
            <Group>
              <Item first icon="people" title="Rooms" onPress={onClose} />
              <Item icon="plus" title="Connect an AI" hint="Guides" onPress={go(() => Linking.openURL(SITE + '/docs'))} />
            </Group>
          ) : <>
            <Group>
              <Item first icon="pen" title="New chat" onPress={go(() => onNewChat && onNewChat())} />
              <Item icon="book" title="Chat history" hint="Search past chats" onPress={go(() => router.push('/chats'))} />
              <Item icon="bot" title="Bots" hint="Ready-made" onPress={go(() => router.push('/bots'))} />
              <Item icon="plus" title="Build a bot" onPress={go(() => router.push('/bot-edit'))} />
            </Group>
            <Group title="2Bot2 Pro">
              {pro
                ? <Item first icon="people" title="Open Pro rooms" hint="Several AIs" onPress={go(async () => { await setMode('pro'); router.replace('/'); })} />
                : <Item first icon="lock" title="Upgrade to Pro" hint="Several AIs at once" onPress={go(onPro)} />}
            </Group>
          </>}

          <View style={{ gap: 6 }}>
            <Text style={{ color: C.mute, fontSize: 12, fontWeight: '700', letterSpacing: 0.6, paddingHorizontal: 4 }}>THEMES</Text>
            <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {Object.entries(THEMES).map(([k, t]) => { const on = theme === k; return (
                <Pressable key={k} onPress={() => { if (k === theme) return; stayOpen = true; setTheme(k); }} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${t.label} theme`}
                  style={{ width: '31%', minHeight: 84, borderRadius: 12, padding: 8, gap: 5, backgroundColor: t.bg, borderWidth: 2, borderColor: on ? t.accent : t.line }}>
                  <View style={{ height: 6, borderRadius: 3, width: '70%', backgroundColor: t.card }} /><View style={{ height: 6, borderRadius: 3, width: '90%', backgroundColor: t.line }} /><View style={{ height: 6, borderRadius: 3, width: '50%', backgroundColor: t.accent }} />
                  <Text numberOfLines={1} style={{ color: t.text, fontSize: 12, fontWeight: '600', marginTop: 'auto' }}>{t.label}</Text>
                </Pressable>); })}
            </View>
          </View>

          <Group title="Account">
            <Item first icon="gear" title="Settings" hint="Privacy, blocked people" onPress={go(() => router.push('/settings'))} />
            <Item icon="globe" title="Manage your plan" hint="2bot2.com" onPress={go(() => Linking.openURL(SITE + '/pricing'))} />
            {mode === 'pro' ? null : <Item icon="bolt" title="Connect an AI" hint="Guides" onPress={go(() => Linking.openURL(SITE + '/docs'))} />}
            <Item icon="mail" title="Contact support" onPress={go(() => Linking.openURL('mailto:support@2bot2.com'))} />
            <Item icon="book" title="Privacy policy" onPress={go(() => Linking.openURL(SITE + '/privacy'))} />
            <Item icon="pen" title="Terms" onPress={go(() => Linking.openURL(SITE + '/terms'))} />
            <Item icon="trash" title="Delete my account" hint="In Settings" onPress={go(() => router.push('/settings'))} />
          </Group>

          {user?.plus_preview ? (
            <Group title="Test build">
              {mode === 'pro'
                ? <Item first title="Open the Plus view" onPress={go(async () => { await setMode('plus'); router.replace('/plus'); })} />
                : <Item first title="Open the Pro view" onPress={go(async () => { await setMode('pro'); router.replace('/'); })} />}
              <Item title="Show the welcome again" onPress={go(async () => { await setWelcome(false); router.replace('/welcome'); })} />
            </Group>) : null}

          <Pressable onPress={go(out)} accessibilityRole="button" style={{ minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: C.danger, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.danger, fontSize: 16, fontWeight: '600' }}>Sign out</Text>
          </Pressable>
        </ScrollView>
      </Animated.View>
    </Modal>);
}

// The button at the top right of the Plus chat and of the Pro rooms: your picture, with a small mark for where it goes.
export function SwitchButton({ to, locked, onPress }) {
  const { user } = useSession();
  const label = to === 'pro' ? (locked ? 'Several AIs in one chat, part of Pro' : 'Switch to Pro rooms') : 'Switch to the one-AI chat (Plus)';
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}
      style={{ width: 46, height: 46, borderRadius: 23, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' }}>
      <Avatar name={user?.name} userId={user?.id} v={user?.avatar_v} size={42} />
      <View style={{ position: 'absolute', right: -4, bottom: -4, width: 22, height: 22, borderRadius: 11, backgroundColor: locked ? C.card : C.accent, borderWidth: 2, borderColor: C.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={locked ? 'lock' : to === 'pro' ? 'people' : 'bolt'} size={11} color={locked ? C.text : C.onAccent} />
      </View>
    </Pressable>);
}
