import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  ActiveWorkoutSession,
  CuratedDailySession,
  DailyWellnessSnapshot,
  FitnessGoalId,
  FitnessVideo,
  FollowedCreator,
  HealthSubTabId,
  HealthVitalsSnapshot,
  HomeMetricId,
  HrZoneDistribution,
  ManualSleepLog,
  MorningBriefPreferences,
  PrimaryTabId,
  SavedWorkoutPlaylist,
  ScreenId,
  SensorCapabilityKey,
  SessionDetailTarget,
  SleepSessionTelemetry,
  SleepTag,
  VideoTagRecord,
  WearableProviderId,
  WorkoutCategory,
  WorkoutEffortLevel,
  WorkoutLogEntry,
} from '../types/somatra';
import {
  endWatchWorkout,
  pauseWatchWorkout,
  resumeWatchWorkout,
  startWatchWorkout,
} from '../lib/watchBridge';
import {
  applyCustomSupabaseConfig,
  getCustomSupabaseConfig,
  getEcosystemClient,
  getSession,
  handleAuthCallbackFromUrl,
  hydrateNativeAuthStorage,
  initSomatraEcosystem,
  onAuthStateChange,
  resetToOfficialCloud,
  signOut as ecosystemSignOut,
  SOMATRA_AUTH_STORAGE_KEY,
  somatraPersistentStorage,
  type CustomSupabaseConfig,
  type Session,
} from '../lib/ecosystem';
import {
  createWearableProvider,
  WEARABLE_PROVIDERS_CATALOG,
} from '../services/wearableAdapter';
import {
  buildWorkoutHealthConnectWindow,
  checkHealthConnectAvailability,
  computeWorkoutWindowTelemetry,
  getLastHealthConnectSyncIso,
  isNativeHealthPlatform,
  requestHealthConnectPermissions,
  syncHealthConnectData,
  syncWorkoutTelemetryFromHealthConnect,
  type HealthConnectSyncResult,
  type WorkoutWindowSyncResult,
} from '../services/healthConnectService';
import {
  bleHrManager,
  computeWallClockElapsedSec,
  estimateLiveCaloriesPerSecond,
  getHeartRateZone,
  WATCH_WORKOUT_ENDED_EVENT,
  type BleHrState,
} from '../services/liveMetricsService';
import { getNativeHealthPlatformCopy, isNativeCapacitorApp } from '../lib/platform';
import {
  buildWearableRecord,
  getLocalWearableByProvider,
  hydrateUserAccountState,
  persistFitnessGoals,
  persistOnboardingCompleted,
  persistWearableState,
  resolvePostAuthTargetScreen,
} from '../services/userStatePersistence';
import {
  clearRemoteProEntitlement,
  configureRevenueCat,
  DEFAULT_OFFERING_METADATA,
  DEFAULT_WEB_OFFERINGS,
  fetchRevenueCatOfferings,
  PRO_STORAGE_KEY,
  purchaseRevenueCatPackage,
  resetRevenueCatSession,
  restoreRevenueCatPurchases,
  syncRemoteProEntitlementFromSupabase,
  useEntitlement,
  type PurchaseActionResult,
  type SomatraOfferingMetadata,
  type SomatraOfferingPackage,
} from '../services/entitlement';
import {
  deleteLocalWorkoutLogMeta,
  deleteSavedPlaylistFromSupabase,
  deleteWorkoutLogFromSupabase,
  fetchDailyWellnessFromSupabase,
  fetchFollowedCreatorsFromSupabase,
  fetchLatestHealthVitalsFromSupabase,
  fetchLatestWearableSleepFromSupabase,
  fetchManualSleepLogFromSupabase,
  fetchManualSleepLogsFromSupabase,
  fetchWearableSleepSessionsFromSupabase,
  fetchPlatformCuratedSessionsFromSupabase,
  fetchSavedPlaylistsFromSupabase,
  fetchSupabaseFitnessCatalog,
  fetchWorkoutLogsFromSupabase,
  followCreatorInSupabase,
  getLocalDailyWellness,
  getLocalFollowedCreators,
  getLocalHomeMetrics,
  getLocalManualSleepLog,
  getLocalManualSleepLogs,
  getLocalSavedPlaylists,
  HOME_METRICS_MAX,
  HOME_METRICS_MIN,
  loadCreatorProfileVideos,
  mergeDailyWellnessSnapshots,
  mergeHealthVitalsSnapshots,
  mergeWearableSleepSessionMaps,
  pickLatestWearableSleep,
  rekeyLocalWorkoutLogMeta,
  sanitizeHomeMetricsList,
  saveLocalDailyWellness,
  saveLocalFollowedCreators,
  saveLocalHomeMetrics,
  saveLocalManualSleepLog,
  saveLocalManualSleepLogs,
  saveLocalSavedPlaylists,
  saveLocalWorkoutLogMeta,
  syncCuratedSessionsToSupabase,
  syncDailyWellnessToSupabase,
  syncManualSleepLogToSupabase,
  syncSavedPlaylistToSupabase,
  syncWorkoutLogToSupabase,
  unfollowCreatorInSupabase,
  updateWorkoutLogRpeInSupabase,
  updateWorkoutLogTelemetryInSupabase,
  upsertFitnessVideosToSupabase,
} from '../services/fitnessSync';
import {
  getLocalDateKey,
  STARTER_YOUTUBE_CATALOG,
  type WorkoutFilterCriteria,
} from '../services/youtubeCatalog';
import { generateDailyCuratedSessions } from '../services/curatedSessions';
import {
  fetchCachedVideoTagsFromSupabase,
  getLocalVideoTagsCache,
  mergeVideoTagsIntoVideos,
  requestBackgroundVideoTagging,
  saveLocalVideoTagsCache,
} from '../services/videoTags';
import {
  buildDailyBriefPayload,
  fetchDailyBrief,
  generateDeterministicDailyBrief,
  getCachedDailyBrief,
  hasSleepDataForDate,
  type DailyBriefRecord,
} from '../services/dailyBrief';
import {
  extractMorningBriefPreferencesFromMetadata,
  getLocalMorningBriefPreferences,
  onDailyBriefGenerated,
  saveLocalMorningBriefPreferences,
  syncMorningBriefPreferencesToSupabase,
} from '../services/briefNotifications';
import {
  computeEstimatedCalories,
  computeHrZoneDistribution,
  deriveEffortFromHrZone,
  deriveEffortLevelFromRpe,
  EFFORT_LEVEL_META,
  getRpeCalorieMultiplier,
  RESTING_MEDITATION_KCAL_PER_MIN,
} from '../services/workoutMetrics';
import {
  buildLocalFriendsLeaderboard,
  buildLocalLeagueCohort,
  computeCappedWorkoutXpTotals,
  DAILY_WORKOUT_XP_CAP,
  evaluateLocalAchievements,
  fetchAchievementsFromSupabase,
  fetchFriendRequestsFromSupabase,
  fetchFriendsLeaderboardFromSupabase,
  fetchGamificationProfileFromSupabase,
  fetchLeagueLeaderboardFromSupabase,
  getCurrentWeekStartUtc,
  getLocalDemoFriends,
  getLocalDemoRequests,
  getOrCreateLocalFriendCode,
  respondToFriendRequest,
  sendFriendRequest,
  type AchievementItem,
  type AthleteSearchResult,
  type FriendRequestItem,
  type GamificationProfile,
  type LeaderboardMember,
  type LeagueCohortSnapshot,
  type LeagueTierId,
} from '../services/gamificationService';

export const SCREEN_ORDER: ScreenId[] = [
  '01_welcome',
  '02_goals',
  '03_pairing',
  '04_baseline',
  '05_home',
  '06_explore',
  '07_search',
  '08_detail',
  '09_player',
  '10_pause_overlay',
  '11_summary',
  '12_quick_log',
  '13_calendar',
  '14_performance',
  '15_recovery_strain',
  '16_records',
  '17_playlists',
  '18_challenges',
  '19_profile_wearables',
  '20_settings_pro',
  '21_sleep_overview',
  '22_sleep_review',
  '23_vitals_hub',
  '24_daily_wellness',
  '25_creator_profile',
  '26_session_detail',
  '27_track',
];

export const SCREEN_METADATA: Record<
  ScreenId,
  { number: string; title: string; flow: string; primaryTab?: PrimaryTabId }
> = {
  '01_welcome': { number: '01', title: 'Welcome & Ecosystem Login', flow: 'Flow 1 · Onboarding' },
  '02_goals': { number: '02', title: 'Fitness & Health Goals', flow: 'Flow 1 · Onboarding' },
  '03_pairing': { number: '03', title: 'Wearable Pairing Hub', flow: 'Flow 1 · Onboarding' },
  '04_baseline': { number: '04', title: 'Baseline & Permissions', flow: 'Flow 1 · Onboarding' },
  '05_home': { number: '05', title: 'Home Dashboard', flow: 'Flow 2 · Discovery', primaryTab: 'home' },
  '06_explore': { number: '06', title: 'Explore & Categorized Library', flow: 'Flow 2 · Discovery', primaryTab: 'explore' },
  '07_search': { number: '07', title: 'Search & Channel Directory', flow: 'Flow 2 · Discovery', primaryTab: 'explore' },
  '08_detail': { number: '08', title: 'Workout Detail & Preview', flow: 'Flow 2 · Discovery', primaryTab: 'explore' },
  '09_player': { number: '09', title: 'Active YouTube Player', flow: 'Flow 3 · Active Workout' },
  '10_pause_overlay': { number: '10', title: 'Pause / Rest & Quick-Swap', flow: 'Flow 3 · Active Workout' },
  '11_summary': { number: '11', title: 'Post-Workout Celebration', flow: 'Flow 3 · Active Workout' },
  '12_quick_log': { number: '12', title: 'Manual / Quick Log Sheet', flow: 'Flow 3 · Active Workout', primaryTab: 'home' },
  '13_calendar': { number: '13', title: 'Training Calendar & History', flow: 'Health · Training', primaryTab: 'health' },
  '14_performance': { number: '14', title: 'Training Load & HR Trends', flow: 'Health · Training', primaryTab: 'health' },
  '15_recovery_strain': { number: '15', title: 'Recovery & Strain Balance', flow: 'Health · Training', primaryTab: 'health' },
  '16_records': { number: '16', title: 'Personal Records & Milestones', flow: 'Health · Training', primaryTab: 'health' },
  '17_playlists': { number: '17', title: 'Saved Workouts & Sessions', flow: 'Flow 2 · Workouts & Library', primaryTab: 'explore' },
  '18_challenges': { number: '18', title: 'Challenges & Community Streaks', flow: 'Profile · Athlete Hub', primaryTab: 'profile' },
  '19_profile_wearables': { number: '19', title: 'Athlete Hub & Profile', flow: 'Profile · Athlete Hub', primaryTab: 'profile' },
  '20_settings_pro': { number: '20', title: 'Settings, Wearables & Pro', flow: 'Profile · Settings', primaryTab: 'profile' },
  '21_sleep_overview': { number: '21', title: 'Health Hub (Sleep · Vitals · Training)', flow: 'Health Hub', primaryTab: 'health' },
  '22_sleep_review': { number: '22', title: 'In-Depth Sleep Review', flow: 'Health · Sleep', primaryTab: 'health' },
  '23_vitals_hub': { number: '23', title: 'Complete Health Vitals Hub', flow: 'Health · Vitals', primaryTab: 'health' },
  '24_daily_wellness': { number: '24', title: 'Daily Wellness, Steps & Alerts', flow: 'Health · Vitals', primaryTab: 'health' },
  '25_creator_profile': { number: '25', title: 'Creator Profile & Uploads', flow: 'Flow 2 · Discovery', primaryTab: 'explore' },
  '26_session_detail': { number: '26', title: 'Session Detail', flow: 'Flow 2 · Workouts & Library', primaryTab: 'explore' },
  '27_track': { number: '27', title: 'Track Freestyle Activity', flow: 'Track · Freestyle', primaryTab: 'track' },
};

function toLogVideoItem(v: FitnessVideo) {
  return {
    youtubeVideoId: v.youtubeVideoId,
    title: v.title,
    thumbnailUrl: v.thumbnailUrl,
    channelTitle: v.channelTitle,
    durationSec: v.durationSec,
    category: v.category,
  };
}

function findStarterVideo(youtubeVideoId: string) {
  const found = STARTER_YOUTUBE_CATALOG.find((v) => v.youtubeVideoId === youtubeVideoId);
  return found ? toLogVideoItem(found) : undefined;
}

function createInitialWorkoutLogs(): WorkoutLogEntry[] {
  const now = Date.now();
  const dayMs = 86_400_000;
  const vStrength = findStarterVideo('gC_L9qAHVJ8');
  const vYoga = findStarterVideo('v7AYKMP6rOE');
  const vHiit = findStarterVideo('ml6cT4AZdqI');
  const vCardio = findStarterVideo('IT94xC35u6k');
  const vMobility = findStarterVideo('sTANio_2E0Q');

  return [
    {
      id: 'log-freestyle-walk',
      workoutTitle: 'Walk (Freestyle)',
      category: 'Cardio',
      source: 'wearable',
      sourceType: 'freestyle',
      activityType: 'walk',
      startedAt: new Date(now - 3 * 3_600_000 - 2652 * 1000).toISOString(),
      durationSec: 2652,
      caloriesBurned: 214,
      avgHr: 118,
      maxHr: 134,
      hrZones: { z1: 36, z2: 52, z3: 12, z4: 0, z5: 0 },
      rpe: 4,
      wearableProvider: 'apple_watch',
      notes: 'Brisk recovery walk around the neighborhood.',
      completedAt: new Date(now - 3 * 3_600_000).toISOString(),
    },
    {
      id: 'log-1',
      youtubeVideoId: 'gC_L9qAHVJ8',
      workoutTitle: '35-Minute Dumbbell Hypertrophy — Upper & Posterior Chain',
      category: 'Strength',
      source: 'youtube',
      sourceType: 'youtube',
      videos: vStrength ? [vStrength] : undefined,
      startedAt: new Date(now - 1 * dayMs - 2100 * 1000).toISOString(),
      durationSec: 2100,
      caloriesBurned: 388,
      avgHr: 144,
      maxHr: 171,
      hrZones: { z1: 8, z2: 22, z3: 38, z4: 24, z5: 8 },
      rpe: 8,
      wearableProvider: 'apple_watch',
      notes: 'Felt strong on RDL supersets.',
      completedAt: new Date(now - 1 * dayMs).toISOString(),
    },
    {
      id: 'log-2',
      youtubeVideoId: 'v7AYKMP6rOE',
      workoutTitle: 'Morning Reset Stack (2 videos)',
      category: 'Yoga',
      source: 'youtube',
      sourceType: 'session',
      sessionId: 'pl-recovery',
      sessionName: 'Morning Reset Stack',
      videos: [vYoga, vMobility].filter((v): v is NonNullable<typeof v> => Boolean(v)),
      startedAt: new Date(now - 2 * dayMs - 2220 * 1000).toISOString(),
      durationSec: 2220,
      caloriesBurned: 206,
      avgHr: 102,
      maxHr: 119,
      hrZones: { z1: 52, z2: 38, z3: 10, z4: 0, z5: 0 },
      rpe: 3,
      wearableProvider: 'oura',
      completedAt: new Date(now - 2 * dayMs).toISOString(),
    },
    {
      id: 'log-3',
      youtubeVideoId: 'ml6cT4AZdqI',
      workoutTitle: '30-Minute Full Body HIIT Sweat — No Equipment Igniter',
      category: 'HIIT',
      source: 'youtube',
      sourceType: 'youtube',
      videos: vHiit ? [vHiit] : undefined,
      startedAt: new Date(now - 3 * dayMs - 1800 * 1000).toISOString(),
      durationSec: 1800,
      caloriesBurned: 356,
      avgHr: 156,
      maxHr: 183,
      hrZones: { z1: 6, z2: 14, z3: 28, z4: 36, z5: 16 },
      rpe: 9,
      wearableProvider: 'apple_watch',
      completedAt: new Date(now - 3 * dayMs).toISOString(),
    },
    {
      id: 'log-4',
      youtubeVideoId: 'IT94xC35u6k',
      workoutTitle: '25-Minute Athletic Cardio Conditioning — Zone 2 to Zone 4',
      category: 'Cardio',
      source: 'youtube',
      sourceType: 'youtube',
      videos: vCardio ? [vCardio] : undefined,
      startedAt: new Date(now - 5 * dayMs - 1500 * 1000).toISOString(),
      durationSec: 1500,
      caloriesBurned: 302,
      avgHr: 141,
      maxHr: 164,
      hrZones: { z1: 10, z2: 34, z3: 36, z4: 16, z5: 4 },
      rpe: 7,
      wearableProvider: 'fitbit',
      completedAt: new Date(now - 5 * dayMs).toISOString(),
    },
  ];
}

const INITIAL_PLAYLISTS: SavedWorkoutPlaylist[] = [
  {
    id: 'pl-favorites',
    name: 'Saved Favorites',
    description: 'Quick-access workouts synced across your Power of Simple devices.',
    isFavorites: true,
    youtubeVideoIds: ['ml6cT4AZdqI', 'gC_L9qAHVJ8', 'v7AYKMP6rOE'],
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'pl-recovery',
    name: 'Low-HRV Active Recovery Stack',
    description: 'Parasympathetic yoga & thoracic mobility flows for red/amber readiness days.',
    youtubeVideoIds: ['v7AYKMP6rOE', 'sTANio_2E0Q', 'L_xrDAtykMI'],
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'pl-strength-hiit',
    name: 'Peak Readiness Igniters',
    description: 'High-output strength & VO2 max sessions when Sleep Score exceeds 85.',
    youtubeVideoIds: ['gC_L9qAHVJ8', 'ml6cT4AZdqI', '2pLT-olgUJs'],
    updatedAt: new Date().toISOString(),
  },
];

