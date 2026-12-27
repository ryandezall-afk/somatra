import { getEcosystemClient, getSession } from '../lib/ecosystem';
import type {
  CreatorCacheEntry,
  CuratedDailySession,
  DailyWellnessSnapshot,
  FitnessVideo,
  FollowedCreator,
  HealthVitalsSnapshot,
  HomeMetricId,
  HrZoneDistribution,
  ManualSleepLog,
  SavedWorkoutPlaylist,
  SleepPatternFlag,
  SleepSessionTelemetry,
  SleepStageSegment,
  SleepStageType,
  WearableProviderId,
  WorkoutCategory,
  WorkoutDifficulty,
  WorkoutLogEntry,
} from '../types/somatra';
import {
  deduplicateVideosByYoutubeId,
  deriveUploadsPlaylistId,
  fetchCreatorUploadsFromYouTube,
  filterValidWorkoutVideos,
  getLocalDateKey,
  STARTER_YOUTUBE_CATALOG,
} from './youtubeCatalog';
import { computeEstimatedSleepScore } from './sleepAnalytics';
import {
  enumerateDateKeys,
  parseLocalDateKey,
  type MetricHistoryId,
  type MetricHistoryPoint,
} from '../components/health/metricHistoryUtils';

export const CREATOR_CACHE_TTL_DAYS = 20;
export const CREATOR_CACHE_TTL_MS = CREATOR_CACHE_TTL_DAYS * 24 * 60 * 60 * 1000;

const LOCAL_FOLLOWED_CREATORS_KEY = 'somatra_followed_creators_v1';
const LOCAL_CREATOR_CACHE_PREFIX = 'somatra_creator_cache_v1_';
const LOCAL_PLAYLISTS_KEY = 'somatra_playlists_v1';
const LOCAL_MANUAL_SLEEP_KEY = 'somatra_manual_sleep_v1';
const LOCAL_MANUAL_SLEEP_LOGS_KEY = 'somatra_manual_sleep_logs_v1';
const LOCAL_DAILY_WELLNESS_KEY = 'somatra_daily_wellness_v1';
const LOCAL_WORKOUT_LOG_META_KEY = 'somatra_workout_log_meta_v1';
const LOCAL_HOME_METRICS_KEY = 'somatra_home_metrics_v1';

export const DEFAULT_HOME_METRICS: HomeMetricId[] = ['move', 'sleep', 'hrv'];
export const HOME_METRICS_MIN = 1;
export const HOME_METRICS_MAX = 6;
const VALID_HOME_METRIC_SET = new Set<HomeMetricId>([
  'move',
  'sleep',
  'hrv',
  'active_minutes',
  'resting_hr',
  'hydration',
  'steps',
  'spo2',
]);

export function sanitizeHomeMetricsList(input: unknown): HomeMetricId[] {
  if (!Array.isArray(input)) return [...DEFAULT_HOME_METRICS];
  const seen = new Set<HomeMetricId>();
  const cleaned: HomeMetricId[] = [];
  for (const item of input) {
    if (typeof item === 'string' && VALID_HOME_METRIC_SET.has(item as HomeMetricId)) {
      const id = item as HomeMetricId;
      if (!seen.has(id)) {
        seen.add(id);
        cleaned.push(id);
        if (cleaned.length >= HOME_METRICS_MAX) break;
      }
    }
  }
  return cleaned.length >= HOME_METRICS_MIN ? cleaned : [...DEFAULT_HOME_METRICS];
}

export interface StoredWorkoutLogMeta {
  sourceType?: WorkoutLogEntry['sourceType'];
  sessionId?: string;
  sessionName?: string;
  videos?: WorkoutLogEntry['videos'];
  activityType?: string;
  startedAt?: string;
  endedAt?: string;
}

function readWorkoutLogMetaMap(): Record<string, StoredWorkoutLogMeta> {
  return safeReadLocalStorage<Record<string, StoredWorkoutLogMeta>>(LOCAL_WORKOUT_LOG_META_KEY) ?? {};
}

export function saveLocalWorkoutLogMeta(logId: string, entry: WorkoutLogEntry): void {
  const map = readWorkoutLogMetaMap();
  map[logId] = {
    sourceType: entry.sourceType,
    sessionId: entry.sessionId,
    sessionName: entry.sessionName,
    videos: entry.videos,
    activityType: entry.activityType,
    startedAt: entry.startedAt,
    endedAt: entry.endedAt ?? entry.completedAt,
  };
  // Cap map size to 250 recent entries
  const keys = Object.keys(map);
  if (keys.length > 250) {
    for (const oldKey of keys.slice(0, keys.length - 250)) {
      delete map[oldKey];
    }
  }
  safeWriteLocalStorage(LOCAL_WORKOUT_LOG_META_KEY, map);
}

export function rekeyLocalWorkoutLogMeta(oldId: string, newId: string): void {
  if (oldId === newId) return;
  const map = readWorkoutLogMetaMap();
  if (map[oldId]) {
    map[newId] = map[oldId];
    delete map[oldId];
    safeWriteLocalStorage(LOCAL_WORKOUT_LOG_META_KEY, map);
  }
}

export function deleteLocalWorkoutLogMeta(logId: string): void {
  const map = readWorkoutLogMetaMap();
  if (logId in map) {
    delete map[logId];
    safeWriteLocalStorage(LOCAL_WORKOUT_LOG_META_KEY, map);
  }
}

function safeReadLocalStorage<T>(key: string): T | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function safeWriteLocalStorage(key: string, value: unknown): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function isCreatorCacheFresh(
  syncedAtIso: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!syncedAtIso) return false;
  const parsed = Date.parse(syncedAtIso);
  if (Number.isNaN(parsed)) return false;
  return nowMs - parsed < CREATOR_CACHE_TTL_MS;
}

export function getLocalSavedPlaylists(): SavedWorkoutPlaylist[] | null {
  return safeReadLocalStorage<SavedWorkoutPlaylist[]>(LOCAL_PLAYLISTS_KEY);
}

export function saveLocalSavedPlaylists(playlists: SavedWorkoutPlaylist[]): void {
  safeWriteLocalStorage(LOCAL_PLAYLISTS_KEY, playlists);
}

export function getLocalFollowedCreators(): FollowedCreator[] {
  return safeReadLocalStorage<FollowedCreator[]>(LOCAL_FOLLOWED_CREATORS_KEY) ?? [];
}

export function saveLocalFollowedCreators(creators: FollowedCreator[]): void {
  safeWriteLocalStorage(LOCAL_FOLLOWED_CREATORS_KEY, creators);
}

export function getCachedCreatorFromLocal(channelId: string): CreatorCacheEntry | null {
  return safeReadLocalStorage<CreatorCacheEntry>(`${LOCAL_CREATOR_CACHE_PREFIX}${channelId}`);
}

export function saveCreatorCacheToLocal(entry: CreatorCacheEntry): void {
  safeWriteLocalStorage(`${LOCAL_CREATOR_CACHE_PREFIX}${entry.channelId}`, entry);
}

export function getLocalManualSleepLog(): ManualSleepLog | null {
  return safeReadLocalStorage<ManualSleepLog>(LOCAL_MANUAL_SLEEP_KEY);
}

export function saveLocalManualSleepLog(log: ManualSleepLog): void {
  safeWriteLocalStorage(LOCAL_MANUAL_SLEEP_KEY, log);
  const existing = getLocalManualSleepLogs();
  existing[log.sessionDate] = log;
  safeWriteLocalStorage(LOCAL_MANUAL_SLEEP_LOGS_KEY, existing);
}

export function getLocalManualSleepLogs(): Record<string, ManualSleepLog> {
  const map = safeReadLocalStorage<Record<string, ManualSleepLog>>(LOCAL_MANUAL_SLEEP_LOGS_KEY) ?? {};
  const legacy = safeReadLocalStorage<ManualSleepLog>(LOCAL_MANUAL_SLEEP_KEY);
  if (legacy && legacy.sessionDate && !map[legacy.sessionDate]) {
    map[legacy.sessionDate] = legacy;
  }
  return map;
}

export function saveLocalManualSleepLogs(logs: Record<string, ManualSleepLog>): void {
  safeWriteLocalStorage(LOCAL_MANUAL_SLEEP_LOGS_KEY, logs);
}

export function getLocalDailyWellness(dateKey: string): DailyWellnessSnapshot | null {
  const saved = safeReadLocalStorage<DailyWellnessSnapshot>(LOCAL_DAILY_WELLNESS_KEY);
  return saved && saved.wellnessDate === dateKey ? saved : null;
}

export function saveLocalDailyWellness(wellness: DailyWellnessSnapshot): void {
  safeWriteLocalStorage(LOCAL_DAILY_WELLNESS_KEY, wellness);
}

export function getLocalHomeMetrics(): HomeMetricId[] {
  const saved = safeReadLocalStorage<unknown>(LOCAL_HOME_METRICS_KEY);
  return sanitizeHomeMetricsList(saved);
}

export function saveLocalHomeMetrics(metrics: HomeMetricId[]): void {
  safeWriteLocalStorage(LOCAL_HOME_METRICS_KEY, sanitizeHomeMetricsList(metrics));
}

/**
 * Syncs Somatra's isolated `fitness_*` tables with Supabase whenever an authenticated
 * `@pos/ecosystem-core` session is active (Official Cloud or Self-Hosted Custom Server).
 * Gracefully no-ops in local Demo Mode when unauthenticated.
 */
