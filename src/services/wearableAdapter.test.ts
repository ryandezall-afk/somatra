import assert from 'node:assert/strict';
import test from 'node:test';
import {
  countUnlockedCapabilities,
  createWearableProvider,
  getCapabilityMatrix,
  WEARABLE_PROVIDER_ORDER,
  WEARABLE_PROVIDERS_CATALOG,
} from './wearableAdapter';
import type { WearableProviderId } from '../types/somatra';

test('Wearable registry exposes real integrations and all 12 demo wearables with exact metric counts', () => {
  assert.equal(WEARABLE_PROVIDER_ORDER.length, 12);

  const expectedCounts: Record<WearableProviderId, number> = {
    health_connect: 11,
    ble_hr: 2,
    apple_watch: 10,
    garmin: 11,
    samsung_galaxy: 10,
    fitbit: 10,
    coros: 9,
    polar: 9,
    suunto: 9,
    amazfit: 7,
    whoop: 9,
    oura: 8,
    ultrahuman: 8,
    basic_band: 2,
  };

  for (const id of ['health_connect', 'ble_hr', ...WEARABLE_PROVIDER_ORDER] as WearableProviderId[]) {
    const meta = WEARABLE_PROVIDERS_CATALOG[id];
    assert.ok(meta, `Missing catalog entry for ${id}`);
    const counts = countUnlockedCapabilities(id);
    assert.equal(counts.total, 11);
    assert.equal(counts.unlocked, expectedCounts[id], `Expected ${expectedCounts[id]}/11 for ${id}`);
  }
});

test('Wearable Capability Matrix differentiates Apple Watch, Garmin, Fitbit, Oura Ring, WHOOP, and Basic Band', () => {
  const apple = getCapabilityMatrix('apple_watch');
  const garmin = getCapabilityMatrix('garmin');
  const fitbit = getCapabilityMatrix('fitbit');
  const oura = getCapabilityMatrix('oura');
  const whoop = getCapabilityMatrix('whoop');
  const band = getCapabilityMatrix('basic_band');

  // Garmin unlocks all 11 capabilities
  assert.equal(Object.values(garmin).every(Boolean), true);

  // Apple Watch has ECG & Breathing Disturbances, but no continuous cEDA stress sensor
  assert.equal(apple.ecgAfib, true);
  assert.equal(apple.breathingDisturbances, true);
  assert.equal(apple.stressEda, false);

  // Fitbit Sense unlocks cEDA Stress & ECG, locks clinical Breathing Disturbances
  assert.equal(fitbit.stressEda, true);
  assert.equal(fitbit.ecgAfib, true);
  assert.equal(fitbit.breathingDisturbances, false);

  // WHOOP unlocks HRV, Sleep Stages, Wrist Temp, VO2 Max, Stress; locks ECG & Breathing Disturbances
  assert.equal(whoop.hrv, true);
  assert.equal(whoop.wristTemp, true);
  assert.equal(whoop.stressEda, true);
  assert.equal(whoop.ecgAfib, false);

  // Oura Ring unlocks Sleep Stages, HRV, SpO2, Wrist Temp, Breathing Disturbances; locks ECG & VO2 Max
  assert.equal(oura.sleepStages, true);
  assert.equal(oura.hrv, true);
  assert.equal(oura.wristTemp, true);
  assert.equal(oura.ecgAfib, false);
  assert.equal(oura.vo2Max, false);

  // Basic Band only unlocks continuous HR + steps/calories
  assert.equal(band.continuousHr, true);
  assert.equal(band.stepsAndCalories, true);
  assert.equal(band.sleepStages, false);
  assert.equal(band.hrv, false);
  assert.equal(band.spo2, false);
});

test('DemoWearableAdapter produces valid live BPM zones, vitals, and sleep telemetry across providers', async () => {
  for (const id of ['oura', 'garmin', 'whoop', 'basic_band'] as WearableProviderId[]) {
    const provider = createWearableProvider(id);
    const sleep = await provider.fetchLatestSleep();
    const vitals = await provider.fetchLatestVitals();
    assert.ok(sleep.sleepScore >= 60 && sleep.sleepScore <= 100);
    assert.ok(sleep.hypnogram.length >= 8);
    assert.ok(vitals.readinessScore >= 60 && vitals.readinessScore <= 100);

    const live = provider.simulateLiveWorkoutBpm(240, 1.1);
    assert.ok(typeof live.bpm === 'number' && live.bpm >= 84 && live.bpm <= 186);
    assert.ok(live.zone >= 1 && live.zone <= 5);
  }
});
