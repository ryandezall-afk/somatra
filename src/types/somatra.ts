export type ScreenId =
  // Flow 1: Onboarding & Wearable Setup (01-04)
  | '01_welcome'
  | '02_goals'
  | '03_pairing'
  | '04_baseline'
  // Flow 2: Discovery & YouTube Library (05-08)
  | '05_home'
  | '06_explore'
  | '07_search'
  | '08_detail'
  // Flow 3: Active Workout & Streaming (09-12)
  | '09_player'
  | '10_pause_overlay'
  | '11_summary'
  | '12_quick_log'
  // Flow 4: Analytics & Wearable Insights (13-16)
  | '13_calendar'
  | '14_performance'
  | '15_recovery_strain'
  | '16_records'
  // Flow 5: Library, Social & Settings (17-20)
  | '17_playlists'
  | '18_challenges'
  | '19_profile_wearables'
  | '20_settings_pro'
  // Flow 6: Sleep & Complete Health (21-24)
  | '21_sleep_overview'
  | '22_sleep_review'
  | '23_vitals_hub'
  | '24_daily_wellness'
  // Creator Profile & Session Detail Views
  | '25_creator_profile'
  | '26_session_detail'
  // Freestyle Track Activity
  | '27_track';

export type PrimaryTabId = 'home' | 'explore' | 'track' | 'health' | 'profile';

export type HealthSubTabId = 'sleep' | 'vitals' | 'training';

export type HomeMetricId =
  | 'move'
  | 'sleep'
  | 'hrv'
  | 'active_minutes'
  | 'resting_hr'
  | 'hydration'
  | 'steps'
  | 'spo2';

export type WorkoutCategory =
  | 'HIIT'
  | 'Strength'
  | 'Yoga'
  | 'Mobility'
  | 'Cardio'
  | 'Meditation';
export type WorkoutDifficulty = 'Beginner' | 'Intermediate' | 'Advanced';

export type FitnessGoalId =
  | 'strength'
  | 'hiit'
  | 'mobility'
  | 'better_sleep'
  | 'heart_health';

export type WearableCategory = 'watches' | 'rings_bands' | 'sensors';

export type WearableProviderId =
  | 'health_connect'
  | 'ble_hr'
  | 'apple_watch'
  | 'garmin'
  | 'samsung_galaxy'
  | 'fitbit'
  | 'coros'
  | 'polar'
  | 'suunto'
  | 'amazfit'
  | 'whoop'
  | 'oura'
  | 'ultrahuman'
  | 'basic_band';

export type SensorCapabilityKey =
  | 'continuousHr'
  | 'sleepStages'
  | 'hrv'
  | 'spo2'
  | 'wristTemp'
  | 'vo2Max'
  | 'respiratoryRate'
  | 'stressEda'
  | 'ecgAfib'
  | 'breathingDisturbances'
  | 'stepsAndCalories';

export interface WearableCapabilityMatrix {
  continuousHr: boolean;
  sleepStages: boolean;
  hrv: boolean;
  spo2: boolean;
  wristTemp: boolean;
  vo2Max: boolean;
  respiratoryRate: boolean;
  stressEda: boolean;
  ecgAfib: boolean;
  breathingDisturbances: boolean;
  stepsAndCalories: boolean;
}

export interface WearableProviderMeta {
  id: WearableProviderId;
  name: string;
  displayName: string;
  shortName: string;
  category: WearableCategory;
  badge: string;
  description: string;
  highlights: string[];
  bridgeLabel: string;
  connectedViaLabel: string;
  batteryPct: number;
  lastSyncedLabel: string;
  firmware: string;
  accentHex: string;
  capabilities: WearableCapabilityMatrix;
}

export type NormalizedMuscleGroup =
  | 'arms'
  | 'biceps'
  | 'triceps'
  | 'shoulders'
  | 'chest'
  | 'back'
  | 'core'
  | 'legs'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'calves'
  | 'full_body';

