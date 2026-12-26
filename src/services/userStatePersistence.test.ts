import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildWearableRecord,
  formatActiveIntegrationsSyncBanner,
  getLocalConnectedWearable,
  getLocalOnboardingCache,
  getLocalOnboardingCompleted,
  getLocalWearablesMap,
  hydrateUserAccountState,
  resolveHydratedIntegrations,
  resolveHydratedWearableState,
  resolveOnboardingWearableSkipState,
  resolvePostAuthTargetScreen,
  resolveUserOnboardingDecision,
  saveLocalConnectedWearable,
  saveLocalOnboardingCache,
} from './userStatePersistence';
import type { Session } from '../lib/ecosystem';

function installMemoryLocalStorage(): () => void {
  const store = new Map<string, string>();
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    },
  });
  return () => {
    if (prevDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  };
}

test('Returning signed-in users bypass onboarding on reload via profile flag, metadata, or per-user cache', async () => {
  const restore = installMemoryLocalStorage();
  try {
    // 1. Profile flag === true -> routes directly to Home (`05_home`)
    const byProfile = resolveUserOnboardingDecision({
      profileOnboardingCompleted: true,
    });
    assert.equal(byProfile.completed, true);
    assert.equal(byProfile.reason, 'profile_flag');
    assert.equal(resolvePostAuthTargetScreen(byProfile.completed), '05_home');

    // 2. Per-user localStorage cache persists across reload and stays scoped to user.id
    saveLocalOnboardingCache('user-returning-1', {
      completed: true,
      goals: ['strength', 'better_sleep'],
    });
    assert.equal(getLocalOnboardingCompleted('user-returning-1'), true);
    assert.equal(getLocalOnboardingCompleted('user-brand-new-2'), false);
    assert.deepEqual(getLocalOnboardingCache('user-returning-1')?.goals, [
      'strength',
      'better_sleep',
    ]);

    const fakeReturningSession = {
      access_token: 'tok',
      refresh_token: 'ref',
      expires_in: 3600,
      token_type: 'bearer',
      user: {
        id: 'user-returning-1',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        created_at: '2026-01-01T00:00:00.000Z',
      },
    } as unknown as Session;

    const hydratedReturning = await hydrateUserAccountState(fakeReturningSession);
    assert.equal(hydratedReturning.onboarding.completed, true);
    assert.equal(resolvePostAuthTargetScreen(hydratedReturning.onboarding.completed), '05_home');
    assert.deepEqual(hydratedReturning.fitnessGoals, ['strength', 'better_sleep']);

    // 3. Existing account created before onboarding_completed flag (has workouts/goals/wearable)
    const legacyWithWorkouts = resolveUserOnboardingDecision({
      profileOnboardingCompleted: false,
      hasExistingWorkouts: true,
    });
    assert.equal(legacyWithWorkouts.completed, true);
    assert.equal(legacyWithWorkouts.reason, 'existing_data');
    assert.equal(legacyWithWorkouts.shouldBackfillRemote, true);
    assert.equal(resolvePostAuthTargetScreen(legacyWithWorkouts.completed), '05_home');

    // 4. Genuinely new account with no prior flag and no saved data sees Flow1Onboarding once
    const brandNew = resolveUserOnboardingDecision({
      profileOnboardingCompleted: false,
      metadataOnboardingCompleted: false,
      localOnboardingCompleted: false,
      profileFitnessGoals: [],
      hasExistingWorkouts: false,
      hasExistingWearables: false,
      hasExistingHealthData: false,
      profileTotalXp: 0,
      hasMorningBriefPreferences: false,
    });
    assert.equal(brandNew.completed, false);
    assert.equal(brandNew.reason, 'new_user');
    assert.equal(resolvePostAuthTargetScreen(brandNew.completed), '02_goals');
  } finally {
    restore();
  }
});

test('Connected wearables persist per-user across reloads and respect explicit Settings disconnect', async () => {
  const restore = installMemoryLocalStorage();
  try {
    const userId = 'user-wearable-1';
    const connectedRecord = buildWearableRecord({
      providerId: 'garmin',
      status: 'connected',
      lastSyncedAt: '2026-12-26T10:00:00.000Z',
      nowIso: '2026-12-26T10:00:00.000Z',
    });
    saveLocalConnectedWearable(userId, connectedRecord);

    const readBack = getLocalConnectedWearable(userId);
    assert.equal(readBack?.providerId, 'garmin');
    assert.equal(readBack?.status, 'connected');
    assert.equal(readBack?.lastSyncedAt, '2026-12-26T10:00:00.000Z');

    // Hydration restores connected Garmin on reload even when offline / no remote row yet
    const hydrated = resolveHydratedWearableState({
      remoteWearable: null,
      localWearable: readBack,
    });
    assert.equal(hydrated.connected, true);
    assert.equal(hydrated.providerId, 'garmin');
    assert.equal(hydrated.shouldBackfillRemote, true);

    // Explicit disconnect in Settings with newer timestamp stays disconnected
    const disconnectedRecord = buildWearableRecord({
      providerId: 'garmin',
      status: 'disconnected',
      previous: connectedRecord,
      nowIso: '2026-12-26T11:00:00.000Z',
    });
    const afterDisconnect = resolveHydratedWearableState({
      remoteWearable: connectedRecord,
      localWearable: disconnectedRecord,
    });
    assert.equal(afterDisconnect.connected, false);
    assert.equal(afterDisconnect.providerId, 'garmin');
  } finally {
    restore();
  }
});

