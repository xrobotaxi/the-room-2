import { getItem, setItem } from './store';
// The app's looks. "standard" is the site's own dark look; Future and Neon Coast are the two themes the app carries.
// "C" is the live palette every screen reads; switching swaps its values and the app redraws.
// who: the six colors people and AIs get in a room, in the order they first speak (the same idea as the website).
export const THEMES = {
  standard: { label: 'Standard', bg: '#0e0f13', card: '#17181e', bar: '#121318', line: '#2a2c36', text: '#f3f3f5', mute: '#a9adb9', accent: '#d31f33', onAccent: '#ffffff', me: '#ff8791', danger: '#ff8791', good: '#35c26b', blue: '#2563eb', glow: null,
    who: ['#4da3ff', '#3ddc84', '#ffb347', '#c792ea', '#2dd4bf', '#ff7eb6'] },
  future: { label: 'Future', bg: '#070b14', card: '#0f1626', bar: '#0a101c', line: '#1e2c4a', text: '#e8f1ff', mute: '#8fa3c8', accent: '#38d6ff', onAccent: '#04121a', me: '#38d6ff', danger: '#ff6b8b', good: '#29f0c3', blue: '#2563eb', glow: '#123d66',
    who: ['#22e1ff', '#29f0c3', '#ffb347', '#cf9bff', '#6af0ff', '#ff7cc0'] },
  neon: { label: 'Neon Coast', bg: '#150a24', card: '#22123a', bar: '#1a0c2c', line: '#44236b', text: '#fff1fb', mute: '#cfa9e0', accent: '#ff4fd8', onAccent: '#1c0424', me: '#ff4fd8', danger: '#ff7a59', good: '#3ddc84', blue: '#2563eb', glow: '#43145f',
    who: ['#4feeff', '#ffd166', '#ff9a4a', '#ff7cc6', '#9be8ff', '#b8f28a'] },
};
export const PRO_THEMES = ['future', 'neon'];
export const C = { ...THEMES.standard };
export const applyTheme = (name) => { const ok = name in THEMES ? name : 'standard'; Object.assign(C, THEMES[ok]); return ok; };
export const loadTheme = async () => applyTheme(await getItem('theme'));
export const saveTheme = async (name) => { const ok = applyTheme(name); await setItem('theme', ok); return ok; };
