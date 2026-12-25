// The small pieces every screen shares: icons, avatars, the top bar and buttons.
import { View, Text, Pressable, Image } from 'react-native';
import Svg, { Path, Rect, Circle } from 'react-native-svg';
import { C } from '../lib/theme';
import { BASE, authHeaders } from '../lib/api';
import { useState } from 'react';
import { LOGO_PATHS, LOGO_IMAGES, logoKey } from '../lib/logos';

const ICONS = {
  eye: (c) => <><Path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" stroke={c} strokeWidth={1.8} /><Circle cx={12} cy={12} r={3} stroke={c} strokeWidth={1.8} /></>,
  eyeoff: (c) => <><Path d="M2 12s3.6-6.5 10-6.5c2 0 3.700.5 5.200 1.300M22 12s-3.600 6.500-10 6.500c-2 0-3.700-.5-5.200-1.300" stroke={c} strokeWidth={1.8} /><Circle cx={12} cy={12} r={3} stroke={c} strokeWidth={1.8} /><Path d="M4 4l16 16" stroke={c} strokeWidth={1.8} /></>,
  back: (c) => <Path d="M15 5l-7 7 7 7" stroke={c} strokeWidth={2} />,
  people: (c) => <><Circle cx={9} cy={8} r={3.2} stroke={c} strokeWidth={1.8} /><Path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17 5.5a3 3 0 010 5.8M18 14.5c1.900 .8 3 2.900 3 5.500" stroke={c} strokeWidth={1.8} /></>,
  board: (c) => <><Rect x={4} y={4} width={6} height={16} rx={1.5} stroke={c} strokeWidth={1.8} /><Rect x={14} y={4} width={6} height={10} rx={1.5} stroke={c} strokeWidth={1.8} /></>,
  send: (c) => <Path d="M12 19V5M6 11l6-6 6 6" stroke={c} strokeWidth={2} />,
  bell: (c) => <Path d="M4 18h16M6 18a6 6 0 0112 0M12 5v3M5 8l2 2M19 8l-2 2" stroke={c} strokeWidth={1.8} />,
  plus: (c) => <Path d="M12 5v14M5 12h14" stroke={c} strokeWidth={2} />,
  check: (c) => <Path d="M5 12.5l4.500 4.500L19 7.500" stroke={c} strokeWidth={2.2} />,
  phone: (c) => <Path d="M5 4h4l2 5-2.500 1.500a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z" stroke={c} strokeWidth={1.8} />,
  menu: (c) => <Path d="M4 7h16M4 12h16M4 17h10" stroke={c} strokeWidth={1.9} />,
  x: (c) => <Path d="M6 6l12 12M18 6L6 18" stroke={c} strokeWidth={1.9} />,
  down: (c) => <Path d="M6 9l6 6 6-6" stroke={c} strokeWidth={2} />,
  lock: (c) => <><Rect x={5} y={11} width={14} height={9} rx={2} stroke={c} strokeWidth={1.8} /><Path d="M8 11V8a4 4 0 018 0v3" stroke={c} strokeWidth={1.8} /></>,
  bolt: (c) => <Path d="M13 3L5 13.5h6L10 21l8-10.5h-6z" stroke={c} strokeWidth={1.8} />,
  gear: (c) => <><Circle cx={12} cy={12} r={3} stroke={c} strokeWidth={1.8} /><Path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.100 2.100M16.300 16.300l2.100 2.100M5.6 18.400l2.100-2.100M16.300 7.700l2.100-2.100" stroke={c} strokeWidth={1.8} /></>,
  globe: (c) => <><Circle cx={12} cy={12} r={9} stroke={c} strokeWidth={1.8} /><Path d="M3 12h18M12 3c3 3.200 3 14.800 0 18M12 3c-3 3.200-3 14.800 0 18" stroke={c} strokeWidth={1.8} /></>,
  cap: (c) => <><Path d="M2.500 9.500L12 5l9.500 4.500L12 14z" stroke={c} strokeWidth={1.8} /><Path d="M6.500 11.500V16c1.500 1.600 9.500 1.600 11 0v-4.500" stroke={c} strokeWidth={1.8} /></>,
  calc: (c) => <><Rect x={5} y={3} width={14} height={18} rx={2.5} stroke={c} strokeWidth={1.8} /><Path d="M8.500 7.500h7M8.500 12h.01M12 12h.01M15.500 12h.01M8.500 16h.01M12 16h.01M15.500 16h.01" stroke={c} strokeWidth={1.9} /></>,
  pen: (c) => <><Path d="M4 20l1-4.500L16.500 4l3.500 3.500L8.500 19z" stroke={c} strokeWidth={1.8} /><Path d="M14 6.500l3.500 3.500" stroke={c} strokeWidth={1.8} /></>,
  mail: (c) => <><Rect x={3} y={5.5} width={18} height={13} rx={2.5} stroke={c} strokeWidth={1.8} /><Path d="M4 7.500l8 6 8-6" stroke={c} strokeWidth={1.8} /></>,
  plane: (c) => <><Path d="M3 11.500l18-7-6.500 16-3-6.500z" stroke={c} strokeWidth={1.8} /><Path d="M11.500 14L21 4.500" stroke={c} strokeWidth={1.8} /></>,
  book: (c) => <><Path d="M4 5.500C6.500 4.300 9.500 4.300 12 6c2.500-1.700 5.500-1.700 8-.5V19c-2.500-1.200-5.500-1.200-8 .5-2.500-1.700-5.500-1.700-8-.5z" stroke={c} strokeWidth={1.8} /><Path d="M12 6v13.500" stroke={c} strokeWidth={1.8} /></>,
  wand: (c) => <><Path d="M4 20L15 9M13 7l2 2" stroke={c} strokeWidth={1.8} /><Path d="M17.5 3v3M16 4.5h3M20 9.5v2M19 10.5h2M9.5 3.5v2M8.5 4.5h2" stroke={c} strokeWidth={1.6} /></>,
  play: (c) => <Path d="M8 5.5v13l11-6.5z" stroke={c} fill={c} strokeWidth={1.6} />,
  mic: (c) => <><Rect x={9} y={3} width={6} height={11} rx={3} stroke={c} strokeWidth={1.8} /><Path d="M5.5 11.5a6.5 6.5 0 0013 0M12 18v3" stroke={c} strokeWidth={1.8} /></>,
  stop: (c) => <Rect x={7} y={7} width={10} height={10} rx={2} stroke={c} strokeWidth={2} />,
  image: (c) => <><Rect x={3.5} y={5} width={17} height={14} rx={2.5} stroke={c} strokeWidth={1.8} /><Circle cx={9} cy={10} r={1.6} stroke={c} strokeWidth={1.6} /><Path d="M4.5 17l5-4.5 3.5 3 2.5-2 4 3.5" stroke={c} strokeWidth={1.8} /></>,
  film: (c) => <><Rect x={3.5} y={5.5} width={17} height={13} rx={2.5} stroke={c} strokeWidth={1.8} /><Path d="M10 9.5v5l4.5-2.500z" stroke={c} strokeWidth={1.8} /></>,
  speaker: (c) => <><Path d="M4 9.5h3.500L12 6v12l-4.500-3.500H4z" stroke={c} strokeWidth={1.8} /><Path d="M15.500 9.500a3.500 3.500 0 010 5M18 7a7 7 0 010 10" stroke={c} strokeWidth={1.8} /></>,
  clip: (c) => <Path d="M19 11.500l-7.500 7.500a4.200 4.200 0 01-6-6L13 5.500a2.800 2.800 0 014 4L9.700 16.800a1.400 1.400 0 01-2-2L14 8.500" stroke={c} strokeWidth={1.8} />,
  trash: (c) => <Path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10.500 11v5M13.500 11v5" stroke={c} strokeWidth={1.8} />,
  bot: (c) => <><Rect x={4} y={7} width={16} height={12} rx={3} stroke={c} strokeWidth={1.6} /><Path d="M12 7V4" stroke={c} strokeWidth={1.6} /><Circle cx={12} cy={3} r={1} stroke={c} strokeWidth={1.6} /><Circle cx={9} cy={13} r={1.2} stroke={c} strokeWidth={1.6} /><Circle cx={15} cy={13} r={1.2} stroke={c} strokeWidth={1.6} /></>,
};
export function Icon({ name, size = 22, color = C.text }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round">{ICONS[name](color)}</Svg>;
}

