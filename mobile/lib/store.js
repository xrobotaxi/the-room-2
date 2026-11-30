// Small things the app remembers on the phone (the sign-in, the theme, the last message you saw in each room).
// On the iPhone they go in the secure store; the browser preview used for checking screens keeps them in the page instead.
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const web = Platform.OS === 'web';
export const getItem = async (k) => { try { return web ? globalThis.localStorage?.getItem(k) ?? null : await SecureStore.getItemAsync(k); } catch { return null; } };
export const setItem = async (k, v) => { try { if (web) globalThis.localStorage?.setItem(k, v); else await SecureStore.setItemAsync(k, v); } catch { /* storage is off */ } };
export const delItem = async (k) => { try { if (web) globalThis.localStorage?.removeItem(k); else await SecureStore.deleteItemAsync(k); } catch { /* storage is off */ } };
