import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.powerofsimple.somatra',
  appName: 'Somatra',
  webDir: 'dist',
  backgroundColor: '#0A0C10',
  android: {
    backgroundColor: '#0A0C10',
    allowMixedContent: false,
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#0A0C10',
      overlaysWebView: false,
    },
  },
};

export default config;
