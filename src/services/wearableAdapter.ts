import type {
  DailyWellnessSnapshot,
  HealthVitalsSnapshot,
  SensorCapabilityKey,
  SleepSessionTelemetry,
  WearableCapabilityMatrix,
  WearableProviderId,
  WearableProviderMeta,
} from '../types/somatra';
import { getNativeHealthPlatformCopy } from '../lib/platform';

export interface WearableProvider {
  readonly id: WearableProviderId;
  readonly meta: WearableProviderMeta;
  hasCapability(capability: SensorCapabilityKey): boolean;
  fetchLatestSleep(): Promise<SleepSessionTelemetry>;
  fetchLatestVitals(): Promise<HealthVitalsSnapshot>;
  fetchDailyWellness(): Promise<DailyWellnessSnapshot>;
  simulateLiveWorkoutBpm(elapsedSec: number, intensityFactor?: number): {
    bpm: number | null;
    zone: 1 | 2 | 3 | 4 | 5;
  };
}

export const SENSOR_CAPABILITY_LABELS: Record<
  SensorCapabilityKey,
  { label: string; compatibleDevices: string }
> = {
  continuousHr: {
    label: 'Optical Heart Rate Sensor',
    compatibleDevices: 'All 12 Supported Wearables & BLE Chest Straps',
  },
  sleepStages: {
    label: 'Multi-Stage Sleep Accelerometer + PPG',
    compatibleDevices: 'Watches, Smart Rings & WHOOP Strap',
  },
  hrv: {
    label: 'Overnight HRV (rMSSD / SDNN) Sensor',
    compatibleDevices: 'Garmin, Apple Watch, WHOOP, Oura, Polar, COROS & more',
  },
  spo2: {
    label: 'Red & Infrared Blood Oxygen (SpO2) Sensor',
    compatibleDevices: 'Garmin, Apple Watch, Galaxy Watch, WHOOP, Oura & more',
  },
  wristTemp: {
    label: 'Skin / Finger Temperature Sensor',
    compatibleDevices: 'Garmin, Apple Watch, Galaxy Watch, WHOOP, Oura, Ultrahuman & more',
  },
  vo2Max: {
    label: 'Cardio Fitness (VO2 Max) Estimator',
    compatibleDevices: 'Garmin, Apple Watch, Galaxy Watch, Fitbit, COROS, Polar, Suunto & WHOOP',
  },
  respiratoryRate: {
    label: 'Overnight Respiratory Rate Sensor',
    compatibleDevices: 'Watches, Smart Rings & WHOOP Strap',
  },
  stressEda: {
    label: 'All-Day Stress / Electrodermal Activity Sensor',
    compatibleDevices: 'Garmin, Galaxy Watch, Fitbit, Suunto, Amazfit, WHOOP & Ultrahuman',
  },
  ecgAfib: {
    label: 'Single-Lead Electrical Heart Sensor (ECG)',
    compatibleDevices: 'Garmin, Apple Watch, Galaxy Watch, Fitbit, COROS & Polar',
  },
  breathingDisturbances: {
    label: '3-Axis Overnight Breathing Disturbance Accelerometer',
    compatibleDevices: 'Garmin, Apple Watch & Oura Ring',
  },
  stepsAndCalories: {
    label: '3-Axis Pedometer & Active Energy',
    compatibleDevices: 'All Connected Wearables',
  },
};

export const WEARABLE_PROVIDER_ORDER: WearableProviderId[] = [
  'apple_watch',
  'garmin',
  'samsung_galaxy',
  'fitbit',
  'coros',
  'polar',
  'suunto',
  'amazfit',
  'whoop',
  'oura',
  'ultrahuman',
  'basic_band',
];

