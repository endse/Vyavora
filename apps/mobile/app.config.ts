export interface VyavoraExpoConfig {
  name: string;
  slug: string;
  version: string;
  orientation: 'portrait' | 'landscape' | 'default';
  scheme: string;
  userInterfaceStyle: 'dark' | 'light' | 'automatic';
  newArchEnabled: boolean;
  android: {
    package: string;
    versionCode: number;
    permissions: string[];
    adaptiveIcon?: {
      backgroundColor: string;
    };
  };
  plugins: string[];
  extra: {
    currency: 'INR';
    apiBaseUrlEnv: string;
  };
}

const config: VyavoraExpoConfig = {
  name: 'Vyavora',
  slug: 'vyavora',
  version: '0.1.0',
  orientation: 'portrait',
  scheme: 'vyavora',
  userInterfaceStyle: 'dark',
  newArchEnabled: true,
  android: {
    package: 'com.vyavora.app',
    versionCode: 1,
    permissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.USE_BIOMETRIC',
      'android.permission.USE_FINGERPRINT',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MICROPHONE',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.INTERNET',
      'android.permission.CAMERA',
    ],
    adaptiveIcon: {
      backgroundColor: '#15191D',
    },
  },
  // Local Expo Kotlin modules under ./modules/* are auto-linked via expo-module.config.json
  plugins: ['expo-secure-store'],
  extra: {
    currency: 'INR',
    apiBaseUrlEnv: 'EXPO_PUBLIC_API_BASE_URL',
  },
};

export default config;
