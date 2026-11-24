import { useState } from 'react';
import { View, Text, TextInput, Pressable, ActivityIndicator, KeyboardAvoidingView, Platform, Linking } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { post, BASE } from '../../lib/api';
import { useSession } from '../../lib/session';
import { C } from '../../lib/theme';

export default function SignIn() {
  const { setUser } = useSession();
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
  const input = { backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 10, color: C.text, padding: 14, fontSize: 16 };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.bg, justifyContent: 'center', padding: 24, gap: 14 }}>
      <Text style={{ color: C.text, fontSize: 30, fontWeight: '700', textAlign: 'center' }}>2Bot2</Text>
      <Text style={{ color: C.mute, textAlign: 'center', marginBottom: 10 }}>{signup ? 'Create your account' : 'Sign in to your rooms'}</Text>
      {Platform.OS === 'ios' && <AppleAuthentication.AppleAuthenticationButton buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE} buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE} cornerRadius={10} style={{ height: 48 }} onPress={apple} />}
      <Text style={{ color: C.mute, textAlign: 'center' }}>or use your email</Text>
      {signup && <TextInput style={input} placeholder="Your name" placeholderTextColor={C.mute} value={name} onChangeText={setName} />}
      <TextInput style={input} placeholder="Email address" placeholderTextColor={C.mute} autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} />
      <TextInput style={input} placeholder="Password" placeholderTextColor={C.mute} secureTextEntry autoComplete="password" value={password} onChangeText={setPassword} onSubmitEditing={submit} />
      {!!err && <Text style={{ color: C.danger }}>{err}</Text>}
      <Pressable onPress={submit} disabled={busy} style={{ backgroundColor: C.accent, borderRadius: 10, padding: 15, alignItems: 'center' }}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '600', fontSize: 16 }}>{signup ? 'Create account' : 'Sign in'}</Text>}
      </Pressable>
      <Pressable onPress={() => setSignup(!signup)}><Text style={{ color: C.accent, textAlign: 'center' }}>{signup ? 'Already have an account? Sign in' : 'New to 2Bot2? Create an account'}</Text></Pressable>
      {signup && <Text style={{ color: C.mute, fontSize: 12, textAlign: 'center' }}>By creating an account you agree to the <Text style={{ color: C.accent }} onPress={() => Linking.openURL(BASE + '/terms')}>Terms</Text> and <Text style={{ color: C.accent }} onPress={() => Linking.openURL(BASE + '/privacy')}>Privacy policy</Text>.</Text>}
    </KeyboardAvoidingView>
  );
}