export interface SomatraContextValue {
  // Navigation
  currentScreen: ScreenId;
  navDirection: number;
  activePrimaryTab: PrimaryTabId;
  healthSubTab: HealthSubTabId;
  setHealthSubTab: (tab: HealthSubTabId) => void;
  navigateTo: (screen: ScreenId) => void;
  selectPrimaryTab: (tab: PrimaryTabId) => void;
  isQuickLogSheetOpen: boolean;
  setQuickLogSheetOpen: (open: boolean) => void;
  isCustomServerSheetOpen: boolean;
  setCustomServerSheetOpen: (open: boolean) => void;
  isDevMode: boolean;
  setDevMode: (enabled: boolean) => void;

  // Ecosystem Auth & Server
  session: Session | null;
  accountEmail: string | null;
  isAuthHydrating: boolean;
  isDemoMode: boolean;
  enterDemoMode: (skipToHome?: boolean) => void;
  completeAuthenticatedSignIn: (nextSession: Session) => Promise<ScreenId>;
  customServerConfig: CustomSupabaseConfig;
  updateCustomServer: (config: CustomSupabaseConfig) => Promise<void>;
  switchToOfficialCloud: () => Promise<void>;
  signOutAccount: () => Promise<void>;
  deleteAccount: () => Promise<{ ok: boolean; error?: string }>;

  // Onboarding
  selectedGoals: FitnessGoalId[];
  toggleGoal: (goal: FitnessGoalId) => void;
  hasCompletedOnboarding: boolean;
  completeOnboarding: () => void;

  // Wearables & Telemetry
  activeWearableId: WearableProviderId;
  setActiveWearableId: (id: WearableProviderId) => void;
  isWearableConnected: boolean;
  hasTelemetry: boolean;
  connectWearable: (id?: WearableProviderId) => void;
  disconnectWearable: () => void;
  healthConnectAvailable: boolean;
  healthConnectSyncing: boolean;
  healthConnectLastSyncedAt: string | null;
  healthConnectStatusMessage: string | null;
  syncHealthConnect: (options?: {
    wearableProvider?: WearableProviderId;
    requestPermissionsIfNeeded?: boolean;
  }) => Promise<HealthConnectSyncResult>;
  resyncWorkoutFromHealthConnect: (
    workoutId?: string,
    options?: { requestPermissionsIfNeeded?: boolean }
  ) => Promise<WorkoutWindowSyncResult>;
  bleHrState: BleHrState;
  isBleSavedConnected: boolean;
  bleSavedDeviceName: string | null;
  connectBleHrSensor: () => Promise<BleHrState>;
  disconnectBleHrSensor: () => Promise<void>;
  // Somatra Pro & RevenueCat Billing
  isPro: boolean;
  proOfferings: SomatraOfferingPackage[];
  proOfferingMetadata: SomatraOfferingMetadata;
  proPaywallOpen: boolean;
  proPaywallFeatureLabel: string | null;
  openProPaywall: (featureLabel?: string) => void;
  closeProPaywall: () => void;
  fetchOfferings: () => Promise<SomatraOfferingPackage[]>;
  purchasePro: (packageIdentifier: string) => Promise<PurchaseActionResult>;
  restorePurchases: () => Promise<PurchaseActionResult>;
  hasSensor: (capability: SensorCapabilityKey) => boolean;
  sleepTelemetry: SleepSessionTelemetry | null;
  wearableSleepSessions: Record<string, SleepSessionTelemetry>;
  manualSleepLog: ManualSleepLog | null;
  manualSleepLogs: Record<string, ManualSleepLog>;
  saveManualSleepLog: (input: {
    sessionDate?: string;
    bedtime: string;
    wakeTime: string;
    subjectiveRating: 1 | 2 | 3 | 4 | 5;
    tags?: SleepTag[];
  }) => void;
  vitalsTelemetry: HealthVitalsSnapshot | null;
  dailyWellness: DailyWellnessSnapshot | null;
  addHydrationMl: (deltaMl: number) => void;
  addMindfulMinutes: (deltaMin: number) => void;
  setManualSteps: (steps: number) => void;
  setManualWeightKg: (weightKg: number | null) => void;

  // Customizable Home Metric Rings
  homeMetrics: HomeMetricId[];
  setHomeMetrics: (next: HomeMetricId[]) => void;
  addHomeMetric: (id: HomeMetricId) => void;
  removeHomeMetric: (id: HomeMetricId) => void;
  toggleHomeMetric: (id: HomeMetricId) => void;

  // Catalog, Search, Creators & Playlists
  videos: FitnessVideo[];
  videoTagsMap: Record<string, VideoTagRecord>;
  ensureVideosTagged: (incoming: FitnessVideo[]) => void;
  mergeVideos: (incoming: FitnessVideo[]) => void;
  filters: WorkoutFilterCriteria;
  setFilters: React.Dispatch<React.SetStateAction<WorkoutFilterCriteria>>;
  selectedVideo: FitnessVideo;
  openWorkoutDetail: (video: FitnessVideo) => void;
  playlists: SavedWorkoutPlaylist[];
  editingPlaylistId: string | null;
  setEditingPlaylistId: (id: string | null) => void;
  favoriteVideoIds: string[];
  toggleFavoriteVideo: (youtubeVideoId: string, video?: FitnessVideo) => void;
  createPlaylist: (
    name: string,
    description: string,
    initialVideoIds?: string | string[]
  ) => SavedWorkoutPlaylist | null;
  updatePlaylist: (
    id: string,
    patch: { name?: string; description?: string; youtubeVideoIds?: string[] }
  ) => void;
  deletePlaylist: (id: string) => void;
  addVideoToPlaylist: (playlistId: string, video: FitnessVideo) => void;
  removeVideoFromPlaylist: (playlistId: string, youtubeVideoId: string) => void;
  reorderPlaylistVideo: (playlistId: string, fromIndex: number, toIndex: number) => void;
  saveCuratedSessionToLibrary: (
    curated: CuratedDailySession,
    openInEditor?: boolean
  ) => SavedWorkoutPlaylist;
  todayPlatformSessions: CuratedDailySession[];
  platformSessions: CuratedDailySession[];
  activeSessionDetail: SessionDetailTarget | null;
  sessionDetailReturnScreen: ScreenId;
  sessionDetailEditOnOpen: boolean;
  setSessionDetailEditOnOpen: (val: boolean) => void;
  openPlatformSessionDetail: (curated: CuratedDailySession, returnTo?: ScreenId) => void;
  openUserSessionDetail: (
    playlistId: string,
    options?: { startInEditMode?: boolean; returnTo?: ScreenId }
  ) => void;
  duplicatePlatformSessionToUser: (
    curated: CuratedDailySession,
    openInEditMode?: boolean
  ) => SavedWorkoutPlaylist;
  addToSessionVideo: FitnessVideo | null;
  openAddToSessionSheet: (video: FitnessVideo) => void;
  closeAddToSessionSheet: () => void;

  // Followed Creators & Creator Profile
  followedCreators: FollowedCreator[];
  isFollowingCreator: (channelId: string) => boolean;
  toggleFollowCreator: (creator: {
    channelId: string;
    channelTitle: string;
    thumbnailUrl?: string;
  }) => void;
  activeCreator: { channelId: string; channelTitle: string } | null;
  openCreatorProfile: (channelId: string, channelTitle: string) => void;

  // Active Workout Streaming & Logs
  activeWorkout: ActiveWorkoutSession | null;
  lastCompletedSummary: WorkoutLogEntry | null;
  startWorkout: (video: FitnessVideo) => void;
  startSessionQueue: (
    videos: FitnessVideo[],
    sessionName?: string,
    startIndex?: number,
    sessionId?: string
  ) => void;
  advanceToNextInQueue: () => void;
  previousInQueue: () => void;
  jumpToQueueIndex: (index: number) => void;
  toggleWorkoutPlay: () => void;
  openPauseOverlay: () => void;
  closePauseOverlay: () => void;
  minimizeWorkout: () => void;
  restoreMinimizedWorkout: () => void;
  setWorkoutFullscreen: (fullscreen: boolean) => void;
  setWorkoutEffortLevel: (level: WorkoutEffortLevel) => void;
  setWorkoutRpe: (rpe: number) => void;
  restartActiveWorkout: () => void;
  finishActiveWorkout: (rpe?: number) => void;
  updateLastCompletedRpe: (rpe: number) => void;
  closeActiveWorkout: () => void;
  workoutLogs: WorkoutLogEntry[];
  deleteWorkoutLog: (id: string) => void;
  pendingTrackLaunch: { activityId: string; autoStart: boolean } | null;
  launchFreestyleTrack: (activityId: string, autoStart?: boolean) => void;
  clearPendingTrackLaunch: () => void;
  addManualWorkoutLog: (input: {
    workoutTitle: string;
    category: WorkoutCategory;
    durationMin: number;
    caloriesBurned: number;
    avgHr?: number | null;
    rpe: number;
    notes?: string;
  }) => void;
  logFreestyleWorkout: (input: {
    workoutTitle: string;
    category: WorkoutCategory;
    activityType?: string;
    startedAt?: string;
    endedAt?: string;
    durationSec: number;
    caloriesBurned: number | null;
    avgHr: number | null;
    maxHr: number | null;
    hrZones: HrZoneDistribution | null;
    rpe?: number;
    notes?: string;
  }) => WorkoutLogEntry;
  streakDays: number;

  // Morning Readiness Brief Preferences & Auto-Trigger State
  morningBriefPreferences: MorningBriefPreferences;
  updateMorningBriefPreferences: (patch: Partial<MorningBriefPreferences>) => void;
  todayDailyBrief: DailyBriefRecord | null;
  isDailyBriefLoading: boolean;
  hasTodaySleepData: boolean;

  // Gamification, Leagues, Friends & Achievements
  gamificationProfile: GamificationProfile;
  leagueCohort: LeagueCohortSnapshot;
  friendsLeaderboard: LeaderboardMember[];
  achievements: AchievementItem[];
  friendRequests: FriendRequestItem[];
  isGamificationLoading: boolean;
  refreshGamification: () => Promise<void>;
  sendFriendInvite: (target: AthleteSearchResult) => Promise<{ ok: boolean; message: string }>;
  respondToFriendInvite: (request: FriendRequestItem, action: 'accept' | 'decline') => Promise<boolean>;
}

function toLocalDateKey(isoStr: string): string {
  const parsed = new Date(isoStr);
  return Number.isNaN(parsed.getTime()) ? isoStr.slice(0, 10) : getLocalDateKey(parsed);
}

const SomatraContext = createContext<SomatraContextValue | null>(null);

