import type { ExpoConfig } from 'expo/config';

type AppEnv = 'development' | 'staging' | 'production';
const env = (process.env.APP_ENV ?? 'development') as AppEnv;

/**
 * The API address is public configuration, not a secret. Development falls back to the local API;
 * staging and production builds stop here unless an https address is given.
 */
function apiUrl(): string {
  const url = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (env === 'development') return url || 'http://127.0.0.1:4000';
  if (!url?.startsWith('https://')) throw new Error(`EXPO_PUBLIC_API_URL must be an https:// address for ${env} builds`);
  return url;
}

const id = { development: 'com.godevsflow.app.dev', staging: 'com.godevsflow.app.staging', production: 'com.godevsflow.app' }[env];
const name = { development: 'GoDevsFlow Dev', staging: 'GoDevsFlow Staging', production: 'GoDevsFlow' }[env];

const FACE_ID = 'Use Face ID to unlock GoDevsFlow on this phone.';

const CAMERA = 'The camera scans barcodes, and takes pictures of items, supplier bills and for help requests when you ask it to.';

const COLLECTED = ['Name', 'EmailAddress', 'PhoneNumber', 'PhysicalAddress', 'OtherUserContactInfo', 'Health', 'PaymentInfo', 'OtherFinancialInfo', 'PurchaseHistory', 'UserID', 'PhotosorVideos', 'CustomerSupport', 'OtherUserContent', 'OtherDataTypes'];
/** Union of the reasons declared by React Native and the Expo modules in use; Apple does not always read those from static pods. */
const REQUIRED_REASONS = { UserDefaults: ['CA92.1'], FileTimestamp: ['C617.1', '0A2A.1', '3B52.1'], DiskSpace: ['E174.1', '85F4.1'], SystemBootTime: ['35F9.1'] };

const config: ExpoConfig = {
  name,
  slug: 'godevsflow',
  // The Expo account. A build started from any other account stops instead of making a second project there.
  owner: 'teamgodevs',
  platforms: ['ios', 'android'],
  scheme: env === 'production' ? 'godevsflow' : `godevsflow-${env}`,
  version: '1.0.0',
  runtimeVersion: { policy: 'appVersion' },
  orientation: 'default',
  userInterfaceStyle: 'light',
  // Every icon comes from docs/release/store-images/sources/make-icons.mjs.
  icon: './assets/brand/icon-1024.png',
  backgroundColor: '#f8fafc',
  ios: {
    bundleIdentifier: id,
    icon: { light: './assets/brand/icon-1024.png', dark: './assets/brand/icon-dark-1024.png', tinted: './assets/brand/icon-tinted-1024.png' },
    buildNumber: '1',
    supportsTablet: true,
    config: { usesNonExemptEncryption: false },
    // What the app itself sends to its own API, matching docs/release/12-PRIVACY-DATA-INVENTORY.md. No tracking.
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyCollectedDataTypes: COLLECTED.map((t) => ({
        NSPrivacyCollectedDataType: `NSPrivacyCollectedDataType${t}`,
        NSPrivacyCollectedDataTypeLinked: true,
        NSPrivacyCollectedDataTypeTracking: false,
        NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
      })),
      NSPrivacyAccessedAPITypes: Object.entries(REQUIRED_REASONS).map(([type, reasons]) => ({
        NSPrivacyAccessedAPIType: `NSPrivacyAccessedAPICategory${type}`,
        NSPrivacyAccessedAPITypeReasons: reasons,
      })),
    },
  },
  android: {
    package: id,
    versionCode: 1,
    adaptiveIcon: { foregroundImage: './assets/brand/adaptive-foreground.png', backgroundImage: './assets/brand/adaptive-background.png', monochromeImage: './assets/brand/adaptive-monochrome.png', backgroundColor: '#00915a' },
    // Everything the app stores is tied to a session on this phone; none of it belongs in a cloud backup.
    allowBackup: false,
    blockedPermissions: ['android.permission.RECORD_AUDIO', 'android.permission.SYSTEM_ALERT_WINDOW'],
  },
  plugins: [
    'expo-router',
    'expo-font',
    'expo-image',
    'expo-sharing',
    'expo-status-bar',
    '@react-native-community/datetimepicker',
    // The opening (src/ui/opening.tsx) goes on from this picture: keep the colour and the width the same in both.
    ['expo-splash-screen', { backgroundColor: '#082327', image: './assets/brand/opening-start.png', imageWidth: 240 }],
    // Both plugins write the same Info.plist key. `false` in either one deletes it, and Face ID then fails.
    ['expo-secure-store', { configureAndroidBackup: false, faceIDPermission: FACE_ID }],
    ['expo-local-authentication', { faceIDPermission: FACE_ID }],
    ['expo-camera', { cameraPermission: CAMERA, microphonePermission: false, recordAudioAndroid: false }],
    ['expo-image-picker', { cameraPermission: CAMERA, photosPermission: 'Choose a picture for an item, of a supplier bill or for a help request.', microphonePermission: false }],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
  extra: { env, apiUrl: apiUrl(), eas: { projectId: 'bcd397ad-e315-4827-862a-678a6a01c3fe' } },
};

export default config;
