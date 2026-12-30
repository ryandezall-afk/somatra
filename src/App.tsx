import React, { useEffect, useRef } from 'react';
import { LayoutGroup } from 'motion/react';
import { SomatraProvider, useSomatra } from './state/SomatraContext';
import { useIosViewportSync } from './lib/viewportSync';
import { useKeyboardFocusHelper } from './lib/useKeyboardFocusHelper';
import { SomatraLogo } from './components/SomatraLogo';
import { SomatraSplash } from './components/SomatraSplash';
import { ScreenTransition } from './components/motion/MotionPrimitives';
import { AppShell } from './components/layout/AppShell';
import { CustomServerSheet } from './components/shared/CustomServerSheet';
import { AddToSessionSheet } from './components/shared/AddToSessionSheet';
import { SomatraProPaywallSheet } from './components/shared/SomatraProPaywallSheet';
import {
  Screen01Welcome,
  Screen02Goals,
  Screen03Pairing,
  Screen04Baseline,
} from './screens/Flow1Onboarding';
import {
  Screen05Home,
  Screen06Explore,
  Screen07Search,
  Screen08WorkoutDetail,
  Screen25CreatorProfile,
  Screen26SessionDetail,
} from './screens/Flow2Discovery';
import {
  FloatingWorkoutMiniPlayer,
  Screen09ActivePlayer,
  Screen11PostWorkoutSummary,
  Screen12QuickLogSheet,
} from './screens/Flow3ActiveWorkout';
import {
  Screen17Playlists,
  Screen18Challenges,
  Screen19ProfileWearables,
  Screen20SettingsPro,
} from './screens/Flow5SocialSettings';
import { UnifiedHealthScreen } from './screens/UnifiedHealthScreen';
import { TrackScreen } from './screens/TrackScreen';

function resetViewportScroll(container?: HTMLElement | null): void {
  if (typeof window !== 'undefined') {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      window.scrollTo(0, 0);
    }
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }
  if (container) {
    try {
      container.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      container.scrollTop = 0;
    }
  }
}

const ScreenRouter: React.FC = () => {
  const { currentScreen, activePrimaryTab, navDirection, isAuthHydrating } = useSomatra();
  const mainContainerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
  }, []);

  useEffect(() => {
    resetViewportScroll(mainContainerRef.current);
  }, [currentScreen, activePrimaryTab]);

  if (isAuthHydrating) {
    return (
      <div
        role="status"
        aria-label="Loading Somatra"
        className="flex h-[var(--app-height,100dvh)] w-full flex-col items-center justify-center bg-[#0A0C10] px-6 text-center"
      >
        <SomatraLogo variant="lockup" size={56} />
        <div className="mt-6 h-1 w-24 overflow-hidden rounded-full bg-white/10">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-[#EF233C]" />
        </div>
      </div>
    );
  }

  const renderScreen = () => {
    switch (currentScreen) {
      case '01_welcome':
        return <Screen01Welcome />;
      case '02_goals':
        return <Screen02Goals />;
      case '03_pairing':
        return <Screen03Pairing />;
      case '04_baseline':
        return <Screen04Baseline />;
      case '05_home':
        return <Screen05Home />;
      case '06_explore':
        return <Screen06Explore />;
      case '07_search':
        return <Screen07Search />;
      case '08_detail':
        return <Screen08WorkoutDetail />;
      case '09_player':
      case '10_pause_overlay':
        return <Screen09ActivePlayer />;
      case '11_summary':
        return <Screen11PostWorkoutSummary />;
      case '13_calendar':
      case '14_performance':
      case '15_recovery_strain':
      case '16_records':
      case '21_sleep_overview':
      case '22_sleep_review':
      case '23_vitals_hub':
      case '24_daily_wellness':
        return <UnifiedHealthScreen />;
      case '17_playlists':
        return <Screen17Playlists />;
      case '18_challenges':
        return <Screen18Challenges />;
      case '19_profile_wearables':
        return <Screen19ProfileWearables />;
      case '20_settings_pro':
        return <Screen20SettingsPro />;
      case '25_creator_profile':
        return <Screen25CreatorProfile />;
      case '26_session_detail':
        return <Screen26SessionDetail />;
      case '27_track':
        return <TrackScreen />;
      default:
        return <Screen05Home />;
    }
  };

  return (
    <AppShell mainRef={mainContainerRef}>
      <LayoutGroup>
        <ScreenTransition screenKey={currentScreen} direction={navDirection}>
          {renderScreen()}
        </ScreenTransition>
      </LayoutGroup>

      {/* Persistent Global Overlays & Sheets */}
      <FloatingWorkoutMiniPlayer />
      <Screen12QuickLogSheet />
      {import.meta.env.DEV && <CustomServerSheet />}
      <AddToSessionSheet />
      <SomatraProPaywallSheet />
    </AppShell>
  );
};

export function App() {
  useIosViewportSync();
  useKeyboardFocusHelper();

  return (
    <SomatraProvider>
      <SomatraSplash />
      <ScreenRouter />
    </SomatraProvider>
  );
}

export default App;
