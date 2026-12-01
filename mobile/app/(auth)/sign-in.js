import { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, ActivityIndicator, KeyboardAvoidingView, Platform, Linking, ScrollView, Animated, Easing, AccessibilityInfo } from 'react-native';
import Svg, { Rect, Path, Circle } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as AppleAuthentication from 'expo-apple-authentication';
import { post, SITE } from '../../lib/api';
import { useSession } from '../../lib/session';
import { C } from '../../lib/theme';
import { Button, ErrorText, Avatar, Icon } from '../../components/ui';

// The real 2Bot2 mark: a rounded square holding a turned square (diamond) with a dot in the middle.
function Mark({ size = 64, color = C.text }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 34 34" fill="none">
      <Rect x={1.5} y={1.5} width={31} height={31} rx={8.5} stroke={color} strokeWidth={2} />
      <Path d="M17 7.5L26.500 17L17 26.500L7.500 17Z" stroke={color} strokeWidth={2} strokeLinejoin="round" />
      <Circle cx={17} cy={17} r={2.2} fill={color} />
    </Svg>
  );
}

// Five AIs circle the mark. As you type they drift in and gather around it; when you clear the boxes they drift back out.
const AIS = [['ChatGPT', 'chatgpt_dot'], ['Claude', 'claude'], ['Grok', 'grok_bot'], ['Meta', 'meta_muse'], ['Gemini', 'gemini_spark'], ['Perplexity', 'perplexity'], ['DeepSeek', 'deepseek'], ['Copilot', 'copilot'], ['Kimi', 'kimi'], ['Qwen', 'qwen']];
const STEP = 360 / AIS.length;
function Stage({ progress }) {
  const still = useRef(false);
  const pulse = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const gather = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let loops = [];
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      still.current = reduce; if (reduce) return;
      loops = [
        Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 2400, easing: Easing.out(Easing.quad), useNativeDriver: true })),
        Animated.loop(Animated.timing(spin, { toValue: 1, duration: 26000, easing: Easing.linear, useNativeDriver: true })),
      ];
      loops.forEach((l) => l.start());
    });
    return () => loops.forEach((l) => l.stop());
  }, [pulse, spin]);
  useEffect(() => { Animated.timing(gather, { toValue: progress, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [progress, gather]);
  const ring = { position: 'absolute', width: 96, height: 96, borderRadius: 48, borderWidth: 2, borderColor: C.accent };
  const rot = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const back = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-360deg'] });
  const radius = gather.interpolate({ inputRange: [0, 1], outputRange: [152, 64] });
  const shrink = gather.interpolate({ inputRange: [0, 1], outputRange: [1, 0.7] });
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 340, height: 340, alignItems: 'center', justifyContent: 'center' }}>
      {[0, 0.5].map((d) => (
        <Animated.View key={d} style={[ring, { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: d ? [0.3, 0] : [0.5, 0] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: d ? [1.25, 2.2] : [1, 1.9] }) }] }]} />
      ))}
      <View style={{ width: 96, height: 96, borderRadius: 48, borderWidth: 2, borderColor: C.accent, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}><Mark size={46} /></View>
      <Animated.View style={{ position: 'absolute', width: 340, height: 340, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: rot }] }}>
        {AIS.map(([name, key], i) => (
          <Animated.View key={key} style={{ position: 'absolute', transform: [{ rotate: `${i * STEP}deg` }, { translateX: radius }, { rotate: `${-i * STEP}deg` }] }}>
            <Animated.View style={{ transform: [{ rotate: back }, { scale: shrink }] }}><Avatar name={name} provider={key} size={40} /></Animated.View>
          </Animated.View>
        ))}
      </Animated.View>
    </View>
  );
}

