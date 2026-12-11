// Asks once before anything of yours goes to an AI company (Apple's rule 5.1.2). Shown only when the server says this account has it (user.safety).
// ensure() answers true when the person has already agreed, or agrees now; false when they choose Not now.
import { useRef, useState } from 'react';
import { View, Text, Modal, Linking, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { post, SITE } from '../lib/api';
import { useSession } from '../lib/session';
import { C } from '../lib/theme';
import { Button, ErrorText } from './ui';

export function useAiConsent() {
  const { user, setUser } = useSession(); const pad = useSafeAreaInsets();
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const waiting = useRef(null);
  const needed = Boolean(user?.safety) && !user?.ai_consent;
  const ensure = () => {
    if (!needed) return Promise.resolve(true);
    setErr(''); setOpen(true);
    return new Promise((resolve) => { waiting.current = resolve; });
  };
  const finish = (ok) => { setOpen(false); const r = waiting.current; waiting.current = null; r?.(ok); };
  const allow = async () => {
    setBusy(true); setErr('');
    try { const r = await post('/ai-consent', { on: true }); setUser((u) => ({ ...u, ...r })); finish(true); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const sheet = (
    <Modal visible={open} animationType="slide" transparent onRequestClose={() => finish(false)}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
        <View style={{ maxHeight: '90%', backgroundColor: C.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderTopWidth: 1, borderColor: C.line, paddingHorizontal: 20, paddingTop: 10, paddingBottom: pad.bottom + 16 }}>
          <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: '#3a3c47', alignSelf: 'center', marginBottom: 8 }} />
          <ScrollView style={{ flexGrow: 0 }}>
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 22, fontWeight: '700' }}>Share this room with AI?</Text>
            <Text style={{ color: C.text, fontSize: 15, lineHeight: 22, marginTop: 10 }}>
              When an AI assistant is in a room, what is said there is sent to the company that runs that AI so it can answer. That includes messages, pictures and files, and the name of whoever sent them.
            </Text>
            <Text style={{ color: C.mute, fontSize: 14, lineHeight: 20, marginTop: 10 }}>
              These companies include OpenAI (ChatGPT), Anthropic (Claude), Google (Gemini), xAI (Grok), and the company behind any other AI that you or someone in the room connects. Each one handles it under its own privacy policy. 2Bot2 does not sell your data.
            </Text>
            <Text style={{ color: C.mute, fontSize: 14, lineHeight: 20, marginTop: 10 }}>
              If you choose Not now, no AI is brought in by you and nothing you write is sent to a room that has an AI in it. You can change this any time in Settings.{' '}
              <Text accessibilityRole="link" style={{ color: C.text }} onPress={() => Linking.openURL(SITE + '/privacy')}>Privacy policy</Text>
            </Text>
          </ScrollView>
          {err ? <ErrorText>{err}</ErrorText> : null}
          <Button title={busy ? 'Saving…' : 'Allow'} onPress={allow} disabled={busy} style={{ marginTop: 16, minHeight: 52 }} />
          <Button title="Not now" kind="plain" onPress={() => finish(false)} style={{ marginTop: 10, minHeight: 48 }} />
        </View>
      </View>
    </Modal>
  );
  return { ensure, sheet, needed };
}

// The same words, short, for Settings.
export const AI_CONSENT_SHORT = 'When an AI is in a room, what is said there (messages, pictures, files and names) is sent to the company that runs it, such as OpenAI, Anthropic, Google or xAI.';
