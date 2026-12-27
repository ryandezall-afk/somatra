import { Capacitor } from '@capacitor/core';
import type { HrZoneDistribution } from '../types/somatra';

export const HEART_RATE_SERVICE_UUID = '0000180d-0000-1000-8000-00805f9b34fb';
export const HEART_RATE_MEASUREMENT_UUID = '00002a37-0000-1000-8000-00805f9b34fb';

export const OUTDOOR_GPS_ACTIVITY_IDS = new Set(['outdoor_run', 'walk', 'cycling']);

export function isOutdoorGpsActivity(activityId: string): boolean {
  return OUTDOOR_GPS_ACTIVITY_IDS.has(activityId);
}

export interface GpsRoutePoint {
  lat: number;
  lng: number;
  timestamp: number;
}

export interface LiveGpsSnapshot {
  distanceMeters: number;
  distanceKm: number;
  distanceMi: number;
  currentPaceSecPerKm: number | null;
  avgPaceSecPerKm: number | null;
  route: GpsRoutePoint[];
  accuracyMeters: number | null;
  signalStatus: 'idle' | 'searching' | 'locked' | 'unavailable' | 'denied';
  error?: string;
}

export const WATCH_TELEMETRY_EVENT = 'somatraWatchTelemetry';
export const WATCH_WORKOUT_ENDED_EVENT = 'somatraWatchWorkoutEnded';
export const WATCH_STALE_TIMEOUT_MS = 15_000;

export interface WatchTelemetryPayload {
  type?: string;
  bpm?: number;
  activeKcal?: number;
  elapsedSec?: number;
  workoutType?: string;
  state?: string;
  timestamp?: number;
}

export interface WatchWorkoutEndedPayload {
  type?: string;
  workoutType?: string;
  durationSec?: number;
  avgBpm?: number;
  activeKcal?: number;
  timestamp?: number;
}

export interface BleHrState {
  status: 'disconnected' | 'scanning' | 'connecting' | 'connected';
  deviceId: string | null;
  deviceName: string | null;
  source?: 'ble' | 'apple_watch' | null;
  liveBpm: number | null;
  liveZone: 1 | 2 | 3 | 4 | 5 | null;
  lastUpdatedMs: number | null;
  error: string | null;
}

export type ZoneSecondsMap = Record<1 | 2 | 3 | 4 | 5, number>;