function buildHealthPlatformMeta(forceIos?: boolean): WearableProviderMeta {
  const copy = getNativeHealthPlatformCopy(forceIos);
  return {
    id: 'health_connect',
    name: copy.fullName,
    displayName: copy.fullName,
    shortName: copy.shortName,
    category: 'watches',
    badge: 'Recommended · Daily Health & Sleep',
    description: copy.description,
    highlights: ['Daily Sleep & Stages', 'HRV, RHR & SpO2', 'Steps & Workouts'],
    bridgeLabel: copy.fullName,
    connectedViaLabel: `Synced via ${copy.fullName}`,
    batteryPct: 100,
    lastSyncedLabel: 'Just now',
    firmware: copy.isIos ? 'Apple HealthKit API' : 'Health Connect API',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: true,
      hrv: true,
      spo2: true,
      wristTemp: true,
      vo2Max: true,
      respiratoryRate: true,
      stressEda: true,
      ecgAfib: true,
      breathingDisturbances: true,
      stepsAndCalories: true,
    },
  };
}

export function getWearableProviderMeta(
  id: WearableProviderId,
  forceIos?: boolean
): WearableProviderMeta {
  if (id === 'health_connect') {
    return buildHealthPlatformMeta(forceIos);
  }
  return WEARABLE_PROVIDERS_CATALOG[id];
}

