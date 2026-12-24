export type AppPlatform = 'android' | 'ios' | 'linux' | 'web';
export type DeviceOS = 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'other';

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

export function getAppPlatform(): AppPlatform {
  if (!isNativeTauriApp()) return 'web';
  const os = detectDeviceOS();
  if (os === 'android') return 'android';
  if (os === 'ios') return 'ios';
  if (os === 'linux') return 'linux';
  return 'web';
}