export async function fetchSupabaseFitnessCatalog(): Promise<FitnessVideo[] | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;

  const session = await getSession();
  if (!session) return null;

  const { data, error } = await supabase
    .from('fitness_videos')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error || !data || data.length === 0) {
    return null;
  }

  return filterValidWorkoutVideos(
    data.map((row) => ({
      id: String(row.id),
      youtubeVideoId: String(row.youtube_video_id),
      title: String(row.title),
      thumbnailUrl: String(row.thumbnail_url),
      durationSec: Number(row.duration_sec) || 1200,
      channelTitle: String(row.channel_title),
      channelId: String(row.channel_id ?? ''),
      category: (row.category as WorkoutCategory) || 'Strength',
      difficulty: (row.difficulty as WorkoutDifficulty) || 'Intermediate',
      equipment: Array.isArray(row.equipment) ? (row.equipment as string[]) : [],
      muscleFocus: Array.isArray(row.muscle_focus) ? (row.muscle_focus as string[]) : [],
      estimatedCalories: Number(row.estimated_calories) || 220,
      recoveryFit:
        row.category === 'Yoga' || row.category === 'Mobility' || row.category === 'Meditation'
          ? 'Active Recovery'
          : row.category === 'HIIT'
            ? 'Push Hard'
            : 'Balanced',
      tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
      description:
        (typeof row.metadata === 'object' &&
          row.metadata !== null &&
          typeof (row.metadata as Record<string, unknown>).description === 'string' &&
          String((row.metadata as Record<string, unknown>).description)) ||
        'Official YouTube embedded workout synced from your Supabase catalog.',
    }))
  );
}

/**
 * Shared `fitness_videos` catalog is read-only for authenticated clients via RLS;
 * writes are performed server-side by the `youtube-proxy` and `sync-followed-creators`
 * Edge Functions using `service_role`.
 */
export async function upsertFitnessVideosToSupabase(_videos: FitnessVideo[]): Promise<boolean> {
  return false;
}

export async function fetchWorkoutLogsFromSupabase(): Promise<WorkoutLogEntry[] | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const { data, error } = await supabase
    .from('fitness_workout_logs')
    .select('*')
    .eq('user_id', session.user.id)
    .order('completed_at', { ascending: false })
    .limit(120);

  if (error || !data) return null;

  const metaMap = readWorkoutLogMetaMap();

  return data.map((row) => {
    const id = String(row.id);
    const meta = metaMap[id];
    const source = (row.source as 'youtube' | 'manual' | 'wearable') || 'youtube';
    const youtubeVideoId = row.youtube_video_id ? String(row.youtube_video_id) : undefined;
    const inferredSourceType: WorkoutLogEntry['sourceType'] =
      meta?.sourceType ??
      (source === 'youtube' || youtubeVideoId
        ? meta?.videos && meta.videos.length > 1
          ? 'session'
          : 'youtube'
        : 'freestyle');

    return {
      id,
      youtubeVideoId,
      workoutTitle: String(row.workout_title),
      category: (row.category as WorkoutCategory) || 'Strength',
      source,
      sourceType: inferredSourceType,
      sessionId: meta?.sessionId,
      sessionName: meta?.sessionName,
      videos: meta?.videos,
      activityType:
        typeof row.activity_type === 'string' ? row.activity_type : meta?.activityType,
      startedAt: typeof row.started_at === 'string' ? row.started_at : meta?.startedAt,
      endedAt:
        typeof row.ended_at === 'string'
          ? row.ended_at
          : meta?.endedAt ?? String(row.completed_at ?? new Date().toISOString()),
      durationSec: Number(row.duration_sec) || 0,
      caloriesBurned:
        row.calories_burned === null || row.calories_burned === undefined
          ? null
          : Number(row.calories_burned),
      avgHr: row.avg_hr != null ? Number(row.avg_hr) : null,
      maxHr: row.max_hr != null ? Number(row.max_hr) : null,
      hrZones:
        row.avg_hr != null && row.hr_zones && typeof row.hr_zones === 'object'
          ? (row.hr_zones as HrZoneDistribution)
          : null,
      rpe: Number(row.rpe) || 7,
      wearableProvider: (row.wearable_provider as WearableProviderId) || null,
      notes: row.notes ? String(row.notes) : undefined,
      completedAt: String(row.completed_at ?? new Date().toISOString()),
    };
  });
}

export async function syncWorkoutLogToSupabase(entry: WorkoutLogEntry): Promise<string | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const inferredSourceType =
    entry.sourceType ??
    (entry.source === 'youtube' || entry.youtubeVideoId
      ? entry.videos && entry.videos.length > 1
        ? 'session'
        : 'youtube'
      : 'freestyle');

  const fullPayload = {
    user_id: session.user.id,
    youtube_video_id: entry.youtubeVideoId ?? null,
    workout_title: entry.workoutTitle,
    category: entry.category,
    source: entry.source,
    source_type: inferredSourceType,
    activity_type: entry.activityType ?? null,
    started_at: entry.startedAt ?? null,
    ended_at: entry.endedAt ?? entry.completedAt,
    duration_sec: entry.durationSec,
    calories_burned: entry.caloriesBurned,
    avg_hr: entry.avgHr ?? null,
    max_hr: entry.maxHr ?? null,
    hr_zones: entry.hrZones ?? {},
    rpe: entry.rpe,
    wearable_provider: entry.wearableProvider ?? null,
    notes: entry.notes ?? null,
    completed_at: entry.completedAt,
  };

  let { data, error } = await supabase
    .from('fitness_workout_logs')
    .insert(fullPayload)
    .select('id')
    .single();

  // Graceful fallback if new columns (`started_at`/`ended_at`/`source_type`/`activity_type`) or nullable calories_burned aren't migrated yet
  if (
    error &&
    (error.message.includes('source_type') ||
      error.message.includes('activity_type') ||
      error.message.includes('started_at') ||
      error.message.includes('ended_at') ||
      error.message.includes('calories_burned'))
  ) {
    const {
      source_type: _st,
      activity_type: _at,
      started_at: _sa,
      ended_at: _ea,
      ...legacyPayload
    } = fullPayload;
    const retry = await supabase
      .from('fitness_workout_logs')
      .insert({
        ...legacyPayload,
        calories_burned: legacyPayload.calories_burned ?? 0,
      })
      .select('id')
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error || !data) {
    if (error) {
      console.warn('[SomatraSync] Failed to insert fitness_workout_logs:', error.message);
    }
    return null;
  }

  return String(data.id);
}

export async function updateWorkoutLogTelemetryInSupabase(
  logId: string,
  patch: {
    avgHr: number | null;
    maxHr: number | null;
    hrZones?: HrZoneDistribution | null;
    caloriesBurned: number | null;
    wearableProvider?: WearableProviderId | null;
  }
): Promise<boolean> {
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) return false;

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(logId);
  if (!isUuid) return false;

  const updatePayload: Record<string, unknown> = {
    avg_hr: patch.avgHr,
    max_hr: patch.maxHr,
    hr_zones: patch.hrZones ?? {},
  };
  if (patch.caloriesBurned !== null) {
    updatePayload.calories_burned = patch.caloriesBurned;
  }
  if (patch.wearableProvider !== undefined) {
    updatePayload.wearable_provider = patch.wearableProvider;
  }

  const { error } = await supabase
    .from('fitness_workout_logs')
    .update(updatePayload)
    .eq('id', logId)
    .eq('user_id', session.user.id);

  if (error) {
    console.warn('[SomatraSync] Failed to update workout telemetry:', error.message);
  }
  return !error;
}

export async function updateWorkoutLogRpeInSupabase(
  logId: string,
  rpe: number
): Promise<boolean> {
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) return false;

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(logId);
  if (!isUuid) return false;

  const cleanRpe = Math.max(1, Math.min(10, Math.round(rpe)));
  const { error } = await supabase
    .from('fitness_workout_logs')
    .update({ rpe: cleanRpe })
    .eq('id', logId)
    .eq('user_id', session.user.id);

  if (error) {
    console.warn('[SomatraSync] Failed to update RPE in fitness_workout_logs:', error.message);
  }
  return !error;
}

export async function deleteWorkoutLogFromSupabase(logId: string): Promise<boolean> {
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) return false;

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(logId);
  if (!isUuid) return true;

  const { error } = await supabase
    .from('fitness_workout_logs')
    .delete()
    .eq('id', logId)
    .eq('user_id', session.user.id);

  if (error) {
    console.warn('[SomatraSync] Failed to delete from fitness_workout_logs:', error.message);
  }
  return !error;
}

export async function fetchDailyWellnessFromSupabase(
  wellnessDate: string
): Promise<DailyWellnessSnapshot | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const { data, error } = await supabase
    .from('fitness_daily_wellness')
    .select('*')
    .eq('user_id', session.user.id)
    .eq('wellness_date', wellnessDate)
    .maybeSingle();

  if (error) {
    console.error('[SomatraSync] Failed to fetch fitness_daily_wellness:', error);
    return null;
  }
  if (!data) return null;

  return {
    wellnessDate: String(data.wellness_date),
    steps: Number(data.steps) || 0,
    stepGoal: Number(data.step_goal) || 10000,
    distanceKm: Number(data.distance_km) || 0,
    activeCalories: 0,
    hydrationMl: Number(data.hydration_ml) || 0,
    hydrationGoalMl: Number(data.hydration_goal_ml) || 2500,
    mindfulMinutes: Number(data.mindful_minutes) || 0,
    mindfulGoalMin: 15,
    weightKg: data.weight_kg != null ? Number(data.weight_kg) : null,
    hrAlerts: Array.isArray(data.hr_alerts) ? data.hr_alerts : [],
  };
}

