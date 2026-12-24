import assert from 'node:assert/strict';
import test from 'node:test';
import {
  _resetSomatraEcosystemForTests,
  applyCustomSupabaseConfig,
  resetToOfficialCloud,
} from '../lib/ecosystem';
import {
  resolveEntitlement,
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
