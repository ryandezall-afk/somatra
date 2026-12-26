import { Capacitor } from '@capacitor/core';

export type AppPlatform = 'android' | 'ios' | 'linux' | 'web';
export type DeviceOS = 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'other';

export function isNativeCapacitorApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeTauriApp(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window ||
      '__TAURI__' in window ||
      window.location.protocol === 'tauri:' ||
      window.location.hostname === 'tauri.localhost')
  );
}

export function detectDeviceOS(): DeviceOS {
  if (typeof navigator === 'undefined') return 'other';
  const ua = (navigator.userAgent || '').toLowerCase();
  if (ua.includes('android')) return 'android';
  if (
    ua.includes('iphone') ||
    ua.includes('ipad') ||
    ua.includes('ipod') ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  ) {
    return 'ios';
  }
  if (ua.includes('win')) return 'windows';
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('linux')) return 'linux';
  return 'other';
}

export function isIosNativePlatform(): boolean {
  try {
    return Capacitor.getPlatform() === 'ios';
  } catch {
    return false;
  }
}

export interface NativeHealthPlatformCopy {
  isIos: boolean;
  fullName: string;
  shortName: string;
  description: string;
  companionTip: string;
  storeAccountName: string;
  manageSubscriptionsUrl: string;
}

export function getNativeHealthPlatformCopy(forceIos?: boolean): NativeHealthPlatformCopy {
  const isIos = forceIos ?? isIosNativePlatform();
  if (isIos) {
    return {
      isIos: true,
      fullName: 'Apple Health',
      shortName: 'Apple Health',
      description:
        'Syncs Apple Watch, iPhone & HealthKit-compatible wearables (Oura, Garmin, WHOOP & more)',
      companionTip:
        'Allow read access when prompted, or manage permissions anytime in Settings → Health → Data Access & Devices → Somatra.',
      storeAccountName: 'Apple Account',
      manageSubscriptionsUrl: 'https://apps.apple.com/account/subscriptions',
    };
  }
  return {
    isIos: false,
    fullName: 'Google Health Connect',
    shortName: 'Health Connect',
    description: 'Syncs Pixel Watch, Samsung Galaxy Watch, Fitbit, Garmin, Oura & more',
    companionTip: "Make sure Health Connect sync is turned on in your watch's companion app.",
    storeAccountName: 'Google account',
    manageSubscriptionsUrl: 'https://play.google.com/store/account/subscriptions',
  };
}

/**
 * Opens an external http(s) URL in an in-app SFSafariViewController / Chrome Custom Tab
 * via `@capacitor/browser` on native mobile, falling back to `window.open` on web.
 */
export async function openExternalUrl(url: string): Promise<void> {
  const trimmed = url.trim();
  if (!trimmed) return;

  if (isNativeCapacitorApp() && /^https?:\/\//i.test(trimmed)) {
    try {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url: trimmed });
      return;
    } catch {
      // Fall through to window.open
    }
  }

  if (typeof window !== 'undefined') {
    window.open(trimmed, '_blank', 'noopener,noreferrer');
  }
}

export function getAppPlatform(): AppPlatform {
  try {
    if (Capacitor.isNativePlatform()) {
      const capPlatform = Capacitor.getPlatform();
      if (capPlatform === 'ios') return 'ios';
      if (capPlatform === 'android') return 'android';
    }
  } catch {
    // Fall back to Tauri / web detection in non-browser or test environments
  }

  if (!isNativeTauriApp()) return 'web';
  const os = detectDeviceOS();
  if (os === 'android') return 'android';
  if (os === 'ios') return 'ios';
  if (os === 'linux') return 'linux';
  return 'web';
}