export async function syncDailyWellnessToSupabase(
  wellness: DailyWellnessSnapshot
): Promise<boolean> {
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) return false;

  const payload: Record<string, unknown> = {
    user_id: session.user.id,
    wellness_date: wellness.wellnessDate,
    steps: wellness.steps,
    step_goal: wellness.stepGoal,
    distance_km: wellness.distanceKm,
    hydration_ml: wellness.hydrationMl,
    hydration_goal_ml: wellness.hydrationGoalMl,
    mindful_minutes: wellness.mindfulMinutes,
    hr_alerts: wellness.hrAlerts,
  };
  if (wellness.weightKg != null) {
    payload.weight_kg = wellness.weightKg;
  }

  const { error } = await supabase
    .from('fitness_daily_wellness')
    .upsert(payload, { onConflict: 'user_id,wellness_date' });

  if (error) {
    console.error('[SomatraSync] Failed to upsert fitness_daily_wellness:', error);
  }
  return !error;
}

export async function fetchManualSleepLogFromSupabase(
  sessionDate: string
): Promise<ManualSleepLog | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const { data, error } = await supabase
    .from('fitness_sleep_sessions')
    .select('*')
    .eq('user_id', session.user.id)
    .eq('session_date', sessionDate)
    .eq('is_manual', true)
    .maybeSingle();

  if (error) {
    console.error('[SomatraSync] Failed to fetch manual fitness_sleep_sessions:', error);
    return null;
  }
  if (!data) return null;

  const ratingRaw = Number(data.subjective_rating) || Math.max(1, Math.min(5, Math.round((Number(data.sleep_score) || 60) / 20)));
  return {
    sessionDate: String(data.session_date),
    bedtime: data.bedtime_label ? String(data.bedtime_label) : '23:00',
    wakeTime: data.wake_time_label ? String(data.wake_time_label) : '07:00',
    totalDurationMin: Number(data.total_duration_min) || 480,
    subjectiveRating: Math.max(1, Math.min(5, ratingRaw)) as 1 | 2 | 3 | 4 | 5,
    updatedAt: String(data.updated_at ?? new Date().toISOString()),
  };
}

export async function fetchManualSleepLogsFromSupabase(
  days = 28
): Promise<Record<string, ManualSleepLog> | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const { data, error } = await supabase
    .from('fitness_sleep_sessions')
    .select('*')
    .eq('user_id', session.user.id)
    .eq('is_manual', true)
    .order('session_date', { ascending: false })
    .limit(days);

  if (error) {
    console.error('[SomatraSync] Failed to fetch manual sleep logs from fitness_sleep_sessions:', error);
    return null;
  }
  if (!data) return null;

  const result: Record<string, ManualSleepLog> = {};
  for (const row of data) {
    const dateKey = String(row.session_date);
    const ratingRaw =
      Number(row.subjective_rating) ||
      Math.max(1, Math.min(5, Math.round((Number(row.sleep_score) || 60) / 20)));
    result[dateKey] = {
      sessionDate: dateKey,
      bedtime: row.bedtime_label ? String(row.bedtime_label) : '23:00',
      wakeTime: row.wake_time_label ? String(row.wake_time_label) : '07:00',
      totalDurationMin: Number(row.total_duration_min) || 480,
      subjectiveRating: Math.max(1, Math.min(5, ratingRaw)) as 1 | 2 | 3 | 4 | 5,
      updatedAt: String(row.updated_at ?? new Date().toISOString()),
    };
  }
  return result;
}

export async function syncManualSleepLogToSupabase(log: ManualSleepLog): Promise<boolean> {
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) return false;

  const { error } = await supabase.from('fitness_sleep_sessions').upsert(
    {
      user_id: session.user.id,
      session_date: log.sessionDate,
      sleep_score: computeEstimatedSleepScore(log.totalDurationMin, log.subjectiveRating),
      total_duration_min: log.totalDurationMin,
      efficiency_pct: 100,
      wearable_provider: 'manual',
      bedtime_label: log.bedtime,
      wake_time_label: log.wakeTime,
      subjective_rating: log.subjectiveRating,
      is_manual: true,
    },
    { onConflict: 'user_id,session_date' }
  );

  if (error) {
    console.error('[SomatraSync] Failed to upsert manual fitness_sleep_sessions:', error);
  }
  return !error;
}

// ============================================================================
// CROSS-DEVICE MERGE HELPERS (Non-Destructive Cloud <-> Local Reconciliation)
// ============================================================================

const VALID_SLEEP_STAGES = new Set<SleepStageType>(['Awake', 'REM', 'Core', 'Deep']);

function parseSleepStagesArray(raw: unknown): SleepStageSegment[] {
  let candidate: unknown = raw;
  if (typeof candidate === 'string') {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(candidate)) return [];

  const normalized: SleepStageSegment[] = [];
  for (const item of candidate) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawStage = String(obj.stage ?? '');
    if (!VALID_SLEEP_STAGES.has(rawStage as SleepStageType)) continue;
    const durationMin = Math.max(0, Math.round(Number(obj.durationMin) || 0));
    if (durationMin <= 0) continue;
    const startHourOffset = Math.max(0, Number(obj.startHourOffset) || 0);
    normalized.push({
      startHourOffset,
      durationMin,
      stage: rawStage as SleepStageType,
    });
  }

  return normalized.sort((a, b) => a.startHourOffset - b.startHourOffset);
}

function parseNumericCurve(raw: unknown): number[] {
  let candidate: unknown = raw;
  if (typeof candidate === 'string') {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(candidate)) return [];
  return candidate
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v > 0);
}

function computeStageTotalsFromHypnogram(
  hypnogram: SleepStageSegment[]
): Record<SleepStageType, number> {
  const totals: Record<SleepStageType, number> = {
    Awake: 0,
    REM: 0,
    Core: 0,
    Deep: 0,
  };
  for (const seg of hypnogram) {
    if (seg && seg.stage in totals) {
      totals[seg.stage] += Math.max(0, Number(seg.durationMin) || 0);
    }
  }
  return totals;
}

/**
 * Returns true when a sleep session carries genuine multi-stage architecture
 * (not an empty hypnogram or a single generic `inBed` -> `Core` fallback block).
 */
export function hasGranularSleepStages(session: SleepSessionTelemetry | null | undefined): boolean {
  if (!session || !Array.isArray(session.hypnogram) || session.hypnogram.length === 0) {
    return false;
  }
  const distinct = new Set(session.hypnogram.map((seg) => seg.stage));
  if (distinct.size >= 2) return true;
  return (
    session.stageTotalsMin.Deep > 0 ||
    session.stageTotalsMin.REM > 0 ||
    session.stageTotalsMin.Awake > 0 ||
    session.hypnogram.length > 1
  );
}

function computeSleepRichnessScore(session: SleepSessionTelemetry): number {
  let score = 0;
  if (hasGranularSleepStages(session)) score += 1000;
  score += Math.min(200, session.hypnogram.length * 10);
  if (session.totalDurationMin > 0) score += 100;
  if (session.avgHr > 0) score += 25;
  if (session.lowestHr > 0) score += 15;
  if (session.avgSpo2 > 0) score += 20;
  if ((session.avgHrvMs ?? 0) > 0) score += 20;
  if ((session.respiratoryRate ?? 0) > 0) score += 15;
  if (session.overnightHrCurve.length >= 2) score += 10;
  if (session.overnightSpo2Curve.length >= 2) score += 10;
  return score;
}

/**
 * Non-destructively merges two sleep sessions.
 * - For different dates, returns the newer `sessionDate`.
 * - For the same date, preserves granular sleep stages/hypnogram and richer overnight
 *   biometrics so an empty or stage-less local sync never wipes cloud stages.
 */
export function mergeSleepSessionTelemetry(
  existing: SleepSessionTelemetry | null | undefined,
  incoming: SleepSessionTelemetry | null | undefined
): SleepSessionTelemetry | null {
  if (!existing) return incoming ?? null;
  if (!incoming) return existing;

  if (incoming.sessionDate !== existing.sessionDate) {
    return incoming.sessionDate > existing.sessionDate ? incoming : existing;
  }

  const existingRichness = computeSleepRichnessScore(existing);
  const incomingRichness = computeSleepRichnessScore(incoming);
  const primary = incomingRichness >= existingRichness ? incoming : existing;
  const secondary = primary === incoming ? existing : incoming;

  const existingHasGranular = hasGranularSleepStages(existing);
  const incomingHasGranular = hasGranularSleepStages(incoming);

  let hypnogram: SleepStageSegment[];
  let stageTotalsMin: Record<SleepStageType, number>;
  if (incomingHasGranular && !existingHasGranular) {
    hypnogram = incoming.hypnogram;
    stageTotalsMin = incoming.stageTotalsMin;
  } else if (existingHasGranular && !incomingHasGranular) {
    hypnogram = existing.hypnogram;
    stageTotalsMin = existing.stageTotalsMin;
  } else if (incoming.hypnogram.length > existing.hypnogram.length) {
    hypnogram = incoming.hypnogram;
    stageTotalsMin = incoming.stageTotalsMin;
  } else if (existing.hypnogram.length > incoming.hypnogram.length) {
    hypnogram = existing.hypnogram;
    stageTotalsMin = existing.stageTotalsMin;
  } else {
    hypnogram = primary.hypnogram;
    stageTotalsMin = primary.stageTotalsMin;
  }

  const pickLabel = (a: string, b: string): string =>
    a && a !== '—' ? a : b && b !== '—' ? b : '—';

  return {
    sessionDate: primary.sessionDate,
    bedtimeLabel: pickLabel(primary.bedtimeLabel, secondary.bedtimeLabel),
    wakeTimeLabel: pickLabel(primary.wakeTimeLabel, secondary.wakeTimeLabel),
    sleepScore: primary.sleepScore > 0 ? primary.sleepScore : secondary.sleepScore,
    totalDurationMin: Math.max(primary.totalDurationMin, secondary.totalDurationMin),
    efficiencyPct: primary.efficiencyPct > 0 ? primary.efficiencyPct : secondary.efficiencyPct,
    avgHr: primary.avgHr > 0 ? primary.avgHr : secondary.avgHr,
    lowestHr: primary.lowestHr > 0 ? primary.lowestHr : secondary.lowestHr,
    hrDipMinuteOffset:
      primary.hrDipMinuteOffset > 0 ? primary.hrDipMinuteOffset : secondary.hrDipMinuteOffset,
    avgSpo2: primary.avgSpo2 > 0 ? primary.avgSpo2 : secondary.avgSpo2,
    avgHrvMs:
      (primary.avgHrvMs ?? 0) > 0
        ? primary.avgHrvMs
        : (secondary.avgHrvMs ?? 0) > 0
          ? secondary.avgHrvMs
          : undefined,
    respiratoryRate:
      (primary.respiratoryRate ?? 0) > 0
        ? primary.respiratoryRate
        : (secondary.respiratoryRate ?? 0) > 0
          ? secondary.respiratoryRate
          : undefined,
    breathingDisturbancesPerHr:
      primary.breathingDisturbancesPerHr > 0
        ? primary.breathingDisturbancesPerHr
        : secondary.breathingDisturbancesPerHr,
    stageTotalsMin,
    hypnogram,
    overnightHrCurve:
      primary.overnightHrCurve.length >= secondary.overnightHrCurve.length
        ? primary.overnightHrCurve
        : secondary.overnightHrCurve,
    overnightSpo2Curve:
      primary.overnightSpo2Curve.length >= secondary.overnightSpo2Curve.length
        ? primary.overnightSpo2Curve
        : secondary.overnightSpo2Curve,
    flags: primary.flags.length >= secondary.flags.length ? primary.flags : secondary.flags,
  };
}

