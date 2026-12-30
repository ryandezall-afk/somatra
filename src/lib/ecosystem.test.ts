import assert from 'node:assert/strict';
import test from 'node:test';
import {
  _resetSomatraEcosystemForTests,
  _setProductionCloudLockForTests,
  applyCustomSupabaseConfig,
  CUSTOM_SUPABASE_STORAGE_KEY,
  formatAuthError,
  getCustomSupabaseConfig,
  isSelfHostedCustomServerActive,
  normalizeAuthEmail,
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

test('normalizeAuthEmail trims whitespace and lowercases mobile autofill input', () => {
  assert.equal(normalizeAuthEmail('  Athlete.Name@Example.COM \n'), 'athlete.name@example.com');
  assert.equal(normalizeAuthEmail('user@powerofsimple.com '), 'user@powerofsimple.com');
  assert.equal(normalizeAuthEmail('   '), '');
});

test('formatAuthError surfaces actual Supabase auth messages with actionable guidance', () => {
  const invalidCreds = formatAuthError(
    { message: 'Invalid login credentials', status: 400, code: 'invalid_credentials' },
    { supabaseUrl: 'https://demo-project.supabase.co' }
  );
  assert.equal(invalidCreds.message, 'Invalid login credentials');
  assert.equal(invalidCreds.code, 'invalid_credentials');
  assert.equal(invalidCreds.status, 400);
  assert.match(invalidCreds.hint ?? '', /demo-project\.supabase\.co/);

  const unconfirmed = formatAuthError(new Error('Email not confirmed'));
  assert.equal(unconfirmed.message, 'Email not confirmed');
  assert.match(unconfirmed.hint ?? '', /confirm your email/i);

  const wrongServer = formatAuthError(
    { message: 'Failed to fetch', status: 404 },
    { supabaseUrl: 'https://wrong.example.com' }
  );
  assert.equal(wrongServer.message, 'Failed to fetch');
  assert.match(wrongServer.hint ?? '', /wrong\.example\.com/);

  const genericSupabase = formatAuthError(new Error('User already registered'));
  assert.equal(genericSupabase.message, 'User already registered');
  assert.equal(genericSupabase.hint, undefined);
});