// A person shows their first letter; an AI shows its company's mark on black, like the website.
export function Avatar({ name, provider, size = 34, userId, v }) {
  const [bad, setBad] = useState(false);
  const key = provider ? logoKey(provider) : null; const ai = Boolean(provider);
  const box = { width: size, height: size, borderRadius: size / 2, backgroundColor: ai ? '#000' : '#3a3d48', borderWidth: 1, borderColor: '#3a3c47', alignItems: 'center', justifyContent: 'center' };
  if (key && LOGO_PATHS[key]) return <View style={box}><Svg width={size * 0.6} height={size * 0.6} viewBox="0 0 24 24"><Path d={LOGO_PATHS[key]} fill="#fff" fillRule="evenodd" /></Svg></View>;
  if (key && LOGO_IMAGES[key]) return <View style={box}><Image source={LOGO_IMAGES[key]} style={{ width: size * 0.58, height: size * 0.58, tintColor: '#fff' }} resizeMode="contain" /></View>;
  if (userId && v && !bad && !provider) return <Image source={{ uri: `${BASE}/api/avatars/${userId}?v=${v}`, headers: authHeaders() }} onError={() => setBad(true)} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#3a3d48' }} />;
  return <View style={box}><Text allowFontScaling={false} style={{ color: '#fff', fontWeight: '700', fontSize: size * 0.4 }}>{(name || '?').trim().charAt(0).toUpperCase()}</Text></View>;
}