/**
 * Merges two date-keyed wearable sleep session maps non-destructively per date.
 */
export function mergeWearableSleepSessionMaps(
  existingMap: Record<string, SleepSessionTelemetry>,
  incomingMap: Record<string, SleepSessionTelemetry> | null | undefined
): Record<string, SleepSessionTelemetry> {
  if (!incomingMap || Object.keys(incomingMap).length === 0) {
    return existingMap;
  }
  const merged: Record<string, SleepSessionTelemetry> = { ...existingMap };
  for (const [dateKey, incoming] of Object.entries(incomingMap)) {
    const resolved = mergeSleepSessionTelemetry(merged[dateKey], incoming);
    if (resolved) {
      merged[dateKey] = resolved;
    }
  }
  return merged;
}

/**
 * Picks the most recent wearable sleep session across existing state, incoming latest,
 * and a merged session map without ever downgrading newer or richer cloud sleep data.
 */
export function pickLatestWearableSleep(
  existing: SleepSessionTelemetry | null | undefined,
  incoming: SleepSessionTelemetry | null | undefined,
  extraSessions?: Record<string, SleepSessionTelemetry> | null
): SleepSessionTelemetry | null {
  let best = mergeSleepSessionTelemetry(existing, incoming);
  if (extraSessions) {
    for (const candidate of Object.values(extraSessions)) {
      best = mergeSleepSessionTelemetry(best, candidate);
    }
  }
  return best;
}

/**
 * Non-destructively merges two health vitals snapshots.
 * - Keeps the newer `recordedDate`.
 * - On the same date, preserves non-zero metrics from both devices so a sparse local
 *   sync never zeroes out cloud HRV, RHR, SpO2, VO2 Max, or Respiratory Rate.
 */
export function mergeHealthVitalsSnapshots(
  existing: HealthVitalsSnapshot | null | undefined,
  incoming: HealthVitalsSnapshot | null | undefined
): HealthVitalsSnapshot | null {
  if (!existing) return incoming ?? null;
  if (!incoming) return existing;

  if (incoming.recordedDate < existing.recordedDate) {
    return existing;
  }
  if (incoming.recordedDate > existing.recordedDate) {
    return {
      ...incoming,
      hrvTrend7d:
        incoming.hrvTrend7d.length >= 2
          ? incoming.hrvTrend7d
          : existing.hrvTrend7d.length > 0
            ? existing.hrvTrend7d
            : incoming.hrvTrend7d,
    };
  }

  const pickPositive = (a: number, b: number): number => (a > 0 ? a : b > 0 ? b : 0);
  const pickNonZero = (a: number, b: number): number => (a !== 0 ? a : b);
  const pickEcg = (a: string, b: string): string =>
    a && a !== 'No ECG recorded' ? a : b || a || 'No ECG recorded';

  return {
    recordedDate: incoming.recordedDate,
    readinessScore: pickPositive(incoming.readinessScore, existing.readinessScore),
    strainScore: pickPositive(incoming.strainScore, existing.strainScore),
    hrvMs: pickPositive(incoming.hrvMs, existing.hrvMs),
    hrvBaselineMs: pickPositive(incoming.hrvBaselineMs, existing.hrvBaselineMs),
    restingHr: pickPositive(incoming.restingHr, existing.restingHr),
    spo2Pct: pickPositive(incoming.spo2Pct, existing.spo2Pct),
    wristTempDeltaC: pickNonZero(incoming.wristTempDeltaC, existing.wristTempDeltaC),
    vo2Max: pickPositive(incoming.vo2Max, existing.vo2Max),
    respiratoryRate: pickPositive(incoming.respiratoryRate, existing.respiratoryRate),
    stressEdaScore: pickPositive(incoming.stressEdaScore, existing.stressEdaScore),
    ecgStatus: pickEcg(incoming.ecgStatus, existing.ecgStatus),
    hrvTrend7d:
      incoming.hrvTrend7d.length >= existing.hrvTrend7d.length
        ? incoming.hrvTrend7d
        : existing.hrvTrend7d,
  };
}

/**
 * Non-destructively merges two daily wellness snapshots for the same date, keeping the
 * higher step count, distance, active calories, hydration, and mindful minutes.
 */
export function mergeDailyWellnessSnapshots(
  existing: DailyWellnessSnapshot | null | undefined,
  incoming: DailyWellnessSnapshot | null | undefined
): DailyWellnessSnapshot | null {
  if (!existing) return incoming ?? null;
  if (!incoming) return existing;

  if (incoming.wellnessDate < existing.wellnessDate) {
    return existing;
  }
  if (incoming.wellnessDate > existing.wellnessDate) {
    return incoming;
  }

  const steps = Math.max(existing.steps, incoming.steps);
  return {
    wellnessDate: incoming.wellnessDate,
    steps,
    stepGoal: incoming.stepGoal || existing.stepGoal || 10000,
    distanceKm: Math.max(existing.distanceKm, incoming.distanceKm),
    activeCalories: Math.max(existing.activeCalories, incoming.activeCalories),
    hydrationMl: Math.max(existing.hydrationMl, incoming.hydrationMl),
    hydrationGoalMl: incoming.hydrationGoalMl || existing.hydrationGoalMl || 2500,
    mindfulMinutes: Math.max(existing.mindfulMinutes, incoming.mindfulMinutes),
    mindfulGoalMin: incoming.mindfulGoalMin || existing.mindfulGoalMin || 15,
    weightKg: incoming.weightKg ?? existing.weightKg ?? null,
    hrAlerts:
      incoming.hrAlerts.length >= existing.hrAlerts.length
        ? incoming.hrAlerts
        : existing.hrAlerts,
  };
}

// ============================================================================
// REAL WEARABLE VITALS & SLEEP SESSIONS (Supabase `fitness_health_vitals` / `fitness_sleep_sessions`)
// ============================================================================

function mapHealthVitalsRow(
  row: Record<string, unknown>,
  hrvTrend7d: number[],
  hrvBaselineMs: number
): HealthVitalsSnapshot {
  const hrvMs = row.hrv_ms != null ? Math.round(Number(row.hrv_ms)) : 0;
  return {
    recordedDate: String(row.recorded_date),
    readinessScore: row.readiness_score != null ? Number(row.readiness_score) : 0,
    strainScore: row.strain_score != null ? Number(row.strain_score) : 0,
    hrvMs,
    hrvBaselineMs: hrvBaselineMs || hrvMs,
    restingHr: row.resting_hr != null ? Number(row.resting_hr) : 0,
    spo2Pct: row.spo2_pct != null ? Number(row.spo2_pct) : 0,
    wristTempDeltaC: row.wrist_temp_delta_c != null ? Number(row.wrist_temp_delta_c) : 0,
    vo2Max: row.vo2_max != null ? Number(row.vo2_max) : 0,
    respiratoryRate: row.respiratory_rate != null ? Number(row.respiratory_rate) : 0,
    stressEdaScore: row.stress_eda_score != null ? Number(row.stress_eda_score) : 0,
    ecgStatus: row.ecg_status ? String(row.ecg_status) : 'No ECG recorded',
    hrvTrend7d: hrvTrend7d.length >= 2 ? hrvTrend7d : hrvMs > 0 ? [hrvMs] : [],
  };
}

