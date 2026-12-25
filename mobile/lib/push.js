// Phone notifications: ask permission once, hand this phone's token to the server, and open the room when an alert is tapped.
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { post } from './api';

Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }) });

let myToken = null;
// Show the number of unread messages on the app icon, and tell the server so it stays right while the app is closed.
export async function setBadge(count) {
  try { await Notifications.setBadgeCountAsync(count); if (myToken) await post('/push/badge', { token: myToken, count }); } catch { /* the icon count is a nicety */ }
}
// ask: false only registers a phone that already said yes. The question itself waits for askForPush, after the first message sent.
export async function registerForPush(ask = true) {
  try {
    if (!Device.isDevice) return null;
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted' && ask) ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== 'granted') return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    myToken = token;
    await post('/push/register', { token });
    return token;
  } catch { return null; } // notifications are a convenience; never break sign-in over them
}
let asked = false;
export const askForPush = () => { if (!asked) { asked = true; registerForPush(); } };
export async function forgetPush() {
  try { const projectId = Constants.expoConfig?.extra?.eas?.projectId; const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data; await post('/push/unregister', { token }); } catch { /* fine */ }
}