export const WEARABLE_PROVIDERS_CATALOG: Record<WearableProviderId, WearableProviderMeta> = {
  health_connect: buildHealthPlatformMeta(),
  ble_hr: {
    id: 'ble_hr',
    name: 'Bluetooth Heart Rate Monitor (BLE)',
    displayName: 'Bluetooth Heart Rate Monitor (BLE)',
    shortName: 'Bluetooth HR',
    category: 'sensors',
    badge: 'Live Workout BPM',
    description: 'Direct live BPM & HR zones for Polar, Wahoo, Garmin HRM & standard BLE straps',
    highlights: ['Live BPM Stream', 'HR Zones 1–5', 'Standard 0x180D BLE'],
    bridgeLabel: 'Bluetooth LE Heart Rate (0x180D)',
    connectedViaLabel: 'Connected via Bluetooth LE',
    batteryPct: 100,
    lastSyncedLabel: 'Live',
    firmware: 'BLE GATT 0x180D',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: false,
      hrv: false,
      spo2: false,
      wristTemp: false,
      vo2Max: false,
      respiratoryRate: false,
      stressEda: false,
      ecgAfib: false,
      breathingDisturbances: false,
      stepsAndCalories: true,
    },
  },
  apple_watch: {
    id: 'apple_watch',
    name: 'Apple Watch Ultra 2',
    displayName: 'Apple Watch',
    shortName: 'Apple Watch',
    category: 'watches',
    badge: 'Apple Health',
    description: 'Heart rate, sleep stages, blood oxygen, VO2 max, ECG & breathing insights',
    highlights: ['Live Heart Rate', 'Sleep & SpO2', 'ECG & Breathing'],
    bridgeLabel: 'Apple HealthKit Bridge',
    connectedViaLabel: 'Connected via Apple Health',
    batteryPct: 84,
    lastSyncedLabel: 'Just now',
    firmware: 'watchOS 11.2',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: true,
      hrv: true,
      spo2: true,
      wristTemp: true,
      vo2Max: true,
      respiratoryRate: true,
      stressEda: false, // Apple Watch lacks continuous cEDA stress sensor
      ecgAfib: true,
      breathingDisturbances: true,
      stepsAndCalories: true,
    },
  },
  garmin: {
    id: 'garmin',
    name: 'Garmin Fenix 8 / Forerunner',
    displayName: 'Garmin',
    shortName: 'Garmin',
    category: 'watches',
    badge: 'Garmin Connect',
    description:
      'Forerunner, Fenix, Epix & Venu — full HRV, Body Battery, VO2 max, sleep stages & GPS',
    highlights: ['Body Battery & HRV', 'Sleep & SpO2', 'VO2 Max & GPS'],
    bridgeLabel: 'Garmin Connect Health API',
    connectedViaLabel: 'Connected via Garmin Connect',
    batteryPct: 89,
    lastSyncedLabel: 'Just now',
    firmware: 'Garmin OS 12.24',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: true,
      hrv: true,
      spo2: true,
      wristTemp: true,
      vo2Max: true,
      respiratoryRate: true,
      stressEda: true,
      ecgAfib: true,
      breathingDisturbances: true,
      stepsAndCalories: true,
    },
  },
  samsung_galaxy: {
    id: 'samsung_galaxy',
    name: 'Samsung Galaxy Watch Ultra',
    displayName: 'Samsung Galaxy Watch',
    shortName: 'Galaxy Watch',
    category: 'watches',
    badge: 'Samsung Health / Health Connect',
    description: 'Galaxy Watch Ultra & Series — sleep coaching, SpO2, ECG & body composition',
    highlights: ['Live Heart Rate', 'Sleep & SpO2', 'ECG & Stress'],
    bridgeLabel: 'Samsung Health / Health Connect',
    connectedViaLabel: 'Connected via Samsung Health',
    batteryPct: 81,
    lastSyncedLabel: '1m ago',
    firmware: 'Wear OS 5 · One UI 6',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: true,
      hrv: true,
      spo2: true,
      wristTemp: true,
      vo2Max: true,
      respiratoryRate: true,
      stressEda: true,
      ecgAfib: true,
      breathingDisturbances: false,
      stepsAndCalories: true,
    },
  },
  fitbit: {
    id: 'fitbit',
    name: 'Fitbit Sense 2 / Pixel Watch',
    displayName: 'Fitbit / Pixel Watch',
    shortName: 'Fitbit / Pixel',
    category: 'watches',
    badge: 'Health Connect & Fitbit',
    description: 'Fitbit Sense, Charge, Pixel Watch & Android Health Connect sync',
    highlights: ['Stress Tracking', 'Sleep & SpO2', 'Daily Readiness'],
    bridgeLabel: 'Fitbit Web API / Health Connect',
    connectedViaLabel: 'Connected via Health Connect & Fitbit',
    batteryPct: 76,
    lastSyncedLabel: '2m ago',
    firmware: 'Fitbit OS 5.4',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: true,
      hrv: true,
      spo2: true,
      wristTemp: true,
      vo2Max: true,
      respiratoryRate: true,
      stressEda: true, // Signature Fitbit cEDA sensor unlocked!
      ecgAfib: true,
      breathingDisturbances: false, // No clinical breathing-disturbance elevation flag
      stepsAndCalories: true,
    },
  },
  coros: {
    id: 'coros',
    name: 'COROS PACE Pro / VERTIX 2S',
    displayName: 'COROS',
    shortName: 'COROS',
    category: 'watches',
    badge: 'COROS Training Hub',
    description: 'PACE, APEX & VERTIX — endurance training load, HRV, sleep & VO2 max',
    highlights: ['Training Load', 'Overnight HRV', 'VO2 Max & GPS'],
    bridgeLabel: 'COROS Training Hub API',
    connectedViaLabel: 'Connected via COROS Training Hub',
    batteryPct: 92,
    lastSyncedLabel: '3m ago',
    firmware: 'COROS FW 3.07',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: true,
      hrv: true,
      spo2: true,
      wristTemp: true,
      vo2Max: true,
      respiratoryRate: true,
      stressEda: false,
      ecgAfib: true,
      breathingDisturbances: false,
      stepsAndCalories: true,
    },
  },
  polar: {
    id: 'polar',
    name: 'Polar Vantage V3 / Grit X2',
    displayName: 'Polar',
    shortName: 'Polar',
    category: 'watches',
    badge: 'Polar Flow',
    description: 'Vantage, Ignite & Grit X — precision optical HR, Nightly Recharge & sleep stages',
    highlights: ['Precision HR', 'Nightly Recharge', 'Sleep & VO2 Max'],
    bridgeLabel: 'Polar AccessLink / Flow',
    connectedViaLabel: 'Connected via Polar Flow',
    batteryPct: 86,
    lastSyncedLabel: '2m ago',
    firmware: 'Polar OS 2.1',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: true,
      hrv: true,
      spo2: true,
      wristTemp: true,
      vo2Max: true,
      respiratoryRate: true,
      stressEda: false,
      ecgAfib: true,
      breathingDisturbances: false,
      stepsAndCalories: true,
    },
  },
  suunto: {
    id: 'suunto',
    name: 'Suunto Race / Vertical',
    displayName: 'Suunto',
    shortName: 'Suunto',
    category: 'watches',
    badge: 'Suunto App',
    description: 'Race, Vertical & Peak — multisport GPS, HRV recovery, SpO2 & sleep',
    highlights: ['Multisport GPS', 'Overnight HRV', 'Sleep & SpO2'],
    bridgeLabel: 'Suunto Cloud Bridge',
    connectedViaLabel: 'Connected via Suunto App',
    batteryPct: 88,
    lastSyncedLabel: '4m ago',
    firmware: 'Suunto OS 2.37',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: true,
      hrv: true,
      spo2: true,
      wristTemp: true,
      vo2Max: true,
      respiratoryRate: true,
      stressEda: true,
      ecgAfib: false,
      breathingDisturbances: false,
      stepsAndCalories: true,
    },
  },
  amazfit: {
    id: 'amazfit',
    name: 'Amazfit Balance / Xiaomi Band',
    displayName: 'Amazfit / Xiaomi',
    shortName: 'Amazfit / Xiaomi',
    category: 'watches',
    badge: 'Zepp / Health Connect',
    description: 'Amazfit Balance, T-Rex & Mi Band — heart rate, sleep stages, SpO2 & stress',
    highlights: ['Heart Rate', 'Sleep & SpO2', 'Stress & Steps'],
    bridgeLabel: 'Zepp OS / Health Connect',
    connectedViaLabel: 'Connected via Zepp / Health Connect',
    batteryPct: 90,
    lastSyncedLabel: '5m ago',
    firmware: 'Zepp OS 4.0',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: true,
      hrv: true,
      spo2: true,
      wristTemp: false,
      vo2Max: false,
      respiratoryRate: true,
      stressEda: true,
      ecgAfib: false,
      breathingDisturbances: false,
      stepsAndCalories: true,
    },
  },
  whoop: {
    id: 'whoop',
    name: 'WHOOP 4.0',
    displayName: 'WHOOP',
    shortName: 'WHOOP',
    category: 'rings_bands',
    badge: 'WHOOP Cloud',
    description:
      'Screenless 24/7 strap — strain, recovery score, overnight HRV, sleep & skin temp',
    highlights: ['Strain & Recovery', 'Overnight HRV', 'Sleep & Temp'],
    bridgeLabel: 'WHOOP Developer Cloud API',
    connectedViaLabel: 'Connected via WHOOP Cloud',
    batteryPct: 79,
    lastSyncedLabel: 'Just now',
    firmware: 'WHOOP FW 41.16',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: true,
      hrv: true,
      spo2: true,
      wristTemp: true,
      vo2Max: true,
      respiratoryRate: true,
      stressEda: true,
      ecgAfib: false,
      breathingDisturbances: false,
      stepsAndCalories: true,
    },
  },
  oura: {
    id: 'oura',
    name: 'Oura Ring Gen 4',
    displayName: 'Oura Ring',
    shortName: 'Oura Ring',
    category: 'rings_bands',
    badge: 'Oura Cloud',
    description: 'Precision sleep stages, overnight HRV, readiness & skin temperature trends',
    highlights: ['Overnight HRV', 'Sleep Stages', 'Temp Trends'],
    bridgeLabel: 'Oura Cloud API v2',
    connectedViaLabel: 'Connected via Oura Cloud',
    batteryPct: 91,
    lastSyncedLabel: '4m ago',
    firmware: 'Oura FW 3.1.8',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: true,
      hrv: true,
      spo2: true,
      wristTemp: true,
      vo2Max: false, // No GPS-calibrated outdoor VO2 Max on ring alone
      respiratoryRate: true,
      stressEda: false,
      ecgAfib: false, // No single-lead ECG hardware on ring
      breathingDisturbances: true,
      stepsAndCalories: true,
    },
  },
  ultrahuman: {
    id: 'ultrahuman',
    name: 'Ultrahuman Ring AIR',
    displayName: 'Ultrahuman Ring AIR',
    shortName: 'Ultrahuman',
    category: 'rings_bands',
    badge: 'Ultrahuman',
    description: 'Ultralight smart ring — sleep index, overnight HRV, skin temp & recovery',
    highlights: ['Overnight HRV', 'Sleep Index', 'Temp Trends'],
    bridgeLabel: 'Ultrahuman Partner API',
    connectedViaLabel: 'Connected via Ultrahuman',
    batteryPct: 87,
    lastSyncedLabel: '3m ago',
    firmware: 'Ring AIR 02.00.06',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: true,
      hrv: true,
      spo2: true,
      wristTemp: true,
      vo2Max: false,
      respiratoryRate: true,
      stressEda: true,
      ecgAfib: false,
      breathingDisturbances: false,
      stepsAndCalories: true,
    },
  },
  basic_band: {
    id: 'basic_band',
    name: 'Bluetooth HR / Basic Band',
    displayName: 'Bluetooth HR / Basic Band',
    shortName: 'Bluetooth HR',
    category: 'sensors',
    badge: 'Bluetooth BLE',
    description: 'Chest straps (Polar H10, Garmin HRM-Pro, Wahoo) & basic fitness bands',
    highlights: ['Live BPM', 'Steps & Calories'],
    bridgeLabel: 'BLE Heart Rate & Steps Profile',
    connectedViaLabel: 'Connected via Bluetooth BLE',
    batteryPct: 95,
    lastSyncedLabel: '1m ago',
    firmware: 'BLE GATT 1.4',
    accentHex: '#EF233C',
    capabilities: {
      continuousHr: true,
      sleepStages: false,
      hrv: false,
      spo2: false,
      wristTemp: false,
      vo2Max: false,
      respiratoryRate: false,
      stressEda: false,
      ecgAfib: false,
      breathingDisturbances: false,
      stepsAndCalories: true,
    },
  },
};