export async function fetchLatestHealthVitalsFromSupabase(
  wearableProvider?: WearableProviderId
): Promise<HealthVitalsSnapshot | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  let query = supabase
    .from('fitness_health_vitals')
    .select('*')
    .eq('user_id', session.user.id)
    .order('recorded_date', { ascending: false })
    .order('updated_at', { ascending: false })
    .limit(14);

  if (wearableProvider) {
    query = query.eq('wearable_provider', wearableProvider);
  }

  const { data, error } = await query;
  if (error) {
    console.error('[SomatraSync] Failed to fetch fitness_health_vitals:', error);
    return null;
  }
  if (!data || data.length === 0) return null;

  const hrvByDate = new Map<string, number>();
  for (const r of data) {
    const dateKey = String(r.recorded_date);
    const val = r.hrv_ms != null ? Number(r.hrv_ms) : 0;
    if (Number.isFinite(val) && val > 0 && !hrvByDate.has(dateKey)) {
      hrvByDate.set(dateKey, Math.round(val));
    }
  }
  const hrvValues = Array.from(hrvByDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-7)
    .map(([, v]) => v);

  const hrvBaselineMs =
    hrvValues.length > 0
      ? Math.round(hrvValues.reduce((acc, v) => acc + v, 0) / hrvValues.length)
      : 0;

  const latestDate = String(data[0].recorded_date);
  const latestDateRows = data.filter((r) => String(r.recorded_date) === latestDate);

  // Merge all provider rows for the latest date so Android + iOS snapshots combine non-destructively
  let merged: HealthVitalsSnapshot | null = null;
  for (const row of latestDateRows.reverse()) {
    const mapped = mapHealthVitalsRow(row as Record<string, unknown>, hrvValues, hrvBaselineMs);
    merged = mergeHealthVitalsSnapshots(merged, mapped);
  }

  return merged;
}

export async function syncHealthVitalsToSupabase(
  vitals: HealthVitalsSnapshot,
  wearableProvider: WearableProviderId
): Promise<boolean> {
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) return false;

  const fullPayload = {
    user_id: session.user.id,
    recorded_date: vitals.recordedDate,
    readiness_score: vitals.readinessScore > 0 ? Math.round(vitals.readinessScore) : null,
    strain_score: vitals.strainScore > 0 ? Number(vitals.strainScore.toFixed(1)) : null,
    hrv_ms: vitals.hrvMs,
    resting_hr: vitals.restingHr,
    spo2_pct: vitals.spo2Pct,
    wrist_temp_delta_c: vitals.wristTempDeltaC,
    vo2_max: vitals.vo2Max,
    respiratory_rate: vitals.respiratoryRate,
    stress_eda_score: vitals.stressEdaScore,
    ecg_status: vitals.ecgStatus,
    wearable_provider: wearableProvider,
  };

  let { error } = await supabase
    .from('fitness_health_vitals')
    .upsert(fullPayload, { onConflict: 'user_id,recorded_date,wearable_provider' });

  // Graceful fallback if optional `readiness_score` / `strain_score` columns aren't migrated yet
  if (
    error &&
    (error.message.includes('readiness_score') || error.message.includes('strain_score'))
  ) {
    const { readiness_score: _r, strain_score: _s, ...legacyPayload } = fullPayload;
    const retry = await supabase
      .from('fitness_health_vitals')
      .upsert(legacyPayload, { onConflict: 'user_id,recorded_date,wearable_provider' });
    error = retry.error;
  }

  if (error) {
    console.error('[SomatraSync] Failed to upsert fitness_health_vitals:', error);
  }
  return !error;
}

export function serializeWearableSleepForSupabase(
  sleep: SleepSessionTelemetry,
  userId: string,
  wearableProvider: WearableProviderId
): Record<string, unknown> {
  const cleanStages: SleepStageSegment[] = parseSleepStagesArray(sleep.hypnogram);
  return {
    user_id: userId,
    session_date: sleep.sessionDate,
    sleep_score: Math.max(0, Math.min(100, Math.round(sleep.sleepScore || 0))),
    total_duration_min: Math.max(0, Math.round(sleep.totalDurationMin || 0)),
    efficiency_pct: Math.max(0, Math.min(100, Number(sleep.efficiencyPct || 0))),
    avg_hr: sleep.avgHr > 0 ? sleep.avgHr : null,
    lowest_hr: sleep.lowestHr > 0 ? sleep.lowestHr : null,
    avg_spo2: sleep.avgSpo2 > 0 ? sleep.avgSpo2 : null,
    avg_hrv_ms: sleep.avgHrvMs && sleep.avgHrvMs > 0 ? sleep.avgHrvMs : null,
    respiratory_rate:
      sleep.respiratoryRate && sleep.respiratoryRate > 0 ? sleep.respiratoryRate : null,
    hr_dip_minute_offset: Math.max(0, Math.round(sleep.hrDipMinuteOffset || 0)),
    overnight_hr_curve: sleep.overnightHrCurve ?? [],
    overnight_spo2_curve: sleep.overnightSpo2Curve ?? [],
    stages: cleanStages,
    flags: Array.isArray(sleep.flags) ? sleep.flags : [],
    wearable_provider: wearableProvider,
    bedtime_label: sleep.bedtimeLabel,
    wake_time_label: sleep.wakeTimeLabel,
    is_manual: false,
  };
}

export function mapWearableSleepRow(row: Record<string, unknown>): SleepSessionTelemetry {
  const hypnogram = parseSleepStagesArray(row.stages);
  const stageTotalsMin = computeStageTotalsFromHypnogram(hypnogram);

  const avgHr = row.avg_hr != null ? Number(row.avg_hr) : 0;
  const lowestHr = row.lowest_hr != null ? Number(row.lowest_hr) : avgHr;
  const avgSpo2 = row.avg_spo2 != null ? Number(row.avg_spo2) : 0;
  const avgHrvRaw = row.avg_hrv_ms != null ? Number(row.avg_hrv_ms) : 0;
  const respRaw = row.respiratory_rate != null ? Number(row.respiratory_rate) : 0;
  const hrDipRaw = row.hr_dip_minute_offset != null ? Number(row.hr_dip_minute_offset) : 0;
  const storedHrCurve = parseNumericCurve(row.overnight_hr_curve);
  const storedSpo2Curve = parseNumericCurve(row.overnight_spo2_curve);

  return {
    sessionDate: String(row.session_date),
    bedtimeLabel: row.bedtime_label ? String(row.bedtime_label) : '—',
    wakeTimeLabel: row.wake_time_label ? String(row.wake_time_label) : '—',
    sleepScore: Number(row.sleep_score) || 0,
    totalDurationMin: Number(row.total_duration_min) || 0,
    efficiencyPct: Number(row.efficiency_pct) || 0,
    avgHr,
    lowestHr,
    hrDipMinuteOffset: Number.isFinite(hrDipRaw) && hrDipRaw > 0 ? Math.round(hrDipRaw) : 0,
    avgSpo2,
    avgHrvMs: Number.isFinite(avgHrvRaw) && avgHrvRaw > 0 ? Math.round(avgHrvRaw) : undefined,
    respiratoryRate:
      Number.isFinite(respRaw) && respRaw > 0 ? Number(respRaw.toFixed(1)) : undefined,
    breathingDisturbancesPerHr: 0,
    stageTotalsMin,
    hypnogram,
    overnightHrCurve:
      storedHrCurve.length >= 2
        ? storedHrCurve
        : avgHr > 0 && lowestHr > 0
          ? [avgHr, lowestHr, avgHr]
          : [],
    overnightSpo2Curve:
      storedSpo2Curve.length >= 2
        ? storedSpo2Curve
        : avgSpo2 > 0
          ? [avgSpo2, avgSpo2]
          : [],
    flags: Array.isArray(row.flags) ? (row.flags as SleepPatternFlag[]) : [],
  };
}

export async function fetchWearableSleepSessionsFromSupabase(
  days = 28,
  wearableProvider?: WearableProviderId
): Promise<Record<string, SleepSessionTelemetry> | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  let query = supabase
    .from('fitness_sleep_sessions')
    .select('*')
    .eq('user_id', session.user.id)
    .neq('wearable_provider', 'manual')
    .order('session_date', { ascending: false })
    .limit(days);

  if (wearableProvider) {
    query = query.eq('wearable_provider', wearableProvider);
  }

  const { data, error } = await query;
  if (error) {
    console.error('[SomatraSync] Failed to fetch wearable sleep sessions from fitness_sleep_sessions:', error);
    return null;
  }
  if (!data) return null;

  const result: Record<string, SleepSessionTelemetry> = {};
  for (const row of data) {
    if (row.is_manual === true) continue;
    const mapped = mapWearableSleepRow(row as Record<string, unknown>);
    const merged = mergeSleepSessionTelemetry(result[mapped.sessionDate], mapped);
    if (merged) {
      result[mapped.sessionDate] = merged;
    }
  }
  return result;
}

export async function fetchLatestWearableSleepFromSupabase(
  wearableProvider?: WearableProviderId
): Promise<SleepSessionTelemetry | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  let query = supabase
    .from('fitness_sleep_sessions')
    .select('*')
    .eq('user_id', session.user.id)
    .neq('wearable_provider', 'manual')
    .order('session_date', { ascending: false })
    .limit(1);

  if (wearableProvider) {
    query = query.eq('wearable_provider', wearableProvider);
  }

  const { data, error } = await query;
  if (error) {
    console.error('[SomatraSync] Failed to fetch latest wearable fitness_sleep_sessions:', error);
    return null;
  }
  const row = data?.[0];
  if (!row || row.is_manual === true) return null;
  return mapWearableSleepRow(row as Record<string, unknown>);
}

