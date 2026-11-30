import { useState } from 'react';
import { View, Text, TextInput, Pressable, ActivityIndicator, KeyboardAvoidingView, Platform, Linking, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as AppleAuthentication from 'expo-apple-authentication';
import { post, SITE } from '../../lib/api';
import { useSession } from '../../lib/session';
import { C } from '../../lib/theme';
import { Icon, Button, ErrorText } from '../../components/ui';

export default function SignIn() {
  const { setUser } = useSession(); const pad = useSafeAreaInsets();
  const [signup, setSignup] = useState(false);
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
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
  const input = { backgroundColor: C.card, borderColor: '#33353f', borderWidth: 1, borderRadius: 14, color: C.text, paddingHorizontal: 16, height: 50, fontSize: 16 };
  const label = { color: C.mute, fontSize: 13, marginBottom: 6 };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, alignItems: 'center', paddingTop: pad.top + 44, paddingBottom: pad.bottom + 24, paddingHorizontal: 28 }}>
        {/* The 2Bot2 mark: the red ring from the home page. */}
        <View style={{ width: 168, height: 168, borderRadius: 84, backgroundColor: 'rgba(224,38,58,0.05)', alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 144, height: 144, borderRadius: 72, backgroundColor: 'rgba(224,38,58,0.10)', alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 124, height: 124, borderRadius: 62, borderWidth: 2, borderColor: '#e0263a', backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <Icon name="bot" size={34} />
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>2Bot2</Text>
            </View>
          </View>
        </View>
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 32, fontWeight: '700', textAlign: 'center', marginTop: 22, letterSpacing: -0.5 }}>Your AIs. One room.</Text>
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
          <View><Text style={label}>Password</Text><TextInput accessibilityLabel="Password" style={input} placeholder={signup ? 'At least 8 characters' : 'Your password'} placeholderTextColor="#7d818d" secureTextEntry autoComplete={signup ? 'new-password' : 'current-password'} value={password} onChangeText={setPassword} onSubmitEditing={submit} /></View>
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
