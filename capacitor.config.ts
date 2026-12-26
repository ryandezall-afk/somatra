import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.powerofsimple.somatra',
  appName: 'Somatra',
  webDir: 'dist',
  backgroundColor: '#0A0C10',
  server: {
    allowNavigation: [
      '*.youtube.com',
      '*.youtube-nocookie.com',
      '*.ytimg.com',
      '*.googlevideo.com',
      '*.supabase.co',
      'ryandezall-afk.github.io',
    ],
  },
  android: {
    backgroundColor: '#0A0C10',
    allowMixedContent: false,
  },
  ios: {
    backgroundColor: '#0A0C10',
    contentInset: 'never',
    allowsLinkPreview: false,
    preferredContentMode: 'mobile',
    scrollEnabled: true,
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#0A0C10',
      overlaysWebView: true,
    },
  },
};

export default config;