const BASE_SLEEP_SESSION: SleepSessionTelemetry = {
  sessionDate: new Date().toISOString().slice(0, 10),
  bedtimeLabel: '10:42 PM',
  wakeTimeLabel: '6:34 AM',
  sleepScore: 88,
  totalDurationMin: 462, // 7h 42m
  efficiencyPct: 93,
  avgHr: 52,
  lowestHr: 46,
  hrDipMinuteOffset: 175,
  avgSpo2: 97.4,
  breathingDisturbancesPerHr: 3.1,
  stageTotalsMin: {
    Awake: 22,
    REM: 108,
    Core: 234,
    Deep: 98,
  },
  hypnogram: [
    { startHourOffset: 0.0, durationMin: 18, stage: 'Core' },
    { startHourOffset: 0.3, durationMin: 44, stage: 'Deep' },
    { startHourOffset: 1.03, durationMin: 36, stage: 'Core' },
    { startHourOffset: 1.63, durationMin: 24, stage: 'REM' },
    { startHourOffset: 2.03, durationMin: 8, stage: 'Awake' },
    { startHourOffset: 2.16, durationMin: 54, stage: 'Deep' },
    { startHourOffset: 3.06, durationMin: 68, stage: 'Core' },
    { startHourOffset: 4.2, durationMin: 34, stage: 'REM' },
    { startHourOffset: 4.76, durationMin: 62, stage: 'Core' },
    { startHourOffset: 5.8, durationMin: 14, stage: 'Awake' },
    { startHourOffset: 6.03, durationMin: 50, stage: 'REM' },
    { startHourOffset: 6.86, durationMin: 50, stage: 'Core' },
  ],
  overnightHrCurve: [59, 56, 53, 50, 48, 46, 47, 49, 51, 50, 52, 55, 53, 51, 54, 57],
  overnightSpo2Curve: [98, 98, 97, 97, 96, 98, 97, 98, 95, 97, 98, 98, 97, 97, 98, 98],
  flags: [
    {
      id: 'breathing_disturbances',
      title: 'Breathing Disturbances (Apnea Watch)',
      severity: 'optimal',
      metricValue: '3.1 events/hr (Normal < 5)',
      requiredCapability: 'breathingDisturbances',
      explanation:
        'Overnight movement & SpO2 micro-arousals remained calm with minimal airway disruption.',
      tonightAction:
        'Maintain side-sleeping posture and keep bedroom humidity near 45–50%.',
    },
    {
      id: 'spo2_dips',
      title: 'Overnight SpO2 Stability',
      severity: 'watch',
      metricValue: '1 brief dip to 95.0% at 3:18 AM',
      requiredCapability: 'spo2',
      explanation:
        'A mild 4-minute oxygen dip coincided with a REM sleep cluster—still well within healthy recovery range.',
      tonightAction:
        'Clear nasal passages before bed and finish heavy fluids 90 minutes pre-sleep.',
    },
    {
      id: 'delayed_hr_dip',
      title: 'Heart Rate Dip Timing (Hammock Curve)',
      severity: 'watch',
      metricValue: 'Lowest 46 BPM reached 2h 55m after sleep onset',
      requiredCapability: 'hrv',
      explanation:
        'Your nocturnal heart rate nadir arrived slightly later than ideal, often linked to a late evening meal or late Zone 4 training.',
      tonightAction:
        'Finish dinner 3 hours before bedtime and dim overhead lights by 9:30 PM.',
    },
  ],
};