// Where a screen's top bar starts: just under the clock and the camera, the same on every screen, so the top buttons never move.
export const barTop = (pad) => Math.max(pad.top + 4, 10);

// A square button that holds one icon (44 points, the size a thumb needs). It dims while pressed.
export function IconButton({ icon, label, onPress, filled, round, color, disabled }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(disabled) }} hitSlop={4}
      style={({ pressed }) => ({ opacity: disabled ? 0.45 : pressed ? 0.6 : 1, width: 44, height: 44, borderRadius: round ? 22 : 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: filled ? C.accent : color === 'none' ? 'transparent' : C.line, backgroundColor: filled ? C.accent : color === 'none' ? 'transparent' : C.card })}>
      <Icon name={icon} color={filled ? C.onAccent : C.text} />
    </Pressable>
  );
}

export function Button({ title, onPress, kind = 'primary', disabled, icon, style }) {
  const look = kind === 'primary' ? { backgroundColor: C.accent, borderColor: C.accent } : kind === 'blue' ? { backgroundColor: C.blue, borderColor: C.blue } : kind === 'good' ? { backgroundColor: C.good, borderColor: C.good } : { backgroundColor: 'transparent', borderColor: C.line };
  const ink = kind === 'primary' ? C.onAccent : kind === 'blue' ? '#fff' : kind === 'good' ? C.onGood : kind === 'danger' ? C.danger : C.text;
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled) }}
      style={({ pressed }) => [{ minHeight: 52, borderRadius: 14, borderWidth: 1, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8, opacity: disabled ? 0.45 : 1 }, look, style, pressed ? { opacity: 0.7 } : null]}>
      {icon ? <Icon name={icon} color={ink} /> : null}
      <Text style={{ color: ink, fontSize: 16, fontWeight: '600', textAlign: 'center', flexShrink: 1 }}>{title}</Text>
    </Pressable>
  );
}

// The soft light at the top of a themed screen (Future's blue, Neon Coast's violet). Standard has none.
// Three faint rings, one inside the next, so it fades out instead of ending in a hard edge.
export function Glow() {
  if (!C.glow) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 320, overflow: 'hidden' }}>
      {[[520, 0.16], [400, 0.16], [280, 0.18]].map(([d, o]) => <View key={d} style={{ position: 'absolute', top: -d * 0.62, alignSelf: 'center', width: d * 1.5, height: d, borderRadius: d, backgroundColor: C.glow, opacity: o }} />)}
    </View>
  );
}

export const Label = ({ children, style }) => <Text style={[{ color: C.mute, fontSize: 12, fontWeight: '600', letterSpacing: 1, textTransform: 'uppercase', marginTop: 6, marginHorizontal: 4 }, style]}>{children}</Text>;
export const ErrorText = ({ children }) => (children ? <Text accessibilityRole="alert" style={{ color: C.danger, paddingHorizontal: 4 }}>{children}</Text> : null);
