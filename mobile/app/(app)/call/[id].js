// The call screen. The call itself runs in a small page from the 2Bot2 site, shown here inside the app, so a person on the
// phone and a person on the website are in the same call. The app asks the server for a one-time pass that signs that page in.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ActivityIndicator, Linking } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useKeepAwake } from 'expo-keep-awake';
import { post, SITE } from '../../../lib/api';
import { C } from '../../../lib/theme';
import { IconButton, Button } from '../../../components/ui';

export default function Call() {
  const { id, ring } = useLocalSearchParams();
  const router = useRouter(); const pad = useSafeAreaInsets();
  const [url, setUrl] = useState(null); const [err, setErr] = useState(''); const [old, setOld] = useState(false); const [n, setN] = useState(0);
  const web = useRef(null); const gone = useRef(false);
  useKeepAwake(); // the screen stays on during a call

  // A fresh pass each time the screen opens (or Try again is pressed): a pass works once and only for a minute.
  useEffect(() => {
    let live = true; setUrl(null); setErr(''); setOld(false);
    (async () => {
      try { const r = await post(`/rooms/${id}/voice/handoff`); if (live) setUrl(r.url + (ring === '1' ? '&ring=1' : '')); }
      catch (e) { if (live) { setOld(e.status === 404); setErr(e.status === 404 ? 'Calls inside the app are not switched on for this room yet.' : e.message); } }
    })();
    return () => { live = false; };
  }, [id, n]);

  const close = useCallback(() => { if (gone.current) return; gone.current = true; if (router.canGoBack()) router.back(); else router.replace(`/room/${id}`); }, [id]);
  // Back: tell the page to leave the call first, then close. If the page does not answer, close anyway.
  const leave = () => { try { web.current?.injectJavaScript('window.leaveCall && window.leaveCall(); true;'); } catch { /* the page is gone */ } setTimeout(close, 700); };
  // Leaving the screen any other way (a swipe back) also leaves the call.
  useEffect(() => () => { try { web.current?.injectJavaScript('window.leaveCall && window.leaveCall(); true;'); } catch { /* already gone */ } post(`/rooms/${id}/voice/leave`).catch(() => {}); }, [id]);

  const onMessage = (ev) => { let m; try { m = JSON.parse(ev.nativeEvent.data); } catch { return; } if (m.type === 'close') close(); };
  const mine = (u) => u.startsWith(SITE + '/') || u === SITE || u.startsWith('about:');

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: pad.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingBottom: 6 }}>
        <IconButton icon="back" label="Leave the call and go back" onPress={leave} />
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 17, fontWeight: '600', flex: 1 }}>Voice call</Text>
      </View>
      {err ? (
        <View style={{ flex: 1, padding: 20, gap: 14, justifyContent: 'center' }}>
          <Text accessibilityRole="alert" style={{ color: C.text, fontSize: 17, textAlign: 'center' }}>{err}</Text>
          {old ? <Button title="Open the call in Safari" onPress={() => Linking.openURL(`${SITE}/room/${id}`)} /> : <Button title="Try again" onPress={() => setN((x) => x + 1)} />}
          <Button title="Back to the room" kind="plain" onPress={close} />
        </View>
      ) : !url ? (
        <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View>
      ) : (
        <WebView
          ref={web} key={n} source={{ uri: url }} style={{ flex: 1, backgroundColor: C.bg }} containerStyle={{ backgroundColor: C.bg }}
          allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false} mediaCapturePermissionGrantType="grant"
          javaScriptEnabled domStorageEnabled bounces={false} overScrollMode="never" allowsBackForwardNavigationGestures={false}
          onMessage={onMessage}
          onShouldStartLoadWithRequest={(r) => mine(r.url)}
          onError={() => setErr('The call screen could not load. Check your connection.')}
          onHttpError={(e) => { if (e.nativeEvent.statusCode >= 400) setErr(e.nativeEvent.statusCode === 410 ? 'That took too long to open.' : 'The call screen could not load.'); }}
          onContentProcessDidTerminate={() => setErr('The call stopped.')}
        />
      )}
    </View>
  );
}