export function createEmptyZoneSeconds(): ZoneSecondsMap {
  return { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
}

/**
 * Computes accurate active elapsed seconds from wall-clock timestamps so
 * iOS WKWebView background/lock-screen timer suspension never causes workout
 * clocks to fall behind.
 */
export function computeWallClockElapsedSec(params: {
  startedAtMs: number;
  totalPausedMs?: number;
  pausedAtMs?: number | null;
  nowMs?: number;
}): number {
  if (!Number.isFinite(params.startedAtMs) || params.startedAtMs <= 0) {
    return 0;
  }
  const now = params.nowMs ?? Date.now();
  const effectiveEnd =
    typeof params.pausedAtMs === 'number' && Number.isFinite(params.pausedAtMs)
      ? params.pausedAtMs
      : now;
  const paused =
    typeof params.totalPausedMs === 'number' && Number.isFinite(params.totalPausedMs)
      ? Math.max(0, params.totalPausedMs)
      : 0;
  return Math.max(0, Math.floor((effectiveEnd - params.startedAtMs - paused) / 1000));
}

/**
 * Great-circle Haversine distance in meters between two WGS84 coordinates.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Parses standard Bluetooth GATT Heart Rate Measurement characteristic (0x2A37).
 * Bit 0 of flags byte: 0 = UINT8 BPM at byte 1, 1 = UINT16 little-endian BPM at bytes 1..2.
 */
export function parseBleHeartRateMeasurement(value: DataView): number | null {
  if (!value || value.byteLength < 2) return null;
  const flags = value.getUint8(0);
  const is16Bit = (flags & 0x01) !== 0;
  let bpm: number;
  if (is16Bit) {
    if (value.byteLength < 3) return null;
    bpm = value.getUint16(1, true);
  } else {
    bpm = value.getUint8(1);
  }
  if (!Number.isFinite(bpm) || bpm < 30 || bpm > 240) return null;
  return Math.round(bpm);
}

/**
 * Maps a live BPM reading to Zones 1–5 (consistent with Somatra workoutMetrics thresholds).
 */
export function getHeartRateZone(bpm: number, maxHr = 190): 1 | 2 | 3 | 4 | 5 {
  const ratio = bpm / Math.max(120, maxHr);
  if (ratio < 0.6) return 1;
  if (ratio < 0.7) return 2;
  if (ratio < 0.8) return 3;
  if (ratio < 0.9) return 4;
  return 5;
}

/**
 * Converts accumulated seconds per HR zone into rounded percentage distribution summing to 100%.
 */
export function computeZonePercentagesFromSeconds(
  zoneSeconds: ZoneSecondsMap
): HrZoneDistribution | null {
  const total =
    zoneSeconds[1] + zoneSeconds[2] + zoneSeconds[3] + zoneSeconds[4] + zoneSeconds[5];
  if (total <= 0) return null;

  const z1 = Math.round((zoneSeconds[1] / total) * 100);
  const z2 = Math.round((zoneSeconds[2] / total) * 100);
  const z3 = Math.round((zoneSeconds[3] / total) * 100);
  const z4 = Math.round((zoneSeconds[4] / total) * 100);
  const z5 = Math.max(0, 100 - z1 - z2 - z3 - z4);
  return { z1, z2, z3, z4, z5 };
}

/**
 * Formats pace in seconds/km as `M:SS /km` (e.g., `5:12 /km`), or `—` when unavailable.
 */
export function formatPaceMinPerKm(secPerKm: number | null): string {
  if (secPerKm === null || !Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) {
    return '—';
  }
  const totalSec = Math.round(secPerKm);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')} /km`;
}

export function formatDistanceKm(distanceMeters: number): string {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return '0.00';
  return (distanceMeters / 1000).toFixed(2);
}

/**
 * Estimates live kcal burned per second using live BPM (Keytel formula) when available,
 * or falls back cleanly to activity MET kcal/min when no HR sensor is connected.
 */
export function estimateLiveCaloriesPerSecond(params: {
  bpm: number | null;
  kcalPerMinFallback: number;
  weightKg?: number;
  ageYears?: number;
}): number {
  const { bpm, kcalPerMinFallback, weightKg = 75, ageYears = 30 } = params;
  if (bpm !== null && Number.isFinite(bpm) && bpm >= 45 && bpm <= 230) {
    // Keytel gender-neutral approximation (kcal/min)
    const kcalPerMin = (-37.7 + 0.54 * bpm + 0.14 * weightKg + 0.14 * ageYears) / 4.184;
    const clampedPerMin = Math.max(1.2, Math.min(24, kcalPerMin));
    return clampedPerMin / 60;
  }
  return Math.max(0.5, kcalPerMinFallback) / 60;
}

// ============================================================================
// LIVE GPS TRACKER (Capacitor Geolocation on Native, navigator.geolocation on Web)
// ============================================================================

export interface LiveGpsTrackerOptions {
  maxAccuracyMeters?: number;
  maxSpeedMps?: number;
  rollingWindowSec?: number;
}

export class LiveGpsTracker {
  private watchId: string | number | null = null;
  private isNativeWatch = false;
  private paused = false;
  private activeMovingSec = 0;
  private lastAcceptedPoint: GpsRoutePoint | null = null;
  private route: GpsRoutePoint[] = [];
  private distanceMeters = 0;
  private accuracyMeters: number | null = null;
  private signalStatus: LiveGpsSnapshot['signalStatus'] = 'idle';
  private errorMsg: string | undefined;

  private readonly maxAccuracyMeters: number;
  private readonly maxSpeedMps: number;
  private readonly rollingWindowSec: number;

  private onUpdateCb: ((snapshot: LiveGpsSnapshot) => void) | null = null;

  constructor(options?: LiveGpsTrackerOptions) {
    this.maxAccuracyMeters = options?.maxAccuracyMeters ?? 35;
    this.maxSpeedMps = options?.maxSpeedMps ?? 15; // ~54 km/h (safe for running & cycling)
    this.rollingWindowSec = options?.rollingWindowSec ?? 25;
  }

  public getSnapshot(): LiveGpsSnapshot {
    const distanceKm = this.distanceMeters / 1000;
    const distanceMi = distanceKm * 0.621371;
    const currentPaceSecPerKm = this.computeRollingPaceSecPerKm();
    const avgPaceSecPerKm =
      this.distanceMeters >= 20 && this.activeMovingSec > 0
        ? this.activeMovingSec / distanceKm
        : null;

    return {
      distanceMeters: this.distanceMeters,
      distanceKm,
      distanceMi,
      currentPaceSecPerKm,
      avgPaceSecPerKm,
      route: this.route,
      accuracyMeters: this.accuracyMeters,
      signalStatus: this.signalStatus,
      error: this.errorMsg,
    };
  }

  public reset(): void {
    this.distanceMeters = 0;
    this.activeMovingSec = 0;
    this.lastAcceptedPoint = null;
    this.route = [];
    this.accuracyMeters = null;
    this.errorMsg = undefined;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      // Break segment continuity so movement while paused doesn't add distance
      this.lastAcceptedPoint = null;
    }
  }

  public async start(onUpdate: (snapshot: LiveGpsSnapshot) => void): Promise<void> {
    await this.stop();
    this.reset();
    this.paused = false;
    this.onUpdateCb = onUpdate;
    this.signalStatus = 'searching';
    this.emit();

    const geoOptions = {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 1000,
    };

    if (Capacitor.isNativePlatform()) {
      try {
        const { Geolocation } = await import('@capacitor/geolocation');
        const perm = await Geolocation.checkPermissions();
        if (perm.location !== 'granted') {
          const req = await Geolocation.requestPermissions({ permissions: ['location'] });
          if (req.location !== 'granted') {
            this.signalStatus = 'denied';
            this.errorMsg = 'Location permission denied.';
            this.emit();
            return;
          }
        }
        this.isNativeWatch = true;
        this.watchId = await Geolocation.watchPosition(geoOptions, (pos, err) => {
          if (err) {
            this.errorMsg = err instanceof Error ? err.message : String(err);
            this.emit();
            return;
          }
          if (pos) {
            this.ingestRawPosition(
              pos.coords.latitude,
              pos.coords.longitude,
              pos.coords.accuracy,
              pos.timestamp || Date.now()
            );
          }
        });
        return;
      } catch (err) {
        this.signalStatus = 'unavailable';
        this.errorMsg = err instanceof Error ? err.message : 'Native GPS unavailable.';
        this.emit();
        return;
      }
    }

    // Web fallback via navigator.geolocation
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      this.signalStatus = 'unavailable';
      this.errorMsg = 'GPS unavailable in this browser.';
      this.emit();
      return;
    }

    try {
      this.isNativeWatch = false;
      this.watchId = navigator.geolocation.watchPosition(
        (pos) => {
          this.ingestRawPosition(
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.accuracy,
            pos.timestamp || Date.now()
          );
        },
        (err) => {
          this.signalStatus = err.code === 1 ? 'denied' : 'unavailable';
          this.errorMsg = err.message || 'Location unavailable.';
          this.emit();
        },
        geoOptions
      );
    } catch {
      this.signalStatus = 'unavailable';
      this.errorMsg = 'Unable to start browser GPS.';
      this.emit();
    }
  }

  public async stop(): Promise<void> {
    if (this.watchId === null) return;
    const id = this.watchId;
    this.watchId = null;

    if (this.isNativeWatch && typeof id === 'string') {
      try {
        const { Geolocation } = await import('@capacitor/geolocation');
        await Geolocation.clearWatch({ id });
      } catch {
        // ignore cleanup errors
      }
    } else if (typeof id === 'number' && typeof navigator !== 'undefined' && navigator.geolocation) {
      try {
        navigator.geolocation.clearWatch(id);
      } catch {
        // ignore
      }
    }
  }

  /**
   * Exposed for deterministic testing as well as live watch callbacks.
   */
  public ingestRawPosition(
    lat: number,
    lng: number,
    accuracy: number | null | undefined,
    timestamp: number
  ): boolean {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    const acc = typeof accuracy === 'number' && Number.isFinite(accuracy) ? accuracy : 999;
    this.accuracyMeters = Math.round(acc);

    // Filter out noisy GPS points (>35m accuracy)
    if (acc > this.maxAccuracyMeters) {
      if (this.signalStatus === 'idle') this.signalStatus = 'searching';
      this.emit();
      return false;
    }

    this.signalStatus = 'locked';
    this.errorMsg = undefined;

    if (this.paused) {
      this.emit();
      return false;
    }

    const point: GpsRoutePoint = { lat, lng, timestamp };

    if (!this.lastAcceptedPoint) {
      this.lastAcceptedPoint = point;
      this.route.push(point);
      this.emit();
      return true;
    }

    const dtSec = (timestamp - this.lastAcceptedPoint.timestamp) / 1000;
    if (dtSec <= 0.2) return false;

    const deltaDist = haversineDistanceMeters(
      this.lastAcceptedPoint.lat,
      this.lastAcceptedPoint.lng,
      lat,
      lng
    );

    const speedMps = deltaDist / dtSec;

    // Filter unrealistic GPS teleportation spikes
    if (speedMps > this.maxSpeedMps) {
      return false;
    }

    // Ignore micro-jitter while standing still (< 1.8m)
    if (deltaDist < 1.8) {
      this.emit();
      return false;
    }

    this.distanceMeters += deltaDist;
    this.activeMovingSec += dtSec;
    this.lastAcceptedPoint = point;
    this.route.push(point);
    this.emit();
    return true;
  }

  private computeRollingPaceSecPerKm(): number | null {
    if (this.route.length < 2) return null;
    const latest = this.route[this.route.length - 1];
    const windowCutoff = latest.timestamp - this.rollingWindowSec * 1000;

    let windowDist = 0;
    let firstTs = latest.timestamp;

    for (let i = this.route.length - 1; i > 0; i--) {
      const curr = this.route[i];
      const prev = this.route[i - 1];
      if (curr.timestamp < windowCutoff) break;
      const seg = haversineDistanceMeters(prev.lat, prev.lng, curr.lat, curr.lng);
      windowDist += seg;
      firstTs = prev.timestamp;
    }

    const windowSec = (latest.timestamp - firstTs) / 1000;
    if (windowDist < 15 || windowSec < 4) return null;
    return windowSec / (windowDist / 1000);
  }

  private emit(): void {
    this.onUpdateCb?.(this.getSnapshot());
  }
}