const BASE_VITALS_BY_PROVIDER: Record<WearableProviderId, HealthVitalsSnapshot> = {
  health_connect: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 88,
    strainScore: 13.8,
    hrvMs: 70,
    hrvBaselineMs: 64,
    restingHr: 48,
    spo2Pct: 97.7,
    wristTempDeltaC: -0.05,
    vo2Max: 50.4,
    respiratoryRate: 14.1,
    stressEdaScore: 82,
    ecgStatus: getNativeHealthPlatformCopy().shortName,
    hrvTrend7d: [60, 63, 62, 66, 67, 68, 70],
  },
  ble_hr: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 78,
    strainScore: 11.2,
    hrvMs: 60,
    hrvBaselineMs: 60,
    restingHr: 54,
    spo2Pct: 97.0,
    wristTempDeltaC: 0.0,
    vo2Max: 47.0,
    respiratoryRate: 15.0,
    stressEdaScore: 75,
    ecgStatus: 'Requires ECG Sensor',
    hrvTrend7d: [56, 58, 57, 59, 60, 59, 60],
  },
  apple_watch: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 86,
    strainScore: 13.4,
    hrvMs: 68,
    hrvBaselineMs: 62,
    restingHr: 49,
    spo2Pct: 97.6,
    wristTempDeltaC: -0.08,
    vo2Max: 49.4,
    respiratoryRate: 14.2,
    stressEdaScore: 78,
    ecgStatus: 'Sinus Rhythm · 0% AFib Burden',
    hrvTrend7d: [58, 61, 56, 63, 65, 64, 68],
  },
  garmin: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 90,
    strainScore: 14.6,
    hrvMs: 72,
    hrvBaselineMs: 65,
    restingHr: 47,
    spo2Pct: 97.9,
    wristTempDeltaC: -0.04,
    vo2Max: 52.8,
    respiratoryRate: 13.9,
    stressEdaScore: 84,
    ecgStatus: 'Sinus Rhythm · Garmin ECG Verified',
    hrvTrend7d: [61, 64, 63, 67, 69, 70, 72],
  },
  samsung_galaxy: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 85,
    strainScore: 13.1,
    hrvMs: 66,
    hrvBaselineMs: 61,
    restingHr: 50,
    spo2Pct: 97.4,
    wristTempDeltaC: +0.02,
    vo2Max: 48.9,
    respiratoryRate: 14.3,
    stressEdaScore: 82,
    ecgStatus: 'Sinus Rhythm · Galaxy ECG Ready',
    hrvTrend7d: [57, 60, 59, 62, 63, 64, 66],
  },
  fitbit: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 84,
    strainScore: 12.8,
    hrvMs: 64,
    hrvBaselineMs: 60,
    restingHr: 51,
    spo2Pct: 97.1,
    wristTempDeltaC: +0.05,
    vo2Max: 48.2,
    respiratoryRate: 14.6,
    stressEdaScore: 85,
    ecgStatus: 'Normal Sinus Rhythm (Last ECG 8:15 AM)',
    hrvTrend7d: [55, 59, 58, 60, 62, 61, 64],
  },
  coros: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 88,
    strainScore: 15.2,
    hrvMs: 70,
    hrvBaselineMs: 64,
    restingHr: 46,
    spo2Pct: 97.8,
    wristTempDeltaC: -0.06,
    vo2Max: 53.5,
    respiratoryRate: 13.7,
    stressEdaScore: 80,
    ecgStatus: 'Sinus Rhythm · COROS HRV Check',
    hrvTrend7d: [60, 62, 64, 65, 67, 68, 70],
  },
  polar: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 87,
    strainScore: 14.1,
    hrvMs: 69,
    hrvBaselineMs: 63,
    restingHr: 48,
    spo2Pct: 97.5,
    wristTempDeltaC: -0.05,
    vo2Max: 51.6,
    respiratoryRate: 14.0,
    stressEdaScore: 81,
    ecgStatus: 'Sinus Rhythm · Polar Wrist ECG',
    hrvTrend7d: [59, 61, 62, 64, 66, 67, 69],
  },
  suunto: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 86,
    strainScore: 14.4,
    hrvMs: 67,
    hrvBaselineMs: 62,
    restingHr: 48,
    spo2Pct: 97.5,
    wristTempDeltaC: -0.03,
    vo2Max: 51.2,
    respiratoryRate: 14.1,
    stressEdaScore: 83,
    ecgStatus: 'Requires ECG Sensor',
    hrvTrend7d: [58, 60, 61, 63, 64, 65, 67],
  },
  amazfit: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 82,
    strainScore: 12.1,
    hrvMs: 62,
    hrvBaselineMs: 59,
    restingHr: 52,
    spo2Pct: 97.2,
    wristTempDeltaC: 0.0,
    vo2Max: 47.5,
    respiratoryRate: 14.7,
    stressEdaScore: 79,
    ecgStatus: 'Requires ECG Sensor',
    hrvTrend7d: [55, 57, 56, 58, 60, 60, 62],
  },
  whoop: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 89,
    strainScore: 15.8,
    hrvMs: 76,
    hrvBaselineMs: 68,
    restingHr: 46,
    spo2Pct: 97.8,
    wristTempDeltaC: -0.09,
    vo2Max: 52.1,
    respiratoryRate: 13.8,
    stressEdaScore: 86,
    ecgStatus: 'Requires ECG Sensor',
    hrvTrend7d: [64, 67, 66, 70, 72, 73, 76],
  },
  oura: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 91,
    strainScore: 11.9,
    hrvMs: 74,
    hrvBaselineMs: 66,
    restingHr: 47,
    spo2Pct: 98.0,
    wristTempDeltaC: -0.12,
    vo2Max: 49.0,
    respiratoryRate: 13.8,
    stressEdaScore: 80,
    ecgStatus: 'Requires ECG Sensor',
    hrvTrend7d: [62, 65, 63, 68, 70, 71, 74],
  },
  ultrahuman: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 88,
    strainScore: 12.2,
    hrvMs: 71,
    hrvBaselineMs: 65,
    restingHr: 48,
    spo2Pct: 97.7,
    wristTempDeltaC: -0.1,
    vo2Max: 48.6,
    respiratoryRate: 13.9,
    stressEdaScore: 84,
    ecgStatus: 'Requires ECG Sensor',
    hrvTrend7d: [60, 63, 62, 66, 68, 69, 71],
  },
  basic_band: {
    recordedDate: new Date().toISOString().slice(0, 10),
    readinessScore: 76,
    strainScore: 10.6,
    hrvMs: 60,
    hrvBaselineMs: 60,
    restingHr: 54,
    spo2Pct: 97.0,
    wristTempDeltaC: 0.0,
    vo2Max: 47.0,
    respiratoryRate: 15.0,
    stressEdaScore: 75,
    ecgStatus: 'Requires ECG Sensor',
    hrvTrend7d: [56, 58, 57, 59, 60, 59, 60],
  },
};

