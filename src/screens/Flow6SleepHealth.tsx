import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  Brain,
  Check,
  Droplets,
  Footprints,
  HeartPulse,
  Info,
  Minus,
  Moon,
  Plus,
  Scale,
  ShieldAlert,
  Star,
  Thermometer,
  Watch,
  Wind,
  Zap,
} from 'lucide-react';
import { useSomatra } from '../state/SomatraContext';
import { useEntitlement } from '../services/entitlement';
import {
  countUnlockedCapabilities,
  SENSOR_CAPABILITY_LABELS,
  WEARABLE_PROVIDERS_CATALOG,
} from '../services/wearableAdapter';
import { computeEstimatedSleepScore } from '../services/sleepAnalytics';
import type { ScreenId, SleepStageType } from '../types/somatra';
import {
  AnimatedNumber,
  AnimatedTelemetryChart,
  GlowingRing,
  SensorCapabilityCard,
  SOMATRA_SPRING,
  StaggerItem,
  StaggerList,
  TactileButton,
} from '../components/motion/MotionPrimitives';
import { WearableCapabilitySwitcher } from '../components/shared/WearableCapabilityBar';

const FLOW6_TABS: Array<{ id: ScreenId; label: string }> = [
  { id: '21_sleep_overview', label: '21 · Sleep Score' },
  { id: '22_sleep_review', label: '22 · Sleep Review' },
  { id: '23_vitals_hub', label: '23 · Vitals Hub' },
  { id: '24_daily_wellness', label: '24 · Daily Wellness' },
];