export async function syncWearableSleepToSupabase(
  sleep: SleepSessionTelemetry,
  wearableProvider: WearableProviderId
): Promise<boolean> {
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) return false;

  const fullPayload = serializeWearableSleepForSupabase(
    sleep,
    session.user.id,
    wearableProvider
  );

  let { error } = await supabase
    .from('fitness_sleep_sessions')
    .upsert(fullPayload, { onConflict: 'user_id,session_date' });

  // Graceful fallback if extended overnight columns haven't been pushed to remote DB yet
  if (
    error &&
    (error.message.includes('avg_hrv_ms') ||
      error.message.includes('respiratory_rate') ||
      error.message.includes('hr_dip_minute_offset') ||
      error.message.includes('overnight_hr_curve') ||
      error.message.includes('overnight_spo2_curve'))
  ) {
    const {
      avg_hrv_ms: _hrv,
      respiratory_rate: _resp,
      hr_dip_minute_offset: _dip,
      overnight_hr_curve: _hrCurve,
      overnight_spo2_curve: _spo2Curve,
      ...basePayload
    } = fullPayload;
    const retry = await supabase
      .from('fitness_sleep_sessions')
      .upsert(basePayload, { onConflict: 'user_id,session_date' });
    error = retry.error;
  }

  if (error) {
    console.error('[SomatraSync] Failed to upsert wearable fitness_sleep_sessions:', error);
  }
  return !error;
}

export async function fetchSavedPlaylistsFromSupabase(): Promise<SavedWorkoutPlaylist[] | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const { data, error } = await supabase
    .from('fitness_saved_playlists')
    .select('*')
    .eq('user_id', session.user.id)
    .order('is_favorites', { ascending: false })
    .order('updated_at', { ascending: false });

  if (error || !data) return null;

  return data.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    description: String(row.description ?? ''),
    isFavorites: Boolean(row.is_favorites),
    youtubeVideoIds: Array.isArray(row.youtube_video_ids)
      ? (row.youtube_video_ids as string[])
      : [],
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  }));
}

export async function syncSavedPlaylistToSupabase(
  playlist: SavedWorkoutPlaylist
): Promise<string | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    playlist.id
  );

  const payload = {
    ...(isUuid ? { id: playlist.id } : {}),
    user_id: session.user.id,
    name: playlist.name,
    description: playlist.description,
    is_favorites: Boolean(playlist.isFavorites),
    youtube_video_ids: playlist.youtubeVideoIds,
  };

  const { data, error } = await supabase
    .from('fitness_saved_playlists')
    .upsert(payload)
    .select('id')
    .single();

  if (error || !data) return null;
  return String(data.id);
}

export async function deleteSavedPlaylistFromSupabase(playlistId: string): Promise<boolean> {
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) return false;

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    playlistId
  );
  if (!isUuid) return true;

  const { error } = await supabase
    .from('fitness_saved_playlists')
    .delete()
    .eq('id', playlistId)
    .eq('user_id', session.user.id);

  return !error;
}

// ============================================================================
// FOLLOWED CREATORS (Supabase + Local Fallback)
// ============================================================================

export async function fetchFollowedCreatorsFromSupabase(): Promise<FollowedCreator[] | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const { data, error } = await supabase
    .from('fitness_followed_creators')
    .select('*')
    .eq('user_id', session.user.id)
    .order('followed_at', { ascending: false });

  if (error || !data) return null;

  return data.map((row) => ({
    channelId: String(row.channel_id),
    channelTitle: String(row.channel_title),
    thumbnailUrl: row.thumbnail_url ? String(row.thumbnail_url) : undefined,
    followedAt: String(row.followed_at ?? new Date().toISOString()),
  }));
}

export async function followCreatorInSupabase(creator: FollowedCreator): Promise<boolean> {
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) return false;

  const { error } = await supabase.from('fitness_followed_creators').upsert(
    {
      user_id: session.user.id,
      channel_id: creator.channelId,
      channel_title: creator.channelTitle,
      thumbnail_url: creator.thumbnailUrl ?? null,
      followed_at: creator.followedAt,
    },
    { onConflict: 'user_id,channel_id' }
  );

  return !error;
}

export async function unfollowCreatorInSupabase(channelId: string): Promise<boolean> {
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) return false;

  const { error } = await supabase
    .from('fitness_followed_creators')
    .delete()
    .eq('user_id', session.user.id)
    .eq('channel_id', channelId);

  return !error;
}

// ============================================================================
// 20-DAY TTL CREATOR METADATA CACHE (Supabase `youtube_creator_cache` + Local)
// ============================================================================

export async function getCachedCreatorFromSupabase(
  channelId: string
): Promise<CreatorCacheEntry | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session) return null;

  const { data, error } = await supabase
    .from('youtube_creator_cache')
    .select('*')
    .eq('channel_id', channelId)
    .maybeSingle();

  if (error || !data) return null;

  const videos = Array.isArray(data.videos_json) ? (data.videos_json as FitnessVideo[]) : [];

  return {
    channelId: String(data.channel_id),
    channelTitle: String(data.channel_title),
    uploadsPlaylistId: data.uploads_playlist_id ? String(data.uploads_playlist_id) : null,
    thumbnailUrl: data.thumbnail_url ? String(data.thumbnail_url) : null,
    videos,
    nextPageToken: data.next_page_token ? String(data.next_page_token) : null,
    syncedAt: String(data.synced_at),
    source: 'supabase_cache',
  };
}

/**
 * Shared `youtube_creator_cache` is read-only for authenticated clients via RLS;
 * cache writes are performed server-side by `youtube-proxy` / `sync-followed-creators`
 * using `service_role`.
 */
export async function saveCreatorCacheToSupabase(_entry: CreatorCacheEntry): Promise<boolean> {
  return false;
}

/**
 * Loads a Creator Profile's videos using the 20-day TTL cache strategy:
 * - If not forcing a refresh and not loading page 2+, checks Supabase `youtube_creator_cache`
 *   then localStorage. If `synced_at` is < 20 days old, serves directly (0 YouTube quota).
 * - Otherwise fetches via `playlistItems.list` (`UC` -> `UU`, 1 quota unit) + `videos.list` (1 unit),
 *   persists the refreshed cache to Supabase + `fitness_videos` + localStorage.
 */
export async function loadCreatorProfileVideos(
  channelId: string,
  channelTitle: string,
  options?: {
    forceRefresh?: boolean;
    pageToken?: string;
    existingVideos?: FitnessVideo[];
    knownCatalogVideos?: FitnessVideo[];
  }
): Promise<CreatorCacheEntry> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const pageToken = options?.pageToken;

  // 1. Serve directly from 20-day cache if initial load & not forced (always filter Shorts)
  if (!forceRefresh && !pageToken) {
    const supabaseCached = await getCachedCreatorFromSupabase(channelId);
    if (supabaseCached && isCreatorCacheFresh(supabaseCached.syncedAt)) {
      const cleanVideos = filterValidWorkoutVideos(supabaseCached.videos);
      if (cleanVideos.length > 0) {
        const cleanEntry: CreatorCacheEntry = {
          ...supabaseCached,
          videos: cleanVideos,
          source: 'supabase_cache',
        };
        saveCreatorCacheToLocal(cleanEntry);
        return cleanEntry;
      }
    }

    const localCached = getCachedCreatorFromLocal(channelId);
    if (localCached && isCreatorCacheFresh(localCached.syncedAt)) {
      const cleanVideos = filterValidWorkoutVideos(localCached.videos);
      if (cleanVideos.length > 0) {
        return { ...localCached, videos: cleanVideos, source: 'local_cache' };
      }
    }
  }

  // 2. Fetch live from YouTube via `youtube-proxy` Edge Function (persists cache & catalog via service_role)
  try {
    const live = await fetchCreatorUploadsFromYouTube(channelId, {
      channelTitle,
      pageToken,
      maxResults: 50,
      existingVideos: options?.existingVideos,
      persistCache: true,
    });

    if (live.videos.length > 0) {
      const mergedVideos = pageToken
        ? deduplicateVideosByYoutubeId([...(options?.existingVideos ?? []), ...live.videos])
        : live.videos;

      const entry: CreatorCacheEntry = {
        channelId,
        channelTitle: live.videos[0]?.channelTitle || channelTitle,
        uploadsPlaylistId: live.uploadsPlaylistId,
        thumbnailUrl: live.videos[0]?.thumbnailUrl ?? null,
        videos: mergedVideos,
        nextPageToken: live.nextPageToken,
        syncedAt: new Date().toISOString(),
        source: 'youtube_live',
      };

      saveCreatorCacheToLocal(entry);
      return entry;
    }
  } catch {
    // Fall through to stale cache or starter catalog fallback
  }

  // 3. Fallback to any cached entry or matching catalog videos
  const fallbackLocal = getCachedCreatorFromLocal(channelId);
  if (fallbackLocal && fallbackLocal.videos.length > 0) {
    return fallbackLocal;
  }

  const catalogPool = options?.knownCatalogVideos ?? STARTER_YOUTUBE_CATALOG;
  const matching = catalogPool.filter(
    (v) =>
      (channelId && v.channelId === channelId) ||
      v.channelTitle.toLowerCase() === channelTitle.toLowerCase()
  );

  return {
    channelId,
    channelTitle,
    uploadsPlaylistId: deriveUploadsPlaylistId(channelId),
    thumbnailUrl: matching[0]?.thumbnailUrl ?? null,
    videos: matching,
    nextPageToken: null,
    syncedAt: new Date().toISOString(),
    source: 'starter_fallback',
  };
}

// ============================================================================
// DAILY PLATFORM CURATED SESSIONS SYNC & SEARCH
// ============================================================================

