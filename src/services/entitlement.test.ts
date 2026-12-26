import assert from 'node:assert/strict';
import test from 'node:test';
import {
  _resetSomatraEcosystemForTests,
  applyCustomSupabaseConfig,
  resetToOfficialCloud,
} from '../lib/ecosystem';
import { getNativeHealthPlatformCopy } from '../lib/platform';
import {
  APPLE_STANDARD_EULA_URL,
  DEFAULT_PRIVACY_POLICY_URL,
  formatIntroPriceCopy,
  resolveEntitlement,
  resolveLegalUrls,
  resolveOfferingMetadata,
  setLocalProSubscriptionFlag,
} from './entitlement';

test('useEntitlement / resolveEntitlement automatically bypasses Pro paywall in Self-Hosted Custom Server mode', async () => {
  _resetSomatraEcosystemForTests();
  setLocalProSubscriptionFlag(false);

  // Default free tier on Official Cloud / unconfigured
  const initial = resolveEntitlement('pro');
  assert.equal(initial.granted, false);
  assert.equal(initial.reason, 'free_tier');

  // Activating Self-Hosted Custom Server automatically unlocks Pro intelligence
  await applyCustomSupabaseConfig({
    useCustomServer: true,
    customSupabaseUrl: 'https://supabase.my-home-server.local',
    customSupabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.selfhosted',
  });

  const selfHosted = resolveEntitlement('pro');
  assert.equal(selfHosted.granted, true);
  assert.equal(selfHosted.reason, 'self_hosted_bypass');

  // Switching back to Official Cloud restores RevenueCat check
  await resetToOfficialCloud();
  const afterReset = resolveEntitlement('pro');
  assert.equal(afterReset.granted, false);
  assert.equal(afterReset.reason, 'free_tier');

  // Activating Pro subscription flag unlocks Pro on Official Cloud
  setLocalProSubscriptionFlag(true);
  const subscribed = resolveEntitlement('pro');
  assert.equal(subscribed.granted, true);
  assert.equal(subscribed.reason, 'pro_subscription');
});

test('resolveOfferingMetadata falls back to launch defaults and honors remote RevenueCat overrides', () => {
  const defaults = resolveOfferingMetadata(undefined);
  assert.equal(defaults.annualBadge, 'LAUNCH PRICE · SAVE 37%');
  assert.equal(
    defaults.paywallSubtitle,
    'Early-access rate — lock in your launch price for life.'
  );

  const remote = resolveOfferingMetadata({
    annual_badge: 'BEST VALUE',
    paywall_subtitle: 'Unlock full recovery analytics.',
  });
  assert.equal(remote.annualBadge, 'BEST VALUE');
  assert.equal(remote.paywallSubtitle, 'Unlock full recovery analytics.');
});

test('formatIntroPriceCopy derives trial copy from StoreKit introPrice and omits it when ineligible', () => {
  const freeTrial = {
    price: 0,
    priceString: '$0.00',
    cycles: 1,
    period: 'P7D',
    periodUnit: 'DAY',
    periodNumberOfUnits: 7,
  };
  // Eligible (2) or unknown (0) shows dynamic trial copy
  assert.equal(formatIntroPriceCopy(freeTrial, 2), '7-day free trial, cancel anytime');
  // Ineligible (1) or no intro offer (3) omits trial copy
  assert.equal(formatIntroPriceCopy(freeTrial, 1), undefined);
  assert.equal(formatIntroPriceCopy(freeTrial, 3), undefined);
  assert.equal(formatIntroPriceCopy(null, 2), undefined);

  const paidIntro = {
    price: 2.99,
    priceString: '$2.99',
    cycles: 1,
    period: 'P1M',
    periodUnit: 'MONTH',
    periodNumberOfUnits: 1,
  };
  assert.equal(formatIntroPriceCopy(paidIntro, 2), 'Intro offer: $2.99 for 1 month');
});

test('iOS platform copy uses Apple Health, Apple Account, and App Store subscription & EULA URLs', () => {
  const ios = getNativeHealthPlatformCopy(true);
  assert.equal(ios.fullName, 'Apple Health');
  assert.equal(ios.storeAccountName, 'Apple Account');
  assert.equal(ios.manageSubscriptionsUrl, 'https://apps.apple.com/account/subscriptions');

  const android = getNativeHealthPlatformCopy(false);
  assert.equal(android.fullName, 'Google Health Connect');
  assert.equal(android.manageSubscriptionsUrl, 'https://play.google.com/store/account/subscriptions');

  const legal = resolveLegalUrls();
  assert.equal(legal.termsUrl, APPLE_STANDARD_EULA_URL);
  assert.equal(legal.privacyPolicyUrl, DEFAULT_PRIVACY_POLICY_URL);
});
