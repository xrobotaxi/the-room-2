// Alexa's maze (Haunted): a room named "Alexa" fades to black, she asks for help, and you carry her through three boards without touching the sides.
// A native port of the website's mini game. Landscape, a wooden cross to walk her, 60 seconds on the clock, and the scare at the thinnest part of the last board.
import { useEffect, useRef, useState } from 'react';
import { View, Text, Image, Pressable, TextInput, StyleSheet, useWindowDimensions, Animated } from 'react-native';
import { useRouter } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useAudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';

const W = 1600, H = 900, R = 17, SPEED = 230, LIMIT = 60;
const IMG = [require('../../assets/haunt/maze1.webp'), require('../../assets/haunt/maze2.webp'), require('../../assets/haunt/maze3.webp')];
const BOARDS = [
  { start: [244, 696], circle: [244, 696, 115], rects: [[172, 150, 316, 712], [172, 150, 788, 294], [644, 150, 788, 648], [644, 504, 1208, 648], [1073, 217, 1199, 639], [1073, 217, 1663, 343]] },
  { start: [0, 280], rects: [[-63, 217, 1413, 343], [1287, 217, 1413, 507], [249, 381, 1413, 507], [258, 390, 366, 654], [258, 546, 1168, 654], [1060, 546, 1168, 809], [346, 701, 1168, 809], [346, 701, 454, 954]] },
  { start: [400, 0], rects: [[346, -54, 454, 254], [346, 146, 1382, 254], [1274, 146, 1382, 448], [484, 358, 1364, 430], [484, 358, 556, 626], [484, 554, 972, 626], [900, 554, 972, 792], [918, 738, 1322, 774]] },
];
const THREAD = [960, 738, 1322, 774];
const inRect = (r, px, py) => px >= r[0] && px < r[2] && py >= r[1] && py < r[3];
const onRoad = (b, px, py) => { const B = BOARDS[b]; if (B.circle && Math.hypot(px - B.circle[0], py - B.circle[1]) <= B.circle[2]) return true; return B.rects.some((r) => inRect(r, px, py)); };
const fits = (b, cx, cy) => { if (!onRoad(b, cx, cy)) return false; for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8; if (!onRoad(b, cx + Math.cos(a) * R, cy + Math.sin(a) * R)) return false; } return true; };
const fmt = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