export async function syncCuratedSessionsToSupabase(
  sessions: CuratedDailySession[]
): Promise<boolean> {
  if (sessions.length === 0) return false;
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) return false;

  // Ensure referenced videos exist in fitness_videos metadata catalog
  const allVideos = deduplicateVideosByYoutubeId(sessions.flatMap((s) => s.videos));
  if (allVideos.length > 0) {
    await upsertFitnessVideosToSupabase(allVideos);
  }

  // Insert platform-curated sessions (`is_platform_curated = true`, `user_id = null`)
  // Uses ignoreDuplicates so existing platform sessions are read-only and never overwritten
  const { error } = await supabase.from('fitness_curated_sessions').insert(
    sessions.map((s) => ({
      user_id: null,
      is_platform_curated: true,
      session_date: s.dateKey,
      category: s.category,
      slot_index: s.slotIndex,
      title: s.title,
      subtitle: s.subtitle,
      description: s.description,
      difficulty: s.difficulty,
      total_duration_sec: s.totalDurationSec,
      total_estimated_calories: s.totalEstimatedCalories,
      youtube_video_ids: s.videos.map((v) => v.youtubeVideoId),
    }))
  );

  // Unique violation (23505) means today's platform sessions are already seeded — treat as success
  if (error && error.code !== '23505') {
    console.warn('[SomatraSync] Failed to insert fitness_curated_sessions:', error.message);
    return false;
  }
  return true;
}

export async function fetchPlatformCuratedSessionsFromSupabase(
  knownVideos: FitnessVideo[]
): Promise<CuratedDailySession[] | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session) return null;

  const { data, error } = await supabase
    .from('fitness_curated_sessions')
    .select('*')
    .eq('is_platform_curated', true)
    .order('session_date', { ascending: false })
    .limit(60);

  if (error || !data || data.length === 0) return null;

  const videoMap = new Map<string, FitnessVideo>();
  for (const v of STARTER_YOUTUBE_CATALOG) videoMap.set(v.youtubeVideoId, v);
  for (const v of knownVideos) videoMap.set(v.youtubeVideoId, v);

  const hydrated: CuratedDailySession[] = [];
  for (const row of data) {
    const ids = Array.isArray(row.youtube_video_ids)
      ? (row.youtube_video_ids as string[])
      : [];
    const resolvedVideos = ids
      .map((ytId) => videoMap.get(ytId))
      .filter((v): v is FitnessVideo => Boolean(v));
    if (resolvedVideos.length < 2) continue;

    const totalDurationSec =
      Number(row.total_duration_sec) ||
      resolvedVideos.reduce((acc, v) => acc + v.durationSec, 0);
    const totalEstimatedCalories =
      Number(row.total_estimated_calories) ||
      resolvedVideos.reduce((acc, v) => acc + v.estimatedCalories, 0);

    hydrated.push({
      id: String(row.id),
      dateKey: String(row.session_date),
      category: (row.category as WorkoutCategory) || 'HIIT',
      slotIndex: (Number(row.slot_index) || 0) as 0 | 1 | 2,
      title: String(row.title),
      subtitle: String(row.subtitle ?? `Daily ${row.category} Session`),
      description: String(row.description ?? ''),
      difficulty: (row.difficulty as WorkoutDifficulty) || 'Intermediate',
      isPlatformCurated: true,
      isMultiVideoFlow: resolvedVideos.length >= 2,
      videos: resolvedVideos,
      totalDurationSec,
      totalEstimatedCalories,
    });
  }

  return hydrated;
}

// ============================================================================
// LIFETIME METRIC HISTORY — ON-DEMAND DATE-RANGE QUERIES & MEMORY CACHE
// ============================================================================

export interface MetricHistoryLocalFallback {
  vitalsTelemetry?: HealthVitalsSnapshot | null;
  dailyWellness?: DailyWellnessSnapshot | null;
  wearableSleepSessions?: Record<string, SleepSessionTelemetry>;
  manualSleepLogs?: Record<string, ManualSleepLog>;
  workoutLogs?: WorkoutLogEntry[];
  isDemoMode?: boolean;
}

interface RawMetricBucket {
  value: number;
  secondaryLabel?: string;
}

const metricHistoryRemoteCache = new Map<string, Map<string, RawMetricBucket>>();

export function clearMetricHistoryCache(): void {
  metricHistoryRemoteCache.clear();
}

function toWorkoutLocalDateKey(isoStr: string): string {
  const parsed = new Date(isoStr);
  return Number.isNaN(parsed.getTime()) ? isoStr.slice(0, 10) : getLocalDateKey(parsed);
}

function extractVitalsMetricFromRow(
  metricId: MetricHistoryId,
  row: Record<string, unknown>
): number | null {
  const toNum = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  switch (metricId) {
    case 'hrv': {
      const n = toNum(row.hrv_ms);
      return n !== null && n > 0 ? Math.round(n) : null;
    }
    case 'restingHr': {
      const n = toNum(row.resting_hr);
      return n !== null && n > 0 ? Math.round(n) : null;
    }
    case 'spo2': {
      const n = toNum(row.spo2_pct);
      return n !== null && n > 0 ? Number(n.toFixed(1)) : null;
    }
    case 'respiratoryRate': {
      const n = toNum(row.respiratory_rate);
      return n !== null && n > 0 ? Number(n.toFixed(1)) : null;
    }
    case 'vo2Max': {
      const n = toNum(row.vo2_max);
      return n !== null && n > 0 ? Number(n.toFixed(1)) : null;
    }
    case 'wristTemp': {
      const n = toNum(row.wrist_temp_delta_c);
      return n !== null ? Number(n.toFixed(2)) : null;
    }
    default:
      return null;
  }
}

function applyLocalFallbackToMap(
  metricId: MetricHistoryId,
  dateKeySet: Set<string>,
  buckets: Map<string, RawMetricBucket>,
  local?: MetricHistoryLocalFallback
): void {
  if (!local) return;

  // 1. Vitals snapshot (latest/today in-memory state + 7-day HRV trend)
  if (
    local.vitalsTelemetry &&
    (metricId === 'hrv' ||
      metricId === 'restingHr' ||
      metricId === 'spo2' ||
      metricId === 'respiratoryRate' ||
      metricId === 'vo2Max' ||
      metricId === 'wristTemp')
  ) {
    const v = local.vitalsTelemetry;
    const recDate = v.recordedDate || getLocalDateKey();
    if (dateKeySet.has(recDate) && !buckets.has(recDate)) {
      let val: number | null = null;
      if (metricId === 'hrv' && v.hrvMs > 0) val = Math.round(v.hrvMs);
      else if (metricId === 'restingHr' && v.restingHr > 0) val = Math.round(v.restingHr);
      else if (metricId === 'spo2' && v.spo2Pct > 0) val = Number(v.spo2Pct.toFixed(1));
      else if (metricId === 'respiratoryRate' && v.respiratoryRate > 0)
        val = Number(v.respiratoryRate.toFixed(1));
      else if (metricId === 'vo2Max' && v.vo2Max > 0) val = Number(v.vo2Max.toFixed(1));
      else if (metricId === 'wristTemp' && (v.wristTempDeltaC !== 0 || local.isDemoMode))
        val = Number(v.wristTempDeltaC.toFixed(2));
      if (val !== null) {
        buckets.set(recDate, { value: val });
      }
    }

    // Also fill recent 7-day HRV trend points if not already present from Supabase
    if (metricId === 'hrv' && Array.isArray(v.hrvTrend7d) && v.hrvTrend7d.length > 0) {
      const anchor = parseLocalDateKey(recDate);
      const len = v.hrvTrend7d.length;
      for (let i = 0; i < len; i++) {
        const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - (len - 1 - i));
        const key = getLocalDateKey(d);
        const hrvVal = v.hrvTrend7d[i];
        if (dateKeySet.has(key) && !buckets.has(key) && Number.isFinite(hrvVal) && hrvVal > 0) {
          buckets.set(key, { value: Math.round(hrvVal) });
        }
      }
    }
  }

  // 2. Daily wellness (today's live hydration / steps / mindful minutes always reflect latest edits)
  if (
    local.dailyWellness &&
    (metricId === 'steps' || metricId === 'hydration' || metricId === 'mindfulMinutes')
  ) {
    const w = local.dailyWellness;
    const key = w.wellnessDate || getLocalDateKey();
    if (dateKeySet.has(key)) {
      const localVal =
        metricId === 'steps'
          ? w.steps
          : metricId === 'hydration'
            ? w.hydrationMl
            : w.mindfulMinutes;
      const existing = buckets.get(key);
      if (localVal > 0 && (!existing || localVal >= existing.value)) {
        buckets.set(key, { value: Math.round(localVal) });
      }
    }
  }

  // 3. Sleep sessions (wearable + manual)
  if (metricId === 'sleepScore' || metricId === 'sleepDuration') {
    if (local.wearableSleepSessions) {
      for (const [dateKey, session] of Object.entries(local.wearableSleepSessions)) {
        if (!dateKeySet.has(dateKey)) continue;
        if (metricId === 'sleepScore' && session.sleepScore > 0) {
          buckets.set(dateKey, {
            value: Math.round(session.sleepScore),
            secondaryLabel: session.bedtimeLabel !== '—' ? `${session.bedtimeLabel} → ${session.wakeTimeLabel}` : undefined,
          });
        } else if (metricId === 'sleepDuration' && session.totalDurationMin > 0) {
          buckets.set(dateKey, {
            value: Math.round(session.totalDurationMin),
            secondaryLabel: session.bedtimeLabel !== '—' ? `${session.bedtimeLabel} → ${session.wakeTimeLabel}` : undefined,
          });
        }
      }
    }
    if (local.manualSleepLogs) {
      for (const [dateKey, log] of Object.entries(local.manualSleepLogs)) {
        if (!dateKeySet.has(dateKey) || buckets.has(dateKey)) continue;
        if (metricId === 'sleepDuration' && log.totalDurationMin > 0) {
          buckets.set(dateKey, { value: Math.round(log.totalDurationMin), secondaryLabel: 'Manual log' });
        } else if (metricId === 'sleepScore' && log.totalDurationMin > 0) {
          const est = computeEstimatedSleepScore(log.totalDurationMin, log.subjectiveRating);
          buckets.set(dateKey, { value: est, secondaryLabel: 'Estimated (Manual)' });
        }
      }
    }
  }

  // 4. Workouts (active calories & workout minutes)
  if (
    local.workoutLogs &&
    local.workoutLogs.length > 0 &&
    (metricId === 'activeCalories' || metricId === 'workoutMinutes')
  ) {
    const localTotals = new Map<string, { value: number; count: number }>();
    for (const log of local.workoutLogs) {
      const key = toWorkoutLocalDateKey(log.completedAt);
      if (!dateKeySet.has(key)) continue;
      const addVal =
        metricId === 'activeCalories'
          ? Math.max(0, log.caloriesBurned ?? 0)
          : Math.max(0, Math.round(log.durationSec / 60));
      if (addVal <= 0) continue;
      const prev = localTotals.get(key) ?? { value: 0, count: 0 };
      localTotals.set(key, { value: prev.value + addVal, count: prev.count + 1 });
    }
    for (const [key, agg] of localTotals.entries()) {
      const existing = buckets.get(key);
      if (!existing || agg.value > existing.value) {
        buckets.set(key, {
          value: agg.value,
          secondaryLabel: `${agg.count} ${agg.count === 1 ? 'workout' : 'workouts'}`,
        });
      }
    }
  }
}