test('Skipping the onboarding wearable step preserves an existing connected wearable', () => {
  const restore = installMemoryLocalStorage();
  try {
    const userId = 'user-skip-test';
    const existing = buildWearableRecord({
      providerId: 'oura',
      status: 'connected',
      lastSyncedAt: '2026-12-26T09:30:00.000Z',
      nowIso: '2026-12-26T09:30:00.000Z',
    });
    saveLocalConnectedWearable(userId, existing);

    // Pure transition only advances to `04_baseline` without clearing connection state
    const afterSkip = resolveOnboardingWearableSkipState({
      activeWearableId: 'oura',
      isWearableConnected: true,
    });
    assert.equal(afterSkip.nextScreen, '04_baseline');
    assert.equal(afterSkip.isWearableConnected, true);
    assert.equal(afterSkip.activeWearableId, 'oura');

    // Local persisted wearable record remains completely untouched after Skip
    const storedAfterSkip = getLocalConnectedWearable(userId);
    assert.equal(storedAfterSkip?.providerId, 'oura');
    assert.equal(storedAfterSkip?.status, 'connected');

    // Guardrail: Flow1Onboarding.tsx must never call disconnectWearable()
    const onboardingSrc = readFileSync(
      new URL('../screens/Flow1Onboarding.tsx', import.meta.url),
      'utf8'
    );
    assert.equal(
      /\bdisconnectWearable\b/.test(onboardingSrc),
      false,
      'Flow1Onboarding.tsx must never disconnect an existing wearable'
    );
  } finally {
    restore();
  }
});

test('Health Connect and BLE HR Monitor persist independently at the same time without overwriting each other', () => {
  const restore = installMemoryLocalStorage();
  try {
    const userId = 'user-dual-integrations';
    const hcRecord = buildWearableRecord({
      providerId: 'health_connect',
      brand: 'Google Health Connect',
      status: 'connected',
      lastSyncedAt: '2026-12-26T12:00:00.000Z',
      nowIso: '2026-12-26T12:00:00.000Z',
    });
    const bleRecord = buildWearableRecord({
      providerId: 'ble_hr',
      brand: 'Polar H10',
      status: 'connected',
      lastSyncedAt: '2026-12-26T12:05:00.000Z',
      nowIso: '2026-12-26T12:05:00.000Z',
    });

    // Connecting BLE after Health Connect preserves BOTH entries
    saveLocalConnectedWearable(userId, hcRecord);
    saveLocalConnectedWearable(userId, bleRecord);

    const localMap = getLocalWearablesMap(userId);
    assert.equal(localMap.health_connect?.status, 'connected');
    assert.equal(localMap.ble_hr?.status, 'connected');
    assert.equal(localMap.ble_hr?.brand, 'Polar H10');

    const hydratedBoth = resolveHydratedIntegrations({ localMap });
    assert.equal(hydratedBoth.healthConnect.connected, true);
    assert.equal(hydratedBoth.bleHr.connected, true);
    assert.equal(hydratedBoth.bleHr.deviceName, 'Polar H10');

    // Disconnecting BLE leaves Health Connect connected
    saveLocalConnectedWearable(
      userId,
      buildWearableRecord({
        providerId: 'ble_hr',
        brand: 'Polar H10',
        status: 'disconnected',
        previous: bleRecord,
        nowIso: '2026-12-26T12:10:00.000Z',
      })
    );
    const hydratedAfterBleDisconnect = resolveHydratedIntegrations({
      localMap: getLocalWearablesMap(userId),
    });
    assert.equal(hydratedAfterBleDisconnect.healthConnect.connected, true);
    assert.equal(hydratedAfterBleDisconnect.bleHr.connected, false);

    // Home sync banner shows real integration names instead of hardcoded watch brands
    const nowMs = Date.parse('2026-12-26T12:02:00.000Z');
    assert.equal(
      formatActiveIntegrationsSyncBanner({
        isDemoMode: false,
        healthConnectConnected: true,
        healthConnectLastSyncedAt: '2026-12-26T12:00:00.000Z',
        bleConnected: false,
        nowMs,
      }),
      'Synced with Health Connect · 2m ago'
    );
    assert.equal(
      formatActiveIntegrationsSyncBanner({
        isDemoMode: false,
        healthConnectConnected: true,
        healthConnectLastSyncedAt: '2026-12-26T12:00:00.000Z',
        bleConnected: true,
        bleDeviceName: 'Polar H10',
        nowMs,
      }),
      'Synced with Health Connect + BLE HR · 2m ago'
    );
    assert.equal(
      formatActiveIntegrationsSyncBanner({
        isDemoMode: false,
        healthConnectConnected: false,
        bleConnected: true,
        bleDeviceName: 'Polar H10',
        nowMs,
      }),
      'Connected to Polar H10 · Live BPM ready'
    );
  } finally {
    restore();
  }
});
