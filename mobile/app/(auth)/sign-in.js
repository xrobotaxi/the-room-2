import { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, ActivityIndicator, KeyboardAvoidingView, Platform, Linking, ScrollView, Animated, Easing, AccessibilityInfo } from 'react-native';
import Svg, { Rect, Path, Defs, LinearGradient, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as WebBrowser from 'expo-web-browser';
import { post, SITE } from '../../lib/api';
import { useSession } from '../../lib/session';
import { C } from '../../lib/theme';
import { Button, ErrorText, Avatar, Icon } from '../../components/ui';

// The real 2Bot2 mark, as in the app icon: a rounded square holding a thick turned square (diamond) with a solid diamond in the middle, in silver.
function Mark({ size = 64 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 34 34" fill="none">
      <Defs><LinearGradient id="silver" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#f4f5f8" /><Stop offset="1" stopColor="#9399a8" /></LinearGradient></Defs>
      <Rect x={1} y={1} width={32} height={32} rx={7.5} stroke="url(#silver)" strokeWidth={1.2} />
      <Path d="M17 8.55L25.45 17L17 25.45L8.55 17Z" stroke="url(#silver)" strokeWidth={2.9} strokeLinejoin="miter" />
      <Path d="M17 13.4L20.6 17L17 20.6L13.4 17Z" fill="url(#silver)" />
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
      <View style={{ width: 96, height: 96, borderRadius: 48, borderWidth: 2, borderColor: C.accent, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}><Mark size={52} /></View>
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
  const [showEmail, setShowEmail] = useState(false); // email sign-in stays folded into one button until it is tapped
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
  // Google: the website's own Google sign-in opens in the phone's secure sign-in sheet; it hands back a one-time code that the server trades for a session.
  const google = async () => {
    setErr('');
    try {
      const r = await WebBrowser.openAuthSessionAsync(SITE + '/auth/google/start?for=app', 'twobot2://auth');
      if (r.type !== 'success') return;
      const q = new URL(r.url).searchParams, code = q.get('code');
      if (!code) { setErr('Google sign-in did not finish. Please try again.'); return; }
      setBusy(true);
      const out = await post('/auth/google-app', { code });
      setUser(out.user);
    } catch (e) { setErr(e.message || 'Google sign-in failed.'); } finally { setBusy(false); }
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
          <Pressable onPress={google} accessibilityRole="button" accessibilityLabel="Continue with Google" style={{ height: 52, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10 }}>
            <Svg width={18} height={18} viewBox="0 0 48 48"><Path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" /><Path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" /><Path fill="#FBBC05" d="M10.5 28.7c-.5-1.5-.8-3-.8-4.700s.3-3.200.8-4.700l-7.900-6.100C.9 16.400 0 20.100 0 24s.9 7.600 2.600 10.800l7.900-6.100z" /><Path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.600-5.900c-2.100 1.400-4.900 2.300-8.300 2.300-6.300 0-11.600-4.100-13.500-9.800l-7.900 6.100C6.500 42.600 14.600 48 24 48z" /></Svg>
            <Text style={{ color: '#1f1f1f', fontSize: 17, fontWeight: '500' }}>Continue with Google</Text>
          </Pressable>
          <ErrorText>{err}</ErrorText>
          {!showEmail ? (
            <Pressable onPress={() => setShowEmail(true)} accessibilityRole="button" accessibilityLabel="Continue with email" style={{ height: 52, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: C.text, fontSize: 17, fontWeight: '500' }}>Continue with email</Text>
            </Pressable>
          ) : (
            <>
              {signup && <View><Text style={label}>Your name</Text><TextInput accessibilityLabel="Your name" style={input} placeholder="First and last name" placeholderTextColor="#7d818d" autoComplete="name" value={name} onChangeText={setName} /></View>}
              <View><Text style={label}>Email address</Text><TextInput accessibilityLabel="Email address" style={input} placeholder="you@example.com" placeholderTextColor="#7d818d" autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} /></View>
              <View><Text style={label}>Password</Text><View><TextInput accessibilityLabel="Password" style={[input, { paddingRight: 52 }]} placeholder={signup ? 'At least 8 characters' : 'Your password'} placeholderTextColor="#7d818d" secureTextEntry={!showPw} autoComplete={signup ? 'new-password' : 'current-password'} value={password} onChangeText={setPassword} onSubmitEditing={submit} /><Pressable accessibilityRole="button" accessibilityLabel={showPw ? 'Hide password' : 'Show password'} onPress={() => setShowPw((v) => !v)} hitSlop={8} style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 52, alignItems: 'center', justifyContent: 'center' }}><Icon name={showPw ? 'eyeoff' : 'eye'} color={C.mute} size={22} /></Pressable></View></View>
              {busy ? <View style={{ height: 52, justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View> : <Button title={signup ? 'Create my account' : 'Sign in'} onPress={submit} />}
            </>
          )}
        </View>
        <Pressable onPress={() => { if (!showEmail) { setSignup(true); setShowEmail(true); } else setSignup(!signup); setErr(''); }} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', marginTop: 10 }}>
          <Text style={{ color: C.mute, fontSize: 14 }}>{signup ? 'Already have an account? ' : 'New here? '}<Text style={{ color: C.text, fontWeight: '600' }}>{signup ? 'Sign in' : 'Create a free account'}</Text></Text>
        </Pressable>
        <Text style={{ color: C.mute, fontSize: 12, lineHeight: 18, textAlign: 'center' }}>By continuing you agree to the <Text accessibilityRole="link" style={{ color: C.text }} onPress={() => Linking.openURL(SITE + '/terms')}>Terms</Text> and <Text accessibilityRole="link" style={{ color: C.text }} onPress={() => Linking.openURL(SITE + '/privacy')}>Privacy Policy</Text>.</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
