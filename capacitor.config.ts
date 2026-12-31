import type { CapacitorConfig } from '@capacitor/cli';

// DEMO=1: ev şəbəkəsindəki http serverə qoşulmaq üçün. Mağaza versiyası yalnız https/wss işlədir.
const demo = process.env.DEMO === '1';
const config: CapacitorConfig = {
  appId: 'az.qosha.domino',
  appName: 'Qoşa Domino',
  webDir: 'dist/web',
  backgroundColor: '#23070f',
  server: { androidScheme: demo ? 'http' : 'https', cleartext: demo },
  ios: { contentInset: 'never' },
};
export default config;
