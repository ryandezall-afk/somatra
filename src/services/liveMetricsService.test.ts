import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bleHrManager,
  computeWallClockElapsedSec,
  computeZonePercentagesFromSeconds,
  createLiveGpsTracker,
  estimateLiveCaloriesPerSecond,
  formatPaceMinPerKm,
  getHeartRateZone,
  haversineDistanceMeters,
  parseBleHeartRateMeasurement,
  WATCH_STALE_TIMEOUT_MS,
} from './liveMetricsService';

test('parseBleHeartRateMeasurement parses both 8-bit and 16-bit GATT HR payloads', () => {
  // 8-bit format (flags bit 0 = 0), BPM = 148
  const buf8 = new ArrayBuffer(2);
  const view8 = new DataView(buf8);
  view8.setUint8(0, 0x00);
  view8.setUint8(1, 148);
  assert.equal(parseBleHeartRateMeasurement(view8), 148);

  // 16-bit format (flags bit 0 = 1), BPM = 172 (little-endian)
  const buf16 = new ArrayBuffer(3);
  const view16 = new DataView(buf16);
  view16.setUint8(0, 0x01);
  view16.setUint16(1, 172, true);
  assert.equal(parseBleHeartRateMeasurement(view16), 172);

  // Out-of-range BPM rejected
  const bufBad = new ArrayBuffer(2);
  const viewBad = new DataView(bufBad);
  viewBad.setUint8(0, 0x00);
  viewBad.setUint8(1, 10);
  assert.equal(parseBleHeartRateMeasurement(viewBad), null);
});

test('LiveGpsTracker filters noisy accuracy/speed spikes and computes distance & pace', () => {
  const tracker = createLiveGpsTracker({ maxAccuracyMeters: 35, maxSpeedMps: 12 });
  const t0 = 1_700_000_000_000;

  // Noisy point (>35m) ignored
  assert.equal(tracker.ingestRawPosition(37.7749, -122.4194, 80, t0), false);
  assert.equal(tracker.getSnapshot().route.length, 0);

  // Valid start point
  assert.equal(tracker.ingestRawPosition(37.7749, -122.4194, 8, t0 + 1000), true);
  // Move ~111m north in 30s (~3.7 m/s = ~4:30 /km)
  assert.equal(tracker.ingestRawPosition(37.7759, -122.4194, 7, t0 + 31_000), true);

  // Teleport spike (10 km in 1s) rejected
  assert.equal(tracker.ingestRawPosition(37.865, -122.4194, 5, t0 + 32_000), false);

  const snap = tracker.getSnapshot();
  assert.equal(snap.route.length, 2);
  assert.ok(snap.distanceMeters > 105 && snap.distanceMeters < 118);
  assert.ok(snap.avgPaceSecPerKm !== null && snap.avgPaceSecPerKm > 250 && snap.avgPaceSecPerKm < 290);
  assert.ok(formatPaceMinPerKm(snap.avgPaceSecPerKm).endsWith('/km'));
});

test('haversineDistanceMeters, HR zones, and live calorie estimation produce accurate metrics', () => {
  const dist = haversineDistanceMeters(37.7749, -122.4194, 37.7759, -122.4194);
  assert.ok(dist > 105 && dist < 118);

  assert.equal(getHeartRateZone(105, 190), 1);
  assert.equal(getHeartRateZone(125, 190), 2);
  assert.equal(getHeartRateZone(142, 190), 3);
  assert.equal(getHeartRateZone(162, 190), 4);
  assert.equal(getHeartRateZone(178, 190), 5);

  const zones = computeZonePercentagesFromSeconds({ 1: 60, 2: 120, 3: 180, 4: 180, 5: 60 });
  assert.deepEqual(zones, { z1: 10, z2: 20, z3: 30, z4: 30, z5: 10 });

  const kcalHr = estimateLiveCaloriesPerSecond({ bpm: 160, kcalPerMinFallback: 10 });
  const kcalFallback = estimateLiveCaloriesPerSecond({ bpm: null, kcalPerMinFallback: 10 });
  assert.ok(kcalHr > 0.12 && kcalHr < 0.35);
  assert.equal(Number(kcalFallback.toFixed(4)), Number((10 / 60).toFixed(4)));
});

test('computeWallClockElapsedSec remains accurate across pauses and background suspension', () => {
  const start = 1_700_000_000_000;
  // Active for 5 minutes (even if JS interval suspended on iOS lock screen)
  assert.equal(
    computeWallClockElapsedSec({ startedAtMs: start, totalPausedMs: 0, pausedAtMs: null, nowMs: start + 300_000 }),
    300
  );
  // Paused at 2:00, checked 10 minutes later — elapsed stays frozen at 120s
  assert.equal(
    computeWallClockElapsedSec({
      startedAtMs: start,
      totalPausedMs: 0,
      pausedAtMs: start + 120_000,
      nowMs: start + 720_000,
    }),
    120
  );
  // Resumed after 90s pause, checked at 5:00 wall time — active time = 300 - 90 = 210s
  assert.equal(
    computeWallClockElapsedSec({
      startedAtMs: start,
      totalPausedMs: 90_000,
      pausedAtMs: null,
      nowMs: start + 300_000,
    }),
    210
  );
});

test('bleHrManager ingests Apple Watch telemetry, enforces 15s stale timeout, and clears on workout_ended', () => {
  const t0 = 1_700_000_000_000;
  bleHrManager.clearWatchTelemetry();

  // Valid Watch BPM lights up state with Apple Watch source and zone
  bleHrManager.ingestWatchTelemetry(
    {
      type: 'telemetry',
      bpm: 156,
      activeKcal: 120,
      elapsedSec: 420,
      workoutType: 'hiit',
      state: 'running',
      timestamp: t0,
    },
    t0
  );

  const live = bleHrManager.getState(t0 + 2_000);
  assert.equal(live.status, 'connected');
  assert.equal(live.source, 'apple_watch');
  assert.equal(live.deviceName, 'Apple Watch');
  assert.equal(live.liveBpm, 156);
  assert.equal(live.liveZone, 4);

  // Stale after >15 seconds resets cleanly to disconnected / null BPM
  const stale = bleHrManager.getState(t0 + WATCH_STALE_TIMEOUT_MS + 1);
  assert.equal(stale.status, 'disconnected');
  assert.equal(stale.liveBpm, null);
  assert.equal(stale.liveZone, null);
  assert.equal(stale.source, null);

  // Re-ingest and verify workout_ended clears immediately
  bleHrManager.ingestWatchTelemetry({ type: 'telemetry', bpm: 138, state: 'running' }, t0 + 20_000);
  assert.equal(bleHrManager.getState(t0 + 21_000).liveBpm, 138);

  bleHrManager.ingestWatchTelemetry({ type: 'workout_ended', state: 'ended' }, t0 + 22_000);
  const ended = bleHrManager.getState(t0 + 22_000);
  assert.equal(ended.status, 'disconnected');
  assert.equal(ended.liveBpm, null);
});
