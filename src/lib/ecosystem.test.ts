import assert from 'node:assert/strict';
import test from 'node:test';
import {
  _resetSomatraEcosystemForTests,
  applyCustomSupabaseConfig,
  getCustomSupabaseConfig,
  isSelfHostedCustomServerActive,
  resolveActiveSupabaseCredentials,
  SOMATRA_AUTH_STORAGE_KEY,
  somatraPersistentStorage,
} from './ecosystem';

test('Switching to Custom Server clears active auth session storage and re-targets @pos/ecosystem-core', async () => {
  _resetSomatraEcosystemForTests();
  somatraPersistentStorage.setItem(SOMATRA_AUTH_STORAGE_KEY, '{"access_token":"old-cloud-jwt"}');

  await applyCustomSupabaseConfig({
    useCustomServer: true,
    customSupabaseUrl: 'https://health.homelab.example/',
    customSupabaseAnonKey: 'anon-key-123',
  });

  // Session token from previous tenant MUST be cleared on server switch
  assert.equal(somatraPersistentStorage.getItem(SOMATRA_AUTH_STORAGE_KEY), null);
  assert.equal(isSelfHostedCustomServerActive(), true);

  const cfg = getCustomSupabaseConfig();
  assert.equal(cfg.customSupabaseUrl, 'https://health.homelab.example');

  const resolved = resolveActiveSupabaseCredentials();
  assert.equal(resolved.mode, 'custom');
  assert.equal(resolved.supabaseUrl, 'https://health.homelab.example');
});
