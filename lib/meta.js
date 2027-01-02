// Meta (Facebook and Instagram) ad measurement.
//
// Why this exists: until January 2027 Marcus carried no advertising SDK, and
// ad spend on Meta could be judged only by clicks. With the SDK, Meta can
// count installs per campaign and RevenueCat can tell it which installs
// started a trial or paid, so a campaign can be optimised for subscribers.
//
// What it does NOT do: it never shows Apple's tracking prompt and never reads
// the advertising identifier. Meta gets Apple's aggregated install counts and
// an anonymous per-install id. Nothing written in the app (journal, Compass,
// emotions) is ever passed to it: this file sends no content and no custom
// events, and scripts/check.js keeps it that way.
import { Platform } from 'react-native';
import Purchases from 'react-native-purchases';
import { Settings, AppEventsLogger } from 'react-native-fbsdk-next';

const IS_TEST_BUILD = __DEV__ || process.env.EXPO_PUBLIC_IS_BETA === 'true';

// Call once, after Purchases.configure(). Safe to call when the SDK is
// missing or misconfigured: measurement must never stop the app opening.
export async function startMeta() {
  if (Platform.OS !== 'ios' || IS_TEST_BUILD) return;
  try {
    await Settings.setAdvertiserTrackingEnabled(false);
    Settings.setAdvertiserIDCollectionEnabled(false);
    Settings.initializeSDK();
    // RevenueCat reports trial starts and payments to Meta from its servers.
    // It needs this id to say which install they belong to.
    const anonId = await AppEventsLogger.getAnonymousID();
    if (anonId) await Purchases.setFBAnonymousID(anonId);
    await Purchases.collectDeviceIdentifiers();
  } catch (e) {
    console.log('Meta start error:', e);
  }
}