/**
 * Queries only the requested `[startDateIso, endDateIso]` window from Supabase for
 * the current user, caches fetched remote windows in memory, merges cleanly with
 * local/in-memory state (for offline & demo mode), and returns normalized daily points
 * covering every calendar day in `[startDateIso, endDateIso]`.
 */
export async function fetchMetricHistoryRange(
  metricId: MetricHistoryId,
  startDateIso: string,
  endDateIso: string,
  localFallback?: MetricHistoryLocalFallback
): Promise<MetricHistoryPoint[]> {
  const dateKeys = enumerateDateKeys(startDateIso, endDateIso);
  if (dateKeys.length === 0) return [];
  const dateKeySet = new Set(dateKeys);

  const buckets = new Map<string, RawMetricBucket>();

  if (!localFallback?.isDemoMode) {
    const supabase = getEcosystemClient();
    const session = supabase ? await getSession() : null;
    const userId = session?.user?.id ?? null;

    if (supabase && userId) {
      const cacheKey = `${userId}:${metricId}:${startDateIso}:${endDateIso}`;
      const cached = metricHistoryRemoteCache.get(cacheKey);

      if (cached) {
        for (const [k, v] of cached.entries()) {
          buckets.set(k, v);
        }
      } else {
        const fetched = new Map<string, RawMetricBucket>();

        try {
          if (
            metricId === 'hrv' ||
            metricId === 'restingHr' ||
            metricId === 'spo2' ||
            metricId === 'respiratoryRate' ||
            metricId === 'vo2Max' ||
            metricId === 'wristTemp'
          ) {
            const { data, error } = await supabase
              .from('fitness_health_vitals')
              .select(
                'recorded_date, hrv_ms, resting_hr, spo2_pct, respiratory_rate, vo2_max, wrist_temp_delta_c, updated_at'
              )
              .eq('user_id', userId)
              .gte('recorded_date', startDateIso)
              .lte('recorded_date', endDateIso)
              .order('recorded_date', { ascending: true })
              .order('updated_at', { ascending: false });

            if (!error && Array.isArray(data)) {
              for (const row of data) {
                const dateKey = String(row.recorded_date);
                if (!dateKeySet.has(dateKey) || fetched.has(dateKey)) continue;
                const val = extractVitalsMetricFromRow(
                  metricId,
                  row as Record<string, unknown>
                );
                if (val !== null) {
                  fetched.set(dateKey, { value: val });
                }
              }
            }
          } else if (
            metricId === 'steps' ||
            metricId === 'hydration' ||
            metricId === 'mindfulMinutes'
          ) {
            const { data, error } = await supabase
              .from('fitness_daily_wellness')
              .select('wellness_date, steps, hydration_ml, mindful_minutes')
              .eq('user_id', userId)
              .gte('wellness_date', startDateIso)
              .lte('wellness_date', endDateIso)
              .order('wellness_date', { ascending: true });

            if (!error && Array.isArray(data)) {
              for (const row of data) {
                const dateKey = String(row.wellness_date);
                if (!dateKeySet.has(dateKey)) continue;
                const rawVal =
                  metricId === 'steps'
                    ? Number(row.steps)
                    : metricId === 'hydration'
                      ? Number(row.hydration_ml)
                      : Number(row.mindful_minutes);
                if (Number.isFinite(rawVal) && rawVal > 0) {
                  fetched.set(dateKey, { value: Math.round(rawVal) });
                }
              }
            }
          } else if (metricId === 'sleepScore' || metricId === 'sleepDuration') {
            const { data, error } = await supabase
              .from('fitness_sleep_sessions')
              .select(
                'session_date, sleep_score, total_duration_min, is_manual, subjective_rating, bedtime_label, wake_time_label'
              )
              .eq('user_id', userId)
              .gte('session_date', startDateIso)
              .lte('session_date', endDateIso)
              .order('session_date', { ascending: true });

            if (!error && Array.isArray(data)) {
              // Prefer wearable rows over manual rows when both exist on a date
              const sorted = [...data].sort((a, b) => Number(Boolean(a.is_manual)) - Number(Boolean(b.is_manual)));
              for (const row of sorted) {
                const dateKey = String(row.session_date);
                if (!dateKeySet.has(dateKey) || fetched.has(dateKey)) continue;
                const durationMin = Number(row.total_duration_min) || 0;
                const rawScore = Number(row.sleep_score) || 0;
                const bed = row.bedtime_label ? String(row.bedtime_label) : '';
                const wake = row.wake_time_label ? String(row.wake_time_label) : '';
                const rangeLabel = bed && wake && bed !== '—' ? `${bed} → ${wake}` : row.is_manual ? 'Manual log' : undefined;

                if (metricId === 'sleepDuration' && durationMin > 0) {
                  fetched.set(dateKey, { value: Math.round(durationMin), secondaryLabel: rangeLabel });
                } else if (metricId === 'sleepScore') {
                  const clampedRating = Math.max(
                    1,
                    Math.min(
                      5,
                      Math.round(
                        row.subjective_rating != null ? Number(row.subjective_rating) : 3
                      )
                    )
                  ) as 1 | 2 | 3 | 4 | 5;
                  const score =
                    rawScore > 0
                      ? Math.round(rawScore)
                      : durationMin > 0
                        ? computeEstimatedSleepScore(durationMin, clampedRating)
                        : 0;
                  if (score > 0) {
                    fetched.set(dateKey, { value: score, secondaryLabel: rangeLabel });
                  }
                }
              }
            }
          } else if (metricId === 'activeCalories' || metricId === 'workoutMinutes') {
            // Pad UTC query bounds by +/- 1 day so local timezone midnight boundaries never drop logs
            const startDt = parseLocalDateKey(startDateIso);
            const endDt = parseLocalDateKey(endDateIso);
            const paddedStart = new Date(
              startDt.getFullYear(),
              startDt.getMonth(),
              startDt.getDate() - 1
            ).toISOString();
            const paddedEnd = new Date(
              endDt.getFullYear(),
              endDt.getMonth(),
              endDt.getDate() + 2
            ).toISOString();

            const { data, error } = await supabase
              .from('fitness_workout_logs')
              .select('completed_at, duration_sec, calories_burned')
              .eq('user_id', userId)
              .gte('completed_at', paddedStart)
              .lte('completed_at', paddedEnd)
              .order('completed_at', { ascending: true });

            if (!error && Array.isArray(data)) {
              const aggByDay = new Map<string, { value: number; count: number }>();
              for (const row of data) {
                const dateKey = toWorkoutLocalDateKey(String(row.completed_at));
                if (!dateKeySet.has(dateKey)) continue;
                const addVal =
                  metricId === 'activeCalories'
                    ? Math.max(0, Number(row.calories_burned) || 0)
                    : Math.max(0, Math.round((Number(row.duration_sec) || 0) / 60));
                if (addVal <= 0) continue;
                const prev = aggByDay.get(dateKey) ?? { value: 0, count: 0 };
                aggByDay.set(dateKey, { value: prev.value + addVal, count: prev.count + 1 });
              }
              for (const [dateKey, agg] of aggByDay.entries()) {
                fetched.set(dateKey, {
                  value: Math.round(agg.value),
                  secondaryLabel: `${agg.count} ${agg.count === 1 ? 'workout' : 'workouts'}`,
                });
              }
            }
          }

          metricHistoryRemoteCache.set(cacheKey, fetched);
          for (const [k, v] of fetched.entries()) {
            buckets.set(k, v);
          }
        } catch (err) {
          console.error(`[SomatraSync] Failed to fetch lifetime metric history (${metricId}):`, err);
        }
      }
    }
  }

  // Merge in-memory/local state (offline, demo mode, or fresh same-day updates)
  applyLocalFallbackToMap(metricId, dateKeySet, buckets, localFallback);

  return dateKeys.map((dateKey) => {
    const found = buckets.get(dateKey);
    return found
      ? { dateKey, value: found.value, secondaryLabel: found.secondaryLabel }
      : { dateKey, value: null };
  });
}