export function createLiveGpsTracker(options?: LiveGpsTrackerOptions): LiveGpsTracker {
  return new LiveGpsTracker(options);
}

// ============================================================================
// LIVE BLUETOOTH LE HEART RATE MANAGER (Android Native + Web Bluetooth Fallback)
// ============================================================================

type BleHrListener = (state: BleHrState) => void;

interface WebBluetoothCharacteristicLike {
  startNotifications: () => Promise<unknown>;
  stopNotifications: () => Promise<unknown>;
  addEventListener: (
    event: string,
    handler: (ev: { target?: { value?: DataView } }) => void
  ) => void;
  removeEventListener: (
    event: string,
    handler: (ev: { target?: { value?: DataView } }) => void
  ) => void;
}

interface WebBluetoothDeviceLike {
  id: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<{
      getPrimaryService: (uuid: string) => Promise<{
        getCharacteristic: (uuid: string) => Promise<WebBluetoothCharacteristicLike>;
      }>;
    }>;
    disconnect: () => void;
  };
  addEventListener: (event: string, handler: () => void) => void;
}

class LiveBleHeartRateManager {
  private state: BleHrState = {
    status: 'disconnected',
    deviceId: null,
    deviceName: null,
    source: null,
    liveBpm: null,
    liveZone: null,
    lastUpdatedMs: null,
    error: null,
  };

