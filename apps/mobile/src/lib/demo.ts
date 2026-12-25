/**
 * The demo store and test buttons are for development. The app a shop installs leaves them out.
 * scripts/android-e2e.mjs needs an APK built with EXPO_PUBLIC_SHOW_DEMO=true.
 */
export const showDemo: boolean =
  (typeof __DEV__ !== 'undefined' && __DEV__) || process.env.EXPO_PUBLIC_SHOW_DEMO === 'true';
