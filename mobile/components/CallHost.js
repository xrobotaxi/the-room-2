// Voice calls. The call runs in a small page from the 2Bot2 site, shown inside the app, so a person on the phone and a person
// on the website are in the same call. It lives here, above every screen, so the call keeps going while you go back to the chat:
// the call screen folds down to a green bar at the top, and a tap on the bar brings it back.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, ActivityIndicator, Linking, Alert } from 'react-native';
import { useSafeAreaInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useKeepAwake } from 'expo-keep-awake';
import { post, SITE } from '../lib/api';
import { C } from '../lib/theme';
import { IconButton, Button, Icon } from './ui';

const CallCtx = createContext({ roomId: null, on: false, start: () => {} });
export const useCall = () => useContext(CallCtx);
const IDLE = { on: false, muted: false, others: 0, room: '' };
const INK = '#06140b'; // dark text on the green bar
function Awake() { useKeepAwake(); return null; } // the screen stays on during a call

export function CallProvider({ user, children }) {
  const insets = useSafeAreaInsets();
  const [call, setCall] = useState(null); // { roomId, ring, n } while a call screen exists
  const [url, setUrl] = useState(null); const [err, setErr] = useState(''); const [old, setOld] = useState(false);
  const [open, setOpen] = useState(false); // true: the call screen covers the app. false: folded down to the bar
  const [live, setLive] = useState(IDLE); // what the call page last reported
  const web = useRef(null); const leaving = useRef(false); const gen = useRef(0);
  const run = (js) => { try { web.current?.injectJavaScript(js + '; true;'); } catch { /* the page is gone */ } };

  const end = useCallback(() => { gen.current++; leaving.current = false; setCall(null); setUrl(null); setErr(''); setOld(false); setOpen(false); setLive(IDLE); }, []);
  // Leave: tell the page to hang up, then close. If the page does not answer, tell the server ourselves and close anyway.
  const hangUp = useCallback(() => {
    if (!call) return; const g = gen.current, id = call.roomId;
    if (!url || err) { post(`/rooms/${id}/voice/leave`).catch(() => {}); end(); return; } // no call page to ask: just close
    leaving.current = true;
    run('window.leaveCall && window.leaveCall()');
    setTimeout(() => { if (gen.current !== g) return; post(`/rooms/${id}/voice/leave`).catch(() => {}); end(); }, 900);
  }, [call, url, err, end]);
  const start = useCallback((roomId, ring) => {
    if (call && call.roomId !== roomId) Alert.alert('You are already in a call', 'Leave that call first, then start this one.');
    else if (!call) setCall({ roomId, ring: Boolean(ring), n: 0 });
    setOpen(true);
  }, [call]);

  // A fresh pass each time a call screen opens (or Try again is pressed): a pass works once and only for a minute.
  useEffect(() => {
    if (!call) return; let on = true; setUrl(null); setErr(''); setOld(false);
    (async () => {
      try { const r = await post(`/rooms/${call.roomId}/voice/handoff`); if (on) setUrl(r.url + (call.ring ? '&ring=1' : '')); }
      catch (e) { if (on) { setOld(e.status === 404); setErr(e.status === 404 ? 'Calls inside the app are not switched on for this room yet.' : e.message); } }
    })();
    return () => { on = false; };
  }, [call?.roomId, call?.n]);
  useEffect(() => { if (!user && call) hangUp(); }, [user?.id]); // signing out ends the call

  const onMessage = (ev) => {
    let m; try { m = JSON.parse(ev.nativeEvent.data); } catch { return; }
    if (m.type === 'close') end();
    else if (m.type === 'state') { setLive({ on: Boolean(m.on), muted: Boolean(m.muted), others: Number(m.others) || 0, room: String(m.room || '') }); if (!m.on && !leaving.current) setOpen(true); }
    else if (m.type === 'ended' && !leaving.current) setOpen(true); // the call dropped: bring the screen back so it is not missed
  };
  const fail = (text) => { setErr(text); setLive(IDLE); setOpen(true); };
  const mine = (u) => u.startsWith(SITE + '/') || u === SITE || u.startsWith('about:');
  const bar = Boolean(call && !open && live.on);
  const value = useMemo(() => ({ roomId: call?.roomId || null, on: live.on, start }), [call?.roomId, live.on, start]);
  const pill = { height: 34, paddingHorizontal: 14, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(6,20,11,0.16)' };

  return (
    <CallCtx.Provider value={value}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        {bar ? (
          <View style={{ backgroundColor: C.good, paddingTop: insets.top }}>
            {/* Three buttons side by side, not one inside another: VoiceOver cannot reach a button that sits inside a button. */}
            <View style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10 }}>
              <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="You are in a call. Open the call screen" style={{ flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Icon name="phone" color={INK} size={18} />
                <Text numberOfLines={1} style={{ flex: 1, color: INK, fontSize: 15, fontWeight: '700' }}>{live.others ? 'In a call' : 'Calling'}{live.room ? ` · ${live.room}` : ''}</Text>
              </Pressable>
              <Pressable onPress={() => run('window.toggleMute && window.toggleMute()')} hitSlop={8} accessibilityRole="button" accessibilityLabel={live.muted ? 'Unmute your microphone' : 'Mute your microphone'} style={[pill, live.muted && { backgroundColor: INK }]}>
                <Text style={{ color: live.muted ? C.good : INK, fontSize: 14, fontWeight: '700' }}>{live.muted ? 'Unmute' : 'Mute'}</Text>
              </Pressable>
              <Pressable onPress={hangUp} hitSlop={8} accessibilityRole="button" accessibilityLabel="Leave the call" style={[pill, { backgroundColor: C.accent }]}>
                <Text style={{ color: C.onAccent, fontSize: 14, fontWeight: '700' }}>Leave</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {/* With the bar showing, the screens below start under it, so they no longer need room for the notch. */}
        <View style={{ flex: 1 }}>
          <SafeAreaInsetsContext.Provider value={bar ? { ...insets, top: 0 } : insets}>{children}</SafeAreaInsetsContext.Provider>
        </View>
        {/* The call screen. Folded down it stays alive, one dot big and see-through, so the call keeps going. */}
        {call ? (
          <View pointerEvents={open ? 'auto' : 'none'} accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
            style={open ? { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 10, backgroundColor: C.bg, paddingTop: insets.top } : { position: 'absolute', top: 0, left: 0, width: 1, height: 1, opacity: 0, overflow: 'hidden' }}>
            <Awake />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingBottom: 6, display: open ? 'flex' : 'none' }}>
              <IconButton icon="back" label={live.on ? 'Back to the chat. The call keeps going' : 'Close'} onPress={() => (live.on ? setOpen(false) : hangUp())} />
              <View style={{ flex: 1 }}>
                <Text accessibilityRole="header" style={{ color: C.text, fontSize: 17, fontWeight: '600' }}>Voice call</Text>
                {live.on ? <Text style={{ color: C.mute, fontSize: 12 }}>The arrow takes you back to the chat. The call keeps going.</Text> : null}
              </View>
            </View>
            {err ? (
              <View style={{ flex: 1, padding: 20, gap: 14, justifyContent: 'center' }}>
                <Text accessibilityRole="alert" style={{ color: C.text, fontSize: 17, textAlign: 'center' }}>{err}</Text>
                {old ? <Button title="Open the call in Safari" onPress={() => { Linking.openURL(`${SITE}/room/${call.roomId}`); end(); }} /> : <Button title="Try again" onPress={() => setCall((c) => (c ? { ...c, n: c.n + 1 } : c))} />}
                <Button title="Back to the room" kind="plain" onPress={end} />
              </View>
            ) : !url ? (
              <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={C.accent} /></View>
            ) : (
              <WebView
                ref={web} key={`${call.roomId}:${call.n}`} source={{ uri: url }} style={{ flex: 1, backgroundColor: C.bg }} containerStyle={{ backgroundColor: C.bg }}
                allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false} mediaCapturePermissionGrantType="grant"
                javaScriptEnabled domStorageEnabled bounces={false} overScrollMode="never" allowsBackForwardNavigationGestures={false}
                onMessage={onMessage}
                onShouldStartLoadWithRequest={(r) => mine(r.url)}
                onError={() => fail('The call screen could not load. Check your connection.')}
                onHttpError={(e) => { if (e.nativeEvent.statusCode >= 400) fail(e.nativeEvent.statusCode === 410 ? 'That took too long to open.' : 'The call screen could not load.'); }}
                onContentProcessDidTerminate={() => fail('The call stopped.')}
              />
            )}
          </View>
        ) : null}
      </View>
    </CallCtx.Provider>
  );
}