  private listeners = new Set<BleHrListener>();
  private webDevice: WebBluetoothDeviceLike | null = null;
  private webChar: WebBluetoothCharacteristicLike | null = null;
  private webCharHandler: ((ev: { target?: { value?: DataView } }) => void) | null = null;
  private watchStaleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.attachWatchListeners();
  }

  private attachWatchListeners(): void {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return;
    }

    window.addEventListener(WATCH_TELEMETRY_EVENT, (event: Event) => {
      const detail = (event as CustomEvent<WatchTelemetryPayload | undefined>).detail;
      this.ingestWatchTelemetry(detail);
    });

    window.addEventListener(WATCH_WORKOUT_ENDED_EVENT, () => {
      this.clearWatchTelemetry();
    });
  }

  public ingestWatchTelemetry(
    payload: WatchTelemetryPayload | null | undefined,
    nowMs: number = Date.now()
  ): void {
    if (!payload || typeof payload !== 'object') return;

    if (payload.state === 'ended' || payload.type === 'workout_ended') {
      this.clearWatchTelemetry();
      return;
    }

    // Do not override an actively connected physical BLE HR chest strap.
    if (this.state.status === 'connected' && this.state.source === 'ble') {
      return;
    }

    const rawBpm = typeof payload.bpm === 'number' ? Math.round(payload.bpm) : NaN;
    if (!Number.isFinite(rawBpm) || rawBpm < 30 || rawBpm > 240) {
      return;
    }

    if (this.watchStaleTimer !== null) {
      globalThis.clearTimeout(this.watchStaleTimer);
    }
    this.watchStaleTimer = globalThis.setTimeout(() => {
      this.clearWatchTelemetry();
    }, WATCH_STALE_TIMEOUT_MS);

    this.updateState({
      status: 'connected',
      deviceId: 'apple-watch',
      deviceName: 'Apple Watch',
      source: 'apple_watch',
      liveBpm: rawBpm,
      liveZone: getHeartRateZone(rawBpm),
      lastUpdatedMs: nowMs,
      error: null,
    });
  }

  public clearWatchTelemetry(): void {
    if (this.watchStaleTimer !== null) {
      globalThis.clearTimeout(this.watchStaleTimer);
      this.watchStaleTimer = null;
    }
    if (this.state.source !== 'apple_watch') return;
    this.updateState({
      status: 'disconnected',
      deviceId: null,
      deviceName: null,
      source: null,
      liveBpm: null,
      liveZone: null,
      lastUpdatedMs: null,
      error: null,
    });
  }

  public getState(nowMs: number = Date.now()): BleHrState {
    if (
      this.state.source === 'apple_watch' &&
      this.state.lastUpdatedMs !== null &&
      nowMs - this.state.lastUpdatedMs > WATCH_STALE_TIMEOUT_MS
    ) {
      this.clearWatchTelemetry();
    }
    return { ...this.state };
  }

  public subscribe(listener: BleHrListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private updateState(patch: Partial<BleHrState>): void {
    this.state = { ...this.state, ...patch };
    const snap = { ...this.state };
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private handleHeartRateDataView(value: DataView): void {
    const bpm = parseBleHeartRateMeasurement(value);
    if (bpm === null) return;
    this.updateState({
      status: 'connected',
      source: 'ble',
      liveBpm: bpm,
      liveZone: getHeartRateZone(bpm),
      lastUpdatedMs: Date.now(),
      error: null,
    });
  }

  public async connect(): Promise<BleHrState> {
    if (this.state.status === 'scanning' || this.state.status === 'connecting') {
      return this.getState();
    }

    if (this.state.status === 'connected') {
      await this.disconnect();
    }

    this.updateState({ status: 'scanning', error: null });

    // Native Android / iOS via @capacitor-community/bluetooth-le
    if (Capacitor.isNativePlatform()) {
      try {
        const { BleClient } = await import('@capacitor-community/bluetooth-le');
        await BleClient.initialize({ androidNeverForLocation: true });

        const device = await BleClient.requestDevice({
          services: [HEART_RATE_SERVICE_UUID],
        });

        this.updateState({
          status: 'connecting',
          deviceId: device.deviceId,
          deviceName: device.name || 'BLE HR Sensor',
        });

        await BleClient.connect(device.deviceId, () => {
          this.updateState({
            status: 'disconnected',
            deviceId: null,
            deviceName: null,
            liveBpm: null,
            liveZone: null,
            error: null,
          });
        });

        await BleClient.startNotifications(
          device.deviceId,
          HEART_RATE_SERVICE_UUID,
          HEART_RATE_MEASUREMENT_UUID,
          (value) => this.handleHeartRateDataView(value)
        );

        this.updateState({
          status: 'connected',
          deviceId: device.deviceId,
          deviceName: device.name || 'BLE HR Sensor',
          source: 'ble',
          error: null,
        });

        return this.getState();
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to connect to Bluetooth HR sensor.';
        const cancelled = /cancel/i.test(msg);
        this.updateState({
          status: 'disconnected',
          deviceId: null,
          deviceName: null,
          liveBpm: null,
          liveZone: null,
          error: cancelled ? null : msg,
        });
        return this.getState();
      }
    }

    // Web Bluetooth fallback (Chrome / Edge / Android Chrome)
    const navBluetooth =
      typeof navigator !== 'undefined'
        ? (
            navigator as unknown as {
              bluetooth?: {
                requestDevice: (opts: unknown) => Promise<WebBluetoothDeviceLike>;
              };
            }
          ).bluetooth
        : undefined;

    if (!navBluetooth) {
      this.updateState({
        status: 'disconnected',
        error: 'Bluetooth HR sensors require the Somatra mobile app or Chrome Web Bluetooth.',
      });
      return this.getState();
    }

    try {
      const device = await navBluetooth.requestDevice({
        filters: [{ services: ['heart_rate'] }],
      });

      this.webDevice = device;
      this.updateState({
        status: 'connecting',
        deviceId: device.id,
        deviceName: device.name || 'BLE HR Sensor',
      });

      device.addEventListener('gattserverdisconnected', () => {
        this.webChar = null;
        this.webCharHandler = null;
        this.updateState({
          status: 'disconnected',
          deviceId: null,
          deviceName: null,
          liveBpm: null,
          liveZone: null,
          error: null,
        });
      });

      const server = await device.gatt?.connect();
      if (!server) throw new Error('Could not open GATT connection.');
      const service = await server.getPrimaryService('heart_rate');
      const char = await service.getCharacteristic('heart_rate_measurement');

      const handler = (ev: { target?: { value?: DataView } }) => {
        if (ev.target?.value) {
          this.handleHeartRateDataView(ev.target.value);
        }
      };

      this.webChar = char;
      this.webCharHandler = handler;
      char.addEventListener('characteristicvaluechanged', handler);
      await char.startNotifications();

      this.updateState({
        status: 'connected',
        deviceId: device.id,
        deviceName: device.name || 'BLE HR Sensor',
        source: 'ble',
        error: null,
      });

      return this.getState();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to pair Bluetooth HR sensor.';
      const cancelled = /cancel|NotFoundError/i.test(msg);
      this.updateState({
        status: 'disconnected',
        deviceId: null,
        deviceName: null,
        liveBpm: null,
        liveZone: null,
        error: cancelled ? null : msg,
      });
      return this.getState();
    }
  }

  public async disconnect(): Promise<void> {
    if (this.state.source === 'apple_watch') {
      this.clearWatchTelemetry();
      return;
    }

    const activeId = this.state.deviceId;
    if (Capacitor.isNativePlatform() && activeId) {
      try {
        const { BleClient } = await import('@capacitor-community/bluetooth-le');
        await BleClient.stopNotifications(
          activeId,
          HEART_RATE_SERVICE_UUID,
          HEART_RATE_MEASUREMENT_UUID
        ).catch(() => {});
        await BleClient.disconnect(activeId).catch(() => {});
      } catch {
        // ignore
      }
    } else {
      try {
        if (this.webChar && this.webCharHandler) {
          this.webChar.removeEventListener('characteristicvaluechanged', this.webCharHandler);
          await this.webChar.stopNotifications().catch(() => {});
        }
        this.webDevice?.gatt?.disconnect();
      } catch {
        // ignore
      }
      this.webChar = null;
      this.webCharHandler = null;
      this.webDevice = null;
    }

    this.updateState({
      status: 'disconnected',
      deviceId: null,
      deviceName: null,
      source: null,
      liveBpm: null,
      liveZone: null,
      lastUpdatedMs: null,
      error: null,
    });
  }
}

export const bleHrManager = new LiveBleHeartRateManager();