const Flow6SubNav: React.FC = () => {
  const { currentScreen, navigateTo } = useSomatra();
  return (
    <div className="flex gap-1.5 overflow-x-auto rounded-2xl somatra-card p-1.5 no-scrollbar">
      {FLOW6_TABS.map((tab) => {
        const active = currentScreen === tab.id;
        return (
          <TactileButton
            key={tab.id}
            type="button"
            onClick={() => navigateTo(tab.id)}
            className={`relative min-h-[44px] shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              active ? 'text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            {active && (
              <motion.div
                layoutId="flow6-subnav-pill"
                transition={SOMATRA_SPRING}
                className="absolute inset-0 rounded-xl grad-sleep"
              />
            )}
            <span className="relative z-10">{tab.label}</span>
          </TactileButton>
        );
      })}
    </div>
  );
};

const STAGE_Y_MAP: Record<SleepStageType, { row: number; color: string }> = {
  Awake: { row: 0, color: '#F59E0B' },
  REM: { row: 1, color: '#A855F7' },
  Core: { row: 2, color: '#6366F1' },
  Deep: { row: 3, color: '#38BDF8' },
};

/**
 * Clean connected-device status badge for signed-in users (replaces the Demo-only
 * WearableCapabilitySwitcher on Screens 21–23).
 */
const ConnectedDeviceStatusBadge: React.FC = () => {
  const { activeWearableId, isWearableConnected, navigateTo } = useSomatra();
  const meta = WEARABLE_PROVIDERS_CATALOG[activeWearableId];
  const counts = countUnlockedCapabilities(activeWearableId);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl somatra-card px-4 py-3">
      <div className="flex items-center gap-2.5">
        <div
          className="flex h-8 w-8 items-center justify-center rounded-xl"
          style={{ backgroundColor: `${meta.accentHex}1F`, color: meta.accentHex }}
        >
          <Watch className="h-4 w-4" />
        </div>
        <div>
          <p className="text-xs font-bold text-white">
            {isWearableConnected ? `${meta.name} · Connected` : 'Cloud Synced · Cross-Device'}
          </p>
          <p className="text-[11px] text-slate-400">
            {isWearableConnected
              ? `${meta.bridgeLabel} · ${counts.unlocked}/${counts.total} sensors supported`
              : 'Synced from your connected device via Supabase'}
          </p>
        </div>
      </div>
      <TactileButton
        type="button"
        onClick={() => navigateTo('19_profile_wearables')}
        className="rounded-xl bg-white/8 px-3 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-white/14"
      >
        Manage Device
      </TactileButton>
    </div>
  );
};

/**
 * Computes a dynamic midpoint clock label (e.g. "2:33 AM") from bedtimeLabel + totalDurationMin.
 */
function formatMidpointTimeLabel(bedtimeLabel: string, totalDurationMin: number): string {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(bedtimeLabel.trim());
  if (!m || totalDurationMin <= 0) return 'Midpoint';
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const meridiem = m[3]?.toUpperCase();
  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  const startTotalMin = hour * 60 + minute;
  const midTotalMin = (startTotalMin + Math.round(totalDurationMin / 2)) % 1440;
  const midH24 = Math.floor(midTotalMin / 60);
  const midM = midTotalMin % 60;
  const suffix = midH24 >= 12 ? 'PM' : 'AM';
  const midH12 = midH24 % 12 || 12;
  return `${midH12}:${String(midM).padStart(2, '0')} ${suffix}`;
}

/**
 * SCREEN 21: Sleep Overview & Score + Visual Sleep Stages Hypnogram
 */
export const Screen21SleepOverview: React.FC = () => {
  const {
    sleepTelemetry,
    manualSleepLog,
    saveManualSleepLog,
    hasTelemetry,
    hasSensor,
    isDemoMode,
    isWearableConnected,
    navigateTo,
  } = useSomatra();

  const [bedtime, setBedtime] = useState(manualSleepLog?.bedtime ?? '23:00');
  const [wakeTime, setWakeTime] = useState(manualSleepLog?.wakeTime ?? '07:00');
  const [rating, setRating] = useState<1 | 2 | 3 | 4 | 5>(manualSleepLog?.subjectiveRating ?? 4);
  const [savedManualToast, setSavedManualToast] = useState(false);

  // Hydrate manual sleep form fields whenever Supabase returns a saved sleep log
  useEffect(() => {
    if (!manualSleepLog) return;
    setBedtime(manualSleepLog.bedtime);
    setWakeTime(manualSleepLog.wakeTime);
    setRating(manualSleepLog.subjectiveRating);
  }, [manualSleepLog]);

  const handleSaveManualSleep = (e: React.FormEvent) => {
    e.preventDefault();
    saveManualSleepLog({ bedtime, wakeTime, subjectiveRating: rating });
    setSavedManualToast(true);
    globalThis.setTimeout(() => setSavedManualToast(false), 2000);
  };

  if (!sleepTelemetry || (isDemoMode && !hasTelemetry)) {
    const waitingForSync = !isDemoMode && isWearableConnected && !sleepTelemetry;
    const manualHrs = manualSleepLog ? Math.floor(manualSleepLog.totalDurationMin / 60) : null;
    const manualMins = manualSleepLog ? manualSleepLog.totalDurationMin % 60 : null;
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-widest text-violet-400">
              Flow 6 · Nocturnal Recovery
            </span>
            <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
              Sleep Overview &amp; Manual Log
            </h1>
          </div>
          <TactileButton
            type="button"
            onClick={() => navigateTo('19_profile_wearables')}
            className="inline-flex items-center gap-1.5 rounded-2xl grad-sleep px-4 py-2.5 text-xs font-extrabold text-white"
          >
            <Watch className="h-4 w-4" />
            {waitingForSync ? 'Manage Wearable' : 'Connect Wearable'}
          </TactileButton>
        </div>

        <Flow6SubNav />

        {waitingForSync && (
          <div className="flex items-center gap-3 rounded-2xl border border-violet-400/25 bg-violet-500/10 px-4 py-3 text-xs text-violet-100">
            <Watch className="h-4 w-4 shrink-0 text-violet-300" />
            <span>
              <strong>Waiting for first wearable sync:</strong> No overnight sleep session has
              synced to Supabase yet. You can log last night&apos;s sleep manually below in the
              meantime.
            </span>
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-12 md:gap-5">
          {/* Manual Sleep Entry Form (Persisted to Supabase) */}
          <form
            onSubmit={handleSaveManualSleep}
            className="space-y-4 rounded-3xl somatra-card p-5 sm:p-6 md:col-span-6"
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-violet-400">
                  Optional Manual Sleep Log
                </span>
                <h2 className="mt-0.5 text-base font-extrabold text-white">
                  Log Last Night&apos;s Sleep
                </h2>
              </div>
              <Moon className="h-5 w-5 text-violet-400" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-400">Bedtime</label>
                <input
                  type="time"
                  value={bedtime}
                  onChange={(e) => setBedtime(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3 py-2.5 font-mono-telemetry text-sm text-white focus:border-violet-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-400">Wake Time</label>
                <input
                  type="time"
                  value={wakeTime}
                  onChange={(e) => setWakeTime(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3 py-2.5 font-mono-telemetry text-sm text-white focus:border-violet-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                Subjective Sleep Quality (1–5)
              </label>
              <div className="flex gap-2">
                {([1, 2, 3, 4, 5] as const).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setRating(val)}
                    className={`flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-extrabold transition ${
                      rating === val
                        ? 'grad-sleep text-white shadow-lg shadow-violet-500/25'
                        : 'bg-white/[0.05] text-slate-400 hover:text-white'
                    }`}
                  >
                    <Star className="h-3.5 w-3.5" fill={rating >= val ? 'currentColor' : 'none'} />
                    {val}
                  </button>
                ))}
              </div>
            </div>

            <TactileButton
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl grad-sleep py-3 text-xs font-extrabold text-white"
            >
              {savedManualToast ? <Check className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {savedManualToast ? 'Saved to Supabase' : 'Save Sleep Log'}
            </TactileButton>

            {manualSleepLog && (
              <div className="rounded-2xl bg-violet-500/10 p-3 text-xs text-violet-200 ring-1 ring-violet-400/25">
                Logged: <strong>{manualHrs}h {manualMins}m</strong> ({manualSleepLog.bedtime} –{' '}
                {manualSleepLog.wakeTime}) · Sleep Score{' '}
                <strong>
                  {computeEstimatedSleepScore(
                    manualSleepLog.totalDurationMin,
                    manualSleepLog.subjectiveRating
                  )}
                </strong>
                /100
              </div>
            )}
          </form>

          {/* Strict Empty States for Sensor-Dependent Sleep Metrics */}
          <div className="grid grid-cols-2 gap-3 md:col-span-6">
            {[
              {
                label: 'Sleep Score',
                value: manualSleepLog
                  ? String(
                      computeEstimatedSleepScore(
                        manualSleepLog.totalDurationMin,
                        manualSleepLog.subjectiveRating
                      )
                    )
                  : '—',
                hint: manualSleepLog ? '0–100 from manual sleep log' : 'Log sleep or connect wearable',
              },
              { label: 'Overnight Avg HR', value: '—', hint: 'Requires optical HR sensor' },
              { label: 'Overnight SpO2', value: '—', hint: 'Requires pulse oximeter' },
              { label: 'Sleep Stages Hypnogram', value: '—', hint: 'Awake / REM / Core / Deep' },
            ].map((item) => (
              <div
                key={item.label}
                className="flex flex-col justify-between rounded-2xl somatra-card p-4"
              >
                <p className="text-xs font-bold text-slate-400">{item.label}</p>
                <p className="my-2 font-mono-telemetry text-2xl font-extrabold text-white">
                  {item.value}
                </p>
                <p className="text-[11px] text-slate-500">{item.hint}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const hrs = Math.floor(sleepTelemetry.totalDurationMin / 60);
  const mins = sleepTelemetry.totalDurationMin % 60;
  const midpointLabel = formatMidpointTimeLabel(
    sleepTelemetry.bedtimeLabel,
    sleepTelemetry.totalDurationMin
  );

  // Build SVG Hypnogram stepped path (guarded against empty stages)
  const totalMin = sleepTelemetry.hypnogram.reduce((acc, s) => acc + s.durationMin, 0);
  let cursorX = 0;
  const svgWidth = 560;
  const rowY = [22, 56, 90, 124];
  const segmentsSvg: Array<{
    x: number;
    w: number;
    y: number;
    stage: SleepStageType;
    color: string;
  }> = [];

  if (totalMin > 0) {
    for (const seg of sleepTelemetry.hypnogram) {
      const w = (seg.durationMin / totalMin) * svgWidth;
      const meta = STAGE_Y_MAP[seg.stage];
      segmentsSvg.push({
        x: cursorX,
        w,
        y: rowY[meta.row],
        stage: seg.stage,
        color: meta.color,
      });
      cursorX += w;
    }
  }

  const connectorPath = segmentsSvg
    .map((s, idx) => {
      const startCmd = idx === 0 ? `M ${s.x.toFixed(1)} ${s.y}` : `L ${s.x.toFixed(1)} ${s.y}`;
      return `${startCmd} L ${(s.x + s.w).toFixed(1)} ${s.y}`;
    })
    .join(' ');

  const hasCloudSleepStages = !isDemoMode && sleepTelemetry.hypnogram.length > 0;
  const canShowSleepStages = hasSensor('sleepStages') || hasCloudSleepStages;
  const canShowOvernightHr =
    hasSensor('continuousHr') ||
    (!isDemoMode && (sleepTelemetry.avgHr > 0 || sleepTelemetry.lowestHr > 0));
  const canShowSpo2 = hasSensor('spo2') || (!isDemoMode && sleepTelemetry.avgSpo2 > 0);
  const canShowHrv =
    hasSensor('hrv') ||
    (!isDemoMode && (sleepTelemetry.efficiencyPct > 0 || (sleepTelemetry.avgHrvMs ?? 0) > 0));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-violet-400">
            Flow 6 · Nocturnal Recovery
          </span>
          <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
            Sleep Overview &amp; Score
          </h1>
        </div>
        <TactileButton
          type="button"
          onClick={() => navigateTo('22_sleep_review')}
          className="rounded-2xl grad-sleep px-4 py-2.5 text-xs font-extrabold text-white"
        >
          In-Depth Diagnostics →
        </TactileButton>
      </div>

      <Flow6SubNav />

      {/* Demo-only Wearable Capability Switcher vs. signed-in Connected Device Badge */}
      {isDemoMode ? <WearableCapabilitySwitcher /> : <ConnectedDeviceStatusBadge />}

      {/* Sleep Score Ring + Overnight Vitals Summary */}
      <div className="grid gap-4 md:grid-cols-12 md:gap-5">
        <SensorCapabilityCard
          unlocked={canShowSleepStages || (!isDemoMode && sleepTelemetry.sleepScore > 0)}
          requiredSensorLabel={SENSOR_CAPABILITY_LABELS.sleepStages.label}
          compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.sleepStages.compatibleDevices}
          className="flex flex-col items-center justify-center rounded-3xl p-6 text-center md:col-span-5 lg:col-span-4"
        >
          <GlowingRing
            value={sleepTelemetry.sleepScore}
            size={156}
            strokeWidth={12}
            domain="sleep"
            label="Sleep Score"
          />
          <p className="mt-3 text-sm font-bold text-white">
            {hrs}h {mins}m Asleep · {sleepTelemetry.efficiencyPct}% Efficiency
          </p>
          <p className="text-xs text-slate-400">
            {sleepTelemetry.bedtimeLabel} — {sleepTelemetry.wakeTimeLabel}
          </p>
        </SensorCapabilityCard>

        <div className="grid grid-cols-2 gap-3 md:col-span-7 lg:col-span-8">
          <div className="rounded-2xl somatra-card p-4">
            <Moon className="h-4 w-4 text-violet-400" />
            <p className="mt-2 font-mono-telemetry text-xl font-extrabold text-white">
              {hrs}h {mins}m
            </p>
            <p className="text-xs text-slate-400">Total Sleep Duration</p>
          </div>

          <SensorCapabilityCard
            unlocked={canShowOvernightHr}
            requiredSensorLabel={SENSOR_CAPABILITY_LABELS.continuousHr.label}
            compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.continuousHr.compatibleDevices}
            className="p-4"
          >
            <HeartPulse className="h-4 w-4 text-rose-400" />
            <p className="mt-2 font-mono-telemetry text-xl font-extrabold text-white">
              {sleepTelemetry.avgHr > 0 ? (
                <AnimatedNumber value={sleepTelemetry.avgHr} suffix=" BPM" />
              ) : (
                '—'
              )}
            </p>
            <p className="text-xs text-slate-400">
              {sleepTelemetry.lowestHr > 0
                ? `Overnight Avg (Nadir ${sleepTelemetry.lowestHr} BPM)`
                : 'Overnight Avg Heart Rate'}
            </p>
          </SensorCapabilityCard>

          <SensorCapabilityCard
            unlocked={canShowSpo2}
            requiredSensorLabel={SENSOR_CAPABILITY_LABELS.spo2.label}
            compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.spo2.compatibleDevices}
            className="p-4"
          >
            <Wind className="h-4 w-4 text-[#00D9F5]" />
            <p className="mt-2 font-mono-telemetry text-xl font-extrabold text-white">
              <AnimatedNumber value={sleepTelemetry.avgSpo2} decimals={1} suffix="%" />
            </p>
            <p className="text-xs text-slate-400">Overnight Blood Oxygen (SpO2)</p>
          </SensorCapabilityCard>

          <SensorCapabilityCard
            unlocked={canShowHrv}
            requiredSensorLabel={SENSOR_CAPABILITY_LABELS.hrv.label}
            compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.hrv.compatibleDevices}
            className="p-4"
          >
            <Activity className="h-4 w-4 text-[#00F5A0]" />
            <p className="mt-2 font-mono-telemetry text-xl font-extrabold text-white">
              {sleepTelemetry.efficiencyPct}%
            </p>
            <p className="text-xs text-slate-400">Sleep Efficiency &amp; Autonomic Calm</p>
          </SensorCapabilityCard>
        </div>
      </div>

      {/* Visual Sleep Stages Hypnogram (Awake, REM, Core, Deep) */}
      <SensorCapabilityCard
        unlocked={canShowSleepStages}
        requiredSensorLabel={SENSOR_CAPABILITY_LABELS.sleepStages.label}
        compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.sleepStages.compatibleDevices}
        className="p-5"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">Sleep Stages Hypnogram</h3>
            <p className="text-xs text-slate-400">
              Continuous sleep architecture across {sleepTelemetry.bedtimeLabel} →{' '}
              {sleepTelemetry.wakeTimeLabel}
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-xs">
            {(['Awake', 'REM', 'Core', 'Deep'] as SleepStageType[]).map((st) => (
              <span key={st} className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: STAGE_Y_MAP[st].color }}
                />
                {st} ({sleepTelemetry.stageTotalsMin[st]}m)
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="flex w-11 shrink-0 flex-col justify-between space-y-4 text-[11px] font-bold text-slate-400">
            <span>Awake</span>
            <span>REM</span>
            <span>Core</span>
            <span>Deep</span>
          </div>

          <div className="min-w-0 flex-1">
            <svg viewBox={`0 0 ${svgWidth} 148`} className="h-36 w-full overflow-visible">
              {rowY.map((y) => (
                <line
                  key={y}
                  x1={0}
                  x2={svgWidth}
                  y1={y}
                  y2={y}
                  stroke="rgba(255,255,255,0.06)"
                  strokeDasharray="4 4"
                />
              ))}

              {/* Animated Continuous Hypnogram Connector */}
              <motion.path
                d={connectorPath}
                fill="none"
                stroke="rgba(168, 85, 247, 0.45)"
                strokeWidth="2"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 1.25, ease: [0.16, 1, 0.3, 1] }}
              />

              {/* Glowing Stage Pills */}
              {segmentsSvg.map((seg, i) => (
                <motion.rect
                  key={`${seg.stage}-${i}`}
                  x={seg.x + 1}
                  y={seg.y - 8}
                  width={Math.max(4, seg.w - 2)}
                  height={16}
                  rx={6}
                  fill={seg.color}
                  initial={{ scaleX: 0, opacity: 0 }}
                  animate={{ scaleX: 1, opacity: 0.92 }}
                  transition={{ delay: i * 0.04, duration: 0.35 }}
                />
              ))}
            </svg>
            <div className="mt-1 flex justify-between font-mono-telemetry text-[10px] text-slate-500">
              <span>{sleepTelemetry.bedtimeLabel}</span>
              <span>{midpointLabel}</span>
              <span>{sleepTelemetry.wakeTimeLabel}</span>
            </div>
          </div>
        </div>
      </SensorCapabilityCard>
    </div>
  );
};

/**
 * SCREEN 22: In-Depth Sleep Review & Potential Issues + Wellness Disclaimer
 */
export const Screen22SleepReview: React.FC = () => {
  const {
    sleepTelemetry,
    hasTelemetry,
    hasSensor,
    isDemoMode,
    isWearableConnected,
    navigateTo,
  } = useSomatra();
  const hasPro = useEntitlement('pro');

  if (!sleepTelemetry || (isDemoMode && !hasTelemetry)) {
    const waitingForSync = !isDemoMode && isWearableConnected && !sleepTelemetry;
    return (
      <div className="space-y-5">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-violet-400">
            Flow 6 · Pattern Intelligence
          </span>
          <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
            In-Depth Sleep Review &amp; Pattern Watch
          </h1>
        </div>
        <Flow6SubNav />
        <div className="rounded-3xl somatra-card p-8 text-center">
          <Watch className="mx-auto h-10 w-10 text-violet-400" />
          <h2 className="mt-3 text-lg font-extrabold text-white">
            {waitingForSync
              ? 'Waiting for First Wearable Sync'
              : 'Breathing Disturbances & Nocturnal Curves: —'}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
            {waitingForSync
              ? 'Your wearable is connected, and overnight sleep diagnostics will populate automatically after your first synced sleep session.'
              : 'Sleep pattern flags, overnight heart-rate hammocks, and SpO2 curves require a connected wearable device.'}
          </p>
          <TactileButton
            type="button"
            onClick={() => navigateTo('19_profile_wearables')}
            className="mt-5 inline-flex items-center gap-2 rounded-2xl grad-sleep px-5 py-3 text-xs font-extrabold text-white"
          >
            <Watch className="h-4 w-4" />
            {waitingForSync ? 'Manage Wearable' : 'Connect Wearable'}
          </TactileButton>
        </div>
      </div>
    );
  }

  const minSpo2 =
    sleepTelemetry.overnightSpo2Curve.length > 0
      ? Math.min(...sleepTelemetry.overnightSpo2Curve)
      : sleepTelemetry.avgSpo2;
  const maxSpo2 =
    sleepTelemetry.overnightSpo2Curve.length > 0
      ? Math.max(...sleepTelemetry.overnightSpo2Curve)
      : sleepTelemetry.avgSpo2;
  const spo2RangeSubtitle =
    maxSpo2 > 0
      ? `${minSpo2.toFixed(1)}% – ${maxSpo2.toFixed(1)}% continuous range (Avg ${sleepTelemetry.avgSpo2.toFixed(1)}%)`
      : 'No overnight SpO2 curve synced yet';
  const hrNadirSubtitle =
    sleepTelemetry.lowestHr > 0
      ? `Lowest ${sleepTelemetry.lowestHr} BPM · Overnight avg ${sleepTelemetry.avgHr} BPM`
      : 'No overnight HR curve synced yet';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-violet-400">
            Flow 6 · Pattern Intelligence
          </span>
          <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
            In-Depth Sleep Review &amp; Pattern Watch
          </h1>
        </div>
        {!hasPro && (
          <TactileButton
            type="button"
            onClick={() => navigateTo('20_settings_pro')}
            className="rounded-full bg-amber-500/15 px-3.5 py-1.5 text-xs font-bold text-amber-300 ring-1 ring-amber-400/35"
          >
            {import.meta.env.DEV
              ? 'Pro / Self-Host Unlocks Full History'
              : 'Somatra Pro Unlocks Full History'}
          </TactileButton>
        )}
      </div>

      <Flow6SubNav />

      {/* Demo-only Wearable Capability Switcher vs. signed-in Connected Device Badge */}
      {isDemoMode ? <WearableCapabilitySwitcher /> : <ConnectedDeviceStatusBadge />}

      {/* Pattern Flag Cards (Dynamically Lock/Unlock based on Wearable Sensors!) */}
      <StaggerList className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {sleepTelemetry.flags.map((flag) => {
          const capInfo = SENSOR_CAPABILITY_LABELS[flag.requiredCapability];
          const isWatch = flag.severity !== 'optimal';
          return (
            <StaggerItem key={flag.id}>
              <SensorCapabilityCard
                unlocked={hasSensor(flag.requiredCapability) || !isDemoMode}
                requiredSensorLabel={capInfo.label}
                compatibleDevicesHint={capInfo.compatibleDevices}
                className="h-full p-5"
              >
                <div className="flex h-full flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                          isWatch
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-[#00F5A0]/15 text-[#00F5A0]'
                        }`}
                      >
                        {isWatch ? 'Pattern Watch' : 'Optimal'}
                      </span>
                      {isWatch ? (
                        <AlertTriangle className="h-4 w-4 text-amber-400" />
                      ) : (
                        <ShieldAlert className="h-4 w-4 text-[#00F5A0]" />
                      )}
                    </div>

                    <h3 className="mt-2.5 text-sm font-bold text-white">{flag.title}</h3>
                    <p className="mt-1 font-mono-telemetry text-xs font-bold text-violet-300">
                      {flag.metricValue}
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-slate-400">
                      {flag.explanation}
                    </p>
                  </div>

                  <div className="rounded-xl bg-white/[0.04] p-3 text-[11px] text-slate-200">
                    <strong className="text-[#00F5A0]">Tonight Action:</strong>{' '}
                    {flag.tonightAction}
                  </div>
                </div>
              </SensorCapabilityCard>
            </StaggerItem>
          );
        })}
      </StaggerList>

      {/* Overnight HR Hammock & SpO2 Curves */}
      <div className="grid gap-4 md:grid-cols-2">
        <SensorCapabilityCard
          unlocked={
            hasSensor('continuousHr') ||
            (!isDemoMode &&
              (sleepTelemetry.avgHr > 0 || sleepTelemetry.overnightHrCurve.length >= 2))
          }
          requiredSensorLabel={SENSOR_CAPABILITY_LABELS.continuousHr.label}
          compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.continuousHr.compatibleDevices}
          className="p-5"
        >
          <h3 className="text-sm font-bold text-white">Nocturnal Heart Rate Curve</h3>
          <p className="mb-3 text-xs text-slate-400">{hrNadirSubtitle}</p>
          {sleepTelemetry.overnightHrCurve.length >= 2 ? (
            <AnimatedTelemetryChart
              points={sleepTelemetry.overnightHrCurve}
              domain="vitals"
              height={95}
            />
          ) : (
            <p className="py-6 text-center text-xs text-slate-500">
              Waiting for continuous overnight HR points…
            </p>
          )}
        </SensorCapabilityCard>

        <SensorCapabilityCard
          unlocked={
            hasSensor('spo2') ||
            (!isDemoMode &&
              (sleepTelemetry.avgSpo2 > 0 || sleepTelemetry.overnightSpo2Curve.length >= 2))
          }
          requiredSensorLabel={SENSOR_CAPABILITY_LABELS.spo2.label}
          compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.spo2.compatibleDevices}
          className="p-5"
        >
          <h3 className="text-sm font-bold text-white">Overnight Oxygen Saturation (SpO2)</h3>
          <p className="mb-3 text-xs text-slate-400">{spo2RangeSubtitle}</p>
          {sleepTelemetry.overnightSpo2Curve.length >= 2 ? (
            <AnimatedTelemetryChart
              points={sleepTelemetry.overnightSpo2Curve}
              domain="sleep"
              height={95}
              min={92}
              max={100}
            />
          ) : (
            <p className="py-6 text-center text-xs text-slate-500">
              Waiting for continuous overnight SpO2 points…
            </p>
          )}
        </SensorCapabilityCard>
      </div>

      {/* Mandatory Clear Wellness Disclaimer */}
      <div className="flex items-start gap-3 rounded-2xl border border-amber-400/25 bg-amber-500/[0.07] p-4 text-xs text-amber-100/90">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div>
          <p className="font-bold text-amber-300">Wellness &amp; Non-Medical Disclaimer</p>
          <p className="mt-0.5 leading-relaxed text-slate-300">
            Somatra surfaces general wellness, fitness, and recovery trends from consumer wearable
            sensors. Breathing disturbance, SpO2, and heart-rate pattern flags are{' '}
            <strong>not medical advice</strong> and are not intended to diagnose, treat, or screen
            for sleep apnea, arrhythmia, or any medical condition. Consult a licensed physician for
            clinical sleep or cardiac evaluation.
          </p>
        </div>
      </div>
    </div>
  );
};

