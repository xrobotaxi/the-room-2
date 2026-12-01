// Phone notifications: ask permission once, hand this phone's token to the server, and open the room when an alert is tapped.
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { post } from './api';

Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });

export async function registerForPush() {
  try {
    if (!Device.isDevice) return null;
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== 'granted') return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await post('/push/register', { token });
    return token;
  } catch { return null; } // notifications are a convenience; never break sign-in over them
}
export async function forgetPush() {
  try { const projectId = Constants.expoConfig?.extra?.eas?.projectId; const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data; await post('/push/unregister', { token }); } catch { /* fine */ }
}
