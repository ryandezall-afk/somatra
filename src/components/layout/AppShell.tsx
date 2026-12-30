import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  Dumbbell,
  Heart,
  Home,
  Layers,
  LogIn,
  Server,
  Sparkles,
  User,
} from 'lucide-react';
import { isSelfHostedCustomServerActive } from '../../lib/ecosystem';
import { isIosNativePlatform } from '../../lib/platform';
import {
  SCREEN_METADATA,
  SCREEN_ORDER,
  useSomatra,
} from '../../state/SomatraContext';
import { getInitials } from '../../services/gamificationService';
import type { PrimaryTabId } from '../../types/somatra';
import { SomatraLogo } from '../SomatraLogo';
import { GlassBottomSheet, SOMATRA_SPRING, TactileButton } from '../motion/MotionPrimitives';

const HEADER_HIDE_THRESHOLD_PX = 24;
const HEADER_TOP_REVEAL_PX = 10;
const HEADER_SCROLL_DELTA_GUARD_PX = 8;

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
    session,
    accountEmail,
    isPro,
    gamificationProfile,
    activeWorkout,
    setCustomServerSheetOpen,
    isDevMode,
  } = useSomatra();

  const [flowSwitcherOpen, setFlowSwitcherOpen] = useState(false);
  const [isHeaderHidden, setIsHeaderHidden] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const lastScrollYRef = useRef(0);

  const screenMeta = SCREEN_METADATA[currentScreen];
  const isIos = isIosNativePlatform();
  const isSelfHosted = isSelfHostedCustomServerActive();
  const isWelcome = currentScreen === '01_welcome';
  const isOnboardingStep =
    currentScreen.startsWith('02_') ||
    currentScreen.startsWith('03_') ||
    currentScreen.startsWith('04_');
  const isOnboarding = isWelcome || isOnboardingStep;
  const isFullscreenPlayer = Boolean(
    activeWorkout?.isFullscreen &&
      !activeWorkout.isMinimized &&
      (currentScreen === '09_player' || currentScreen === '10_pause_overlay')
  );
  const devModeActive = import.meta.env.DEV && isDevMode;
  const showHeader = !isWelcome && !isFullscreenPlayer && (!isOnboardingStep || devModeActive);

  const userMetadata = session?.user?.user_metadata as
    | { avatar_url?: string; picture?: string; full_name?: string; name?: string }
    | undefined;
  const accountAvatarUrl = userMetadata?.avatar_url || userMetadata?.picture || null;
  const accountDisplayName =
    gamificationProfile.username ||
    userMetadata?.full_name ||
    userMetadata?.name ||
    accountEmail?.split('@')[0] ||
    'Athlete';
  const accountInitials = getInitials(accountDisplayName);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [accountAvatarUrl]);

  useEffect(() => {
    setIsHeaderHidden(false);
    lastScrollYRef.current = 0;
  }, [currentScreen, activePrimaryTab, showHeader]);

  useEffect(() => {
    if (!showHeader || typeof window === 'undefined') return;

    const mainEl = mainRef?.current ?? null;
    let rafId: number | null = null;

    const getActiveScrollTop = () => {
      const windowScrollY =
        window.scrollY ||
        document.documentElement.scrollTop ||
        document.body.scrollTop ||
        0;
      const containerScrollTop = mainEl ? mainEl.scrollTop : 0;
      return Math.max(0, windowScrollY, containerScrollTop);
    };

    lastScrollYRef.current = getActiveScrollTop();

    const updateHeaderVisibility = () => {
      rafId = null;
      const currentY = getActiveScrollTop();

      if (currentY <= HEADER_TOP_REVEAL_PX) {
        setIsHeaderHidden(false);
        lastScrollYRef.current = currentY;
        return;
      }

      const delta = currentY - lastScrollYRef.current;
      if (Math.abs(delta) < HEADER_SCROLL_DELTA_GUARD_PX) {
        return;
      }

      if (delta > 0 && currentY > HEADER_HIDE_THRESHOLD_PX) {
        setIsHeaderHidden(true);
      } else if (delta < 0) {
        setIsHeaderHidden(false);
      }

      lastScrollYRef.current = currentY;
    };

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateHeaderVisibility);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    mainEl?.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', handleScroll);
      mainEl?.removeEventListener('scroll', handleScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [showHeader, mainRef]);

  const hasMiniPlayer = Boolean(
    activeWorkout && activeWorkout.isMinimized && currentScreen !== '09_player'
  );

  return (
    <>
      <div
        className={`flex h-[var(--app-height,100dvh)] w-full max-w-full flex-col overflow-hidden text-slate-100 ${
          isOnboardingStep ? 'bg-[#0A0C10]' : 'somatra-ambient-bg'
        }`}
      >
        {/* Scrollable App Viewport */}
        <div
          ref={mainRef as React.RefObject<HTMLDivElement | null>}
          data-somatra-scroll-root="true"
          className="somatra-scroll-root min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain"
        >
          {/* Top Frosted Header (hidden during onboarding unless ?dev=1 is active) */}
          {showHeader && (
            <header
              data-somatra-fixed-bar="true"
              className={`sticky top-0 z-30 w-full max-w-full overflow-x-hidden border-b border-white/8 bg-[#0A0C10]/88 backdrop-blur-xl pt-[calc(env(safe-area-inset-top,0px)+4px)] transition-transform duration-200 ease-out will-change-transform focus-within:translate-y-0 ${
                isHeaderHidden ? '-translate-y-full' : 'translate-y-0'
              }`}
            >
              <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-safe pb-1.5 sm:gap-3 sm:pb-2">
                <div className="flex min-w-0 flex-1 items-center gap-2">
              <button
                type="button"
                onClick={() => navigateTo('05_home')}
                className="flex min-h-[38px] min-w-0 items-center gap-2 text-left"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0A0C10] ring-1 ring-white/10">
                  <SomatraLogo variant="icon" size={24} />
                </div>
                <div className="flex min-w-0 items-center">
                  <span className="text-xs font-extrabold uppercase tracking-[0.24em] text-white sm:text-sm">
                    SOMATRA
                  </span>
                  {devModeActive && (
                    <span className="ml-2.5 hidden rounded-md bg-white/8 px-1.5 py-0.5 font-mono-telemetry text-[10px] font-semibold text-slate-400 md:inline">
                      {screenMeta.number}/24 · {screenMeta.title}
                    </span>
                  )}
                </div>
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {/* Server Mode Pill (DEV + Developer Mode only) */}
              {import.meta.env.DEV && isDevMode && (
                <TactileButton
                  type="button"
                  onClick={() => setCustomServerSheetOpen(true)}
                  className={`hidden min-h-[38px] items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold sm:inline-flex ${
                    isSelfHosted
                      ? 'bg-[#00F5A0]/15 text-[#00F5A0] ring-1 ring-[#00F5A0]/35'
                      : 'bg-white/6 text-slate-300 ring-1 ring-white/10 hover:text-white'
                  }`}
                >
                  <Server className="h-3.5 w-3.5 shrink-0" />
                  {isSelfHosted ? 'Self-Hosted' : 'Cloud / Demo'}
                </TactileButton>
              )}

              {/* Auth-Aware Account Pill → Direct to Settings */}
              {session ? (
                <TactileButton
                  type="button"
                  onClick={() => navigateTo('20_settings_pro')}
                  aria-label={`Open settings for ${accountDisplayName} (${isPro ? 'Pro' : 'Free'})`}
                  className={`inline-flex min-h-[36px] max-w-[148px] items-center gap-2 rounded-full py-1 pl-1 pr-3 transition sm:max-w-[210px] ${
                    currentScreen === '20_settings_pro'
                      ? 'bg-white/14 ring-1 ring-[#EF233C]/50'
                      : 'bg-white/8 ring-1 ring-white/12 hover:bg-white/14'
                  }`}
                >
                  {accountAvatarUrl && !avatarLoadError ? (
                    <img
                      src={accountAvatarUrl}
                      alt=""
                      onError={() => setAvatarLoadError(true)}
                      className="h-7 w-7 shrink-0 rounded-full object-cover ring-1 ring-white/15"
                    />
                  ) : (
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EF233C] text-center text-[10px] font-extrabold leading-none tracking-tight text-white shadow-sm shadow-[#EF233C]/30 select-none">
                      {accountInitials}
                    </span>
                  )}
                  <span className="flex min-w-0 flex-col items-start text-left">
                    <span className="max-w-full truncate text-xs font-medium leading-tight text-slate-100">
                      {accountDisplayName}
                    </span>
                    <span
                      className={`mt-0.5 text-[9px] font-semibold uppercase tracking-wider leading-none ${
                        isPro ? 'text-[#FF5A6E]' : 'text-slate-400'
                      }`}
                    >
                      {isPro ? 'PRO' : 'FREE'}
                    </span>
                  </span>
                </TactileButton>
              ) : (
                <TactileButton
                  type="button"
                  onClick={() => navigateTo('01_welcome')}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-extrabold text-[#0A0C10] shadow-sm transition hover:bg-slate-200"
                >
                  <LogIn className="h-3.5 w-3.5 shrink-0" />
                  <span>Sign in</span>
                </TactileButton>
              )}

              {/* 24-Screen Instant Flow Navigator Dock Button (Developer Mode only) */}
              {devModeActive && (
                <TactileButton
                  type="button"
                  onClick={() => setFlowSwitcherOpen(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-violet-500/20 px-3 py-1 text-[11px] font-extrabold text-violet-200 ring-1 ring-violet-400/35 hover:bg-violet-500/30"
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
            className={
              isWelcome
                ? 'mx-auto flex min-h-full w-full max-w-6xl flex-col justify-center px-safe pt-[calc(env(safe-area-inset-top,0px)+8px)] pb-[calc(env(safe-area-inset-bottom,0px)+12px)]'
                : isOnboardingStep
                  ? `mx-auto min-h-full w-full max-w-6xl bg-[#0A0C10] px-safe ${
                      showHeader ? 'pt-2.5 sm:pt-3.5' : 'pt-[calc(env(safe-area-inset-top,0px)+6px)]'
                    }`
                  : `mx-auto w-full max-w-6xl px-safe pt-2 sm:pt-3 ${
                      hasMiniPlayer ? 'main-safe-bottom-mini' : 'main-safe-bottom'
                    }`
            }
          >
            {children}
          </main>
        </div>
      </div>

      {/* Subtle Frosted Scrim Behind & Below Bottom Nav Bar */}
      {!isOnboarding && !isFullscreenPlayer && (
        <div
          aria-hidden="true"
          data-somatra-fixed-bar="true"
          className="pointer-events-none fixed bottom-0 left-0 right-0 z-40 somatra-nav-bottom-blur"
        />
      )}

      {/* Sleek Frosted Glass Floating Bottom Dock */}
      {!isOnboarding && !isFullscreenPlayer && (
        <nav
          aria-label="Primary navigation"
          data-somatra-fixed-bar="true"
          className={`somatra-bottom-nav fixed bottom-0 left-0 right-0 z-50 ${
            isIos
              ? 'pb-[max(8px,calc(env(safe-area-inset-bottom,0px)-10px))]'
              : 'pb-[max(8px,env(safe-area-inset-bottom,0px))]'
          }`}
        >
          <div className="mx-auto w-full max-w-lg px-3 md:max-w-xl">
            <div className="grid h-14 w-full grid-cols-5 items-center rounded-2xl somatra-nav-glass px-2 py-1">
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
                      className="group relative flex h-11 min-w-[44px] items-center justify-center rounded-xl transition"
                    >
                      <span
                        className={`relative z-10 flex h-10 w-10 items-center justify-center rounded-[14px] bg-[#EF233C] text-white shadow-[0_0_18px_rgba(239,35,60,0.42)] transition-transform group-active:scale-95 ${
                          active
                            ? 'scale-105 ring-2 ring-[#EF233C]/45 shadow-[0_0_22px_rgba(239,35,60,0.55)]'
                            : 'group-hover:scale-105'
                        }`}
                      >
                        <Icon className="h-[22px] w-[22px] shrink-0 stroke-[2.25]" />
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
                    className={`relative flex h-11 min-w-[44px] items-center justify-center rounded-xl transition-colors ${
                      active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="relative z-10 h-[22px] w-[22px] shrink-0" />
                    {active && (
                      <motion.span
                        layoutId="bottom-tab-indicator"
                        transition={SOMATRA_SPRING}
                        className="absolute bottom-1 h-1 w-1 rounded-full bg-white"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </nav>
      )}

      {/* 24-Screen Architecture Quick-Jump Sheet (DEV only) */}
      {import.meta.env.DEV && (
        <GlassBottomSheet
          open={devModeActive && flowSwitcherOpen}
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
      )}
    </>
  );
};