export type VideoBodyFocus =
  | 'upper_body'
  | 'lower_body'
  | 'full_body'
  | 'core'
  | 'mobility'
  | 'recovery';

export type VideoTagCategory = 'strength' | 'hiit' | 'mobility' | 'cardio' | 'yoga' | 'recovery';

export type VideoTagEquipment =
  | 'bodyweight'
  | 'dumbbells'
  | 'kettlebell'
  | 'resistance_bands'
  | 'barbell'
  | 'mat';

export type VideoTagDifficulty = 'beginner' | 'intermediate' | 'advanced';

export type BodyFocusQuickFilter =
  | 'all'
  | 'arms'
  | 'legs'
  | 'core'
  | 'upper_body'
  | 'full_body';

export interface VideoTagRecord {
  youtube_video_id: string;
  muscle_groups: NormalizedMuscleGroup[];
  body_focus: VideoBodyFocus;
  category: VideoTagCategory;
  equipment: VideoTagEquipment[];
  difficulty: VideoTagDifficulty;
  search_keywords: string[];
  tagged_at?: string;
}

export interface FitnessVideo {
  id: string;
  youtubeVideoId: string;
  title: string;
  thumbnailUrl: string;
  durationSec: number;
  channelTitle: string;
  channelId: string;
  category: WorkoutCategory;
  difficulty: WorkoutDifficulty;
  equipment: string[];
  muscleFocus: string[];
  estimatedCalories: number;
  recoveryFit: 'Push Hard' | 'Balanced' | 'Active Recovery';
  tags: string[];
  description: string;
  aiTags?: VideoTagRecord;
}

export interface HrZoneDistribution {
  z1: number; // Warmup %
  z2: number; // Fat Burn / Base %
  z3: number; // Aerobic %
  z4: number; // Threshold %
  z5: number; // Peak %
}

export type WorkoutSourceType = 'youtube' | 'session' | 'freestyle';

export interface WorkoutLogVideoItem {
  youtubeVideoId: string;
  title: string;
  thumbnailUrl: string;
  channelTitle: string;
  durationSec: number;
  category?: WorkoutCategory;
}

export interface WorkoutLogEntry {
  id: string;
  youtubeVideoId?: string;
  workoutTitle: string;
  category: WorkoutCategory;
  source: 'youtube' | 'manual' | 'wearable';
  sourceType?: WorkoutSourceType;
  sessionId?: string;
  sessionName?: string;
  videos?: WorkoutLogVideoItem[];
  activityType?: string;
  startedAt?: string; // ISO date-time
  endedAt?: string; // ISO date-time
  durationSec: number;
  caloriesBurned: number | null;
  avgHr: number | null;
  maxHr: number | null;
  hrZones: HrZoneDistribution | null;
  rpe: number;
  wearableProvider: WearableProviderId | null;
  notes?: string;
  completedAt: string; // ISO date-time
}

export type SleepStageType = 'Awake' | 'REM' | 'Core' | 'Deep';

export type SleepTag =
  | 'Late Caffeine'
  | 'High Stress'
  | 'Workout Recovery'
  | 'Alcohol'
  | 'Cool Room';

export interface MorningBriefPreferences {
  enabled: boolean;
  notifyWhenReady: boolean;
}

export interface SleepStageSegment {
  startHourOffset: number; // 0.0 to 8.0 from bedtime
  durationMin: number;
  stage: SleepStageType;
}

export interface SleepPatternFlag {
  id: string;
  title: string;
  severity: 'optimal' | 'watch' | 'elevated';
  metricValue: string;
  requiredCapability: SensorCapabilityKey;
  explanation: string;
  tonightAction: string;
}

export interface SleepSessionTelemetry {
  sessionDate: string;
  bedtimeLabel: string;
  wakeTimeLabel: string;
  sleepScore: number;
  totalDurationMin: number;
  efficiencyPct: number;
  avgHr: number;
  lowestHr: number;
  hrDipMinuteOffset: number;
  avgSpo2: number;
  avgHrvMs?: number;
  respiratoryRate?: number;
  breathingDisturbancesPerHr: number;
  stageTotalsMin: Record<SleepStageType, number>;
  hypnogram: SleepStageSegment[];
  overnightHrCurve: number[];
  overnightSpo2Curve: number[];
  flags: SleepPatternFlag[];
}