/**
 * SCREEN 23: Complete Health Vitals Hub (7 Biomarkers + Dynamic Sensor Lock/Unlock)
 */
export const Screen23VitalsHub: React.FC = () => {
  const {
    vitalsTelemetry,
    hasTelemetry,
    hasSensor,
    isDemoMode,
    isWearableConnected,
    navigateTo,
  } = useSomatra();

  if (!vitalsTelemetry || (isDemoMode && !hasTelemetry)) {
    const waitingForSync = !isDemoMode && isWearableConnected && !vitalsTelemetry;
    const emptyVitals = [
      { label: 'Heart Rate Variability (HRV)', unit: 'ms' },
      { label: 'Blood Oxygen (SpO2)', unit: '%' },
      { label: 'Wrist / Skin Temp Delta', unit: '°C' },
      { label: 'Cardio Fitness (VO2 Max)', unit: 'mL/kg/min' },
      { label: 'Respiratory Rate', unit: 'brpm' },
      { label: 'Stress Management (cEDA)', unit: '/ 100' },
      { label: 'Single-Lead ECG & Rhythm', unit: 'Sinus' },
    ];
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-widest text-rose-400">
              Flow 6 · Multi-Sensor Biomarkers
            </span>
            <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
              Complete Health Vitals Hub
            </h1>
          </div>
          <TactileButton
            type="button"
            onClick={() => navigateTo('19_profile_wearables')}
            className="inline-flex items-center gap-1.5 rounded-2xl grad-activity px-4 py-2.5 text-xs font-extrabold text-[#07090E]"
          >
            <Watch className="h-4 w-4" />
            {waitingForSync ? 'Manage Wearable' : 'Connect Wearable'}
          </TactileButton>
        </div>

        <Flow6SubNav />

        {waitingForSync && (
          <div className="flex items-center gap-3 rounded-2xl border border-[#00D9F5]/25 bg-[#00D9F5]/10 px-4 py-3 text-xs text-cyan-100">
            <Watch className="h-4 w-4 shrink-0 text-[#00D9F5]" />
            <span>
              <strong>Waiting for first wearable sync:</strong> Your device is connected, and
              biomarkers will appear automatically once your first vitals snapshot syncs to
              Supabase.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-3">
          {emptyVitals.map((v) => (
            <div key={v.label} className="flex flex-col justify-between rounded-2xl somatra-card p-5">
              <span className="text-xs font-bold text-slate-400">{v.label}</span>
              <p className="my-3 font-mono-telemetry text-3xl font-extrabold text-white">—</p>
              <button
                type="button"
                onClick={() => navigateTo('19_profile_wearables')}
                className="w-fit text-xs font-bold text-[#00D9F5] hover:underline"
              >
                {waitingForSync ? 'Waiting for first sync' : 'Connect Wearable →'}
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-rose-400">
          Flow 6 · Multi-Sensor Biomarkers
        </span>
        <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
          Complete Health Vitals Hub
        </h1>
      </div>

      <Flow6SubNav />

      {/* Demo-only Wearable Capability Switcher vs. signed-in Connected Device Badge */}
      {isDemoMode ? <WearableCapabilitySwitcher /> : <ConnectedDeviceStatusBadge />}

      {/* 7-Biomarker Vitals Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-3">
        {/* 1. HRV */}
        <SensorCapabilityCard
          unlocked={hasSensor('hrv') || (!isDemoMode && vitalsTelemetry.hrvMs > 0)}
          requiredSensorLabel={SENSOR_CAPABILITY_LABELS.hrv.label}
          compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.hrv.compatibleDevices}
          className="p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400">Heart Rate Variability</span>
            <HeartPulse className="h-4 w-4 text-rose-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-white">
            <AnimatedNumber value={vitalsTelemetry.hrvMs} suffix=" ms" />
          </p>
          <p className="mt-0.5 text-xs text-[#00F5A0]">
            Baseline {vitalsTelemetry.hrvBaselineMs} ms · Optimal rebound
          </p>
          <div className="mt-3">
            <AnimatedTelemetryChart
              points={vitalsTelemetry.hrvTrend7d}
              domain="vitals"
              height={54}
            />
          </div>
        </SensorCapabilityCard>

        {/* 2. Blood Oxygen (SpO2) */}
        <SensorCapabilityCard
          unlocked={hasSensor('spo2') || (!isDemoMode && vitalsTelemetry.spo2Pct > 0)}
          requiredSensorLabel={SENSOR_CAPABILITY_LABELS.spo2.label}
          compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.spo2.compatibleDevices}
          className="p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400">Blood Oxygen (SpO2)</span>
            <Wind className="h-4 w-4 text-[#00D9F5]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-white">
            <AnimatedNumber value={vitalsTelemetry.spo2Pct} decimals={1} suffix="%" />
          </p>
          <p className="mt-1 text-xs text-slate-400">Normal sea-level range (95–100%)</p>
        </SensorCapabilityCard>

        {/* 3. Wrist / Skin Temperature */}
        <SensorCapabilityCard
          unlocked={hasSensor('wristTemp') || (!isDemoMode && vitalsTelemetry.wristTempDeltaC !== 0)}
          requiredSensorLabel={SENSOR_CAPABILITY_LABELS.wristTemp.label}
          compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.wristTemp.compatibleDevices}
          className="p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400">Wrist / Skin Temp Delta</span>
            <Thermometer className="h-4 w-4 text-violet-400" />
          </div>
          <p className="mt-2 font-mono-telemetry text-2xl font-extrabold text-white">
            {vitalsTelemetry.wristTempDeltaC >= 0 ? '+' : ''}
            {vitalsTelemetry.wristTempDeltaC.toFixed(2)}°C
          </p>
          <p className="mt-1 text-xs text-slate-400">Stable relative to 14-night baseline</p>
        </SensorCapabilityCard>

        {/* 4. VO2 Max */}
        <SensorCapabilityCard
          unlocked={hasSensor('vo2Max') || (!isDemoMode && vitalsTelemetry.vo2Max > 0)}
          requiredSensorLabel={SENSOR_CAPABILITY_LABELS.vo2Max.label}
          compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.vo2Max.compatibleDevices}
          className="p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400">Cardio Fitness (VO2 Max)</span>
            <Activity className="h-4 w-4 text-[#00F5A0]" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-white">
            <AnimatedNumber value={vitalsTelemetry.vo2Max} decimals={1} />{' '}
            <span className="text-xs font-normal text-slate-400">mL/kg/min</span>
          </p>
          <p className="mt-1 text-xs text-[#00F5A0]">High Athletic Tier</p>
        </SensorCapabilityCard>

        {/* 5. Respiratory Rate */}
        <SensorCapabilityCard
          unlocked={hasSensor('respiratoryRate') || (!isDemoMode && vitalsTelemetry.respiratoryRate > 0)}
          requiredSensorLabel={SENSOR_CAPABILITY_LABELS.respiratoryRate.label}
          compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.respiratoryRate.compatibleDevices}
          className="p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400">Respiratory Rate</span>
            <Wind className="h-4 w-4 text-indigo-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-white">
            <AnimatedNumber value={vitalsTelemetry.respiratoryRate} decimals={1} />{' '}
            <span className="text-xs font-normal text-slate-400">brpm</span>
          </p>
          <p className="mt-1 text-xs text-slate-400">Calm nocturnal ventilation (12–16 brpm)</p>
        </SensorCapabilityCard>

        {/* 6. Stress / cEDA (Unlocked on Fitbit!) */}
        <SensorCapabilityCard
          unlocked={hasSensor('stressEda') || (!isDemoMode && vitalsTelemetry.stressEdaScore > 0)}
          requiredSensorLabel={SENSOR_CAPABILITY_LABELS.stressEda.label}
          compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.stressEda.compatibleDevices}
          className="p-5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400">Stress Management (cEDA)</span>
            <Zap className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-white">
            <AnimatedNumber value={vitalsTelemetry.stressEdaScore} suffix=" / 100" />
          </p>
          <p className="mt-1 text-xs text-amber-300">Low sympathetic electrodermal arousal</p>
        </SensorCapabilityCard>

        {/* 7. ECG / AFib Rhythm */}
        <SensorCapabilityCard
          unlocked={hasSensor('ecgAfib') || (!isDemoMode && vitalsTelemetry.restingHr > 0)}
          requiredSensorLabel={SENSOR_CAPABILITY_LABELS.ecgAfib.label}
          compatibleDevicesHint={SENSOR_CAPABILITY_LABELS.ecgAfib.compatibleDevices}
          className="p-5 md:col-span-2 xl:col-span-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-slate-400">
                Single-Lead ECG &amp; Rhythm History
              </span>
              <p className="mt-1 text-lg font-extrabold text-white">
                {vitalsTelemetry.ecgStatus}
              </p>
              <p className="text-xs text-slate-400">
                Resting Heart Rate: {vitalsTelemetry.restingHr} BPM · Wellness rhythm snapshot
              </p>
            </div>
            <span className="rounded-full bg-[#00F5A0]/15 px-3.5 py-1.5 text-xs font-bold text-[#00F5A0]">
              Sinus Verified
            </span>
          </div>
        </SensorCapabilityCard>
      </div>
    </div>
  );
};