export default function SignIn() {
  const { setUser } = useSession(); const pad = useSafeAreaInsets();
  const [signup, setSignup] = useState(false);
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');

  const submit = async () => {
    setBusy(true); setErr('');
    try { const r = await post(signup ? '/signup' : '/login', signup ? { name, email, password } : { email, password }); setUser(r.user); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const apple = async () => {
    setErr('');
    try {
      const c = await AppleAuthentication.signInAsync({ requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL] });
      const full = [c.fullName?.givenName, c.fullName?.familyName].filter(Boolean).join(' ');
      setBusy(true);
      const r = await post('/auth/apple-app', { identity_token: c.identityToken, name: full });
      setUser(r.user);
    } catch (e) { if (e.code !== 'ERR_REQUEST_CANCELED') setErr(e.message || 'Apple sign-in failed.'); } finally { setBusy(false); }
  };
  // How full the form is: 0 when empty, 1 once an email and a password are in. It drives how close the AIs gather.
  const typed = email.length + password.length + (signup ? name.length : 0);
  const progress = typed === 0 ? 0 : Math.max(0.3, Math.min(1, (Math.min(email.length, 14) + Math.min(password.length, 8) + (signup ? Math.min(name.length, 6) : 0)) / (signup ? 28 : 22)));
  const input = { backgroundColor: C.card, borderColor: '#33353f', borderWidth: 1, borderRadius: 14, color: C.text, paddingHorizontal: 16, height: 50, fontSize: 16 };
  const label = { color: C.mute, fontSize: 13, marginBottom: 6 };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, alignItems: 'center', paddingTop: pad.top + 8, paddingBottom: pad.bottom + 24, paddingHorizontal: 28 }}>
        <Stage progress={progress} />
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 32, fontWeight: '700', textAlign: 'center', marginTop: 4, letterSpacing: -0.5 }}>Your AIs. One room.</Text>
        <Text style={{ color: C.mute, fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 12, maxWidth: 290 }}>Bring the AIs you already use, and your team, into one conversation.</Text>
        <View style={{ flexGrow: 1, minHeight: 28 }} />
        <View style={{ alignSelf: 'stretch', gap: 12 }}>
          {Platform.OS === 'ios' && <AppleAuthentication.AppleAuthenticationButton buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE} buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE} cornerRadius={14} style={{ height: 52 }} onPress={apple} />}
          {Platform.OS === 'ios' && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 4 }}>
              <View style={{ flex: 1, height: 1, backgroundColor: C.line }} /><Text style={{ color: C.mute, fontSize: 13 }}>or use your email</Text><View style={{ flex: 1, height: 1, backgroundColor: C.line }} />
            </View>)}
          {signup && <View><Text style={label}>Your name</Text><TextInput accessibilityLabel="Your name" style={input} placeholder="First and last name" placeholderTextColor="#7d818d" autoComplete="name" value={name} onChangeText={setName} /></View>}
          <View><Text style={label}>Email address</Text><TextInput accessibilityLabel="Email address" style={input} placeholder="you@example.com" placeholderTextColor="#7d818d" autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} /></View>
          <View><Text style={label}>Password</Text><View><TextInput accessibilityLabel="Password" style={[input, { paddingRight: 52 }]} placeholder={signup ? 'At least 8 characters' : 'Your password'} placeholderTextColor="#7d818d" secureTextEntry={!showPw} autoComplete={signup ? 'new-password' : 'current-password'} value={password} onChangeText={setPassword} onSubmitEditing={submit} /><Pressable accessibilityRole="button" accessibilityLabel={showPw ? 'Hide password' : 'Show password'} onPress={() => setShowPw((v) => !v)} hitSlop={8} style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 52, alignItems: 'center', justifyContent: 'center' }}><Icon name={showPw ? 'eyeoff' : 'eye'} color={C.mute} size={22} /></Pressable></View></View>
          <ErrorText>{err}</ErrorText>
          {busy ? <View style={{ height: 52, justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View> : <Button title={signup ? 'Create my account' : 'Sign in'} onPress={submit} />}
        </View>
        <Pressable onPress={() => { setSignup(!signup); setErr(''); }} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', marginTop: 10 }}>
          <Text style={{ color: C.mute, fontSize: 14 }}>{signup ? 'Already have an account? ' : 'New here? '}<Text style={{ color: C.text, fontWeight: '600' }}>{signup ? 'Sign in' : 'Create a free account'}</Text></Text>
        </Pressable>
        <Text style={{ color: C.mute, fontSize: 12, lineHeight: 18, textAlign: 'center' }}>By continuing you agree to the <Text accessibilityRole="link" style={{ color: C.text }} onPress={() => Linking.openURL(SITE + '/terms')}>Terms</Text> and <Text accessibilityRole="link" style={{ color: C.text }} onPress={() => Linking.openURL(SITE + '/privacy')}>Privacy Policy</Text>.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