export interface HealthVitalsSnapshot {
  recordedDate: string;
  readinessScore: number;
  strainScore: number; // 0 - 21 scale
  hrvMs: number;
  hrvBaselineMs: number;
  restingHr: number;
  spo2Pct: number;
  wristTempDeltaC: number;
  vo2Max: number;
  respiratoryRate: number;
  stressEdaScore: number;
  ecgStatus: string;
  hrvTrend7d: number[];
}

export interface HrAlertEvent {
  id: string;
  type: 'high' | 'low' | 'optimal';
  bpm: number;
  thresholdBpm: number;
  timestampLabel: string;
  context: string;
}

export interface ManualSleepLog {
  sessionDate: string; // YYYY-MM-DD
  bedtime: string; // HH:mm
  wakeTime: string; // HH:mm
  totalDurationMin: number;
  subjectiveRating: 1 | 2 | 3 | 4 | 5;
  tags?: SleepTag[];
  updatedAt: string;
}

export interface DailyWellnessSnapshot {
  wellnessDate: string;
  steps: number;
  stepGoal: number;
  distanceKm: number;
  activeCalories: number;
  hydrationMl: number;
  hydrationGoalMl: number;
  mindfulMinutes: number;
  mindfulGoalMin: number;
  weightKg?: number | null;
  hrAlerts: HrAlertEvent[];
}

export interface SavedWorkoutPlaylist {
  id: string;
  name: string;
  description: string;
  isFavorites?: boolean;
  youtubeVideoIds: string[];
  updatedAt: string;
}

export interface FollowedCreator {
  channelId: string;
  channelTitle: string;
  thumbnailUrl?: string;
  followedAt: string;
}

export interface CreatorCacheEntry {
  channelId: string;
  channelTitle: string;
  uploadsPlaylistId?: string | null;
  thumbnailUrl?: string | null;
  videos: FitnessVideo[];
  nextPageToken: string | null;
  syncedAt: string;
  source: 'supabase_cache' | 'local_cache' | 'youtube_live' | 'starter_fallback';
}

export interface CuratedDailySession {
  id: string;
  dateKey: string; // YYYY-MM-DD
  category: WorkoutCategory;
  slotIndex: 0 | 1 | 2;
  title: string;
  subtitle: string;
  description: string;
  difficulty: WorkoutDifficulty;
  isPlatformCurated: boolean;
  isMultiVideoFlow: boolean;
  videos: FitnessVideo[];
  totalDurationSec: number;
  totalEstimatedCalories: number;
}

export type SessionDetailTarget =
  | { kind: 'platform'; session: CuratedDailySession }
  | { kind: 'user'; playlistId: string };

export type WorkoutEffortLevel = 'Easy' | 'Moderate' | 'Hard' | 'Max';

export interface ActiveWorkoutSession {
  video: FitnessVideo;
  queue: FitnessVideo[];
  queueIndex: number;
  sessionId?: string;
  sessionName?: string;
  startedAtMs: number;
  totalPausedMs?: number;
  pausedAtMs?: number | null;
  videoStartedAtMs?: number;
  videoTotalPausedMs?: number;
  lastTickAtMs?: number;
  elapsedSec: number;
  videoElapsedSec: number;
  isPlaying: boolean;
  isMinimized: boolean;
  isFullscreen: boolean;
  isPauseOverlayOpen: boolean;
  liveHrBpm: number | null;
  liveZone: 1 | 2 | 3 | 4 | 5 | null;
  liveCalories: number;
  accumulatedCalories: number;
  hrHistory: number[];
  effortLevel: WorkoutEffortLevel;
  selectedRpe: number;
  hasUserSelectedEffort: boolean;
}