export const SomatraProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentScreen, setCurrentScreen] = useState<ScreenId>('01_welcome');
  const [navDirection, setNavDirection] = useState<number>(1);
  const [healthSubTab, setHealthSubTab] = useState<HealthSubTabId>('sleep');
  const [isQuickLogSheetOpen, setQuickLogSheetOpen] = useState(false);
  const [isCustomServerSheetOpen, setCustomServerSheetOpen] = useState(false);
  const [isDevMode, setIsDevModeState] = useState<boolean>(() => {
    if (!import.meta.env.DEV || typeof window === 'undefined') return false;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('dev') === '1') return true;
      if (params.get('dev') === '0') return false;
      return window.localStorage.getItem('somatra_dev_mode') === '1';
    } catch {
      return false;
    }
  });

  const setDevMode = useCallback((enabled: boolean) => {
    if (!import.meta.env.DEV) {
      setIsDevModeState(false);
      return;
    }
    setIsDevModeState(enabled);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('somatra_dev_mode', enabled ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
    }
  }, []);

  // Auth & Custom Server
  const [session, setSession] = useState<Session | null>(null);
  const [isAuthHydrating, setIsAuthHydrating] = useState<boolean>(true);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(true);
  const [customServerConfig, setCustomServerConfig] = useState<CustomSupabaseConfig>(() =>
    getCustomSupabaseConfig()
  );
  const hydratedUserIdRef = useRef<string | null>(null);
  const inFlightHydrationRef = useRef<{ userId: string; promise: Promise<ScreenId> } | null>(null);

  // Onboarding
  const [selectedGoals, setSelectedGoals] = useState<FitnessGoalId[]>([]);
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState<boolean>(false);

  // Morning Readiness Brief Preferences & State
  const [morningBriefPreferences, setMorningBriefPreferences] = useState<MorningBriefPreferences>(
    () => getLocalMorningBriefPreferences()
  );
  const [todayDailyBrief, setTodayDailyBrief] = useState<DailyBriefRecord | null>(null);
  const [isDailyBriefLoading, setIsDailyBriefLoading] = useState<boolean>(false);

  // Wearable & Telemetry
  const [activeWearableId, setActiveWearableIdState] =
    useState<WearableProviderId>('health_connect');
  const [isWearableConnected, setIsWearableConnected] = useState<boolean>(false);
  const [isBleSavedConnected, setIsBleSavedConnected] = useState<boolean>(false);
  const [bleSavedDeviceName, setBleSavedDeviceName] = useState<string | null>(null);
  const [sleepTelemetry, setSleepTelemetry] = useState<SleepSessionTelemetry | null>(null);
  const [wearableSleepSessions, setWearableSleepSessions] = useState<
    Record<string, SleepSessionTelemetry>
  >({});
  const [manualSleepLog, setManualSleepLog] = useState<ManualSleepLog | null>(() =>
    getLocalManualSleepLog()
  );
  const [manualSleepLogs, setManualSleepLogs] = useState<Record<string, ManualSleepLog>>(() =>
    getLocalManualSleepLogs()
  );
  const [vitalsTelemetry, setVitalsTelemetry] = useState<HealthVitalsSnapshot | null>(null);
  const [dailyWellness, setDailyWellness] = useState<DailyWellnessSnapshot | null>(null);
  const [homeMetrics, setHomeMetricsState] = useState<HomeMetricId[]>(() => getLocalHomeMetrics());

  const setHomeMetrics = useCallback((next: HomeMetricId[]) => {
    const sanitized = sanitizeHomeMetricsList(next);
    setHomeMetricsState(sanitized);
    saveLocalHomeMetrics(sanitized);
  }, []);

  const addHomeMetric = useCallback((id: HomeMetricId) => {
    setHomeMetricsState((prev) => {
      if (prev.includes(id) || prev.length >= HOME_METRICS_MAX) return prev;
      const next = sanitizeHomeMetricsList([...prev, id]);
      saveLocalHomeMetrics(next);
      return next;
    });
  }, []);

  const removeHomeMetric = useCallback((id: HomeMetricId) => {
    setHomeMetricsState((prev) => {
      if (prev.length <= HOME_METRICS_MIN || !prev.includes(id)) return prev;
      const next = prev.filter((item) => item !== id);
      saveLocalHomeMetrics(next);
      return next;
    });
  }, []);

  const toggleHomeMetric = useCallback((id: HomeMetricId) => {
    setHomeMetricsState((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= HOME_METRICS_MIN) return prev;
        const next = prev.filter((item) => item !== id);
        saveLocalHomeMetrics(next);
        return next;
      }
      if (prev.length >= HOME_METRICS_MAX) return prev;
      const next = sanitizeHomeMetricsList([...prev, id]);
      saveLocalHomeMetrics(next);
      return next;
    });
  }, []);
  const [healthConnectAvailable, setHealthConnectAvailable] = useState<boolean>(false);
  const [healthConnectSyncing, setHealthConnectSyncing] = useState<boolean>(false);
  const [healthConnectLastSyncedAt, setHealthConnectLastSyncedAt] = useState<string | null>(() =>
    getLastHealthConnectSyncIso()
  );
  const [healthConnectStatusMessage, setHealthConnectStatusMessage] = useState<string | null>(null);
  const [bleHrState, setBleHrState] = useState<BleHrState>(() => bleHrManager.getState());
  const isPro = useEntitlement('pro');
  const [proOfferings, setProOfferings] = useState<SomatraOfferingPackage[]>(DEFAULT_WEB_OFFERINGS);
  const [proOfferingMetadata, setProOfferingMetadata] = useState<SomatraOfferingMetadata>(
    DEFAULT_OFFERING_METADATA
  );
  const [proPaywallOpen, setProPaywallOpen] = useState<boolean>(false);
  const [proPaywallFeatureLabel, setProPaywallFeatureLabel] = useState<string | null>(null);

  // Real cloud-synced wearable telemetry (from Android Health Connect or Apple Health on any
  // device signed into this account) unlocks telemetry views even if the current device has
  // no locally paired wearable. Simulated Demo data remains strictly gated on `isDemoMode`.
  const hasCloudWearableTelemetry = Boolean(
    !isDemoMode &&
      (sleepTelemetry !== null ||
        Object.keys(wearableSleepSessions).length > 0 ||
        vitalsTelemetry !== null)
  );
  const hasTelemetry = isDemoMode || isWearableConnected || hasCloudWearableTelemetry;

  // Catalog & Filters
  const [rawVideos, setVideos] = useState<FitnessVideo[]>(STARTER_YOUTUBE_CATALOG);
  const [videoTagsMap, setVideoTagsMap] = useState<Record<string, VideoTagRecord>>(() =>
    getLocalVideoTagsCache()
  );
  const videos = useMemo(
    () => mergeVideoTagsIntoVideos(rawVideos, videoTagsMap),
    [rawVideos, videoTagsMap]
  );
  const [filters, setFilters] = useState<WorkoutFilterCriteria>({
    query: '',
    category: 'All',
    contentType: 'all',
    bodyFocusFilter: 'all',
    difficulty: 'All',
    maxDurationMin: null,
    lengthRange: 'any',
    equipment: 'All',
    channelTitle: 'All',
  });
  const [selectedVideo, setSelectedVideo] = useState<FitnessVideo>(STARTER_YOUTUBE_CATALOG[0]);
  const [playlists, setPlaylists] = useState<SavedWorkoutPlaylist[]>(() => {
    const saved = getLocalSavedPlaylists();
    return saved && saved.length > 0 ? saved : INITIAL_PLAYLISTS;
  });
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [remotePlatformSessions, setRemotePlatformSessions] = useState<CuratedDailySession[]>([]);
  const [activeSessionDetail, setActiveSessionDetail] = useState<SessionDetailTarget | null>(null);
  const [sessionDetailReturnScreen, setSessionDetailReturnScreen] = useState<ScreenId>('05_home');
  const [sessionDetailEditOnOpen, setSessionDetailEditOnOpen] = useState<boolean>(false);
  const [addToSessionVideo, setAddToSessionVideo] = useState<FitnessVideo | null>(null);
  const [followedCreators, setFollowedCreators] = useState<FollowedCreator[]>(() =>
    getLocalFollowedCreators()
  );
  const [activeCreator, setActiveCreator] = useState<{
    channelId: string;
    channelTitle: string;
  } | null>(null);

  // Active Workout & Logs
  const [activeWorkout, setActiveWorkout] = useState<ActiveWorkoutSession | null>(null);
  const [workoutLogs, setWorkoutLogs] = useState<WorkoutLogEntry[]>(createInitialWorkoutLogs);
  const [lastCompletedSummary, setLastCompletedSummary] = useState<WorkoutLogEntry | null>(
    () => createInitialWorkoutLogs()[0]
  );
  const [pendingTrackLaunch, setPendingTrackLaunch] = useState<{
    activityId: string;
    autoStart: boolean;
  } | null>(null);

  // Helper to create a clean blank DailyWellnessSnapshot for real users without a wearable
  const createBlankDailyWellness = useCallback((dateKey: string): DailyWellnessSnapshot => {
    return {
      wellnessDate: dateKey,
      steps: 0,
      stepGoal: 10000,
      distanceKm: 0,
      activeCalories: 0,
      hydrationMl: 0,
      hydrationGoalMl: 2500,
      mindfulMinutes: 0,
      mindfulGoalMin: 15,
      weightKg: null,
      hrAlerts: [],
    };
  }, []);

  // Non-destructively pulls latest cross-device cloud health records (sleep stages, vitals,
  // daily wellness) from Supabase across ALL wearable providers for the signed-in user.
  const refreshCloudHealthData = useCallback(async (): Promise<void> => {
    const todayKey = getLocalDateKey();
    const [remoteWellness, remoteWearableMap, remoteWearableSleep, remoteVitals] =
      await Promise.all([
        fetchDailyWellnessFromSupabase(todayKey),
        fetchWearableSleepSessionsFromSupabase(28),
        fetchLatestWearableSleepFromSupabase(),
        fetchLatestHealthVitalsFromSupabase(),
      ]);

    if (remoteWellness) {
      setDailyWellness((prev) => {
        const merged = mergeDailyWellnessSnapshots(prev, remoteWellness) ?? remoteWellness;
        saveLocalDailyWellness(merged);
        return merged;
      });
    }
    if (remoteWearableMap && Object.keys(remoteWearableMap).length > 0) {
      setWearableSleepSessions((prev) => mergeWearableSleepSessionMaps(prev, remoteWearableMap));
    }
    if (remoteWearableSleep || (remoteWearableMap && Object.keys(remoteWearableMap).length > 0)) {
      if (remoteWearableSleep) {
        setWearableSleepSessions((prev) =>
          mergeWearableSleepSessionMaps(prev, {
            [remoteWearableSleep.sessionDate]: remoteWearableSleep,
          })
        );
      }
      setSleepTelemetry((prev) =>
        pickLatestWearableSleep(prev, remoteWearableSleep, remoteWearableMap)
      );
    }
    if (remoteVitals) {
      setVitalsTelemetry((prev) => mergeHealthVitalsSnapshots(prev, remoteVitals));
    }
  }, []);

  // Hydrate authenticated user's real data from Supabase (never fake stats!)
  // Note: connected wearable state is hydrated authoritatively by `hydrateUserAccountState`
  // so it is never wiped on reload or sign-in.
  const hydrateAuthenticatedUserData = useCallback(async (): Promise<void> => {
    const todayKey = getLocalDateKey();
    setIsDemoMode(false);
    setSleepTelemetry(null);
    setWearableSleepSessions({});
    setVitalsTelemetry(null);
    setWorkoutLogs([]);
    setLastCompletedSummary(null);
    setDailyWellness(getLocalDailyWellness(todayKey) ?? createBlankDailyWellness(todayKey));

    void fetchSupabaseFitnessCatalog().then((remoteVideos) => {
      if (remoteVideos && remoteVideos.length > 0) {
        setVideos((prev) => {
          const seen = new Set(remoteVideos.map((v) => v.youtubeVideoId));
          return [...remoteVideos, ...prev.filter((v) => !seen.has(v.youtubeVideoId))];
        });
      }
      void fetchPlatformCuratedSessionsFromSupabase(remoteVideos ?? []).then((remoteSessions) => {
        if (remoteSessions && remoteSessions.length > 0) {
          setRemotePlatformSessions(remoteSessions);
        }
      });
    });
    void fetchSavedPlaylistsFromSupabase().then((remotePlaylists) => {
      if (remotePlaylists && remotePlaylists.length > 0) {
        setPlaylists(remotePlaylists);
        saveLocalSavedPlaylists(remotePlaylists);
      }
    });
    void fetchFollowedCreatorsFromSupabase().then((remoteCreators) => {
      if (remoteCreators) {
        setFollowedCreators(remoteCreators);
        saveLocalFollowedCreators(remoteCreators);
      }
    });
    void fetchWorkoutLogsFromSupabase().then((remoteLogs) => {
      if (remoteLogs) {
        setWorkoutLogs(remoteLogs);
        setLastCompletedSummary(remoteLogs[0] ?? null);
      }
    });
    void fetchManualSleepLogFromSupabase(todayKey).then((remoteSleep) => {
      if (remoteSleep) {
        setManualSleepLog(remoteSleep);
        saveLocalManualSleepLog(remoteSleep);
      }
    });
    void fetchManualSleepLogsFromSupabase(28).then((remoteLogs) => {
      if (remoteLogs && Object.keys(remoteLogs).length > 0) {
        setManualSleepLogs((prev) => {
          const merged = { ...prev, ...remoteLogs };
          saveLocalManualSleepLogs(merged);
          return merged;
        });
      }
    });
    void syncRemoteProEntitlementFromSupabase();

    // Always hydrate cloud sleep sessions, vitals, and daily wellness first before any local sync runs
    await refreshCloudHealthData();
  }, [createBlankDailyWellness, refreshCloudHealthData]);

  const hydrateAndRouteAuthenticatedSession = useCallback(
    async (
      nextSession: Session,
      options?: { routeOnComplete?: boolean }
    ): Promise<ScreenId> => {
      const userId = nextSession.user.id;
      const shouldRoute = options?.routeOnComplete ?? true;

      if (inFlightHydrationRef.current?.userId === userId) {
        const target = await inFlightHydrationRef.current.promise;
        if (shouldRoute) {
          setCurrentScreen(target);
        }
        return target;
      }

      const run = (async (): Promise<ScreenId> => {
        setSession(nextSession);
        setIsDemoMode(false);

        const remotePrefs = extractMorningBriefPreferencesFromMetadata(
          nextSession.user?.user_metadata as Record<string, unknown> | undefined
        );
        if (remotePrefs) {
          setMorningBriefPreferences(remotePrefs);
          saveLocalMorningBriefPreferences(remotePrefs);
        }

        const hydrated = await hydrateUserAccountState(nextSession);

        setHasCompletedOnboarding(hydrated.onboarding.completed);
        if (hydrated.fitnessGoals.length > 0) {
          setSelectedGoals(hydrated.fitnessGoals);
        }

        setActiveWearableIdState('health_connect');
        setIsWearableConnected(hydrated.integrations.healthConnect.connected);
        if (hydrated.integrations.healthConnect.lastSyncedAt) {
          setHealthConnectLastSyncedAt(hydrated.integrations.healthConnect.lastSyncedAt);
        }
        setIsBleSavedConnected(hydrated.integrations.bleHr.connected);
        setBleSavedDeviceName(hydrated.integrations.bleHr.deviceName);

        hydratedUserIdRef.current = userId;
        await hydrateAuthenticatedUserData();

        const targetScreen = resolvePostAuthTargetScreen(hydrated.onboarding.completed);
        if (shouldRoute) {
          setCurrentScreen(targetScreen);
        }
        return targetScreen;
      })();

      inFlightHydrationRef.current = { userId, promise: run };
      try {
        return await run;
      } finally {
        if (inFlightHydrationRef.current?.userId === userId) {
          inFlightHydrationRef.current = null;
        }
      }
    },
    [hydrateAuthenticatedUserData]
  );

  const completeAuthenticatedSignIn = useCallback(
    async (nextSession: Session): Promise<ScreenId> => {
      return hydrateAndRouteAuthenticatedSession(nextSession, { routeOnComplete: true });
    },
    [hydrateAndRouteAuthenticatedSession]
  );

  // Initialize @pos/ecosystem-core on mount (after hydrating native Preferences auth storage)
  // and hydrate auth + profile + wearables before rendering routes.
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    void (async () => {
      try {
        await hydrateNativeAuthStorage();
        if (!active) return;

        initSomatraEcosystem();

        unsubscribe = onAuthStateChange((event, nextSession) => {
          if (!active) return;
          if (nextSession) {
            setSession(nextSession);
            const userId = nextSession.user.id;
            if (hydratedUserIdRef.current !== userId) {
              void hydrateAndRouteAuthenticatedSession(nextSession, {
                routeOnComplete: event === 'SIGNED_IN' || event === 'INITIAL_SESSION',
              });
            }
          } else {
            setSession(null);
            hydratedUserIdRef.current = null;
            if (event === 'SIGNED_OUT') {
              setHasCompletedOnboarding(false);
              setSelectedGoals([]);
              setIsWearableConnected(false);
              setIsBleSavedConnected(false);
              setBleSavedDeviceName(null);
              setSleepTelemetry(null);
              setWearableSleepSessions({});
              setVitalsTelemetry(null);
              setCurrentScreen('01_welcome');
            }
          }
        });

        const callbackRes = await handleAuthCallbackFromUrl();
        const existingSession = callbackRes.session ?? (await getSession());
        if (!active) return;

        if (existingSession) {
          await hydrateAndRouteAuthenticatedSession(existingSession, { routeOnComplete: true });
        } else {
          setSession(null);
          hydratedUserIdRef.current = null;
        }
      } catch {
        // Fall back to welcome screen if session check fails
      } finally {
        if (active) {
          setIsAuthHydrating(false);
        }
      }
    })();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [hydrateAndRouteAuthenticatedSession]);

  // Hydrate persisted morningBriefPreferences from Supabase profile metadata whenever session loads
  useEffect(() => {
    const remotePrefs = extractMorningBriefPreferencesFromMetadata(
      session?.user?.user_metadata as Record<string, unknown> | undefined
    );
    if (remotePrefs) {
      setMorningBriefPreferences(remotePrefs);
      saveLocalMorningBriefPreferences(remotePrefs);
    }
  }, [session?.user?.id, session?.user?.user_metadata]);

  // Refresh telemetry whenever Active Wearable, session, or Demo/Connected mode changes.
  // Strict separation: DemoWearableAdapter mock data is ONLY used in Demo Mode (`isDemoMode === true`).
  // Signed-in users ALWAYS hydrate real cross-device Supabase rows (without provider filtering or
  // wiping cloud telemetry when the current device has no locally paired wearable).
  useEffect(() => {
    let cancelled = false;
    const todayKey = getLocalDateKey();

    if (!isDemoMode) {
      if (!session?.user?.id) {
        setSleepTelemetry(null);
        setWearableSleepSessions({});
        setVitalsTelemetry(null);
        setDailyWellness((prev) => prev ?? getLocalDailyWellness(todayKey) ?? createBlankDailyWellness(todayKey));
        return;
      }

      void Promise.all([
        fetchLatestWearableSleepFromSupabase(),
        fetchWearableSleepSessionsFromSupabase(28),
        fetchLatestHealthVitalsFromSupabase(),
        fetchDailyWellnessFromSupabase(todayKey),
      ]).then(([sleep, sleepMap, vitals, wellness]) => {
        if (cancelled) return;
        if (sleepMap && Object.keys(sleepMap).length > 0) {
          setWearableSleepSessions((prev) => mergeWearableSleepSessionMaps(prev, sleepMap));
        }
        if (sleep) {
          setWearableSleepSessions((prev) =>
            mergeWearableSleepSessionMaps(prev, { [sleep.sessionDate]: sleep })
          );
        }
        if (sleep || (sleepMap && Object.keys(sleepMap).length > 0)) {
          setSleepTelemetry((prev) => pickLatestWearableSleep(prev, sleep, sleepMap));
        }
        if (vitals) {
          setVitalsTelemetry((prev) => mergeHealthVitalsSnapshots(prev, vitals));
        }
        if (wellness) {
          setDailyWellness((prev) => {
            const merged = mergeDailyWellnessSnapshots(prev, wellness) ?? wellness;
            saveLocalDailyWellness(merged);
            return merged;
          });
        }
      });
      return () => {
        cancelled = true;
      };
    }

    if (!hasTelemetry) {
      setSleepTelemetry(null);
      setWearableSleepSessions({});
      setVitalsTelemetry(null);
      setDailyWellness((prev) => prev ?? getLocalDailyWellness(todayKey) ?? createBlankDailyWellness(todayKey));
      return;
    }

    const provider = createWearableProvider(activeWearableId);

    void Promise.all([
      provider.fetchLatestSleep(),
      provider.fetchLatestVitals(),
      provider.fetchDailyWellness(),
    ]).then(([sleep, vitals, wellness]) => {
      if (cancelled) return;
      setSleepTelemetry(sleep);
      setWearableSleepSessions(sleep ? { [sleep.sessionDate]: sleep } : {});
      setVitalsTelemetry(vitals);
      setDailyWellness((prev) =>
        prev
          ? {
              ...wellness,
              hydrationMl: prev.hydrationMl,
              mindfulMinutes: prev.mindfulMinutes,
              weightKg: prev.weightKg ?? null,
            }
          : wellness
      );
    });

    return () => {
      cancelled = true;
    };
  }, [activeWearableId, isWearableConnected, isDemoMode, session?.user?.id, createBlankDailyWellness]);

  // Keep today's activeCalories in sync with real completed workouts for signed-in users
  useEffect(() => {
    if (isDemoMode) return;
    const todayKey = getLocalDateKey();
    const todayWorkoutKcal = workoutLogs
      .filter((l) => toLocalDateKey(l.completedAt) === todayKey)
      .reduce((acc, l) => acc + (l.caloriesBurned ?? 0), 0);

    setDailyWellness((prev) => {
      const base = prev ?? createBlankDailyWellness(todayKey);
      if (base.activeCalories === todayWorkoutKcal) return base;
      return { ...base, activeCalories: todayWorkoutKcal };
    });
  }, [workoutLogs, isDemoMode, createBlankDailyWellness]);

  const tickActiveWorkoutFromWallClock = useCallback((nowMs: number = Date.now()) => {
    setActiveWorkout((prev) => {
      if (!prev || !prev.isPlaying || prev.isPauseOverlayOpen) return prev;
      const nextElapsed = computeWallClockElapsedSec({
        startedAtMs: prev.startedAtMs,
        totalPausedMs: prev.totalPausedMs,
        pausedAtMs: prev.pausedAtMs,
        nowMs,
      });
      const nextVideoElapsed = computeWallClockElapsedSec({
        startedAtMs: prev.videoStartedAtMs ?? prev.startedAtMs,
        totalPausedMs: prev.videoTotalPausedMs ?? prev.totalPausedMs,
        pausedAtMs: prev.pausedAtMs,
        nowMs,
      });
      const prevTickMs = prev.lastTickAtMs ?? nowMs - 1000;
      const dtSec = Math.max(0, Math.min(60, (nowMs - prevTickMs) / 1000));
      const isMeditation = prev.video.category === 'Meditation';
      const baseKcalPerSec = isMeditation
        ? RESTING_MEDITATION_KCAL_PER_MIN / 60
        : prev.video.estimatedCalories / Math.max(300, prev.video.durationSec);

      const bleSnap = bleHrManager.getState();
      if (bleSnap.status === 'connected' && bleSnap.liveBpm !== null) {
        const bpm = bleSnap.liveBpm;
        const zone = bleSnap.liveZone ?? getHeartRateZone(bpm);
        const { level: hrEffort, rpe: hrRpe } = deriveEffortFromHrZone(zone);
        const kcalPerSec = estimateLiveCaloriesPerSecond({
          bpm,
          kcalPerMinFallback: baseKcalPerSec * 60,
        });
        const nextAccum = prev.accumulatedCalories + kcalPerSec * (dtSec > 0 ? dtSec : 1);
        return {
          ...prev,
          elapsedSec: nextElapsed,
          videoElapsedSec: nextVideoElapsed,
          lastTickAtMs: nowMs,
          liveHrBpm: bpm,
          liveZone: zone,
          accumulatedCalories: nextAccum,
          liveCalories: Math.round(nextAccum),
          hrHistory: [...prev.hrHistory.slice(-599), bpm],
          effortLevel: prev.hasUserSelectedEffort ? prev.effortLevel : hrEffort,
          selectedRpe: prev.hasUserSelectedEffort ? prev.selectedRpe : hrRpe,
        };
      }

      // No BLE HR sensor connected: never generate mock/simulated BPM; keep timer & playback active.
      return {
        ...prev,
        elapsedSec: nextElapsed,
        videoElapsedSec: nextVideoElapsed,
        lastTickAtMs: nowMs,
        liveHrBpm: null,
        liveZone: null,
      };
    });
  }, []);

  // Live Active Workout Wall-Clock Telemetry Tick (strictly real BLE HR only — never mock/simulated BPM)
  useEffect(() => {
    if (!activeWorkout || !activeWorkout.isPlaying || activeWorkout.isPauseOverlayOpen) {
      return;
    }

    const timer = globalThis.setInterval(() => {
      tickActiveWorkoutFromWallClock(Date.now());
    }, 1000);

    return () => globalThis.clearInterval(timer);
  }, [
    activeWorkout?.isPlaying,
    activeWorkout?.isPauseOverlayOpen,
    activeWorkout?.video.id,
    tickActiveWorkoutFromWallClock,
  ]);

  // Keep the screen awake on iOS/Android while an active video workout is playing
  useEffect(() => {
    const shouldKeepAwake = Boolean(
      activeWorkout && activeWorkout.isPlaying && !activeWorkout.isPauseOverlayOpen
    );
    if (!isNativeCapacitorApp()) return;

    let cancelled = false;
    void import('@capacitor-community/keep-awake')
      .then(({ KeepAwake }) => {
        if (cancelled) return;
        return shouldKeepAwake ? KeepAwake.keepAwake() : KeepAwake.allowSleep();
      })
      .catch(() => {
        // Ignore if KeepAwake plugin is unavailable
      });

    return () => {
      cancelled = true;
      if (shouldKeepAwake) {
        void import('@capacitor-community/keep-awake')
          .then(({ KeepAwake }) => KeepAwake.allowSleep())
          .catch(() => {});
      }
    };
  }, [activeWorkout?.isPlaying, activeWorkout?.isPauseOverlayOpen, Boolean(activeWorkout)]);

  const navigateTo = useCallback(
    (nextScreen: ScreenId) => {
      if (nextScreen === '12_quick_log') {
        setQuickLogSheetOpen(true);
        return;
      }
      if (nextScreen === '10_pause_overlay') {
        const now = Date.now();
        setActiveWorkout((prev) =>
          prev
            ? {
                ...prev,
                elapsedSec: computeWallClockElapsedSec({
                  startedAtMs: prev.startedAtMs,
                  totalPausedMs: prev.totalPausedMs,
                  pausedAtMs: prev.pausedAtMs ?? now,
                  nowMs: now,
                }),
                videoElapsedSec: computeWallClockElapsedSec({
                  startedAtMs: prev.videoStartedAtMs ?? prev.startedAtMs,
                  totalPausedMs: prev.videoTotalPausedMs ?? prev.totalPausedMs,
                  pausedAtMs: prev.pausedAtMs ?? now,
                  nowMs: now,
                }),
                pausedAtMs: prev.pausedAtMs ?? now,
                isPauseOverlayOpen: true,
                isPlaying: false,
                isMinimized: false,
              }
            : {
                video: selectedVideo,
                queue: [selectedVideo],
                queueIndex: 0,
                startedAtMs: now - 412 * 1000,
                totalPausedMs: 0,
                pausedAtMs: now,
                videoStartedAtMs: now - 412 * 1000,
                videoTotalPausedMs: 0,
                lastTickAtMs: now,
                elapsedSec: 412,
                videoElapsedSec: 412,
                isPlaying: false,
                isMinimized: false,
                isFullscreen: false,
                isPauseOverlayOpen: true,
                liveHrBpm: null,
                liveZone: null,
                liveCalories: 0,
                accumulatedCalories: 0,
                hrHistory: [],
                effortLevel: 'Moderate',
                selectedRpe: 6,
                hasUserSelectedEffort: false,
              }
        );
        setCurrentScreen('09_player');
        return;
      }
      // Map unified Health / legacy Analytics routes into the unified Health hub
      let resolvedScreen = nextScreen;
      if (nextScreen === '21_sleep_overview' || nextScreen === '22_sleep_review') {
        setHealthSubTab('sleep');
        resolvedScreen = '21_sleep_overview';
      } else if (nextScreen === '23_vitals_hub' || nextScreen === '24_daily_wellness') {
        setHealthSubTab('vitals');
        resolvedScreen = '21_sleep_overview';
      } else if (
        nextScreen === '13_calendar' ||
        nextScreen === '14_performance' ||
        nextScreen === '15_recovery_strain' ||
        nextScreen === '16_records'
      ) {
        setHealthSubTab('training');
        resolvedScreen = '21_sleep_overview';
      }

      const prevIdx = SCREEN_ORDER.indexOf(currentScreen);
      const nextIdx = SCREEN_ORDER.indexOf(resolvedScreen);
      setNavDirection(nextIdx >= prevIdx ? 1 : -1);
      setCurrentScreen(resolvedScreen);
    },
    [currentScreen, selectedVideo, hasTelemetry]
  );

  const activePrimaryTab: PrimaryTabId = useMemo(() => {
    return SCREEN_METADATA[currentScreen]?.primaryTab ?? 'home';
  }, [currentScreen]);

  const selectPrimaryTab = useCallback(
    (tab: PrimaryTabId) => {
      const targetMap: Record<PrimaryTabId, ScreenId> = {
        home: '05_home',
        explore: '06_explore',
        track: '27_track',
        health: '21_sleep_overview',
        profile: '19_profile_wearables',
      };
      if (tab === 'health') {
        // Preserve current healthSubTab when tapping the Health tab directly
        const prevIdx = SCREEN_ORDER.indexOf(currentScreen);
        const nextIdx = SCREEN_ORDER.indexOf('21_sleep_overview');
        setNavDirection(nextIdx >= prevIdx ? 1 : -1);
        setCurrentScreen('21_sleep_overview');
        return;
      }
      navigateTo(targetMap[tab]);
    },
    [currentScreen, navigateTo]
  );

  const enterDemoMode = useCallback(
    (skipToHome = false) => {
      setIsDemoMode(true);
      if (skipToHome) {
        setHasCompletedOnboarding(true);
        navigateTo('05_home');
      } else {
        navigateTo('02_goals');
      }
    },
    [navigateTo]
  );

  const updateCustomServer = useCallback(async (config: CustomSupabaseConfig) => {
    await applyCustomSupabaseConfig(config);
    setCustomServerConfig(getCustomSupabaseConfig());
    setSession(null);
  }, []);

  const switchToOfficialCloud = useCallback(async () => {
    await resetToOfficialCloud();
    setCustomServerConfig(getCustomSupabaseConfig());
    setSession(null);
  }, []);

  const signOutAccount = useCallback(async () => {
    await ecosystemSignOut();
    clearRemoteProEntitlement();
    hydratedUserIdRef.current = null;
    setSession(null);
    setHasCompletedOnboarding(false);
    setSelectedGoals([]);
    setIsWearableConnected(false);
    setIsBleSavedConnected(false);
    setBleSavedDeviceName(null);
    setSleepTelemetry(null);
    setWearableSleepSessions({});
    setVitalsTelemetry(null);
    setIsDemoMode(true);
    setCurrentScreen('01_welcome');
  }, []);

  const deleteAccount = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const supabase = getEcosystemClient();
    const activeSession = (await getSession()) ?? session;
    if (!supabase || !activeSession?.access_token) {
      return {
        ok: false,
        error: 'You must be signed in to an active cloud account to delete it.',
      };
    }

    try {
      const { data, error } = await supabase.functions.invoke<{
        deleted?: boolean;
        error?: string;
      }>('delete-account', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${activeSession.access_token}`,
        },
      });

      if (error || !data?.deleted) {
        const message =
          data?.error ||
          (error instanceof Error ? error.message : null) ||
          'Unable to delete your account right now. Please try again.';
        return { ok: false, error: message };
      }
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Network error while deleting account. Please try again.',
      };
    }

    // Account deleted on server — now wipe all local session, telemetry, and device caches.
    await bleHrManager.disconnect().catch(() => {});
    await ecosystemSignOut().catch(() => {});
    await resetRevenueCatSession();

    somatraPersistentStorage.removeItem(SOMATRA_AUTH_STORAGE_KEY);
    somatraPersistentStorage.removeItem(PRO_STORAGE_KEY);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const keysToDelete: string[] = [];
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const key = window.localStorage.key(i);
          if (
            key &&
            (key.startsWith('somatra') ||
              key.startsWith('pos.ecosystem.') ||
              key.startsWith('sb-'))
          ) {
            keysToDelete.push(key);
          }
        }
        for (const key of keysToDelete) {
          window.localStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore storage cleanup errors in restricted WebViews
    }

    hydratedUserIdRef.current = null;
    inFlightHydrationRef.current = null;
    setSession(null);
    setHasCompletedOnboarding(false);
    setSelectedGoals([]);
    setIsWearableConnected(false);
    setIsBleSavedConnected(false);
    setBleSavedDeviceName(null);
    setHealthConnectLastSyncedAt(null);
    setHealthConnectStatusMessage(null);
    setSleepTelemetry(null);
    setWearableSleepSessions({});
    setManualSleepLog(null);
    setManualSleepLogs({});
    setVitalsTelemetry(null);
    setDailyWellness(null);
    setTodayDailyBrief(null);
    setWorkoutLogs([]);
    setActiveWorkout(null);
    setLastCompletedSummary(null);
    setIsDemoMode(false);
    setCurrentScreen('01_welcome');

    return { ok: true };
  }, [session]);

  const toggleGoal = useCallback(
    (goal: FitnessGoalId) => {
      setSelectedGoals((prev) => {
        const next = prev.includes(goal) ? prev.filter((g) => g !== goal) : [...prev, goal];
        if (session?.user?.id && !isDemoMode) {
          void persistFitnessGoals(session.user.id, next);
        }
        return next;
      });
    },
    [session?.user?.id, isDemoMode]
  );

  const completeOnboarding = useCallback(() => {
    setHasCompletedOnboarding(true);
    if (session?.user?.id && !isDemoMode) {
      void persistOnboardingCompleted(session.user.id, { goals: selectedGoals });
    }
    navigateTo('05_home');
  }, [navigateTo, session?.user?.id, isDemoMode, selectedGoals]);

  const updateMorningBriefPreferences = useCallback(
    (patch: Partial<MorningBriefPreferences>) => {
      setMorningBriefPreferences((prev) => {
        const next: MorningBriefPreferences = {
          enabled: patch.enabled !== undefined ? patch.enabled : prev.enabled,
          notifyWhenReady:
            patch.notifyWhenReady !== undefined ? patch.notifyWhenReady : prev.notifyWhenReady,
        };
        saveLocalMorningBriefPreferences(next);
        void syncMorningBriefPreferencesToSupabase(next);
        return next;
      });
    },
    []
  );

  const setActiveWearableId = useCallback(
    (id: WearableProviderId) => {
      setActiveWearableIdState(id);
      if (session?.user?.id && !isDemoMode && isWearableConnected && id !== 'ble_hr') {
        const previous = getLocalWearableByProvider(session.user.id, 'health_connect');
        const record = buildWearableRecord({
          providerId: 'health_connect',
          status: 'connected',
          lastSyncedAt: healthConnectLastSyncedAt,
          previous,
        });
        void persistWearableState(session.user.id, record);
      }
    },
    [session?.user?.id, isDemoMode, isWearableConnected, healthConnectLastSyncedAt]
  );

  useEffect(() => {
    return bleHrManager.subscribe((next) => {
      setBleHrState(next);
    });
  }, []);

  const connectBleHrSensor = useCallback(async (): Promise<BleHrState> => {
    const res = await bleHrManager.connect();
    if (res.status === 'connected') {
      const deviceLabel = res.deviceName?.trim() || 'Bluetooth HR Monitor (BLE)';
      setIsBleSavedConnected(true);
      setBleSavedDeviceName(deviceLabel);

      if (session?.user?.id && !isDemoMode) {
        const previous = getLocalWearableByProvider(session.user.id, 'ble_hr');
        const record = buildWearableRecord({
          providerId: 'ble_hr',
          brand: deviceLabel,
          status: 'connected',
          lastSyncedAt: new Date().toISOString(),
          previous,
        });
        void persistWearableState(session.user.id, record);
      }
    }
    return res;
  }, [session?.user?.id, isDemoMode]);

  const disconnectBleHrSensor = useCallback(async (): Promise<void> => {
    const label = bleSavedDeviceName || bleHrState.deviceName || 'Bluetooth HR Monitor (BLE)';
    await bleHrManager.disconnect();
    setIsBleSavedConnected(false);
    setBleSavedDeviceName(null);

    if (session?.user?.id && !isDemoMode) {
      const previous = getLocalWearableByProvider(session.user.id, 'ble_hr');
      const record = buildWearableRecord({
        providerId: 'ble_hr',
        brand: label,
        status: 'disconnected',
        previous,
      });
      void persistWearableState(session.user.id, record);
    }
  }, [session?.user?.id, isDemoMode, bleSavedDeviceName, bleHrState.deviceName]);

  // Configure RevenueCat on native Android once authenticated
  useEffect(() => {
    if (!session?.user?.id) return;
    void configureRevenueCat(session.user.id);
  }, [session?.user?.id]);

  const fetchOfferings = useCallback(async (): Promise<SomatraOfferingPackage[]> => {
    const res = await fetchRevenueCatOfferings();
    setProOfferings(res.packages);
    setProOfferingMetadata(res.metadata);
    return res.packages;
  }, []);

  const openProPaywall = useCallback(
    (featureLabel?: string) => {
      setProPaywallFeatureLabel(featureLabel ?? null);
      setProPaywallOpen(true);
      void fetchOfferings();
    },
    [fetchOfferings]
  );

  const closeProPaywall = useCallback(() => {
    setProPaywallOpen(false);
    setProPaywallFeatureLabel(null);
  }, []);

  const purchasePro = useCallback(
    async (packageIdentifier: string): Promise<PurchaseActionResult> => {
      const res = await purchaseRevenueCatPackage(packageIdentifier);
      if (res.success && res.isPro) {
        setProPaywallOpen(false);
        setProPaywallFeatureLabel(null);
      }
      return res;
    },
    []
  );

  const restorePurchases = useCallback(async (): Promise<PurchaseActionResult> => {
    const res = await restoreRevenueCatPurchases();
    if (res.success && res.isPro) {
      setProPaywallOpen(false);
      setProPaywallFeatureLabel(null);
    }
    return res;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void checkHealthConnectAvailability().then((res) => {
      if (!cancelled) {
        setHealthConnectAvailable(res.available);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const healthSyncingRef = useRef<boolean>(false);
  healthSyncingRef.current = healthConnectSyncing;
  const lastForegroundResyncMsRef = useRef<number>(0);

  const syncHealthConnect = useCallback(
    async (options?: {
      wearableProvider?: WearableProviderId;
      requestPermissionsIfNeeded?: boolean;
    }): Promise<HealthConnectSyncResult> => {
      const providerId = options?.wearableProvider ?? activeWearableId;
      setHealthConnectSyncing(true);
      setHealthConnectStatusMessage(null);
      try {
        const res = await syncHealthConnectData({
          wearableProvider: providerId,
          days: 7,
          requestPermissionsIfNeeded: options?.requestPermissionsIfNeeded ?? true,
        });

        setHealthConnectAvailable(res.available);

        if (res.synced) {
          if (Object.keys(res.sleepSessions).length > 0) {
            setWearableSleepSessions((prev) =>
              mergeWearableSleepSessionMaps(prev, res.sleepSessions)
            );
          }
          if (res.latestSleep || Object.keys(res.sleepSessions).length > 0) {
            setSleepTelemetry((prev) =>
              pickLatestWearableSleep(prev, res.latestSleep, res.sleepSessions)
            );
          }
          if (res.latestVitals) {
            setVitalsTelemetry((prev) => mergeHealthVitalsSnapshots(prev, res.latestVitals));
          }
          if (res.todayWellness) {
            setDailyWellness((prev) => {
              const merged = mergeDailyWellnessSnapshots(prev, res.todayWellness) ?? res.todayWellness!;
              saveLocalDailyWellness(merged);
              return merged;
            });
          }
          if (res.newWorkouts.length > 0) {
            setWorkoutLogs((prev) => {
              const existingIds = new Set(prev.map((w) => w.id));
              const fresh = res.newWorkouts.filter((w) => !existingIds.has(w.id));
              return fresh.length > 0 ? [...fresh, ...prev] : prev;
            });
          }
          // Backfill any pending completed workouts (missing HR or calories) using the synced Health Connect HR & ActiveCaloriesBurned samples (±2 min buffer)
          const hcHrSamples = res.hrSamples ?? [];
          const hcCalSamples = res.activeCalorieSamples ?? [];
          if (hcHrSamples.length > 0 || hcCalSamples.length > 0) {
            const updatesToPersist: Array<{
              id: string;
              avgHr: number | null;
              maxHr: number | null;
              hrZones: HrZoneDistribution | null;
              caloriesBurned: number | null;
            }> = [];

            const enrichWorkout = (item: WorkoutLogEntry): WorkoutLogEntry => {
              if (item.avgHr !== null && item.caloriesBurned !== null) return item;
              const endedIso = item.endedAt ?? item.completedAt;
              const startedIso =
                item.startedAt ??
                new Date(Date.parse(endedIso) - Math.max(1, item.durationSec) * 1000).toISOString();
              const win = buildWorkoutHealthConnectWindow(startedIso, endedIso);
              if (!win) return item;
              const computed = computeWorkoutWindowTelemetry(hcHrSamples, hcCalSamples, win);
              if (!computed.foundData) return item;

              const nextAvgHr = item.avgHr ?? computed.avgHr;
              const nextMaxHr = item.maxHr ?? computed.maxHr;
              const nextHrZones = item.hrZones ?? computed.hrZones;
              const nextCalories = item.caloriesBurned ?? computed.caloriesBurned;
              if (
                nextAvgHr === item.avgHr &&
                nextMaxHr === item.maxHr &&
                nextCalories === item.caloriesBurned
              ) {
                return item;
              }
              updatesToPersist.push({
                id: item.id,
                avgHr: nextAvgHr,
                maxHr: nextMaxHr,
                hrZones: nextHrZones,
                caloriesBurned: nextCalories,
              });
              return {
                ...item,
                avgHr: nextAvgHr,
                maxHr: nextMaxHr,
                hrZones: nextHrZones,
                caloriesBurned: nextCalories,
                wearableProvider: item.wearableProvider ?? 'health_connect',
              };
            };

            setWorkoutLogs((prev) => prev.map(enrichWorkout));
            setLastCompletedSummary((prev) => (prev ? enrichWorkout(prev) : prev));
            for (const patch of updatesToPersist) {
              void updateWorkoutLogTelemetryInSupabase(patch.id, {
                ...patch,
                wearableProvider: 'health_connect',
              });
            }
          }
          if (res.syncedAt) {
            setHealthConnectLastSyncedAt(res.syncedAt);
          }
          setIsWearableConnected(true);
          if (session?.user?.id && !isDemoMode) {
            const previous = getLocalWearableByProvider(session.user.id, 'health_connect');
            const record = buildWearableRecord({
              providerId: 'health_connect',
              brand: getNativeHealthPlatformCopy().fullName,
              status: 'connected',
              lastSyncedAt: res.syncedAt ?? healthConnectLastSyncedAt,
              previous,
            });
            void persistWearableState(session.user.id, record);
          }
        } else if (res.error && res.available) {
          setHealthConnectStatusMessage(res.error);
        }

        return res;
      } finally {
        setHealthConnectSyncing(false);
      }
    },
    [activeWearableId, session?.user?.id, isDemoMode, healthConnectLastSyncedAt]
  );

  const applyWorkoutWindowSync = useCallback(
    async (
      target: Pick<WorkoutLogEntry, 'id' | 'startedAt' | 'endedAt' | 'completedAt' | 'durationSec' | 'avgHr' | 'maxHr' | 'hrZones' | 'caloriesBurned' | 'wearableProvider'>,
      options?: { requestPermissionsIfNeeded?: boolean }
    ): Promise<WorkoutWindowSyncResult> => {
      const endedIso = target.endedAt ?? target.completedAt;
      const startedIso =
        target.startedAt ??
        new Date(Date.parse(endedIso) - Math.max(1, target.durationSec) * 1000).toISOString();

      const res = await syncWorkoutTelemetryFromHealthConnect({
        startedAt: startedIso,
        endedAt: endedIso,
        requestPermissionsIfNeeded: options?.requestPermissionsIfNeeded ?? false,
      });

      if (res.foundData) {
        const nextAvgHr = target.avgHr ?? res.avgHr;
        const nextMaxHr = target.maxHr ?? res.maxHr;
        const nextHrZones = target.hrZones ?? res.hrZones;
        const nextCalories = target.caloriesBurned ?? res.caloriesBurned;
        const nextProvider = target.wearableProvider ?? 'health_connect';

        const patchEntry = (item: WorkoutLogEntry): WorkoutLogEntry =>
          item.id === target.id ||
          (item.completedAt === target.completedAt && item.startedAt === target.startedAt)
            ? {
                ...item,
                avgHr: item.avgHr ?? nextAvgHr,
                maxHr: item.maxHr ?? nextMaxHr,
                hrZones: item.hrZones ?? nextHrZones,
                caloriesBurned: item.caloriesBurned ?? nextCalories,
                wearableProvider: item.wearableProvider ?? nextProvider,
              }
            : item;

        setWorkoutLogs((prev) => prev.map(patchEntry));
        setLastCompletedSummary((prev) => (prev ? patchEntry(prev) : prev));
        void updateWorkoutLogTelemetryInSupabase(target.id, {
          avgHr: nextAvgHr,
          maxHr: nextMaxHr,
          hrZones: nextHrZones,
          caloriesBurned: nextCalories,
          wearableProvider: nextProvider,
        });
      }

      return res;
    },
    []
  );

  const resyncWorkoutFromHealthConnect = useCallback(
    async (
      workoutId?: string,
      options?: { requestPermissionsIfNeeded?: boolean }
    ): Promise<WorkoutWindowSyncResult> => {
      const target =
        (workoutId ? workoutLogs.find((w) => w.id === workoutId) : null) ??
        (workoutId && lastCompletedSummary?.id === workoutId ? lastCompletedSummary : null) ??
        lastCompletedSummary ??
        workoutLogs[0] ??
        null;

      if (!target) {
        return {
          available: healthConnectAvailable,
          foundData: false,
          avgHr: null,
          maxHr: null,
          hrZones: null,
          caloriesBurned: null,
          hrSampleCount: 0,
          calorieSampleCount: 0,
          error: 'No workout session found to sync.',
        };
      }

      return applyWorkoutWindowSync(target, {
        requestPermissionsIfNeeded: options?.requestPermissionsIfNeeded ?? true,
      });
    },
    [workoutLogs, lastCompletedSummary, healthConnectAvailable, applyWorkoutWindowSync]
  );

  // Resync active workout wall-clock timer & native HealthKit/Health Connect data when
  // returning from background or lock screen (iOS WKWebView suspends JS intervals while locked).
  useEffect(() => {
    const handleForegroundResume = () => {
      const now = Date.now();
      tickActiveWorkoutFromWallClock(now);

      if (!isDemoMode && session?.user?.id && !healthSyncingRef.current) {
        const lastSyncedMs = healthConnectLastSyncedAt ? Date.parse(healthConnectLastSyncedAt) : 0;
        const latestTouchMs = Math.max(
          Number.isFinite(lastSyncedMs) ? lastSyncedMs : 0,
          lastForegroundResyncMsRef.current
        );
        if (now - latestTouchMs >= 60_000) {
          lastForegroundResyncMsRef.current = now;
          // Hydrate latest cross-device cloud records from Supabase first, then sync native device
          void refreshCloudHealthData().then(() => {
            if (isWearableConnected && isNativeHealthPlatform()) {
              void syncHealthConnect({ requestPermissionsIfNeeded: false });
            }
          });
        }
      }
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        handleForegroundResume();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    let disposed = false;
    let appStateHandle: { remove: () => Promise<void> } | null = null;

    if (isNativeCapacitorApp()) {
      void import('@capacitor/app')
        .then(async ({ App }) => {
          const handle = await App.addListener('appStateChange', ({ isActive }) => {
            if (isActive) {
              handleForegroundResume();
            }
          });
          if (disposed) {
            void handle.remove();
          } else {
            appStateHandle = handle;
          }
        })
        .catch(() => {
          // Ignore if @capacitor/app listener cannot attach
        });
    }

    return () => {
      disposed = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (appStateHandle) {
        void appStateHandle.remove();
      }
    };
  }, [
    isDemoMode,
    session?.user?.id,
    isWearableConnected,
    healthConnectLastSyncedAt,
    refreshCloudHealthData,
    syncHealthConnect,
    tickActiveWorkoutFromWallClock,
  ]);

  // Auto-sync Apple Health when the Somatra Apple Watch app finishes a workout
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return;
    }

    let followUpTimer: ReturnType<typeof setTimeout> | null = null;

    const handleWatchWorkoutEnded = () => {
      if (!isNativeHealthPlatform()) return;
      void syncHealthConnect({ requestPermissionsIfNeeded: false });
      if (followUpTimer !== null) {
        globalThis.clearTimeout(followUpTimer);
      }
      followUpTimer = globalThis.setTimeout(() => {
        void syncHealthConnect({ requestPermissionsIfNeeded: false });
      }, 2500);
    };

    window.addEventListener(WATCH_WORKOUT_ENDED_EVENT, handleWatchWorkoutEnded);
    return () => {
      window.removeEventListener(WATCH_WORKOUT_ENDED_EVENT, handleWatchWorkoutEnded);
      if (followUpTimer !== null) {
        globalThis.clearTimeout(followUpTimer);
      }
    };
  }, [syncHealthConnect]);

  const connectWearable = useCallback(
    (id?: WearableProviderId) => {
      const targetId: WearableProviderId = id ?? 'health_connect';
      setActiveWearableIdState(targetId);
      setIsWearableConnected(true);

      if (session?.user?.id && !isDemoMode) {
        const previous = getLocalWearableByProvider(session.user.id, 'health_connect');
        const record = buildWearableRecord({
          providerId: 'health_connect',
          brand: getNativeHealthPlatformCopy().fullName,
          status: 'connected',
          lastSyncedAt: healthConnectLastSyncedAt,
          previous,
        });
        void persistWearableState(session.user.id, record);
      }

      // On Android native, automatically trigger Health Connect permissions + initial 7-day sync
      if (isNativeHealthPlatform()) {
        void requestHealthConnectPermissions().then((perm) => {
          setHealthConnectAvailable(perm.available);
          if (perm.granted) {
            void syncHealthConnect({
              wearableProvider: 'health_connect',
              requestPermissionsIfNeeded: false,
            });
          } else if (perm.available && perm.reason) {
            setHealthConnectStatusMessage(perm.reason);
          }
        });
      }
    },
    [syncHealthConnect, session?.user?.id, isDemoMode, healthConnectLastSyncedAt]
  );

  const disconnectWearable = useCallback(() => {
    setIsWearableConnected(false);
    if (session?.user?.id && !isDemoMode) {
      const previous = getLocalWearableByProvider(session.user.id, 'health_connect');
      const record = buildWearableRecord({
        providerId: 'health_connect',
        brand: getNativeHealthPlatformCopy().fullName,
        status: 'disconnected',
        lastSyncedAt: healthConnectLastSyncedAt,
        previous,
      });
      void persistWearableState(session.user.id, record);
    }
  }, [session?.user?.id, isDemoMode, healthConnectLastSyncedAt]);

  const hasSensor = useCallback(
    (capability: SensorCapabilityKey) => {
      if (isDemoMode) {
        return Boolean(WEARABLE_PROVIDERS_CATALOG[activeWearableId].capabilities[capability]);
      }

      // Real cloud-synced telemetry from another device unlocks the matching sensor views
      // even when the current device has no locally paired wearable.
      if (capability === 'sleepStages') {
        if (
          (sleepTelemetry && sleepTelemetry.hypnogram.length > 0) ||
          Object.values(wearableSleepSessions).some((s) => s.hypnogram.length > 0)
        ) {
          return true;
        }
      } else if (capability === 'continuousHr') {
        if (
          (sleepTelemetry && (sleepTelemetry.avgHr > 0 || sleepTelemetry.lowestHr > 0)) ||
          (vitalsTelemetry && vitalsTelemetry.restingHr > 0)
        ) {
          return true;
        }
      } else if (capability === 'hrv') {
        if (
          (vitalsTelemetry && vitalsTelemetry.hrvMs > 0) ||
          (sleepTelemetry && (sleepTelemetry.avgHrvMs ?? 0) > 0)
        ) {
          return true;
        }
      } else if (capability === 'spo2') {
        if (
          (vitalsTelemetry && vitalsTelemetry.spo2Pct > 0) ||
          (sleepTelemetry && sleepTelemetry.avgSpo2 > 0)
        ) {
          return true;
        }
      } else if (capability === 'respiratoryRate') {
        if (
          (vitalsTelemetry && vitalsTelemetry.respiratoryRate > 0) ||
          (sleepTelemetry && (sleepTelemetry.respiratoryRate ?? 0) > 0)
        ) {
          return true;
        }
      } else if (capability === 'vo2Max') {
        if (vitalsTelemetry && vitalsTelemetry.vo2Max > 0) {
          return true;
        }
      } else if (capability === 'wristTemp') {
        if (vitalsTelemetry && vitalsTelemetry.wristTempDeltaC !== 0) {
          return true;
        }
      } else if (capability === 'stressEda') {
        if (vitalsTelemetry && vitalsTelemetry.stressEdaScore > 0) {
          return true;
        }
      } else if (capability === 'stepsAndCalories') {
        if (dailyWellness && (dailyWellness.steps > 0 || dailyWellness.activeCalories > 0)) {
          return true;
        }
      }

      if (!hasTelemetry) return false;
      return Boolean(WEARABLE_PROVIDERS_CATALOG[activeWearableId].capabilities[capability]);
    },
    [
      isDemoMode,
      activeWearableId,
      hasTelemetry,
      sleepTelemetry,
      wearableSleepSessions,
      vitalsTelemetry,
      dailyWellness,
    ]
  );

  const addHydrationMl = useCallback(
    (deltaMl: number) => {
      const todayKey = getLocalDateKey();
      setDailyWellness((prev) => {
        const base = prev ?? createBlankDailyWellness(todayKey);
        const updated: DailyWellnessSnapshot = {
          ...base,
          hydrationMl: Math.max(0, Math.min(6000, base.hydrationMl + deltaMl)),
        };
        saveLocalDailyWellness(updated);
        void syncDailyWellnessToSupabase(updated);
        return updated;
      });
    },
    [createBlankDailyWellness]
  );

  const addMindfulMinutes = useCallback(
    (deltaMin: number) => {
      const todayKey = getLocalDateKey();
      setDailyWellness((prev) => {
        const base = prev ?? createBlankDailyWellness(todayKey);
        const updated: DailyWellnessSnapshot = {
          ...base,
          mindfulMinutes: Math.max(0, base.mindfulMinutes + deltaMin),
        };
        saveLocalDailyWellness(updated);
        void syncDailyWellnessToSupabase(updated);
        return updated;
      });
    },
    [createBlankDailyWellness]
  );

  const setManualSteps = useCallback(
    (steps: number) => {
      const cleanSteps = Math.max(0, Math.min(100000, Math.round(steps)));
      const todayKey = getLocalDateKey();
      setDailyWellness((prev) => {
        const base = prev ?? createBlankDailyWellness(todayKey);
        const updated: DailyWellnessSnapshot = {
          ...base,
          steps: cleanSteps,
          distanceKm: Number((cleanSteps * 0.00076).toFixed(2)),
        };
        saveLocalDailyWellness(updated);
        void syncDailyWellnessToSupabase(updated);
        return updated;
      });
    },
    [createBlankDailyWellness]
  );

  const setManualWeightKg = useCallback(
    (weightKg: number | null) => {
      const clean =
        weightKg === null || Number.isNaN(weightKg)
          ? null
          : Math.max(20, Math.min(400, Number(weightKg.toFixed(1))));
      const todayKey = getLocalDateKey();
      setDailyWellness((prev) => {
        const base = prev ?? createBlankDailyWellness(todayKey);
        const updated: DailyWellnessSnapshot = {
          ...base,
          weightKg: clean,
        };
        saveLocalDailyWellness(updated);
        void syncDailyWellnessToSupabase(updated);
        return updated;
      });
    },
    [createBlankDailyWellness]
  );

  const saveManualSleepLog = useCallback(
    (input: {
      sessionDate?: string;
      bedtime: string;
      wakeTime: string;
      subjectiveRating: 1 | 2 | 3 | 4 | 5;
      tags?: SleepTag[];
    }) => {
      const [bH, bM] = input.bedtime.split(':').map(Number);
      const [wH, wM] = input.wakeTime.split(':').map(Number);
      const bedMin = (Number.isFinite(bH) ? bH : 23) * 60 + (Number.isFinite(bM) ? bM : 0);
      const wakeMin = (Number.isFinite(wH) ? wH : 7) * 60 + (Number.isFinite(wM) ? wM : 0);
      const diff = wakeMin >= bedMin ? wakeMin - bedMin : 1440 - bedMin + wakeMin;
      const totalDurationMin = Math.max(30, Math.min(960, diff));
      const targetDate = input.sessionDate?.trim() || getLocalDateKey();

      const entry: ManualSleepLog = {
        sessionDate: targetDate,
        bedtime: input.bedtime,
        wakeTime: input.wakeTime,
        totalDurationMin,
        subjectiveRating: input.subjectiveRating,
        tags: input.tags && input.tags.length > 0 ? input.tags : undefined,
        updatedAt: new Date().toISOString(),
      };
      setManualSleepLog(entry);
      setManualSleepLogs((prev) => {
        const next = { ...prev, [targetDate]: entry };
        saveLocalManualSleepLogs(next);
        return next;
      });
      saveLocalManualSleepLog(entry);
      void syncManualSleepLogToSupabase(entry);
    },
    []
  );

  const openWorkoutDetail = useCallback(
    (video: FitnessVideo) => {
      setSelectedVideo(video);
      navigateTo('08_detail');
    },
    [navigateTo]
  );

  const ensureVideosTagged = useCallback((incoming: FitnessVideo[]) => {
    if (incoming.length === 0) return;
    const ids = Array.from(new Set(incoming.map((v) => v.youtubeVideoId).filter(Boolean)));
    if (ids.length === 0) return;

    void fetchCachedVideoTagsFromSupabase(ids).then((cachedRemote) => {
      const remoteCount = Object.keys(cachedRemote).length;
      if (remoteCount > 0) {
        setVideoTagsMap((prev) => {
          const merged = { ...prev, ...cachedRemote };
          saveLocalVideoTagsCache(merged);
          return merged;
        });
      }

      const knownNow = { ...getLocalVideoTagsCache(), ...cachedRemote };
      const untagged = incoming.filter((v) => !knownNow[v.youtubeVideoId]);
      if (untagged.length === 0) return;

      void requestBackgroundVideoTagging(untagged, knownNow).then((freshTags) => {
        if (Object.keys(freshTags).length > 0) {
          setVideoTagsMap((prev) => {
            const merged = { ...prev, ...freshTags };
            saveLocalVideoTagsCache(merged);
            return merged;
          });
        }
      });
    });
  }, []);

  // Hydrate cached AI tags for starter/catalog videos on mount and whenever session activates
  useEffect(() => {
    ensureVideosTagged(rawVideos);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id, rawVideos.length, ensureVideosTagged]);

  const mergeVideos = useCallback(
    (incoming: FitnessVideo[]) => {
      if (incoming.length === 0) return;
      setVideos((prev) => {
        const existingIds = new Set(prev.map((v) => v.youtubeVideoId));
        const fresh = incoming.filter((v) => !existingIds.has(v.youtubeVideoId));
        return fresh.length > 0 ? [...fresh, ...prev] : prev;
      });
      ensureVideosTagged(incoming);
    },
    [ensureVideosTagged]
  );

  const favoriteVideoIds = useMemo(() => {
    const favList = playlists.find((p) => p.isFavorites);
    return favList?.youtubeVideoIds ?? [];
  }, [playlists]);

  const toggleFavoriteVideo = useCallback(
    (youtubeVideoId: string, videoObj?: FitnessVideo) => {
      const targetVideo =
        videoObj ?? videos.find((v) => v.youtubeVideoId === youtubeVideoId);
      if (targetVideo) {
        mergeVideos([targetVideo]);
        void upsertFitnessVideosToSupabase([targetVideo]);
      }

      setPlaylists((prev) => {
        const hasFav = prev.some((p) => p.isFavorites);
        const base = hasFav
          ? prev
          : [
              {
                id: `pl-favorites-${Date.now()}`,
                name: 'Saved Favorites',
                description: 'Quick-access workouts synced across your devices.',
                isFavorites: true,
                youtubeVideoIds: [],
                updatedAt: new Date().toISOString(),
              },
              ...prev,
            ];
        const next = base.map((pl) => {
          if (!pl.isFavorites) return pl;
          const exists = pl.youtubeVideoIds.includes(youtubeVideoId);
          const updated: SavedWorkoutPlaylist = {
            ...pl,
            youtubeVideoIds: exists
              ? pl.youtubeVideoIds.filter((id) => id !== youtubeVideoId)
              : [youtubeVideoId, ...pl.youtubeVideoIds],
            updatedAt: new Date().toISOString(),
          };
          void syncSavedPlaylistToSupabase(updated).then((remoteId) => {
            if (remoteId && remoteId !== updated.id) {
              setPlaylists((curr) => {
                const patched = curr.map((item) =>
                  item.id === updated.id ? { ...item, id: remoteId } : item
                );
                saveLocalSavedPlaylists(patched);
                return patched;
              });
            }
          });
          return updated;
        });
        saveLocalSavedPlaylists(next);
        return next;
      });
    },
    [videos, mergeVideos]
  );

  const createPlaylist = useCallback(
    (
      name: string,
      description: string,
      initialVideoIds?: string | string[]
    ): SavedWorkoutPlaylist | null => {
      const trimmed = name.trim();
      if (!trimmed) return null;
      const ids = Array.isArray(initialVideoIds)
        ? initialVideoIds
        : initialVideoIds
          ? [initialVideoIds]
          : [];
      const uniqueIds = Array.from(new Set(ids));

      const newPl: SavedWorkoutPlaylist = {
        id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed,
        description: description.trim() || 'Custom Somatra workout session',
        youtubeVideoIds: uniqueIds,
        updatedAt: new Date().toISOString(),
      };

      const matchingVideos = videos.filter((v) => uniqueIds.includes(v.youtubeVideoId));
      if (matchingVideos.length > 0) {
        void upsertFitnessVideosToSupabase(matchingVideos);
      }

      setPlaylists((prev) => {
        const next = [newPl, ...prev];
        saveLocalSavedPlaylists(next);
        return next;
      });
      void syncSavedPlaylistToSupabase(newPl).then((remoteId) => {
        if (remoteId && remoteId !== newPl.id) {
          setPlaylists((curr) => {
            const patched = curr.map((item) =>
              item.id === newPl.id ? { ...item, id: remoteId } : item
            );
            saveLocalSavedPlaylists(patched);
            return patched;
          });
        }
      });
      return newPl;
    },
    [videos]
  );

  const updatePlaylist = useCallback(
    (
      id: string,
      patch: { name?: string; description?: string; youtubeVideoIds?: string[] }
    ) => {
      setPlaylists((prev) => {
        const next = prev.map((pl) => {
          if (pl.id !== id) return pl;
          const updated: SavedWorkoutPlaylist = {
            ...pl,
            name: patch.name !== undefined ? patch.name.trim() || pl.name : pl.name,
            description:
              patch.description !== undefined ? patch.description.trim() : pl.description,
            youtubeVideoIds: patch.youtubeVideoIds ?? pl.youtubeVideoIds,
            updatedAt: new Date().toISOString(),
          };
          void syncSavedPlaylistToSupabase(updated);
          return updated;
        });
        saveLocalSavedPlaylists(next);
        return next;
      });
    },
    []
  );

  const deletePlaylist = useCallback((id: string) => {
    setPlaylists((prev) => {
      const target = prev.find((p) => p.id === id);
      if (!target || target.isFavorites) return prev;
      const next = prev.filter((p) => p.id !== id);
      saveLocalSavedPlaylists(next);
      return next;
    });
    void deleteSavedPlaylistFromSupabase(id);
  }, []);

  const addVideoToPlaylist = useCallback(
    (playlistId: string, video: FitnessVideo) => {
      mergeVideos([video]);
      void upsertFitnessVideosToSupabase([video]);
      setPlaylists((prev) => {
        const next = prev.map((pl) => {
          if (pl.id !== playlistId) return pl;
          if (pl.youtubeVideoIds.includes(video.youtubeVideoId)) return pl;
          const updated: SavedWorkoutPlaylist = {
            ...pl,
            youtubeVideoIds: [...pl.youtubeVideoIds, video.youtubeVideoId],
            updatedAt: new Date().toISOString(),
          };
          void syncSavedPlaylistToSupabase(updated);
          return updated;
        });
        saveLocalSavedPlaylists(next);
        return next;
      });
    },
    [mergeVideos]
  );

  const removeVideoFromPlaylist = useCallback((playlistId: string, youtubeVideoId: string) => {
    setPlaylists((prev) => {
      const next = prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const updated: SavedWorkoutPlaylist = {
          ...pl,
          youtubeVideoIds: pl.youtubeVideoIds.filter((id) => id !== youtubeVideoId),
          updatedAt: new Date().toISOString(),
        };
        void syncSavedPlaylistToSupabase(updated);
        return updated;
      });
      saveLocalSavedPlaylists(next);
      return next;
    });
  }, []);

  const reorderPlaylistVideo = useCallback(
    (playlistId: string, fromIndex: number, toIndex: number) => {
      setPlaylists((prev) => {
        const next = prev.map((pl) => {
          if (pl.id !== playlistId) return pl;
          if (
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= pl.youtubeVideoIds.length ||
            toIndex >= pl.youtubeVideoIds.length ||
            fromIndex === toIndex
          ) {
            return pl;
          }
          const copy = [...pl.youtubeVideoIds];
          const [moved] = copy.splice(fromIndex, 1);
          copy.splice(toIndex, 0, moved);
          const updated: SavedWorkoutPlaylist = {
            ...pl,
            youtubeVideoIds: copy,
            updatedAt: new Date().toISOString(),
          };
          void syncSavedPlaylistToSupabase(updated);
          return updated;
        });
        saveLocalSavedPlaylists(next);
        return next;
      });
    },
    []
  );

  const todayKeyForSessions = getLocalDateKey();

  const todayPlatformSessions = useMemo(
    () => generateDailyCuratedSessions(todayKeyForSessions, videos),
    [todayKeyForSessions, videos]
  );

  // Whether today's sleep (YYYY-MM-DD) has synced from a wearable / Health Connect or been manually logged
  const hasTodaySleepData = useMemo(
    () =>
      hasSleepDataForDate(todayKeyForSessions, {
        hasTelemetry,
        sleepTelemetry,
        wearableSleepSessions,
        manualSleepLog,
        manualSleepLogs,
      }),
    [
      todayKeyForSessions,
      hasTelemetry,
      sleepTelemetry,
      wearableSleepSessions,
      manualSleepLog,
      manualSleepLogs,
    ]
  );

  const briefTelemetryPayload = useMemo(
    () =>
      buildDailyBriefPayload({
        briefDate: todayKeyForSessions,
        selectedGoals,
        hasTelemetry,
        sleepTelemetry,
        wearableSleepSessions,
        manualSleepLogs,
        vitalsTelemetry,
        workoutLogs,
        videos,
        todayPlatformSessions,
        videoTagsMap,
        hasSensor,
      }),
    [
      todayKeyForSessions,
      selectedGoals,
      hasTelemetry,
      sleepTelemetry,
      wearableSleepSessions,
      manualSleepLogs,
      vitalsTelemetry,
      workoutLogs,
      videos,
      todayPlatformSessions,
      videoTagsMap,
      hasSensor,
    ]
  );

  // Automatic once-a-day Morning Readiness Brief trigger on wearable sleep sync or manual sleep log
  // Strictly Pro-gated: free users NEVER trigger `daily-brief` calls on sleep sync or Home mount.
  useEffect(() => {
    let cancelled = false;
    const userId = session?.user?.id ?? null;
    const isAuthenticated = Boolean(userId && !isDemoMode);

    if (!isPro) {
      setTodayDailyBrief(null);
      setIsDailyBriefLoading(false);
      return;
    }

    if (!isAuthenticated) {
      if (!morningBriefPreferences.enabled || !hasTodaySleepData) {
        setTodayDailyBrief(null);
        setIsDailyBriefLoading(false);
        return;
      }
      const demoBrief = generateDeterministicDailyBrief(briefTelemetryPayload);
      setTodayDailyBrief(demoBrief);
      setIsDailyBriefLoading(false);
      onDailyBriefGenerated(demoBrief, morningBriefPreferences);
      return;
    }

    // Return cached brief immediately (so switching tabs or re-rendering never re-triggers Edge Function)
    const cached = getCachedDailyBrief(todayKeyForSessions, userId);
    if (cached) {
      setTodayDailyBrief(cached);
      setIsDailyBriefLoading(false);
      return;
    }

    // Do not auto-generate until sleep for today is synced or manually logged (and preference is enabled)
    if (!morningBriefPreferences.enabled || !hasTodaySleepData) {
      setTodayDailyBrief(null);
      setIsDailyBriefLoading(false);
      return;
    }

    setIsDailyBriefLoading(true);
    void fetchDailyBrief(briefTelemetryPayload, {
      isPro: true,
      isAuthenticated: true,
      isDemoMode: false,
      userId,
    }).then((result) => {
      if (cancelled) return;
      setTodayDailyBrief(result);
      setIsDailyBriefLoading(false);
      if (result && result.source === 'ai') {
        onDailyBriefGenerated(result, morningBriefPreferences);
      }
    });

    return () => {
      cancelled = true;
    };
    // Keyed on Pro status, auth, date, sleep availability, and enabled preference so once-a-day
    // generation triggers automatically for Pro users on sleep sync without redundant API calls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isPro,
    session?.user?.id,
    isDemoMode,
    todayKeyForSessions,
    hasTodaySleepData,
    morningBriefPreferences.enabled,
    isDemoMode ? briefTelemetryPayload : null,
  ]);

  // Sync today's 5 platform curated sessions to Supabase when authenticated
  useEffect(() => {
    if (!session?.user?.id || todayPlatformSessions.length === 0) return;
    void syncCuratedSessionsToSupabase(todayPlatformSessions);
  }, [session?.user?.id, todayPlatformSessions]);

  // Combined searchable platform curated sessions (today's 5 + any historical platform sessions from Supabase)
  const platformSessions = useMemo(() => {
    const seen = new Set<string>();
    const combined: CuratedDailySession[] = [];
    for (const s of [...todayPlatformSessions, ...remotePlatformSessions]) {
      const key = `${s.dateKey}:${s.category}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(s);
    }
    return combined;
  }, [todayPlatformSessions, remotePlatformSessions]);

  const openPlatformSessionDetail = useCallback(
    (curated: CuratedDailySession, returnTo?: ScreenId) => {
      mergeVideos(curated.videos);
      setActiveSessionDetail({ kind: 'platform', session: curated });
      setSessionDetailEditOnOpen(false);
      setSessionDetailReturnScreen(returnTo ?? currentScreen);
      navigateTo('26_session_detail');
    },
    [mergeVideos, currentScreen, navigateTo]
  );

  const openUserSessionDetail = useCallback(
    (
      playlistId: string,
      options?: { startInEditMode?: boolean; returnTo?: ScreenId }
    ) => {
      setActiveSessionDetail({ kind: 'user', playlistId });
      setSessionDetailEditOnOpen(Boolean(options?.startInEditMode));
      setSessionDetailReturnScreen(options?.returnTo ?? currentScreen);
      navigateTo('26_session_detail');
    },
    [currentScreen, navigateTo]
  );

  const duplicatePlatformSessionToUser = useCallback(
    (curated: CuratedDailySession, openInEditMode = true): SavedWorkoutPlaylist => {
      mergeVideos(curated.videos);
      void upsertFitnessVideosToSupabase(curated.videos);
      const ids = curated.videos.map((v) => v.youtubeVideoId);
      const trimmedTitle = curated.title.trim();
      const customTitle = /\(Custom\)$/i.test(trimmedTitle)
        ? trimmedTitle
        : `${trimmedTitle} (Custom)`;
      const created = createPlaylist(
        customTitle,
        `${curated.description} · Customized from ${curated.category} Daily Session`,
        ids
      );
      const result: SavedWorkoutPlaylist = created ?? {
        id: `pl-${Date.now()}`,
        name: customTitle,
        description: curated.description,
        youtubeVideoIds: ids,
        updatedAt: new Date().toISOString(),
      };
      if (openInEditMode) {
        setActiveSessionDetail({ kind: 'user', playlistId: result.id });
        setSessionDetailEditOnOpen(true);
        setSessionDetailReturnScreen('17_playlists');
        navigateTo('26_session_detail');
      }
      return result;
    },
    [mergeVideos, createPlaylist, navigateTo]
  );

  const saveCuratedSessionToLibrary = useCallback(
    (curated: CuratedDailySession, openInEditor = false): SavedWorkoutPlaylist => {
      mergeVideos(curated.videos);
      void upsertFitnessVideosToSupabase(curated.videos);
      const ids = curated.videos.map((v) => v.youtubeVideoId);
      const created = createPlaylist(
        `${curated.title} (${curated.category})`,
        `${curated.description} · Curated ${curated.dateKey}`,
        ids
      );
      const result: SavedWorkoutPlaylist = created ?? {
        id: `pl-${Date.now()}`,
        name: curated.title,
        description: curated.description,
        youtubeVideoIds: ids,
        updatedAt: new Date().toISOString(),
      };
      if (openInEditor) {
        setActiveSessionDetail({ kind: 'user', playlistId: result.id });
        setSessionDetailEditOnOpen(true);
        setSessionDetailReturnScreen('17_playlists');
        navigateTo('26_session_detail');
      }
      return result;
    },
    [mergeVideos, createPlaylist, navigateTo]
  );

  const openAddToSessionSheet = useCallback((video: FitnessVideo) => {
    setAddToSessionVideo(video);
  }, []);

  const closeAddToSessionSheet = useCallback(() => {
    setAddToSessionVideo(null);
  }, []);

  // Followed Creators & Creator Profile
  const isFollowingCreator = useCallback(
    (channelId: string) => followedCreators.some((c) => c.channelId === channelId),
    [followedCreators]
  );

  const toggleFollowCreator = useCallback(
    (creator: { channelId: string; channelTitle: string; thumbnailUrl?: string }) => {
      const id = creator.channelId?.trim() || `creator-${creator.channelTitle.toLowerCase().replace(/\s+/g, '-')}`;
      const already = followedCreators.some((c) => c.channelId === id);
      if (already) {
        setFollowedCreators((prev) => {
          const next = prev.filter((c) => c.channelId !== id);
          saveLocalFollowedCreators(next);
          return next;
        });
        void unfollowCreatorInSupabase(id);
      } else {
        const entry: FollowedCreator = {
          channelId: id,
          channelTitle: creator.channelTitle,
          thumbnailUrl: creator.thumbnailUrl,
          followedAt: new Date().toISOString(),
        };
        setFollowedCreators((prev) => {
          const next = [entry, ...prev.filter((c) => c.channelId !== id)];
          saveLocalFollowedCreators(next);
          return next;
        });
        void followCreatorInSupabase(entry);
        // Warm 20-day creator metadata cache in the background when following
        void loadCreatorProfileVideos(id, creator.channelTitle, {
          knownCatalogVideos: videos,
        }).then((cached) => {
          if (cached.videos.length > 0) {
            mergeVideos(cached.videos);
          }
        });
      }
    },
    [followedCreators, videos, mergeVideos]
  );

  const openCreatorProfile = useCallback(
    (channelId: string, channelTitle: string) => {
      const id = channelId?.trim() || `creator-${channelTitle.toLowerCase().replace(/\s+/g, '-')}`;
      setActiveCreator({ channelId: id, channelTitle });
      navigateTo('25_creator_profile');
    },
    [navigateTo]
  );

  const startSessionQueue = useCallback(
    (queueVideos: FitnessVideo[], sessionName?: string, startIndex = 0, sessionId?: string) => {
      if (queueVideos.length === 0) return;
      const safeIndex = Math.max(0, Math.min(startIndex, queueVideos.length - 1));
      const current = queueVideos[safeIndex];
      const defaultEffort: WorkoutEffortLevel =
        current.category === 'HIIT'
          ? 'Hard'
          : current.category === 'Yoga' ||
              current.category === 'Mobility' ||
              current.category === 'Meditation'
            ? 'Easy'
            : 'Moderate';
      const defaultRpe =
        defaultEffort === 'Hard' ? 8 : defaultEffort === 'Easy' ? 3 : 5;
      mergeVideos(queueVideos);
      setSelectedVideo(current);
      const bleSnap = bleHrManager.getState();
      const liveBpm = bleSnap.status === 'connected' ? bleSnap.liveBpm : null;
      const liveZone =
        liveBpm !== null ? bleSnap.liveZone ?? getHeartRateZone(liveBpm) : null;
      const now = Date.now();
      setActiveWorkout({
        video: current,
        queue: queueVideos,
        queueIndex: safeIndex,
        sessionId,
        sessionName,
        startedAtMs: now,
        totalPausedMs: 0,
        pausedAtMs: null,
        videoStartedAtMs: now,
        videoTotalPausedMs: 0,
        lastTickAtMs: now,
        elapsedSec: 0,
        videoElapsedSec: 0,
        isPlaying: true,
        isMinimized: false,
        isFullscreen: true,
        isPauseOverlayOpen: false,
        liveHrBpm: liveBpm,
        liveZone,
        liveCalories: 0,
        accumulatedCalories: 0,
        hrHistory: liveBpm !== null ? [liveBpm] : [],
        effortLevel: defaultEffort,
        selectedRpe: defaultRpe,
        hasUserSelectedEffort: false,
      });
      navigateTo('09_player');
      void startWatchWorkout({
        activityType: current.category,
        title: sessionName ?? current.title,
      });
    },
    [navigateTo, mergeVideos]
  );

  const startWorkout = useCallback(
    (video: FitnessVideo) => {
      startSessionQueue([video], undefined, 0);
    },
    [startSessionQueue]
  );

  const advanceToNextInQueue = useCallback(() => {
    const now = Date.now();
    setActiveWorkout((prev) => {
      if (!prev) return prev;
      const nextIdx = prev.queueIndex + 1;
      if (nextIdx >= prev.queue.length) return prev;
      const nextVideo = prev.queue[nextIdx];
      setSelectedVideo(nextVideo);
      const pausedDelta = prev.pausedAtMs ? Math.max(0, now - prev.pausedAtMs) : 0;
      const totalPausedMs = (prev.totalPausedMs ?? 0) + pausedDelta;
      return {
        ...prev,
        video: nextVideo,
        queueIndex: nextIdx,
        totalPausedMs,
        pausedAtMs: null,
        videoStartedAtMs: now,
        videoTotalPausedMs: 0,
        lastTickAtMs: now,
        elapsedSec: computeWallClockElapsedSec({
          startedAtMs: prev.startedAtMs,
          totalPausedMs,
          pausedAtMs: null,
          nowMs: now,
        }),
        videoElapsedSec: 0,
        isPlaying: true,
        isPauseOverlayOpen: false,
      };
    });
  }, []);

  const previousInQueue = useCallback(() => {
    const now = Date.now();
    setActiveWorkout((prev) => {
      if (!prev) return prev;
      const prevIdx = prev.queueIndex - 1;
      if (prevIdx < 0) return prev;
      const prevVideo = prev.queue[prevIdx];
      setSelectedVideo(prevVideo);
      const pausedDelta = prev.pausedAtMs ? Math.max(0, now - prev.pausedAtMs) : 0;
      const totalPausedMs = (prev.totalPausedMs ?? 0) + pausedDelta;
      return {
        ...prev,
        video: prevVideo,
        queueIndex: prevIdx,
        totalPausedMs,
        pausedAtMs: null,
        videoStartedAtMs: now,
        videoTotalPausedMs: 0,
        lastTickAtMs: now,
        elapsedSec: computeWallClockElapsedSec({
          startedAtMs: prev.startedAtMs,
          totalPausedMs,
          pausedAtMs: null,
          nowMs: now,
        }),
        videoElapsedSec: 0,
        isPlaying: true,
        isPauseOverlayOpen: false,
      };
    });
  }, []);

  const jumpToQueueIndex = useCallback((index: number) => {
    const now = Date.now();
    setActiveWorkout((prev) => {
      if (!prev || index < 0 || index >= prev.queue.length) return prev;
      const nextVideo = prev.queue[index];
      setSelectedVideo(nextVideo);
      const pausedDelta = prev.pausedAtMs ? Math.max(0, now - prev.pausedAtMs) : 0;
      const totalPausedMs = (prev.totalPausedMs ?? 0) + pausedDelta;
      return {
        ...prev,
        video: nextVideo,
        queueIndex: index,
        totalPausedMs,
        pausedAtMs: null,
        videoStartedAtMs: now,
        videoTotalPausedMs: 0,
        lastTickAtMs: now,
        elapsedSec: computeWallClockElapsedSec({
          startedAtMs: prev.startedAtMs,
          totalPausedMs,
          pausedAtMs: null,
          nowMs: now,
        }),
        videoElapsedSec: 0,
        isPlaying: true,
        isPauseOverlayOpen: false,
      };
    });
  }, []);

  const toggleWorkoutPlay = useCallback(() => {
    const now = Date.now();
    setActiveWorkout((prev) => {
      if (!prev) return prev;
      const nextPlaying = !prev.isPlaying;
      if (!nextPlaying) {
        void pauseWatchWorkout();
        const pausedAtMs = prev.pausedAtMs ?? now;
        return {
          ...prev,
          isPlaying: false,
          isPauseOverlayOpen: false,
          pausedAtMs,
          elapsedSec: computeWallClockElapsedSec({
            startedAtMs: prev.startedAtMs,
            totalPausedMs: prev.totalPausedMs,
            pausedAtMs,
            nowMs: now,
          }),
          videoElapsedSec: computeWallClockElapsedSec({
            startedAtMs: prev.videoStartedAtMs ?? prev.startedAtMs,
            totalPausedMs: prev.videoTotalPausedMs ?? prev.totalPausedMs,
            pausedAtMs,
            nowMs: now,
          }),
        };
      }
      void resumeWatchWorkout();
      const pausedDelta = prev.pausedAtMs ? Math.max(0, now - prev.pausedAtMs) : 0;
      const totalPausedMs = (prev.totalPausedMs ?? 0) + pausedDelta;
      const videoTotalPausedMs = (prev.videoTotalPausedMs ?? prev.totalPausedMs ?? 0) + pausedDelta;
      return {
        ...prev,
        isPlaying: true,
        isPauseOverlayOpen: false,
        totalPausedMs,
        videoTotalPausedMs,
        pausedAtMs: null,
        lastTickAtMs: now,
      };
    });
  }, []);

  const openPauseOverlay = useCallback(() => {
    void pauseWatchWorkout();
    const now = Date.now();
    setActiveWorkout((prev) => {
      if (!prev) return prev;
      const pausedAtMs = prev.pausedAtMs ?? now;
      return {
        ...prev,
        isPlaying: false,
        isPauseOverlayOpen: true,
        pausedAtMs,
        elapsedSec: computeWallClockElapsedSec({
          startedAtMs: prev.startedAtMs,
          totalPausedMs: prev.totalPausedMs,
          pausedAtMs,
          nowMs: now,
        }),
        videoElapsedSec: computeWallClockElapsedSec({
          startedAtMs: prev.videoStartedAtMs ?? prev.startedAtMs,
          totalPausedMs: prev.videoTotalPausedMs ?? prev.totalPausedMs,
          pausedAtMs,
          nowMs: now,
        }),
      };
    });
  }, []);

  const closePauseOverlay = useCallback(() => {
    void resumeWatchWorkout();
    const now = Date.now();
    setActiveWorkout((prev) => {
      if (!prev) return prev;
      const pausedDelta = prev.pausedAtMs ? Math.max(0, now - prev.pausedAtMs) : 0;
      const totalPausedMs = (prev.totalPausedMs ?? 0) + pausedDelta;
      const videoTotalPausedMs = (prev.videoTotalPausedMs ?? prev.totalPausedMs ?? 0) + pausedDelta;
      return {
        ...prev,
        isPlaying: true,
        isPauseOverlayOpen: false,
        totalPausedMs,
        videoTotalPausedMs,
        pausedAtMs: null,
        lastTickAtMs: now,
      };
    });
  }, []);

  const minimizeWorkout = useCallback(() => {
    setActiveWorkout((prev) =>
      prev ? { ...prev, isMinimized: true, isFullscreen: false, isPauseOverlayOpen: false } : prev
    );
    navigateTo('05_home');
  }, [navigateTo]);

  const restoreMinimizedWorkout = useCallback(() => {
    setActiveWorkout((prev) =>
      prev ? { ...prev, isMinimized: false, isFullscreen: true } : prev
    );
    navigateTo('09_player');
  }, [navigateTo]);

  const setWorkoutFullscreen = useCallback((fullscreen: boolean) => {
    setActiveWorkout((prev) => (prev ? { ...prev, isFullscreen: fullscreen } : prev));
  }, []);

  const setWorkoutRpe = useCallback((rpe: number) => {
    const cleanRpe = Math.max(1, Math.min(10, Math.round(rpe)));
    const nextLevel = deriveEffortLevelFromRpe(cleanRpe);
    const bleSnap = bleHrManager.getState();
    const hasLiveHrSensor = bleSnap.status === 'connected' && bleSnap.liveBpm !== null;

    setActiveWorkout((prev) => {
      if (!prev) return prev;
      let nextAccum = prev.accumulatedCalories;
      if (!hasLiveHrSensor && prev.video.category !== 'Meditation' && prev.accumulatedCalories > 0) {
        const prevMult = getRpeCalorieMultiplier(prev.selectedRpe);
        const nextMult = getRpeCalorieMultiplier(cleanRpe);
        nextAccum = prev.accumulatedCalories * (nextMult / prevMult);
      }
      return {
        ...prev,
        effortLevel: nextLevel,
        selectedRpe: cleanRpe,
        hasUserSelectedEffort: true,
        accumulatedCalories: nextAccum,
        liveCalories: Math.round(nextAccum),
      };
    });
  }, []);

  const setWorkoutEffortLevel = useCallback(
    (level: WorkoutEffortLevel) => {
      setWorkoutRpe(EFFORT_LEVEL_META[level].rpe);
    },
    [setWorkoutRpe]
  );

  const restartActiveWorkout = useCallback(() => {
    const now = Date.now();
    const bleSnap = bleHrManager.getState();
    const liveBpm = bleSnap.status === 'connected' ? bleSnap.liveBpm : null;
    const liveZone = liveBpm !== null ? bleSnap.liveZone ?? getHeartRateZone(liveBpm) : null;
    setActiveWorkout((prev) =>
      prev
        ? {
            ...prev,
            startedAtMs: now,
            totalPausedMs: 0,
            pausedAtMs: null,
            videoStartedAtMs: now,
            videoTotalPausedMs: 0,
            lastTickAtMs: now,
            elapsedSec: 0,
            videoElapsedSec: 0,
            liveHrBpm: liveBpm,
            liveZone,
            liveCalories: 0,
            accumulatedCalories: 0,
            isPlaying: true,
            isPauseOverlayOpen: false,
            hrHistory: liveBpm !== null ? [liveBpm] : [],
          }
        : prev
    );
  }, []);

  const finishActiveWorkout = useCallback(
    (explicitRpe?: number) => {
      void endWatchWorkout();
      const now = Date.now();
      const sessionToLog = activeWorkout;
      const targetVideo = sessionToLog?.video ?? selectedVideo;
      const primaryVideo =
        sessionToLog && sessionToLog.queue.length > 1
          ? sessionToLog.queue.reduce((longest, candidate) =>
              candidate.durationSec > longest.durationSec ? candidate : longest
            , sessionToLog.queue[0])
          : targetVideo;
      const wallElapsedSec =
        sessionToLog && sessionToLog.startedAtMs > 0
          ? computeWallClockElapsedSec({
              startedAtMs: sessionToLog.startedAtMs,
              totalPausedMs: sessionToLog.totalPausedMs,
              pausedAtMs: sessionToLog.pausedAtMs,
              nowMs: now,
            })
          : sessionToLog?.elapsedSec ?? targetVideo.durationSec;
      const durationSec = sessionToLog
        ? Math.max(1, wallElapsedSec)
        : targetVideo.durationSec;
      const isMeditation = primaryVideo.category === 'Meditation';
      const finalRpe = Math.max(
        1,
        Math.min(10, explicitRpe ?? sessionToLog?.selectedRpe ?? 7)
      );

      // Only real BLE HR samples are ever recorded in `hrHistory`.
      const history = sessionToLog?.hrHistory ?? [];
      const hasRealBleHr = history.length > 0;
      const avgHr = hasRealBleHr
        ? Math.round(history.reduce((acc, v) => acc + v, 0) / history.length)
        : null;
      const maxHr = hasRealBleHr ? Math.max(...history) : null;
      const hrZones = hasRealBleHr ? computeHrZoneDistribution(history) : null;

      // Never guess calories when no real BLE sensor recorded telemetry — store `null`
      // so post-workout Health Connect sync can fill in real `ActiveCaloriesBurned`.
      const calories: number | null = hasRealBleHr
        ? Math.max(1, sessionToLog?.liveCalories ?? 0)
        : null;

      const localId = `log-${Date.now()}`;
      const endedAtIso = new Date().toISOString();
      const startedAtIso = sessionToLog?.startedAtMs
        ? new Date(sessionToLog.startedAtMs).toISOString()
        : new Date(Date.now() - durationSec * 1000).toISOString();
      const completedVideos = (sessionToLog?.queue ?? [primaryVideo]).map(toLogVideoItem);
      const isMultiVideoSession = completedVideos.length > 1 || Boolean(sessionToLog?.sessionName);

      const newEntry: WorkoutLogEntry = {
        id: localId,
        youtubeVideoId: primaryVideo.youtubeVideoId,
        workoutTitle: sessionToLog?.sessionName
          ? completedVideos.length > 1
            ? `${sessionToLog.sessionName} (${completedVideos.length} videos)`
            : sessionToLog.sessionName
          : primaryVideo.title,
        category: primaryVideo.category,
        source: 'youtube',
        sourceType: isMultiVideoSession ? 'session' : 'youtube',
        sessionId: sessionToLog?.sessionId,
        sessionName: sessionToLog?.sessionName,
        videos: completedVideos,
        startedAt: startedAtIso,
        endedAt: endedAtIso,
        durationSec,
        caloriesBurned: calories,
        avgHr,
        maxHr,
        hrZones,
        rpe: finalRpe,
        wearableProvider: hasRealBleHr
          ? bleHrState.source === 'apple_watch'
            ? 'apple_watch'
            : 'ble_hr'
          : null,
        completedAt: endedAtIso,
      };

      saveLocalWorkoutLogMeta(localId, newEntry);
      setWorkoutLogs((prev) => [newEntry, ...prev]);
      setLastCompletedSummary(newEntry);
      setActiveWorkout(null);
      if (isMeditation) {
        const mindfulDeltaMin = Math.max(1, Math.round(durationSec / 60));
        addMindfulMinutes(mindfulDeltaMin);
      }

      void syncWorkoutLogToSupabase(newEntry).then((remoteId) => {
        const effectiveEntry = remoteId ? { ...newEntry, id: remoteId } : newEntry;
        if (remoteId) {
          rekeyLocalWorkoutLogMeta(localId, remoteId);
          setWorkoutLogs((prev) =>
            prev.map((item) => (item.id === localId ? { ...item, id: remoteId } : item))
          );
          setLastCompletedSummary((prev) =>
            prev && prev.id === localId ? { ...prev, id: remoteId } : prev
          );
        }
        // Immediately query Health Connect (±2m window) if HR or calories are pending watch sync
        if (effectiveEntry.avgHr === null || effectiveEntry.caloriesBurned === null) {
          void applyWorkoutWindowSync(effectiveEntry, { requestPermissionsIfNeeded: false });
        }
      });
      void upsertFitnessVideosToSupabase(sessionToLog?.queue ?? [primaryVideo]);
      navigateTo('11_summary');
    },
    [activeWorkout, selectedVideo, addMindfulMinutes, applyWorkoutWindowSync, navigateTo]
  );

  const updateLastCompletedRpe = useCallback(
    (rpe: number) => {
      const cleanRpe = Math.max(1, Math.min(10, Math.round(rpe)));
      const targetId = lastCompletedSummary?.id ?? workoutLogs[0]?.id ?? null;

      const applyRpePatch = (item: WorkoutLogEntry): WorkoutLogEntry => {
        if (
          item.avgHr === null &&
          item.category !== 'Meditation' &&
          item.caloriesBurned !== null &&
          item.caloriesBurned > 0
        ) {
          const prevMult = getRpeCalorieMultiplier(item.rpe);
          const nextMult = getRpeCalorieMultiplier(cleanRpe);
          const adjustedCalories = Math.max(
            1,
            Math.round(item.caloriesBurned * (nextMult / prevMult))
          );
          return { ...item, rpe: cleanRpe, caloriesBurned: adjustedCalories };
        }
        return { ...item, rpe: cleanRpe };
      };

      setLastCompletedSummary((prev) => (prev ? applyRpePatch(prev) : prev));
      setWorkoutLogs((prev) =>
        prev.map((item, idx) =>
          (targetId ? item.id === targetId : idx === 0) ? applyRpePatch(item) : item
        )
      );
      if (targetId) {
        void updateWorkoutLogRpeInSupabase(targetId, cleanRpe);
      }
    },
    [lastCompletedSummary, workoutLogs]
  );

  const closeActiveWorkout = useCallback(() => {
    void endWatchWorkout();
    setActiveWorkout(null);
  }, []);

  const deleteWorkoutLog = useCallback((id: string) => {
    setWorkoutLogs((prev) => prev.filter((item) => item.id !== id));
    setLastCompletedSummary((prev) => (prev && prev.id === id ? null : prev));
    deleteLocalWorkoutLogMeta(id);
    void deleteWorkoutLogFromSupabase(id);
  }, []);

  const launchFreestyleTrack = useCallback(
    (activityId: string, autoStart = true) => {
      setPendingTrackLaunch({ activityId, autoStart });
      navigateTo('27_track');
    },
    [navigateTo]
  );

  const clearPendingTrackLaunch = useCallback(() => {
    setPendingTrackLaunch(null);
  }, []);

  const addManualWorkoutLog = useCallback(
    (input: {
      workoutTitle: string;
      category: WorkoutCategory;
      durationMin: number;
      caloriesBurned: number;
      avgHr?: number | null;
      rpe: number;
      notes?: string;
    }) => {
      const validHr =
        typeof input.avgHr === 'number' && input.avgHr >= 45 && input.avgHr <= 220
          ? Math.round(input.avgHr)
          : null;
      const localId = `log-manual-${Date.now()}`;
      const durationSec = Math.max(60, Math.round(input.durationMin * 60));
      const completedAtIso = new Date().toISOString();
      const startedAtIso = new Date(Date.now() - durationSec * 1000).toISOString();
      const entry: WorkoutLogEntry = {
        id: localId,
        workoutTitle: input.workoutTitle.trim() || `${input.category} Session`,
        category: input.category,
        source: 'manual',
        sourceType: 'freestyle',
        startedAt: startedAtIso,
        durationSec,
        caloriesBurned:
          input.category === 'Meditation'
            ? computeEstimatedCalories(durationSec, 'Meditation')
            : Math.max(10, Math.round(input.caloriesBurned)),
        avgHr: validHr,
        maxHr: validHr !== null ? Math.min(220, validHr + 16) : null,
        hrZones: null,
        rpe: Math.max(1, Math.min(10, input.rpe)),
        wearableProvider: isDemoMode ? activeWearableId : null,
        notes: input.notes?.trim() || undefined,
        completedAt: completedAtIso,
      };
      saveLocalWorkoutLogMeta(localId, entry);
      setWorkoutLogs((prev) => [entry, ...prev]);
      setLastCompletedSummary(entry);
      if (input.category === 'Meditation') {
        addMindfulMinutes(Math.max(1, Math.round(input.durationMin)));
      }
      void syncWorkoutLogToSupabase(entry).then((remoteId) => {
        if (!remoteId) return;
        rekeyLocalWorkoutLogMeta(localId, remoteId);
        setWorkoutLogs((prev) =>
          prev.map((item) => (item.id === localId ? { ...item, id: remoteId } : item))
        );
        setLastCompletedSummary((prev) =>
          prev && prev.id === localId ? { ...prev, id: remoteId } : prev
        );
      });
      setQuickLogSheetOpen(false);
    },
    [activeWearableId, isDemoMode, addMindfulMinutes]
  );

  const logFreestyleWorkout = useCallback(
    (input: {
      workoutTitle: string;
      category: WorkoutCategory;
      activityType?: string;
      startedAt?: string;
      endedAt?: string;
      durationSec: number;
      caloriesBurned: number | null;
      avgHr: number | null;
      maxHr: number | null;
      hrZones: HrZoneDistribution | null;
      rpe?: number;
      notes?: string;
    }): WorkoutLogEntry => {
      const cleanDuration = Math.max(10, Math.round(input.durationSec));
      const localId = `log-freestyle-${Date.now()}`;
      const endedAtIso = input.endedAt ?? new Date().toISOString();
      const startedAtIso =
        input.startedAt ?? new Date(Date.parse(endedAtIso) - cleanDuration * 1000).toISOString();
      const hasRealHr = input.avgHr !== null;
      const entry: WorkoutLogEntry = {
        id: localId,
        workoutTitle: input.workoutTitle.trim() || `${input.category} Freestyle`,
        category: input.category,
        source: hasRealHr ? 'wearable' : 'manual',
        sourceType: 'freestyle',
        activityType: input.activityType,
        startedAt: startedAtIso,
        endedAt: endedAtIso,
        durationSec: cleanDuration,
        caloriesBurned:
          input.caloriesBurned !== null ? Math.max(1, Math.round(input.caloriesBurned)) : null,
        avgHr: input.avgHr,
        maxHr: input.maxHr,
        hrZones: input.hrZones,
        rpe: Math.max(1, Math.min(10, input.rpe ?? 7)),
        wearableProvider: hasRealHr ? 'ble_hr' : null,
        notes: input.notes?.trim() || 'Freestyle session tracked via Somatra Track',
        completedAt: endedAtIso,
      };
      saveLocalWorkoutLogMeta(localId, entry);
      setWorkoutLogs((prev) => [entry, ...prev]);
      setLastCompletedSummary(entry);
      if (input.category === 'Meditation') {
        addMindfulMinutes(Math.max(1, Math.round(cleanDuration / 60)));
      }
      void syncWorkoutLogToSupabase(entry).then((remoteId) => {
        const effectiveEntry = remoteId ? { ...entry, id: remoteId } : entry;
        if (remoteId) {
          rekeyLocalWorkoutLogMeta(localId, remoteId);
          setWorkoutLogs((prev) =>
            prev.map((item) => (item.id === localId ? { ...item, id: remoteId } : item))
          );
          setLastCompletedSummary((prev) =>
            prev && prev.id === localId ? { ...prev, id: remoteId } : prev
          );
        }
        if (effectiveEntry.avgHr === null || effectiveEntry.caloriesBurned === null) {
          void applyWorkoutWindowSync(effectiveEntry, { requestPermissionsIfNeeded: false });
        }
      });
      return entry;
    },
    [addMindfulMinutes, applyWorkoutWindowSync]
  );

  // Real consecutive-day streak computed from actual workoutLogs in local timezone
  const streakDays = useMemo(() => {
    if (workoutLogs.length === 0) return 0;
    const daySet = new Set(workoutLogs.map((l) => toLocalDateKey(l.completedAt)));
    const today = new Date();
    let streak = 0;
    let cursor = new Date(today);
    // Allow streak to start from today or yesterday
    if (!daySet.has(getLocalDateKey(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (daySet.has(getLocalDateKey(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }, [workoutLogs]);

  // ============================================================================
  // GAMIFICATION: LEAGUES, LEADERBOARD, FRIENDS & ACHIEVEMENTS (Supabase + Fallback)
  // ============================================================================
  const [remoteGamificationProfile, setRemoteGamificationProfile] =
    useState<Partial<GamificationProfile> | null>(null);
  const [remoteLeagueCohort, setRemoteLeagueCohort] = useState<LeagueCohortSnapshot | null>(null);
  const [remoteFriendsLeaderboard, setRemoteFriendsLeaderboard] =
    useState<LeaderboardMember[] | null>(null);
  const [remoteAchievements, setRemoteAchievements] = useState<AchievementItem[] | null>(null);
  const [remoteFriendRequests, setRemoteFriendRequests] = useState<FriendRequestItem[] | null>(
    null
  );
  const [localSocialVersion, setLocalSocialVersion] = useState(0);
  const [isGamificationLoading, setIsGamificationLoading] = useState(false);

  const refreshGamification = useCallback(async () => {
    if (!session?.user?.id) {
      setRemoteGamificationProfile(null);
      setRemoteLeagueCohort(null);
      setRemoteFriendsLeaderboard(null);
      setRemoteAchievements(null);
      setRemoteFriendRequests(null);
      return;
    }

    setIsGamificationLoading(true);
    try {
      const [profileRes, leagueRes, friendsRes, achRes, reqRes] = await Promise.all([
        fetchGamificationProfileFromSupabase(),
        fetchLeagueLeaderboardFromSupabase(),
        fetchFriendsLeaderboardFromSupabase(),
        fetchAchievementsFromSupabase(),
        fetchFriendRequestsFromSupabase(),
      ]);

      if (profileRes) setRemoteGamificationProfile(profileRes);
      if (leagueRes) setRemoteLeagueCohort(leagueRes);
      if (friendsRes !== null) setRemoteFriendsLeaderboard(friendsRes);
      if (achRes) setRemoteAchievements(achRes);
      if (reqRes) setRemoteFriendRequests(reqRes);
    } finally {
      setIsGamificationLoading(false);
    }
  }, [session?.user?.id]);

  // Load remote gamification data on sign-in and whenever workout count changes
  useEffect(() => {
    if (!session?.user?.id) {
      setRemoteGamificationProfile(null);
      setRemoteLeagueCohort(null);
      setRemoteFriendsLeaderboard(null);
      setRemoteAchievements(null);
      setRemoteFriendRequests(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void refreshGamification();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [session?.user?.id, workoutLogs.length, refreshGamification]);

  const localFriendCode = useMemo(() => getOrCreateLocalFriendCode(), []);

  const localDemoFriends = useMemo(
    () => getLocalDemoFriends(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [localSocialVersion]
  );

  const localDemoRequests = useMemo(
    () => getLocalDemoRequests(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [localSocialVersion]
  );

  const localTier: LeagueTierId = remoteGamificationProfile?.currentTier ?? 'Bronze';

  const localAchievements = useMemo(
    () =>
      evaluateLocalAchievements({
        workoutLogs,
        streakDays,
        sleepTelemetry,
        dailyWellness,
        acceptedFriendsCount: localDemoFriends.length,
        currentTier: localTier,
      }),
    [workoutLogs, streakDays, sleepTelemetry, dailyWellness, localDemoFriends.length, localTier]
  );

  const achievements = remoteAchievements ?? localAchievements;

  const localXpSummary = useMemo(() => {
    const weekStart = getCurrentWeekStartUtc();
    const workoutTotals = computeCappedWorkoutXpTotals(workoutLogs, streakDays, weekStart);
    const unlockedAchXp = localAchievements
      .filter((a) => a.unlocked)
      .reduce((acc, a) => acc + a.xpReward, 0);
    return {
      ...workoutTotals,
      unlockedAchXp,
      totalXp: workoutTotals.totalWorkoutXp + unlockedAchXp,
      weeklyXp: workoutTotals.weeklyWorkoutXp + unlockedAchXp,
    };
  }, [workoutLogs, streakDays, localAchievements]);

  const resolvedUsername =
    remoteGamificationProfile?.username ||
    (session?.user?.email ? session.user.email.split('@')[0] : 'Demo Athlete');

  const leagueCohort = useMemo<LeagueCohortSnapshot>(() => {
    if (remoteLeagueCohort) return remoteLeagueCohort;
    return buildLocalLeagueCohort({
      username: resolvedUsername,
      weeklyXp: localXpSummary.weeklyXp,
      activeMinutes: localXpSummary.weeklyActiveMinutes,
      workoutsCount: localXpSummary.weeklyWorkoutsCount,
      tier: localTier,
    });
  }, [remoteLeagueCohort, resolvedUsername, localXpSummary, localTier]);

  const friendsLeaderboard = useMemo<LeaderboardMember[]>(() => {
    if (remoteFriendsLeaderboard !== null) return remoteFriendsLeaderboard;
    return buildLocalFriendsLeaderboard({
      username: resolvedUsername,
      weeklyXp: localXpSummary.weeklyXp,
      activeMinutes: localXpSummary.weeklyActiveMinutes,
      workoutsCount: localXpSummary.weeklyWorkoutsCount,
      tier: localTier,
    });
  }, [remoteFriendsLeaderboard, resolvedUsername, localXpSummary, localTier, localSocialVersion]);

  const friendRequests = remoteFriendRequests ?? localDemoRequests;

  const gamificationProfile = useMemo<GamificationProfile>(() => {
    const myLeagueRow = leagueCohort.members.find((m) => m.isCurrentUser);
    const totalXp = remoteGamificationProfile?.totalXp ?? localXpSummary.totalXp;
    const weeklyXp = myLeagueRow?.weeklyXp ?? localXpSummary.weeklyXp;
    return {
      username: resolvedUsername,
      friendCode: remoteGamificationProfile?.friendCode ?? localFriendCode,
      totalXp,
      weeklyXp,
      dailyWorkoutXpEarned:
        remoteGamificationProfile?.dailyWorkoutXpEarned ?? localXpSummary.todayWorkoutXp,
      dailyWorkoutXpCap: DAILY_WORKOUT_XP_CAP,
      currentTier: remoteGamificationProfile?.currentTier ?? leagueCohort.tier,
      obsidianCrowns: remoteGamificationProfile?.obsidianCrowns ?? 0,
      level: Math.max(1, Math.floor(totalXp / 500) + 1),
    };
  }, [
    remoteGamificationProfile,
    leagueCohort,
    localXpSummary,
    resolvedUsername,
    localFriendCode,
  ]);

  const sendFriendInvite = useCallback(
    async (target: AthleteSearchResult) => {
      const result = await sendFriendRequest(target);
      if (result.ok) {
        setLocalSocialVersion((v) => v + 1);
        void refreshGamification();
      }
      return result;
    },
    [refreshGamification]
  );

  const respondToFriendInvite = useCallback(
    async (request: FriendRequestItem, action: 'accept' | 'decline') => {
      const ok = await respondToFriendRequest(request, action);
      if (ok) {
        setLocalSocialVersion((v) => v + 1);
        void refreshGamification();
      }
      return ok;
    },
    [refreshGamification]
  );

  const value: SomatraContextValue = {
    currentScreen,
    navDirection,
    activePrimaryTab,
    healthSubTab,
    setHealthSubTab,
    navigateTo,
    selectPrimaryTab,
    isQuickLogSheetOpen,
    setQuickLogSheetOpen,
    isCustomServerSheetOpen,
    setCustomServerSheetOpen,
    isDevMode,
    setDevMode,
    session,
    accountEmail: session?.user?.email ?? null,
    isAuthHydrating,
    isDemoMode,
    enterDemoMode,
    completeAuthenticatedSignIn,
    customServerConfig,
    updateCustomServer,
    switchToOfficialCloud,
    signOutAccount,
    deleteAccount,
    selectedGoals,
    toggleGoal,
    hasCompletedOnboarding,
    completeOnboarding,
    activeWearableId,
    setActiveWearableId,
    isWearableConnected,
    hasTelemetry,
    connectWearable,
    disconnectWearable,
    healthConnectAvailable,
    healthConnectSyncing,
    healthConnectLastSyncedAt,
    healthConnectStatusMessage,
    syncHealthConnect,
    resyncWorkoutFromHealthConnect,
    bleHrState,
    isBleSavedConnected,
    bleSavedDeviceName,
    connectBleHrSensor,
    disconnectBleHrSensor,
    isPro,
    proOfferings,
    proOfferingMetadata,
    proPaywallOpen,
    proPaywallFeatureLabel,
    openProPaywall,
    closeProPaywall,
    fetchOfferings,
    purchasePro,
    restorePurchases,
    hasSensor,
    sleepTelemetry,
    wearableSleepSessions,
    manualSleepLog,
    manualSleepLogs,
    saveManualSleepLog,
    vitalsTelemetry,
    dailyWellness,
    addHydrationMl,
    addMindfulMinutes,
    setManualSteps,
    setManualWeightKg,
    homeMetrics,
    setHomeMetrics,
    addHomeMetric,
    removeHomeMetric,
    toggleHomeMetric,
    videos,
    videoTagsMap,
    ensureVideosTagged,
    mergeVideos,
    filters,
    setFilters,
    selectedVideo,
    openWorkoutDetail,
    playlists,
    editingPlaylistId,
    setEditingPlaylistId,
    favoriteVideoIds,
    toggleFavoriteVideo,
    createPlaylist,
    updatePlaylist,
    deletePlaylist,
    addVideoToPlaylist,
    removeVideoFromPlaylist,
    reorderPlaylistVideo,
    saveCuratedSessionToLibrary,
    todayPlatformSessions,
    platformSessions,
    activeSessionDetail,
    sessionDetailReturnScreen,
    sessionDetailEditOnOpen,
    setSessionDetailEditOnOpen,
    openPlatformSessionDetail,
    openUserSessionDetail,
    duplicatePlatformSessionToUser,
    addToSessionVideo,
    openAddToSessionSheet,
    closeAddToSessionSheet,
    followedCreators,
    isFollowingCreator,
    toggleFollowCreator,
    activeCreator,
    openCreatorProfile,
    activeWorkout,
    lastCompletedSummary,
    startWorkout,
    startSessionQueue,
    advanceToNextInQueue,
    previousInQueue,
    jumpToQueueIndex,
    toggleWorkoutPlay,
    openPauseOverlay,
    closePauseOverlay,
    minimizeWorkout,
    restoreMinimizedWorkout,
    setWorkoutFullscreen,
    setWorkoutEffortLevel,
    setWorkoutRpe,
    restartActiveWorkout,
    finishActiveWorkout,
    updateLastCompletedRpe,
    closeActiveWorkout,
    workoutLogs,
    deleteWorkoutLog,
    pendingTrackLaunch,
    launchFreestyleTrack,
    clearPendingTrackLaunch,
    addManualWorkoutLog,
    logFreestyleWorkout,
    streakDays,
    morningBriefPreferences,
    updateMorningBriefPreferences,
    todayDailyBrief,
    isDailyBriefLoading,
    hasTodaySleepData,
    gamificationProfile,
    leagueCohort,
    friendsLeaderboard,
    achievements,
    friendRequests,
    isGamificationLoading,
    refreshGamification,
    sendFriendInvite,
    respondToFriendInvite,
  };

  return <SomatraContext.Provider value={value}>{children}</SomatraContext.Provider>;
};

export function useSomatra(): SomatraContextValue {
  const ctx = useContext(SomatraContext);
  if (!ctx) {
    throw new Error('useSomatra must be used within a SomatraProvider');
  }
  return ctx;
}