const BASE_DAILY_WELLNESS: DailyWellnessSnapshot = {
  wellnessDate: new Date().toISOString().slice(0, 10),
  steps: 8420,
  stepGoal: 10000,
  distanceKm: 6.48,
  activeCalories: 542,
  hydrationMl: 1750,
  hydrationGoalMl: 2500,
  mindfulMinutes: 14,
  mindfulGoalMin: 20,
  hrAlerts: [
    {
      id: 'alert-optimal-1',
      type: 'optimal',
      bpm: 47,
      thresholdBpm: 40,
      timestampLabel: '4:12 AM · Deep Sleep',
      context: 'Healthy nocturnal recovery dip — remained safely above 40 BPM low-HR alert threshold.',
    },
    {
      id: 'alert-check-2',
      type: 'high',
      bpm: 118,
      thresholdBpm: 120,
      timestampLabel: 'Yesterday · 3:40 PM',
      context: 'Transient afternoon desk spike after espresso — stayed 2 BPM below 120 BPM inactive alert.',
    },
  ],
};

class DemoWearableAdapter implements WearableProvider {
  public readonly id: WearableProviderId;
  public readonly meta: WearableProviderMeta;

  constructor(providerId: WearableProviderId) {
    this.id = providerId;
    this.meta = WEARABLE_PROVIDERS_CATALOG[providerId];
  }

