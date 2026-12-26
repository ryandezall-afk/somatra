import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  BatteryCharging,
  CheckCircle2,
  Cpu,
  SlidersHorizontal,
  Watch,
} from 'lucide-react';
import { useSomatra } from '../../state/SomatraContext';
import {
  countUnlockedCapabilities,
  getWearableProviderMeta,
  SENSOR_CAPABILITY_LABELS,
  WEARABLE_PROVIDER_ORDER,
  WEARABLE_PROVIDERS_CATALOG,
} from '../../services/wearableAdapter';
import type { SensorCapabilityKey } from '../../types/somatra';
import { GlassBottomSheet, SOMATRA_SPRING, TactileButton } from '../motion/MotionPrimitives';

/**
 * Interactive Active Wearable Capability Switcher embedded on Screens 21, 22, 23
 * (and accessible via bottom sheet) so sensor-dependent cards dynamically lock/unlock
 * with spring physics in real time.
 */
export const WearableCapabilitySwitcher: React.FC<{ compact?: boolean }> = ({
  compact = false,
}) => {
  const { activeWearableId, setActiveWearableId } = useSomatra();
  const [matrixOpen, setMatrixOpen] = useState(false);
  const activeMeta = getWearableProviderMeta(activeWearableId);
  const counts = countUnlockedCapabilities(activeWearableId);

  return (
    <>
      <div className="rounded-2xl somatra-card p-3.5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div
              className="flex h-7 w-7 items-center justify-center rounded-xl"
              style={{
                backgroundColor: `${activeMeta.accentHex}1F`,
                color: activeMeta.accentHex,
              }}
            >
              <Watch className="h-3.5 w-3.5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-white">
                  Active Wearable Capability Switcher
                </span>
                <span className="rounded-full bg-white/8 px-2 py-0.5 font-mono-telemetry text-[10px] font-semibold text-slate-300">
                  {counts.unlocked}/{counts.total} sensors
                </span>
              </div>
              {!compact && (
                <p className="text-[11px] text-slate-400">
                  Switch hardware in real time to preview live sensor unlock vs. frosted fallback states
                </p>
              )}
            </div>
          </div>

          <TactileButton
            type="button"
            onClick={() => setMatrixOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white/6 px-3 py-2 text-[11px] font-semibold text-slate-300 ring-1 ring-white/10 hover:bg-white/12 hover:text-white"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Sensor Matrix
          </TactileButton>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          {WEARABLE_PROVIDER_ORDER.map((id) => {
            const meta = WEARABLE_PROVIDERS_CATALOG[id];
            const isActive = activeWearableId === id;
            const c = countUnlockedCapabilities(id);
            return (
              <TactileButton
                key={id}
                type="button"
                onClick={() => setActiveWearableId(id)}
                className={`relative flex min-h-[48px] min-w-[122px] shrink-0 flex-col items-start justify-center rounded-xl px-3 py-2 text-left transition ${
                  isActive
                    ? 'text-white ring-1 ring-[#EF233C]/60'
                    : 'bg-white/[0.03] text-slate-400 hover:bg-white/[0.06] hover:text-slate-200'
                }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="active-wearable-pill"
                    transition={SOMATRA_SPRING}
                    className="absolute inset-0 rounded-xl bg-[#EF233C]/12"
                  />
                )}
                <div className="relative z-10 flex w-full items-center justify-between gap-1.5">
                  <span className="truncate text-xs font-bold">{meta.shortName}</span>
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor: isActive ? meta.accentHex : 'rgba(148,163,184,0.35)',
                      boxShadow: isActive ? `0 0 8px ${meta.accentHex}` : 'none',
                    }}
                  />
                </div>
                <span className="relative z-10 mt-0.5 font-mono-telemetry text-[10px] text-slate-400">
                  {c.unlocked}/{c.total} active
                </span>
              </TactileButton>
            );
          })}
        </div>
      </div>

      <GlassBottomSheet
        open={matrixOpen}
        onClose={() => setMatrixOpen(false)}
        title={`${activeMeta.name} — Capability Matrix`}
        subtitle={`${activeMeta.bridgeLabel} · ${activeMeta.firmware} · Battery ${activeMeta.batteryPct}%`}
      >
        <div className="mb-4 flex gap-2 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap">
          {WEARABLE_PROVIDER_ORDER.map((id) => {
            const meta = WEARABLE_PROVIDERS_CATALOG[id];
            const selected = id === activeWearableId;
            return (
              <TactileButton
                key={id}
                type="button"
                onClick={() => setActiveWearableId(id)}
                className={`min-h-[40px] shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  selected
                    ? 'bg-[#EF233C] text-white'
                    : 'bg-white/8 text-slate-300 hover:bg-white/14'
                }`}
              >
                {meta.shortName}
              </TactileButton>
            );
          })}
        </div>

        <div className="space-y-2">
          {(Object.keys(SENSOR_CAPABILITY_LABELS) as SensorCapabilityKey[]).map((key) => {
            const unlocked = activeMeta.capabilities[key];
            const info = SENSOR_CAPABILITY_LABELS[key];
            return (
              <div
                key={key}
                className={`flex items-center justify-between gap-3 rounded-2xl border p-3 ${
                  unlocked
                    ? 'border-emerald-400/20 bg-emerald-400/[0.05]'
                    : 'border-white/8 bg-white/[0.02] opacity-70'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {unlocked ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#00F5A0]" />
                  ) : (
                    <Cpu className="h-4 w-4 shrink-0 text-slate-500" />
                  )}
                  <div>
                    <p className="text-xs font-semibold text-white">{info.label}</p>
                    <p className="text-[11px] text-slate-400">{info.compatibleDevices}</p>
                  </div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    unlocked
                      ? 'bg-[#00F5A0]/15 text-[#00F5A0]'
                      : 'bg-white/8 text-slate-400'
                  }`}
                >
                  {unlocked ? 'Live' : 'Locked'}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between rounded-xl bg-white/[0.04] px-3.5 py-2.5 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-[#00D9F5]" />
            Synced {activeMeta.lastSyncedLabel}
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono-telemetry">
            <BatteryCharging className="h-3.5 w-3.5 text-[#00F5A0]" />
            {activeMeta.batteryPct}%
          </span>
        </div>
      </GlassBottomSheet>
    </>
  );
};
