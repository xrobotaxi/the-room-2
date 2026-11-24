import * as SecureStore from 'expo-secure-store';
// The three looks. "C" is the live palette every screen reads; switching a theme swaps its values and the app redraws.
export const THEMES = {
  future: { label: 'Future', bg: '#070b14', card: '#0f1626', line: '#1e2c4a', text: '#e8f1ff', mute: '#7f93b8', accent: '#38d6ff', mine: '#12324a', danger: '#ff6b8b' },
  neon: { label: 'Neon Coast', bg: '#150a24', card: '#22123a', line: '#44236b', text: '#fff1fb', mute: '#c39ad6', accent: '#ff4fd8', mine: '#4a1a5e', danger: '#ff7a59' },
  haunted: { label: 'Haunted', bg: '#0b0807', card: '#17100d', line: '#35241b', text: '#f1e3d0', mute: '#a38a73', accent: '#d9803a', mine: '#3a1a12', danger: '#e0483a' },
};
export const C = { ...THEMES.future };
export const applyTheme = (name) => { Object.assign(C, THEMES[name] || THEMES.future); return name in THEMES ? name : 'future'; };
export const loadTheme = async () => applyTheme(await SecureStore.getItemAsync('theme').catch(() => null));
export const saveTheme = async (name) => { applyTheme(name); await SecureStore.setItemAsync('theme', name).catch(() => {}); };
