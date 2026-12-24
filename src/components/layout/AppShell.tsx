import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  Dumbbell,
  Heart,
  Home,
  Layers,
  Server,
  Sparkles,
  User,
  Watch,
} from 'lucide-react';
import { isSelfHostedCustomServerActive } from '../../lib/ecosystem';
import {
  SCREEN_METADATA,
  SCREEN_ORDER,
  useSomatra,
} from '../../state/SomatraContext';
import { WEARABLE_PROVIDERS_CATALOG } from '../../services/wearableAdapter';
import type { PrimaryTabId } from '../../types/somatra';
import { SomatraLogo } from '../SomatraLogo';
import { GlassBottomSheet, SOMATRA_SPRING, TactileButton } from '../motion/MotionPrimitives';

const BOTTOM_TABS: Array<{
  id: PrimaryTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  isCenterAction?: boolean;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'explore', label: 'Workouts', icon: Dumbbell },
  { id: 'track', label: 'Track', icon: Activity, isCenterAction: true },
  { id: 'health', label: 'Health', icon: Heart },
  { id: 'profile', label: 'Profile', icon: User },
];

export const AppShell: React.FC<{
  children: React.ReactNode;
  mainRef?: React.RefObject<HTMLElement | null>;
}> = ({ children, mainRef }) => {
  const {
    currentScreen,
    activePrimaryTab,
    selectPrimaryTab,
    navigateTo,
    activeWearableId,
    hasTelemetry,
    activeWorkout,
    setCustomServerSheetOpen,
    isDevMode,
  } = useSomatra();

  const [flowSwitcherOpen, setFlowSwitcherOpen] = useState(false);
  const screenMeta = SCREEN_METADATA[currentScreen];
  const wearable = WEARABLE_PROVIDERS_CATALOG[activeWearableId];
  const isSelfHosted = isSelfHostedCustomServerActive();
  const isWelcome = currentScreen === '01_welcome';
  const isOnboardingStep =
    currentScreen.startsWith('02_') ||
    currentScreen.startsWith('03_') ||
    currentScreen.startsWith('04_');
  const isOnboarding = isWelcome || isOnboardingStep;
  const showHeader = !isWelcome && (!isOnboardingStep || isDevMode);

  const hasMiniPlayer = Boolean(
    activeWorkout && activeWorkout.isMinimized && currentScreen !== '09_player'
  );

  return (
    <div
      className={`min-h-dvh text-slate-100 ${
        isOnboardingStep ? 'bg-[#0A0C10]' : 'somatra-ambient-bg'
      }`}
    >
      {/* Top Frosted Header (hidden during onboarding unless ?dev=1 is active) */}
      {showHeader && (
        <header className="sticky top-0 z-30 border-b border-white/8 bg-[#0A0C10]/88 backdrop-blur-xl pt-safe">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-safe py-2 sm:gap-3 sm:py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => navigateTo('05_home')}
                className="flex min-h-[44px] min-w-0 items-center gap-2.5 text-left"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0A0C10] ring-1 ring-white/10">
                  <SomatraLogo variant="icon" size={24} />
                </div>
                <div className="flex min-w-0 items-center">
                  <span className="text-xs font-extrabold uppercase tracking-[0.24em] text-white sm:text-sm">
                    SOMATRA
                  </span>
                  {isDevMode && (
                    <span className="ml-2.5 hidden rounded-md bg-white/8 px-1.5 py-0.5 font-mono-telemetry text-[10px] font-semibold text-slate-400 md:inline">
                      {screenMeta.number}/24 · {screenMeta.title}
                    </span>
                  )}
                </div>
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {/* Server Mode Pill (Developer Mode only) */}
              {isDevMode && (
                <TactileButton
                  type="button"
                  onClick={() => setCustomServerSheetOpen(true)}
                  className={`hidden min-h-[44px] items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold sm:inline-flex ${
                    isSelfHosted
                      ? 'bg-[#00F5A0]/15 text-[#00F5A0] ring-1 ring-[#00F5A0]/35'
                      : 'bg-white/6 text-slate-300 ring-1 ring-white/10 hover:text-white'
                  }`}
                >
                  <Server className="h-3.5 w-3.5 shrink-0" />
                  {isSelfHosted ? 'Self-Hosted' : 'Cloud / Demo'}
                </TactileButton>
              )}

              {/* Active Wearable Indicator */}
              <TactileButton
                type="button"
                onClick={() => navigateTo(hasTelemetry ? '21_sleep_overview' : '20_settings_pro')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-white/6 px-3 py-1.5 text-[11px] font-bold text-slate-200 ring-1 ring-white/10 hover:bg-white/12"
              >
                <Watch
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: hasTelemetry ? wearable.accentHex : '#94A3B8' }}
                />
                <span className="max-w-[92px] truncate sm:max-w-none">
                  {hasTelemetry ? wearable.shortName : 'Watch'}
                </span>
              </TactileButton>

              {/* 24-Screen Instant Flow Navigator Dock Button (Developer Mode only) */}
              {isDevMode && (
                <TactileButton
                  type="button"
                  onClick={() => setFlowSwitcherOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-violet-500/20 px-3 py-1.5 text-[11px] font-extrabold text-violet-200 ring-1 ring-violet-400/35 hover:bg-violet-500/30"
                >
                  <Layers className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                  <span className="hidden xs:inline sm:inline">24 Screens</span>
                  <span className="sm:hidden">Flows</span>
                </TactileButton>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Main Content Container */}
      <main
        ref={mainRef}
        className={
          isWelcome
            ? 'mx-auto flex min-h-dvh max-w-6xl flex-col justify-center px-safe py-4 pt-safe pb-safe'
            : isOnboardingStep
              ? `mx-auto min-h-dvh max-w-6xl bg-[#0A0C10] px-safe ${
                  showHeader ? 'pt-4 sm:pt-5' : 'pt-safe'
                }`
              : `mx-auto max-w-6xl px-safe pt-4 sm:pt-5 ${
                  hasMiniPlayer ? 'main-safe-bottom-mini' : 'main-safe-bottom'
                }`
        }
      >
        {children}
      </main>

      {/* Floating Glassmorphic Icon-Only Bottom Dock */}
      {!isOnboarding && (
        <nav
          aria-label="Primary navigation"
          className="fixed bottom-0 left-0 right-0 z-30 pb-safe"
        >
          <div className="mx-auto mb-2.5 max-w-lg px-3 md:mb-3 md:max-w-xl">
            <div className="grid grid-cols-5 items-center rounded-2xl somatra-glass-strong px-2 py-1.5 shadow-2xl">
              {BOTTOM_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activePrimaryTab === tab.id;

                if (tab.isCenterAction) {
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => selectPrimaryTab(tab.id)}
                      aria-label="Track"
                      aria-current={active ? 'page' : undefined}
                      className="group relative flex h-[52px] min-w-[44px] items-center justify-center rounded-xl transition"
                    >
                      <span
                        className={`relative z-10 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EF233C] text-white shadow-[0_0_20px_rgba(239,35,60,0.4)] transition-transform group-active:scale-95 ${
                          active
                            ? 'scale-105 ring-2 ring-[#EF233C]/45 shadow-[0_0_24px_rgba(239,35,60,0.55)]'
                            : 'group-hover:scale-105'
                        }`}
                      >
                        <Icon className="h-[26px] w-[26px] shrink-0 stroke-[2.25]" />
                      </span>
                    </button>
                  );
                }

                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => selectPrimaryTab(tab.id)}
                    aria-label={tab.label}
                    aria-current={active ? 'page' : undefined}
                    className={`relative flex h-[52px] min-w-[44px] items-center justify-center rounded-xl transition-colors ${
                      active ? 'text-white' : 'text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    <Icon className="relative z-10 h-6 w-6 shrink-0" />
                    {active && (
                      <motion.span
                        layoutId="bottom-tab-indicator"
                        transition={SOMATRA_SPRING}
                        className="absolute bottom-1.5 h-1 w-1 rounded-full bg-white"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </nav>
      )}

      {/* 24-Screen Architecture Quick-Jump Sheet */}
      <GlassBottomSheet
        open={flowSwitcherOpen}
        onClose={() => setFlowSwitcherOpen(false)}
        title="Somatra 24-Screen Architecture"
        subtitle="Jump directly to any of the 24 screens across all 6 flows (including overlays & sheets)"
        maxWidthClass="max-w-2xl"
      >
        <div className="grid gap-2 sm:grid-cols-2">
          {SCREEN_ORDER.map((id) => {
            const meta = SCREEN_METADATA[id];
            const isCurrent = currentScreen === id;
            return (
              <TactileButton
                key={id}
                type="button"
                onClick={() => {
                  setFlowSwitcherOpen(false);
                  navigateTo(id);
                }}
                className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                  isCurrent
                    ? 'border-[#EF233C] bg-[#EF233C]/15 text-white'
                    : 'border-white/8 bg-white/[0.03] text-slate-300 hover:border-white/20 hover:text-white'
                }`}
              >
                <div className="min-w-0">
                  <span className="block text-[10px] font-semibold text-slate-400">
                    {meta.flow}
                  </span>
                  <span className="truncate text-xs font-bold">
                    {meta.number}. {meta.title}
                  </span>
                </div>
                {isCurrent && <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#EF233C]" />}
              </TactileButton>
            );
          })}
        </div>
      </GlassBottomSheet>
    </div>
  );
};