  public hasCapability(capability: SensorCapabilityKey): boolean {
    return Boolean(this.meta.capabilities[capability]);
  }

  public async fetchLatestSleep(): Promise<SleepSessionTelemetry> {
    const scoreAdjust =
      this.id === 'oura' ? 3 : this.id === 'fitbit' ? -2 : this.id === 'basic_band' ? -9 : 0;
    return {
      ...BASE_SLEEP_SESSION,
      sleepScore: Math.max(60, Math.min(99, BASE_SLEEP_SESSION.sleepScore + scoreAdjust)),
    };
  }

  public async fetchLatestVitals(): Promise<HealthVitalsSnapshot> {
    return { ...BASE_VITALS_BY_PROVIDER[this.id] };
  }

  public async fetchDailyWellness(): Promise<DailyWellnessSnapshot> {
    return { ...BASE_DAILY_WELLNESS };
  }

  public simulateLiveWorkoutBpm(
    elapsedSec: number,
    intensityFactor = 1.0
  ): { bpm: number | null; zone: 1 | 2 | 3 | 4 | 5 } {
    if (!this.hasCapability('continuousHr')) {
      return { bpm: null, zone: 1 };
    }
    const warmupRamp = Math.min(1, elapsedSec / 180);
    const wave = Math.sin(elapsedSec / 19) * 11 + Math.cos(elapsedSec / 7) * 4;
    const rawBpm = Math.round((102 + 44 * warmupRamp + wave) * intensityFactor);
    const bpm = Math.max(84, Math.min(186, rawBpm));
    const zone: 1 | 2 | 3 | 4 | 5 =
      bpm < 112 ? 1 : bpm < 130 ? 2 : bpm < 148 ? 3 : bpm < 166 ? 4 : 5;
    return { bpm, zone };
  }
}

export function createWearableProvider(providerId: WearableProviderId): WearableProvider {
  return new DemoWearableAdapter(providerId);
}

export function getCapabilityMatrix(providerId: WearableProviderId): WearableCapabilityMatrix {
  return WEARABLE_PROVIDERS_CATALOG[providerId].capabilities;
}

export function countUnlockedCapabilities(providerId: WearableProviderId): {
  unlocked: number;
  total: number;
} {
  const matrix = getCapabilityMatrix(providerId);
  const values = Object.values(matrix);
  return {
    unlocked: values.filter(Boolean).length,
    total: values.length,
  };
}
