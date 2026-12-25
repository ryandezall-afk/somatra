import assert from 'node:assert/strict';
import test from 'node:test';
import {
  _resetSomatraEcosystemForTests,
  _setProductionCloudLockForTests,
  applyCustomSupabaseConfig,
  CUSTOM_SUPABASE_STORAGE_KEY,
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

test('Production cloud lock ignores leftover custom server localStorage and uses official cloud Supabase', async () => {
  _resetSomatraEcosystemForTests();
  const prevUrl = process.env.VITE_SUPABASE_URL;
  const prevKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = 'https://official-cloud.supabase.co/';
  process.env.VITE_SUPABASE_ANON_KEY = 'official-anon-key';

  try {
    somatraPersistentStorage.setItem(
      CUSTOM_SUPABASE_STORAGE_KEY,
      JSON.stringify({
        useCustomServer: true,
        customSupabaseUrl: 'https://leftover.homelab.local',
        customSupabaseAnonKey: 'leftover-anon-key',
      })
    );

    _setProductionCloudLockForTests(true);

    assert.equal(isSelfHostedCustomServerActive(), false);
    assert.deepEqual(getCustomSupabaseConfig(), {
      useCustomServer: false,
      customSupabaseUrl: '',
      customSupabaseAnonKey: '',
    });

    const resolved = resolveActiveSupabaseCredentials();
    assert.equal(resolved.mode, 'official');
    assert.equal(resolved.supabaseUrl, 'https://official-cloud.supabase.co');
    assert.equal(resolved.supabaseAnonKey, 'official-anon-key');
  } finally {
    if (prevUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = prevKey;
    _resetSomatraEcosystemForTests();
  }
});
