import { Capacitor } from '@capacitor/core';

/** Running inside the Android or iOS app (Capacitor) rather than a browser. */
export const isNativeApp = Capacitor.isNativePlatform();

/** The hosted web app. The phone apps use it for addresses that must be on the web: sign-in returns and note links. */
export const HOSTED_URL = 'https://camrontucker.github.io/MarkdownNotes/';

/** Opens a web address outside the app: a new tab on the web, the system's in-app browser in the phone apps. */
export async function openExternal(url: string) {
  if (!isNativeApp) return void window.open(url, '_blank', 'noopener,noreferrer');
  const { Browser } = await import('@capacitor/browser');
  await Browser.open({ url });
}