/**
 * SCREEN 24: Daily Wellness, Steps, +250ml Liquid Hydration Tracker & HR Alerts
 */
export const Screen24DailyWellness: React.FC = () => {
  const {
    dailyWellness,
    hasTelemetry,
    addHydrationMl,
    addMindfulMinutes,
    setManualSteps,
    setManualWeightKg,
    navigateTo,
  } = useSomatra();

  const [stepsInput, setStepsInput] = useState<string>('');
  const [weightInput, setWeightInput] = useState<string>('');

  if (!dailyWellness) return null;

  const stepPct = Math.min(
    100,
    Math.round((dailyWellness.steps / dailyWellness.stepGoal) * 100)
  );
  const hydrationPct = Math.min(
    100,
    Math.round((dailyWellness.hydrationMl / dailyWellness.hydrationGoalMl) * 100)
  );
  const mindfulPct = Math.min(
    100,
    Math.round((dailyWellness.mindfulMinutes / dailyWellness.mindfulGoalMin) * 100)
  );

  const handleSaveSteps = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(stepsInput);
    if (!Number.isNaN(parsed) && parsed >= 0) {
      setManualSteps(parsed);
      setStepsInput('');
    }
  };

  const handleSaveWeight = (e: React.FormEvent) => {
    e.preventDefault();
    if (!weightInput.trim()) {
      setManualWeightKg(null);
      return;
    }
    const parsed = Number(weightInput);
    if (!Number.isNaN(parsed) && parsed >= 20 && parsed <= 400) {
      setManualWeightKg(parsed);
      setWeightInput('');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-[#00D9F5]">
          Flow 6 · Daily Habits &amp; Safety
        </span>
        <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
          Daily Wellness, Steps &amp; Alerts
        </h1>
      </div>

      <Flow6SubNav />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5">
        {/* Steps & Distance Card */}
        <div className="space-y-4 rounded-3xl somatra-card p-5">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#00F5A0]">
                Daily Movement
              </span>
              <p className="mt-1 text-3xl font-extrabold text-white">
                <AnimatedNumber value={dailyWellness.steps} />
                <span className="ml-1.5 text-sm font-normal text-slate-400">
                  / {dailyWellness.stepGoal.toLocaleString()} steps
                </span>
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#00F5A0]/15 text-[#00F5A0]">
              <Footprints className="h-5 w-5" />
            </div>
          </div>

          <div className="h-3 overflow-hidden rounded-full bg-white/8">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${stepPct}%` }}
              transition={SOMATRA_SPRING}
              className="h-full rounded-full grad-activity"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="rounded-2xl bg-white/[0.04] p-3">
              <p className="font-mono-telemetry text-lg font-extrabold text-white">
                {dailyWellness.distanceKm.toFixed(2)} km
              </p>
              <p className="text-[11px] text-slate-400">Distance Covered</p>
            </div>
            <div className="rounded-2xl bg-white/[0.04] p-3">
              <p className="font-mono-telemetry text-lg font-extrabold text-amber-300">
                {dailyWellness.activeCalories} kcal
              </p>
              <p className="text-[11px] text-slate-400">Active Expenditure</p>
            </div>
          </div>

          {/* Manual Steps Entry */}
          <form onSubmit={handleSaveSteps} className="flex items-center gap-2 pt-1">
            <input
              type="number"
              min={0}
              max={100000}
              value={stepsInput}
              onChange={(e) => setStepsInput(e.target.value)}
              placeholder="Log today's steps (e.g. 6500)"
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#07090E] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#00F5A0] focus:outline-none"
            />
            <TactileButton
              type="submit"
              className="min-h-[44px] shrink-0 rounded-xl bg-[#00F5A0]/15 px-3.5 py-2 text-xs font-bold text-[#00F5A0] ring-1 ring-[#00F5A0]/30 hover:bg-[#00F5A0] hover:text-[#07090E]"
            >
              Update Steps
            </TactileButton>
          </form>
        </div>

        {/* Interactive +250ml Liquid-Fill Hydration Tracker */}
        <div className="relative overflow-hidden rounded-3xl somatra-card p-5">
          <div className="relative z-10 flex h-full flex-col justify-between space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#00D9F5]">
                  Hydration Vessel
                </span>
                <p className="mt-1 text-3xl font-extrabold text-white">
                  <AnimatedNumber value={dailyWellness.hydrationMl} suffix=" ml" />
                </p>
                <p className="text-xs text-slate-300">
                  {hydrationPct}% of {dailyWellness.hydrationGoalMl} ml daily target
                </p>
              </div>
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#00D9F5]/20 text-[#00D9F5]">
                <Droplets className="h-5 w-5" />
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-4">
              <TactileButton
                type="button"
                onClick={() => addHydrationMl(250)}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#00D9F5] py-3 text-xs font-extrabold text-[#07090E] shadow-lg shadow-[#00D9F5]/25"
              >
                <Plus className="h-4 w-4 stroke-[3]" />
                +250 ml Water
              </TactileButton>
              <TactileButton
                type="button"
                onClick={() => addHydrationMl(500)}
                className="min-h-[48px] shrink-0 rounded-2xl bg-white/12 px-4 py-3 text-xs font-bold text-white backdrop-blur-md hover:bg-white/20"
              >
                +500 ml
              </TactileButton>
              <TactileButton
                type="button"
                onClick={() => addHydrationMl(-250)}
                aria-label="Subtract 250ml"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-slate-200 hover:bg-white/16"
              >
                <Minus className="h-4 w-4" />
              </TactileButton>
            </div>
          </div>

          {/* Animated Liquid Fill Layer */}
          <motion.div
            initial={{ height: '0%' }}
            animate={{ height: `${hydrationPct}%` }}
            transition={SOMATRA_SPRING}
            className="pointer-events-none absolute inset-x-0 bottom-0 z-0 overflow-hidden bg-gradient-to-t from-[#00D9F5]/30 via-[#00D9F5]/18 to-[#00F5A0]/12"
          >
            <div className="somatra-liquid-wave h-3 w-[200%] bg-gradient-to-r from-transparent via-[#00D9F5]/35 to-transparent" />
          </motion.div>
        </div>
      </div>

      {/* Mindful Minutes + Manual Weight + High/Low HR Alerts */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5 lg:grid-cols-3">
        <div className="flex flex-col justify-between rounded-2xl somatra-card p-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-violet-400">
                Mindful Minutes
              </span>
              <Brain className="h-4 w-4 text-violet-400" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-white">
              <AnimatedNumber value={dailyWellness.mindfulMinutes} /> /{' '}
              {dailyWellness.mindfulGoalMin} min
            </p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/8">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${mindfulPct}%` }}
                transition={SOMATRA_SPRING}
                className="h-full rounded-full grad-sleep"
              />
            </div>
          </div>

          <TactileButton
            type="button"
            onClick={() => addMindfulMinutes(5)}
            className="mt-4 min-h-[44px] w-full rounded-xl bg-violet-500/20 py-2.5 text-xs font-bold text-violet-200 ring-1 ring-violet-400/30 hover:bg-violet-500/30"
          >
            + Log 5m Breathwork Session
          </TactileButton>
        </div>

        {/* Manual Weight Log */}
        <form
          onSubmit={handleSaveWeight}
          className="flex flex-col justify-between rounded-2xl somatra-card p-5"
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                Body Weight
              </span>
              <Scale className="h-4 w-4 text-amber-400" />
            </div>
            <p className="mt-2 font-mono-telemetry text-2xl font-extrabold text-white">
              {dailyWellness.weightKg != null ? `${dailyWellness.weightKg} kg` : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Optional manual weigh-in synced to Supabase
            </p>
          </div>
          <div className="mt-4 flex gap-2">
            <input
              type="number"
              step="0.1"
              min={20}
              max={400}
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              placeholder="e.g. 72.5 kg"
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#07090E] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <TactileButton
              type="submit"
              className="min-h-[44px] shrink-0 rounded-xl bg-amber-500/20 px-4 py-2 text-xs font-bold text-amber-200 ring-1 ring-amber-400/30"
            >
              Save
            </TactileButton>
          </div>
        </form>

        <div className="space-y-3 rounded-2xl somatra-card p-5 md:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">HR Alerts</h3>
            {hasTelemetry ? (
              <span className="rounded-full bg-[#00F5A0]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#00F5A0]">
                Active
              </span>
            ) : (
              <span className="rounded-full bg-white/8 px-2.5 py-0.5 text-[10px] font-bold text-slate-400">
                —
              </span>
            )}
          </div>

          {hasTelemetry && dailyWellness.hrAlerts.length > 0 ? (
            dailyWellness.hrAlerts.map((al) => (
              <div
                key={al.id}
                className="flex items-start justify-between gap-3 rounded-xl bg-white/[0.03] p-3 text-xs"
              >
                <div>
                  <p className="font-bold text-white">{al.timestampLabel}</p>
                  <p className="mt-0.5 text-slate-400">{al.context}</p>
                </div>
                <span className="shrink-0 rounded-lg bg-rose-500/15 px-2.5 py-1 font-mono-telemetry font-bold text-rose-300">
                  {al.bpm} BPM
                </span>
              </div>
            ))
          ) : (
            <div className="space-y-2.5 rounded-xl bg-white/[0.03] p-3.5">
              <p className="text-xs text-slate-400">
                High/low heart rate threshold alerts require a connected wearable.
              </p>
              <TactileButton
                type="button"
                onClick={() => navigateTo('19_profile_wearables')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00D9F5]/15 px-3 py-1.5 text-xs font-bold text-[#00D9F5]"
              >
                <Watch className="h-3.5 w-3.5" />
                Connect Wearable
              </TactileButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