export default function Alexa() {
  const router = useRouter(); const { width, height } = useWindowDimensions();
  const [phase, setPhase] = useState('dark'); // dark -> ask -> maze -> scare -> bye
  const [lines, setLines] = useState([]); const [answer, setAnswer] = useState('');
  const [board, setBoard] = useState(0); const [pos, setPos] = useState({ x: 244, y: 696, a: 0 }); const [left, setLeft] = useState(LIMIT); const [flash, setFlash] = useState(false);
  const g = useRef({ board: 0, x: 244, y: 696, a: 0, dirs: { u: 0, d: 0, l: 0, r: 0 }, mode: 'wait', deadline: 0, phase: 'dark' });
  const scream = useAudioPlayer(require('../../assets/haunt/scream.mp3')); const music = useAudioPlayer(require('../../assets/haunt/mazemusic.mp3'));
  const fade = useRef(new Animated.Value(0)).current; const timers = useRef([]);
  const later = (fn, ms) => { timers.current.push(setTimeout(fn, ms)); };
  const say = (t) => setLines((l) => [...l.slice(-3), t]);
  const go = (p) => { g.current.phase = p; setPhase(p); };
  const leave = () => router.replace('/');

  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
    Animated.timing(fade, { toValue: 1, duration: 5000, useNativeDriver: true }).start();
    later(() => { go('ask'); say('You helped me escape the first time.'); later(() => say("I'm stuck again. Will you help me get out?"), 2600); }, 6500);
    return () => { timers.current.forEach(clearTimeout); try { music.pause(); } catch {} ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {}); };
  }, []);

  const toStart = () => { const s = g.current; s.board = 0; [s.x, s.y] = BOARDS[0].start; s.a = 0; s.mode = 'wait'; s.deadline = 0; Object.assign(s.dirs, { u: 0, d: 0, l: 0, r: 0 }); setBoard(0); setLeft(LIMIT); setPos({ x: s.x, y: s.y, a: 0 }); };
  const hit = () => { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}); setFlash(true); later(() => setFlash(false), 220); toStart(); };
  const scare = (after) => {
    const s = g.current; s.mode = 'scared'; go('scare'); try { music.pause(); } catch {}
    try { scream.seekTo(0); scream.play(); } catch {}
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    later(() => { go('bye'); setLines([]); say(after); later(leave, 3400); }, 2800);
  };
  const submit = () => {
    const v = answer.trim().toLowerCase(); setAnswer('');
    if (v === 'yes' || v === 'y') { say("Thank you. Don't touch the sides."); later(() => { go('maze'); toStart(); try { music.loop = true; music.play(); } catch {} }, 3000); }
    else if (v === 'no' || v === 'n') { say("Then I'll find another way."); later(() => scare('I’m already out.'), 3200); }
    else if (v) say('Type yes or no.');
  };

  // The walking loop: hold a side of the cross to carry her that way.
  useEffect(() => {
    if (phase !== 'maze') return;
    let last = Date.now();
    const iv = setInterval(() => {
      const s = g.current, now = Date.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (s.mode === 'scared') return;
      if (s.deadline) { const l = Math.max(0, Math.ceil((s.deadline - now) / 1000)); setLeft(l); if (l <= 0) { s.deadline = 0; hit(); return; } }
      const dx = s.dirs.r - s.dirs.l, dy = s.dirs.d - s.dirs.u; if (!dx && !dy) return;
      if (!s.deadline) s.deadline = now + LIMIT * 1000;
      const len = Math.hypot(dx, dy), px = s.x + dx / len * SPEED * dt, py = s.y + dy / len * SPEED * dt;
      const n = Math.max(1, Math.ceil(Math.hypot(px - s.x, py - s.y) / 4)); let cx = s.x, cy = s.y;
      for (let k = 1; k <= n; k++) {
        const sx = s.x + (px - s.x) * k / n, sy = s.y + (py - s.y) * k / n;
        if (!fits(s.board, sx, sy)) { hit(); return; }
        cx = sx; cy = sy;
        if (s.board === 0 && cx >= W - 30) { s.board = 1; s.x = 0; s.y = cy; s.a = 90; Object.assign(s.dirs, { u: 0, d: 0, l: 0, r: 0 }); setBoard(1); setPos({ x: 0, y: cy, a: 90 }); return; }
        if (s.board === 1 && cy >= H - 80) { s.board = 2; s.x = cx; s.y = 0; s.a = 180; Object.assign(s.dirs, { u: 0, d: 0, l: 0, r: 0 }); setBoard(2); setPos({ x: cx, y: 0, a: 180 }); return; }
        if (s.board === 2 && inRect(THREAD, cx, cy) && cx >= THREAD[0]) { s.x = cx; s.y = cy; scare('Thank you for letting me out.'); return; }
      }
      s.a = Math.atan2(cy - s.y, cx - s.x) * 180 / Math.PI + 90; s.x = cx; s.y = cy; setPos({ x: cx, y: cy, a: s.a });
    }, 33);
    return () => clearInterval(iv);
  }, [phase]);

  const press = (k, v) => () => { g.current.dirs[k] = v; };
  const padSize = Math.min(height * 0.7, 190), boardW = width - padSize - 40, scale = Math.min(boardW / W, (height - 16) / H);
  const Arm = ({ k, label, style }) => <Pressable onPressIn={press(k, 1)} onPressOut={press(k, 0)} style={[s.arm, style]} accessibilityLabel={label}><Text style={s.armT}>{{ u: '▲', d: '▼', l: '◀', r: '▶' }[k]}</Text></Pressable>;

  return (
    <View style={s.root}>
      {phase === 'dark' && <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: fade }]} />}
      {(phase === 'ask' || phase === 'bye') && (
        <View style={s.center}>{lines.map((t, i) => <Text key={i} style={s.say}>{t}</Text>)}
          {phase === 'ask' && lines.length > 1 && <TextInput style={s.in} value={answer} onChangeText={setAnswer} onSubmitEditing={submit} placeholder="yes / no" placeholderTextColor="#6b5448" autoCapitalize="none" autoCorrect={false} autoFocus />}
        </View>)}
      {phase === 'maze' && (
        <View style={s.row}>
          <View style={{ width: W * scale, height: H * scale, overflow: 'hidden' }}>
            <View style={{ width: W, height: H, transform: [{ translateX: -(W - W * scale) / 2 }, { translateY: -(H - H * scale) / 2 }, { scale }] }}>
              <Image source={IMG[board]} style={{ width: W, height: H }} />
              <Image source={require('../../assets/haunt/mazechar.webp')} style={{ position: 'absolute', left: -40, top: -40, width: 80, height: 80, transform: [{ translateX: pos.x }, { translateY: pos.y }, { rotate: pos.a + 'deg' }] }} />
              {flash && <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(200,0,0,.45)' }]} />}
            </View>
          </View>
          <View style={{ width: padSize, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={[s.timer, left <= 10 && { color: '#ff3b2f' }]}>{fmt(left)}</Text>
            <View style={{ width: padSize, height: padSize }}>
              <Arm k="u" label="up" style={{ left: padSize / 3, top: 0 }} /><Arm k="l" label="left" style={{ left: 0, top: padSize / 3 }} /><Arm k="r" label="right" style={{ right: 0, top: padSize / 3 }} /><Arm k="d" label="down" style={{ left: padSize / 3, bottom: 0 }} />
            </View>
          </View>
        </View>)}
      {phase === 'scare' && <View style={s.center}><Image source={require('../../assets/haunt/face.webp')} style={{ width: height * 0.95, height: height * 0.95 }} resizeMode="contain" /></View>}
      <Pressable onPress={leave} style={s.leave}><Text style={{ color: '#6b5448' }}>leave</Text></Pressable>
    </View>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' }, center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  say: { color: '#e9b27a', fontSize: 22, textAlign: 'center', fontStyle: 'italic' },
  in: { borderBottomColor: '#6b5448', borderBottomWidth: 1, color: '#e9b27a', fontSize: 20, minWidth: 160, textAlign: 'center', padding: 6 },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20 },
  arm: { position: 'absolute', width: '34%', height: '34%', backgroundColor: '#3b2416', borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderColor: '#7a5233', borderWidth: 2 },
  armT: { color: '#e9b27a', fontSize: 26 }, timer: { color: '#e9b27a', fontSize: 28, marginBottom: 8, fontVariant: ['tabular-nums'] },
  leave: { position: 'absolute', top: 10, right: 16, padding: 8 },
});
