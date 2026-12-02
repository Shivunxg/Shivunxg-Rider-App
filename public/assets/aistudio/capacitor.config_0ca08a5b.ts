import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sendit.riderflow',
  appName: 'RiderFlow',
  webDir: 'dist',
  android: {
    buildOptions: {
      releaseType: 'APK',
    },
  },
  server: {
    url: 'https://shivunxg-rider-flow.vercel.app',
    cleartext: false,
  },
};

export default config;
