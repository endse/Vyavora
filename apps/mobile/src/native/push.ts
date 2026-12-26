import * as Notifications from 'expo-notifications';
import { pushTarget, type PushTarget } from '../lib/push-target';
import { handledPush, keepHandledPush } from '../shop/prefs';

/** Notifications on this phone, sent by Firebase from our own server. */

/** NOT_SET_UP: this build of the app has no Firebase project. */
export type PushState = 'ON' | 'BLOCKED' | 'NOT_SET_UP' | 'FAILED';

// While the app is open it shows them itself.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** The names are also in the server's messages. */
async function makeChannels(): Promise<void> {
  await Notifications.setNotificationChannelAsync('answers', { name: 'Customer answers', importance: Notifications.AndroidImportance.HIGH });
  await Notifications.setNotificationChannelAsync('answers_quiet', { name: 'Changes to a customer answer', importance: Notifications.AndroidImportance.LOW });
  await Notifications.setNotificationChannelAsync('morning', { name: 'Morning summary', importance: Notifications.AndroidImportance.DEFAULT });
}

/** Gives the phone's address for notifications to `register`, and says whether they will show. */
export async function startPush(register: (token: string) => Promise<unknown>, ask: boolean): Promise<PushState> {
  let token: string;
  try {
    token = (await Notifications.getDevicePushTokenAsync()).data;
  } catch (e) {
    return /FirebaseApp|not initialized/i.test(String(e)) ? 'NOT_SET_UP' : 'FAILED';
  }
  try {
    // Android asks the person only once there is a channel.
    await makeChannels();
    await register(token);
    const { granted } = await (ask ? Notifications.requestPermissionsAsync() : Notifications.getPermissionsAsync());
    return granted ? 'ON' : 'BLOCKED';
  } catch {
    return 'FAILED';
  }
}

/** Firebase gave this phone a new address. */
export function onNewPushToken(listener: (token: string) => void): () => void {
  const sub = Notifications.addPushTokenListener(({ data }) => listener(data));
  return () => sub.remove();
}

export function onPushArrived(listener: () => void): () => void {
  const sub = Notifications.addNotificationReceivedListener(listener);
  return () => sub.remove();
}

/** Called for each tap on a notification, also the one that started the app. */
export function onPushTapped(open: (to: PushTarget) => void): () => void {
  const take = (tap: Notifications.NotificationResponse | null) => {
    if (!tap) return;
    const { request, date } = tap.notification;
    // Android hands over the same tap again when the app is opened from the recent apps.
    const id = `${request.identifier} ${date}`;
    Notifications.clearLastNotificationResponse();
    const to = pushTarget(request.content.data);
    if (!to || id === handledPush()) return;
    keepHandledPush(id);
    open(to);
  };
  const sub = Notifications.addNotificationResponseReceivedListener(take);
  take(Notifications.getLastNotificationResponse());
  return () => sub.remove();
}

/** Signing out: names and amounts must not stay on the phone. */
export const clearPushes = (): void => void Notifications.dismissAllNotificationsAsync().catch(() => {});
