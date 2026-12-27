import React, { useState } from 'react';
import {
  Activity,
  Bluetooth,
  Check,
  Info,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useSomatra } from '../state/SomatraContext';
import { getNativeHealthPlatformCopy } from '../lib/platform';
import { TactileButton } from './motion/MotionPrimitives';

export type RealIntegrationId = 'health_connect' | 'ble_hr';

export interface WearablePickerProps {
  /**
   * Optional callback invoked after an integration is connected
   * (e.g., to close the Settings sheet or show a confirmation banner).
   */
  onConnected?: (integration: RealIntegrationId, displayLabel: string) => void;
  /**
   * When true (inside modals/sheets), wraps the integration cards in a
   * `min-h-0 flex-1 overflow-y-auto overscroll-contain` scroll container.
   */
  scrollableList?: boolean;
  /** Optional extra className on the root container. */
  className?: string;
}

/**
 * Shared Wearable & Sensor Integration Picker exposing Somatra's two real
 * device-agnostic integrations that can BOTH be connected independently at the same time:
 * 1. Google Health Connect (Daily Health, Sleep, HRV, SpO2, Steps & Workouts)
 * 2. Bluetooth Heart Rate Monitor (BLE Service 0x180D / Characteristic 0x2A37)
 */
export const WearablePicker: React.FC<WearablePickerProps> = ({
  onConnected,
  scrollableList = false,
  className = '',
}) => {
  const {
    isDemoMode,
    isWearableConnected,
    hasTelemetry,
    connectWearable,
    healthConnectSyncing,
    healthConnectStatusMessage,
    syncHealthConnect,
    bleHrState,
    isBleSavedConnected,
    bleSavedDeviceName,
    connectBleHrSensor,
  } = useSomatra();

  const [bleBusy, setBleBusy] = useState(false);
  const healthCopy = getNativeHealthPlatformCopy();

  const isHealthConnectLinked = isDemoMode ? hasTelemetry : isWearableConnected;
  const isBleLiveConnected = bleHrState.status === 'connected';
  const isBleScanning =
    bleBusy || bleHrState.status === 'scanning' || bleHrState.status === 'connecting';

  const handleConnectHealthConnect = () => {
    connectWearable('health_connect');
    onConnected?.('health_connect', healthCopy.fullName);
  };

  const handleSyncHealthConnect = async () => {
    await syncHealthConnect({
      wearableProvider: 'health_connect',
      requestPermissionsIfNeeded: true,
    });
  };

  const handleConnectBle = async () => {
    setBleBusy(true);
    try {
      const res = await connectBleHrSensor();
      if (res.status === 'connected') {
        onConnected?.('ble_hr', res.deviceName?.trim() || 'Bluetooth HR Monitor (BLE)');
      }
    } finally {
      setBleBusy(false);
    }
  };

  const cards = (
    <div className="space-y-3.5 pb-2">
      {/* 1. Google Health Connect — Recommended Daily Health & Sleep */}
      <div
        className={`rounded-2xl border p-4 transition ${
          isHealthConnectLinked
            ? 'border-[#EF233C]/60 bg-[#11141B] ring-1 ring-[#EF233C]/25 shadow-lg shadow-[#EF233C]/10'
            : 'border-white/10 bg-[#11141B]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${
                isHealthConnectLinked
                  ? 'border-[#EF233C]/40 bg-[#EF233C]/15 text-[#EF233C]'
                  : 'border-white/10 bg-white/[0.05] text-white'
              }`}
            >
              <Activity className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full border border-[#EF233C]/35 bg-[#EF233C]/12 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#FF6B7B]">
                  Recommended · Daily Health &amp; Sleep
                </span>
                {isHealthConnectLinked && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#00F5A0]/15 px-2 py-0.5 text-[10px] font-bold text-[#00F5A0] ring-1 ring-[#00F5A0]/30">
                    <Check className="h-3 w-3 stroke-[3]" />
                    Connected
                  </span>
                )}
              </div>

              <h3 className="mt-2 text-base font-extrabold text-white">{healthCopy.fullName}</h3>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
                {healthCopy.description}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-start gap-2 rounded-xl border border-white/[0.06] bg-[#0A0C10]/70 px-3 py-2.5 text-[11px] leading-relaxed text-slate-400">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span>{healthCopy.companionTip}</span>
        </div>

        {healthConnectStatusMessage && (
          <p className="mt-2.5 text-[11px] font-medium text-amber-300">
            {healthConnectStatusMessage}
          </p>
        )}

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {['Sleep & Stages', 'HRV & SpO2', 'Steps & Workouts'].map((tag) => (
              <span
                key={tag}
                className="rounded-lg border border-white/[0.06] bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-slate-300"
              >
                {tag}
              </span>
            ))}
          </div>

          {isHealthConnectLinked ? (
            <TactileButton
              type="button"
              disabled={healthConnectSyncing}
              onClick={() => void handleSyncHealthConnect()}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-white/12 bg-white/8 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-white/14 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${healthConnectSyncing ? 'animate-spin' : ''}`} />
              {healthConnectSyncing ? 'Syncing…' : 'Sync Now'}
            </TactileButton>
          ) : (
            <TactileButton
              type="button"
              disabled={healthConnectSyncing}
              onClick={handleConnectHealthConnect}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#EF233C] px-4 py-2 text-xs font-extrabold text-white shadow-md shadow-[#EF233C]/25 transition hover:bg-[#DC1D34] disabled:opacity-60"
            >
              {healthConnectSyncing ? 'Connecting…' : `Connect ${healthCopy.shortName}`}
            </TactileButton>
          )}
        </div>
      </div>

      {/* 2. Bluetooth Heart Rate Monitor (BLE) — Live Workout BPM */}
      <div
        className={`rounded-2xl border p-4 transition ${
          isBleLiveConnected || isBleSavedConnected
            ? 'border-[#00F5A0]/45 bg-[#11141B] ring-1 ring-[#00F5A0]/20'
            : 'border-white/10 bg-[#11141B]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${
                isBleLiveConnected || isBleSavedConnected
                  ? 'border-[#00F5A0]/35 bg-[#00F5A0]/12 text-[#00F5A0]'
                  : 'border-white/10 bg-white/[0.05] text-white'
              }`}
            >
              <Bluetooth className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                  Live Workout BPM
                </span>
                {isBleLiveConnected ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#00F5A0]/15 px-2 py-0.5 text-[10px] font-bold text-[#00F5A0] ring-1 ring-[#00F5A0]/30">
                    <Check className="h-3 w-3 stroke-[3]" />
                    Connected
                    {bleHrState.liveBpm !== null ? ` · ${bleHrState.liveBpm} bpm` : ''}
                  </span>
                ) : isBleSavedConnected ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-200">
                    Paired · {bleSavedDeviceName ?? 'BLE Sensor'}
                  </span>
                ) : null}
              </div>

              <h3 className="mt-2 text-base font-extrabold text-white">
                Bluetooth Heart Rate Monitor (BLE)
              </h3>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
                Direct live BPM &amp; HR zones for Polar, Wahoo, Garmin HRM &amp; standard BLE
                straps
              </p>
            </div>
          </div>
        </div>

        {bleHrState.error && (
          <p className="mt-2.5 text-[11px] font-medium text-amber-300">{bleHrState.error}</p>
        )}

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {['Live BPM', 'HR Zones 1–5', 'Standard 0x180D'].map((tag) => (
              <span
                key={tag}
                className="rounded-lg border border-white/[0.06] bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-slate-300"
              >
                {tag}
              </span>
            ))}
          </div>

          <TactileButton
            type="button"
            disabled={isBleScanning}
            onClick={() => void handleConnectBle()}
            className={`inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition disabled:opacity-60 ${
              isBleLiveConnected
                ? 'border border-white/12 bg-white/8 text-white hover:bg-white/14'
                : 'bg-white text-[#0A0C10] hover:bg-slate-200'
            }`}
          >
            {isBleScanning ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{bleHrState.status === 'connecting' ? 'Connecting…' : 'Scanning…'}</span>
              </>
            ) : isBleLiveConnected ? (
              <span>Switch Sensor</span>
            ) : isBleSavedConnected ? (
              <span>Reconnect Sensor</span>
            ) : (
              <span>Connect BLE Sensor</span>
            )}
          </TactileButton>
        </div>
      </div>
    </div>
  );

  if (scrollableList) {
    return (
      <div className={`flex min-h-0 flex-1 flex-col overflow-hidden ${className}`}>
        <div
          style={{ touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' }}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y pr-0.5 pb-[max(24px,env(safe-area-inset-bottom,0px))]"
        >
          {cards}
        </div>
      </div>
    );
  }

  return <div className={className}>{cards}</div>;
};

export default WearablePicker;
