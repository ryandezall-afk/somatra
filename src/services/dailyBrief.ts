import { getEcosystemClient, getSession } from '../lib/ecosystem';
import type {
  CuratedDailySession,
  FitnessGoalId,
  FitnessVideo,
  HealthVitalsSnapshot,
  HrZoneDistribution,
  ManualSleepLog,
  NormalizedMuscleGroup,
  SensorCapabilityKey,
  SleepSessionTelemetry,
  VideoBodyFocus,
  VideoTagEquipment,
  VideoTagRecord,
  WorkoutCategory,
  WorkoutDifficulty,
  WorkoutLogEntry,
} from '../types/somatra';
import {
  computeCircadianConsistency,
  computeSleepDebt7d,
  DEFAULT_SLEEP_GOAL_MIN,
  deriveOvernightDiagnostics,
  formatMinutesToHm,
  resolveNightSleep,
} from './sleepAnalytics';
import {
  aggregateSessionVideoTags,
  formatBodyFocusLabel,
  resolveVideoTags,
  tagVideoDeterministically,
} from './videoTags';
import { getLocalDateKey, STARTER_YOUTUBE_CATALOG } from './youtubeCatalog';

export type ReadinessTier = 'recovery' | 'moderate' | 'push';

export function formatReadinessTierLabel(tier: ReadinessTier): string {
  switch (tier) {
    case 'push':
      return 'Peak Readiness';
    case 'moderate':
      return 'Steady Day';
    case 'recovery':
      return 'Recovery Focus';
  }
}

export type DailyBriefGateState = 'locked_pro' | 'paused' | 'awaiting_sleep' | 'ready';

/**
 * Pure UI/trigger gate resolver for the Morning Readiness Brief.
 * Free (`!isPro`) users ALWAYS resolve to `'locked_pro'` and never trigger `daily-brief`.
 */
export function resolveDailyBriefGateState(input: {
  isPro: boolean;
  enabled: boolean;
  hasTodaySleepData: boolean;
  hasBrief: boolean;
}): DailyBriefGateState {
  if (!input.isPro) return 'locked_pro';
  if (input.hasBrief) return 'ready';
  if (!input.enabled) return 'paused';
  if (!input.hasTodaySleepData) return 'awaiting_sleep';
  return 'ready';
}

export interface DailyBriefDayPlan {
  morning: string;
  training: string;
  evening: string;
}

export interface DailyBriefRecommendedWorkout {
  id: string;
  type: 'workout' | 'session';
  title: string;
  reason: string;
}

export interface DailyBriefCatalogCandidate {
  id: string;
  type: 'workout' | 'session';
  title: string;
  category: WorkoutCategory;
  durationMin: number;
  difficulty: WorkoutDifficulty;
  muscle_groups: NormalizedMuscleGroup[];
  body_focus: VideoBodyFocus;
  equipment: VideoTagEquipment[];
}

export interface DailyBriefRecentWorkout {
  date: string;
  daysAgo: number;
  category: WorkoutCategory;
  durationMin: number;
  rpe: number | null;
  body_focus: VideoBodyFocus;
  muscle_groups: NormalizedMuscleGroup[];
}

export interface DailyBriefSleepDiagnostic {
  title: string;
  severity: 'optimal' | 'watch' | 'elevated';
  metricValue?: string;
}

export interface DailyBriefTelemetryPayload {
  briefDate: string;
  focuses: string[];
  sleep: {
    lastNightDurationMin: number | null;
    targetDurationMin: number;
    sleepScore: number | null;
    sleepDebt7dMin: number | null;
    trackedNights7d: number;
    circadianWindDownStart: string | null;
    circadianWindDownEnd: string | null;
    avgBedtime: string | null;
    diagnostics: DailyBriefSleepDiagnostic[];
  };
  training: {
    activeMinutes7d: number;
    weeklyCalories7d: number;
    workoutsCount7d: number;
    hrZones7d: HrZoneDistribution | null;
    yesterdayWorkout: {
      category: WorkoutCategory;
      durationMin: number;
      rpe: number | null;
    } | null;
    recentWorkouts: DailyBriefRecentWorkout[];
  };
  vitals: {
    restingHr: number | null;
    restingHrBaseline: number | null;
    hrvMs: number | null;
    hrvBaselineMs: number | null;
    readinessScore: number | null;
    strainScore: number | null;
  } | null;
  catalogCandidates: DailyBriefCatalogCandidate[];
}

export interface DailyBriefRecord {
  id?: string;
  briefDate: string;
  readinessTier: ReadinessTier;
  headline: string;
  summary: string;
  dayPlan: DailyBriefDayPlan;
  recommendedWorkouts: DailyBriefRecommendedWorkout[];
  modelUsed: string | null;
  createdAt?: string;
  source: 'ai' | 'cache' | 'fallback';
}

export interface BuildDailyBriefPayloadInput {
  briefDate?: string;
  selectedGoals: FitnessGoalId[];
  hasTelemetry: boolean;
  sleepTelemetry: SleepSessionTelemetry | null;
  wearableSleepSessions: Record<string, SleepSessionTelemetry>;
  manualSleepLogs: Record<string, ManualSleepLog>;
  vitalsTelemetry: HealthVitalsSnapshot | null;
  workoutLogs: WorkoutLogEntry[];
  videos: FitnessVideo[];
  todayPlatformSessions: CuratedDailySession[];
  videoTagsMap?: Record<string, VideoTagRecord>;
  sleepGoalMin?: number;
  hasSensor?: (capability: SensorCapabilityKey) => boolean;
}

const GOAL_LABELS: Record<FitnessGoalId, string> = {
  strength: 'Strength & Hypertrophy',
  hiit: 'HIIT & VO2 Max Conditioning',
  mobility: 'Mobility & Joint Longevity',
  better_sleep: 'Deep Sleep & Architecture',
  heart_health: 'Heart Health, HRV & Vitals',
};

const STORAGE_KEY_PREFIX = 'somatra_daily_brief_v1';
const memoryBriefCache = new Map<string, DailyBriefRecord>();
const inFlightRequests = new Map<string, Promise<DailyBriefRecord | null>>();

const UPPER_MUSCLE_SET = new Set<NormalizedMuscleGroup>([
  'arms',
  'biceps',
  'triceps',
  'shoulders',
  'chest',
  'back',
]);

/**
 * Returns true when sleep data for `dateKey` (`YYYY-MM-DD`) has been synced from a
 * wearable / Health Connect or manually logged by the user.
 */
export function hasSleepDataForDate(
  dateKey: string,
  input: {
    hasTelemetry: boolean;
    sleepTelemetry: SleepSessionTelemetry | null;
    wearableSleepSessions: Record<string, SleepSessionTelemetry>;
    manualSleepLog?: ManualSleepLog | null;
    manualSleepLogs: Record<string, ManualSleepLog>;
  }
): boolean {
  const manualForDate =
    input.manualSleepLogs[dateKey] ??
    (input.manualSleepLog?.sessionDate === dateKey ? input.manualSleepLog : null);
  if (manualForDate && manualForDate.totalDurationMin > 0) {
    return true;
  }

  if (input.hasTelemetry) {
    const wearableForDate =
      input.wearableSleepSessions[dateKey] ??
      (input.sleepTelemetry?.sessionDate === dateKey ? input.sleepTelemetry : null);
    if (wearableForDate && wearableForDate.totalDurationMin > 0) {
      return true;
    }
  }

  return false;
}
const LOWER_MUSCLE_SET = new Set<NormalizedMuscleGroup>([
  'legs',
  'quads',
  'hamstrings',
  'glutes',
  'calves',
]);

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalDateKey(dt);
}

function diffDateKeysDays(laterKey: string, earlierKey: string): number {
  const [y1, m1, d1] = laterKey.split('-').map(Number);
  const [y2, m2, d2] = earlierKey.split('-').map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 99;
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t1 - t2) / 86_400_000);
}

function toLocalDateKeyFromIso(isoStr: string): string {
  const parsed = new Date(isoStr);
  return Number.isNaN(parsed.getTime()) ? isoStr.slice(0, 10) : getLocalDateKey(parsed);
}

function aggregateWeightedHrZones(logs: WorkoutLogEntry[]): HrZoneDistribution | null {
  let totalWeight = 0;
  let z1 = 0;
  let z2 = 0;
  let z3 = 0;
  let z4 = 0;
  let z5 = 0;

  for (const log of logs) {
    if (!log.hrZones) continue;
    const sum =
      (log.hrZones.z1 || 0) +
      (log.hrZones.z2 || 0) +
      (log.hrZones.z3 || 0) +
      (log.hrZones.z4 || 0) +
      (log.hrZones.z5 || 0);
    if (sum <= 0) continue;
    const weight = Math.max(60, log.durationSec);
    totalWeight += weight;
    z1 += ((log.hrZones.z1 || 0) / sum) * weight;
    z2 += ((log.hrZones.z2 || 0) / sum) * weight;
    z3 += ((log.hrZones.z3 || 0) / sum) * weight;
    z4 += ((log.hrZones.z4 || 0) / sum) * weight;
    z5 += ((log.hrZones.z5 || 0) / sum) * weight;
  }

  if (totalWeight <= 0) return null;

  const p1 = Math.round((z1 / totalWeight) * 100);
  const p2 = Math.round((z2 / totalWeight) * 100);
  const p3 = Math.round((z3 / totalWeight) * 100);
  const p4 = Math.round((z4 / totalWeight) * 100);
  const p5 = Math.max(0, 100 - (p1 + p2 + p3 + p4));
  return { z1: p1, z2: p2, z3: p3, z4: p4, z5: p5 };
}

function resolveWorkoutLogMuscleTags(
  log: WorkoutLogEntry,
  videosByYtId: Map<string, FitnessVideo>,
  videoTagsMap?: Record<string, VideoTagRecord>
): { muscle_groups: NormalizedMuscleGroup[]; body_focus: VideoBodyFocus } {
  // 1. Multi-video session log: aggregate across constituent videos
  if (log.videos && log.videos.length > 1) {
    const muscles = new Set<NormalizedMuscleGroup>();
    const focusCounts = new Map<VideoBodyFocus, number>();
    for (const item of log.videos) {
      const matchedVideo = videosByYtId.get(item.youtubeVideoId);
      const tag =
        videoTagsMap?.[item.youtubeVideoId] ??
        (matchedVideo
          ? resolveVideoTags(matchedVideo, videoTagsMap)
          : tagVideoDeterministically({
              youtube_video_id: item.youtubeVideoId,
              title: item.title,
              channelTitle: item.channelTitle,
              category: item.category ?? log.category,
            }));
      for (const m of tag.muscle_groups) muscles.add(m);
      focusCounts.set(tag.body_focus, (focusCounts.get(tag.body_focus) ?? 0) + 1);
    }
    const nonMobility = Array.from(focusCounts.keys()).filter(
      (f) => f !== 'mobility' && f !== 'recovery'
    );
    const body_focus: VideoBodyFocus =
      nonMobility.length === 1
        ? nonMobility[0]
        : nonMobility.length === 0
          ? focusCounts.has('recovery') && !focusCounts.has('mobility')
            ? 'recovery'
            : 'mobility'
          : 'full_body';
    return {
      muscle_groups:
        muscles.size > 0 ? Array.from(muscles) : body_focus === 'recovery' ? [] : ['full_body'],
      body_focus,
    };
  }

  // 2. Single YouTube workout log: check videoTagsMap -> videosByYtId -> deterministic tagger
  if (log.youtubeVideoId) {
    const cached = videoTagsMap?.[log.youtubeVideoId];
    if (cached) {
      return {
        muscle_groups: cached.muscle_groups,
        body_focus: cached.body_focus,
      };
    }
    const matchedVideo = videosByYtId.get(log.youtubeVideoId);
    if (matchedVideo) {
      const resolved = resolveVideoTags(matchedVideo, videoTagsMap);
      return {
        muscle_groups: resolved.muscle_groups,
        body_focus: resolved.body_focus,
      };
    }
  }

  // 3. Fallback deterministic tagger on workout title & category
  const fallback = tagVideoDeterministically({
    youtube_video_id: log.youtubeVideoId ?? log.id,
    title: log.workoutTitle,
    description: log.notes,
    category: log.category,
  });
  return {
    muscle_groups: fallback.muscle_groups,
    body_focus: fallback.body_focus,
  };
}

/**
 * Selects 8–12 compact, balanced real workouts and curated sessions from Somatra's
 * library—including normalized `muscle_groups`, `body_focus`, and `equipment`—so
 * Gemini and the deterministic fallback can perform smart muscle-group rotation.
 */
export function buildCatalogCandidates(
  videos: FitnessVideo[],
  platformSessions: CuratedDailySession[],
  maxCandidates = 12,
  videoTagsMap?: Record<string, VideoTagRecord>
): DailyBriefCatalogCandidate[] {
  const cap = Math.max(2, Math.min(12, maxCandidates));
  const candidates: DailyBriefCatalogCandidate[] = [];
  const seenIds = new Set<string>();

  const pushCandidate = (item: DailyBriefCatalogCandidate) => {
    if (!item.id || !item.title || seenIds.has(item.id) || candidates.length >= cap) return;
    seenIds.add(item.id);
    candidates.push(item);
  };

  // 1. Include up to 4 curated daily sessions across balanced category groups
  const sessionCategoryOrder: WorkoutCategory[] = [
    'Strength',
    'HIIT',
    'Cardio',
    'Yoga',
    'Mobility',
    'Meditation',
  ];
  const orderedSessions = [...platformSessions].sort(
    (a, b) =>
      sessionCategoryOrder.indexOf(a.category) - sessionCategoryOrder.indexOf(b.category)
  );
  const sessionLimit = Math.min(4, Math.floor(cap / 3));
  for (const session of orderedSessions) {
    if (candidates.length >= sessionLimit) break;
    const agg = aggregateSessionVideoTags(session.videos, videoTagsMap);
    pushCandidate({
      id: session.id,
      type: 'session',
      title: session.title,
      category: session.category,
      durationMin: Math.max(1, Math.round(session.totalDurationSec / 60)),
      difficulty: session.difficulty,
      muscle_groups: agg.muscle_groups,
      body_focus: agg.body_focus,
      equipment: agg.equipment,
    });
  }

  // 2. Round-robin across categories from the video library so all intensity tiers & body focuses are represented
  const videoPool = videos.length > 0 ? videos : STARTER_YOUTUBE_CATALOG;
  const categoryOrder: WorkoutCategory[] = [
    'Strength',
    'HIIT',
    'Cardio',
    'Yoga',
    'Mobility',
    'Meditation',
  ];
  const buckets = new Map<WorkoutCategory, FitnessVideo[]>();
  for (const cat of categoryOrder) {
    buckets.set(
      cat,
      videoPool.filter((v) => v.category === cat)
    );
  }

  let round = 0;
  while (candidates.length < cap && round < 4) {
    let addedInRound = false;
    for (const cat of categoryOrder) {
      if (candidates.length >= cap) break;
      const list = buckets.get(cat) ?? [];
      const video = list[round];
      if (!video) continue;
      const before = candidates.length;
      const tags = resolveVideoTags(video, videoTagsMap);
      pushCandidate({
        id: video.id,
        type: 'workout',
        title: video.title,
        category: video.category,
        durationMin: Math.max(1, Math.round(video.durationSec / 60)),
        difficulty: video.difficulty,
        muscle_groups: tags.muscle_groups,
        body_focus: tags.body_focus,
        equipment: tags.equipment,
      });
      if (candidates.length > before) {
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
    round += 1;
  }

  // 3. Backfill from starter catalog if the active library was sparse (< 8 items)
  if (candidates.length < Math.min(8, cap)) {
    for (const video of STARTER_YOUTUBE_CATALOG) {
      if (candidates.length >= cap) break;
      const tags = resolveVideoTags(video, videoTagsMap);
      pushCandidate({
        id: video.id,
        type: 'workout',
        title: video.title,
        category: video.category,
        durationMin: Math.max(1, Math.round(video.durationSec / 60)),
        difficulty: video.difficulty,
        muscle_groups: tags.muscle_groups,
        body_focus: tags.body_focus,
        equipment: tags.equipment,
      });
    }
  }

  return candidates;
}

/**
 * Builds the strictly anonymized telemetry payload sent to the `daily-brief` Edge Function.
 * Never includes PII (name, email, user_id, birth date, or account identifiers).
 */
export function buildDailyBriefPayload(
  input: BuildDailyBriefPayloadInput
): DailyBriefTelemetryPayload {
  const briefDate = input.briefDate ?? getLocalDateKey();
  const yesterdayKey = shiftDateKey(briefDate, -1);
  const window48hStartKey = shiftDateKey(briefDate, -2);
  const windowStartKey = shiftDateKey(briefDate, -6);
  const targetDurationMin = input.sleepGoalMin ?? DEFAULT_SLEEP_GOAL_MIN;

  // Merge latest sleepTelemetry into wearable map for resolution when telemetry is active
  const mergedWearableSleep: Record<string, SleepSessionTelemetry> = {
    ...input.wearableSleepSessions,
  };
  if (input.hasTelemetry && input.sleepTelemetry && input.sleepTelemetry.sessionDate) {
    mergedWearableSleep[input.sleepTelemetry.sessionDate] = input.sleepTelemetry;
  }

  const resolvedSleep =
    resolveNightSleep(briefDate, mergedWearableSleep, input.manualSleepLogs, input.hasTelemetry) ??
    resolveNightSleep(
      yesterdayKey,
      mergedWearableSleep,
      input.manualSleepLogs,
      input.hasTelemetry
    ) ??
    (input.hasTelemetry && input.sleepTelemetry
      ? resolveNightSleep(
          input.sleepTelemetry.sessionDate,
          mergedWearableSleep,
          input.manualSleepLogs,
          true
        )
      : null);

  const sleepDebt = computeSleepDebt7d(
    mergedWearableSleep,
    input.manualSleepLogs,
    input.hasTelemetry,
    targetDurationMin
  );
  const circadian = computeCircadianConsistency(
    mergedWearableSleep,
    input.manualSleepLogs,
    input.hasTelemetry
  );

  const wearableHistory = input.hasTelemetry ? Object.values(mergedWearableSleep) : [];
  const diagnostics = deriveOvernightDiagnostics(resolvedSleep, {
    goalMin: targetDurationMin,
    sleepDebt,
    circadian,
    wearableHistory,
    vitalsSnapshot: input.hasTelemetry ? input.vitalsTelemetry : null,
    hasSensor: input.hasSensor,
  }).map((d) => ({
    title: d.title,
    severity: d.severity,
    metricValue: d.metricValue,
  }));

  // 7-day training load window [briefDate - 6d .. briefDate]
  const logs7d = input.workoutLogs.filter((log) => {
    const key = toLocalDateKeyFromIso(log.completedAt);
    return key >= windowStartKey && key <= briefDate;
  });

  const activeMinutes7d = Math.round(
    logs7d.reduce((acc, log) => acc + Math.max(0, log.durationSec), 0) / 60
  );
  const weeklyCalories7d = Math.round(
    logs7d.reduce((acc, log) => acc + Math.max(0, log.caloriesBurned ?? 0), 0)
  );
  const hrZones7d = aggregateWeightedHrZones(logs7d);

  const yesterdayLogs = logs7d
    .filter((log) => toLocalDateKeyFromIso(log.completedAt) === yesterdayKey)
    .sort((a, b) => b.durationSec - a.durationSec);
  const topYesterday = yesterdayLogs[0] ?? null;

  // Last-48h workouts enriched with normalized `muscle_groups` & `body_focus`
  const videosByYtId = new Map<string, FitnessVideo>();
  for (const v of STARTER_YOUTUBE_CATALOG) videosByYtId.set(v.youtubeVideoId, v);
  for (const v of input.videos) videosByYtId.set(v.youtubeVideoId, v);

  const recentWorkouts: DailyBriefRecentWorkout[] = logs7d
    .filter((log) => {
      const key = toLocalDateKeyFromIso(log.completedAt);
      return key >= window48hStartKey && key <= briefDate;
    })
    .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt))
    .slice(0, 6)
    .map((log) => {
      const date = toLocalDateKeyFromIso(log.completedAt);
      const daysAgo = Math.max(0, Math.min(2, diffDateKeysDays(briefDate, date)));
      const muscleInfo = resolveWorkoutLogMuscleTags(log, videosByYtId, input.videoTagsMap);
      return {
        date,
        daysAgo,
        category: log.category,
        durationMin: Math.max(1, Math.round(log.durationSec / 60)),
        rpe: Number.isFinite(log.rpe) ? log.rpe : null,
        body_focus: muscleInfo.body_focus,
        muscle_groups: muscleInfo.muscle_groups,
      };
    });

  // Optional wearable vitals vs baseline
  let vitals: DailyBriefTelemetryPayload['vitals'] = null;
  if (input.hasTelemetry && input.vitalsTelemetry) {
    const vt = input.vitalsTelemetry;
    const priorRestingHrs = wearableHistory
      .filter((s) => s.sessionDate !== resolvedSleep?.dateKey)
      .map((s) => (s.lowestHr > 0 ? s.lowestHr : s.avgHr))
      .filter((v) => v > 0);
    const restingHrBaseline =
      priorRestingHrs.length >= 2
        ? Math.round(priorRestingHrs.reduce((a, b) => a + b, 0) / priorRestingHrs.length)
        : null;

    const restingHr = vt.restingHr > 0 ? Math.round(vt.restingHr) : null;
    const hrvMs = vt.hrvMs > 0 ? Math.round(vt.hrvMs) : null;
    const hrvBaselineMs = vt.hrvBaselineMs > 0 ? Math.round(vt.hrvBaselineMs) : null;
    const readinessScore = vt.readinessScore > 0 ? Math.round(vt.readinessScore) : null;
    const strainScore = vt.strainScore > 0 ? Number(vt.strainScore.toFixed(1)) : null;

    if (
      restingHr !== null ||
      hrvMs !== null ||
      readinessScore !== null ||
      strainScore !== null
    ) {
      vitals = {
        restingHr,
        restingHrBaseline,
        hrvMs,
        hrvBaselineMs,
        readinessScore,
        strainScore,
      };
    }
  }

  return {
    briefDate,
    focuses: input.selectedGoals.map((g) => GOAL_LABELS[g] ?? g),
    sleep: {
      lastNightDurationMin: resolvedSleep ? Math.round(resolvedSleep.totalDurationMin) : null,
      targetDurationMin,
      sleepScore: resolvedSleep ? Math.round(resolvedSleep.score) : null,
      sleepDebt7dMin: sleepDebt ? Math.round(sleepDebt.balanceMin) : null,
      trackedNights7d: sleepDebt?.trackedDays ?? 0,
      circadianWindDownStart: circadian.ready ? circadian.windDownStartLabel : null,
      circadianWindDownEnd: circadian.ready ? circadian.windDownEndLabel : null,
      avgBedtime: circadian.ready ? circadian.avgBedtimeLabel : null,
      diagnostics,
    },
    training: {
      activeMinutes7d,
      weeklyCalories7d,
      workoutsCount7d: logs7d.length,
      hrZones7d,
      yesterdayWorkout: topYesterday
        ? {
            category: topYesterday.category,
            durationMin: Math.max(1, Math.round(topYesterday.durationSec / 60)),
            rpe: Number.isFinite(topYesterday.rpe) ? topYesterday.rpe : null,
          }
        : null,
      recentWorkouts,
    },
    vitals,
    catalogCandidates: buildCatalogCandidates(
      input.videos,
      input.todayPlatformSessions,
      12,
      input.videoTagsMap
    ),
  };
}

interface FatiguedMuscleProfile {
  fatiguedFocus: 'upper_body' | 'lower_body' | 'core' | null;
  fatiguedMuscles: Set<NormalizedMuscleGroup>;
  sourceLabel: string | null;
}

function deriveFatiguedMuscleProfile(
  recentWorkouts: DailyBriefRecentWorkout[]
): FatiguedMuscleProfile {
  const fatiguedMuscles = new Set<NormalizedMuscleGroup>();
  let fatiguedFocus: 'upper_body' | 'lower_body' | 'core' | null = null;
  let sourceLabel: string | null = null;

  // Prioritize yesterday's demanding workouts first, then other recent 48h demanding sessions
  const sorted = [...recentWorkouts].sort((a, b) => {
    const aIsYest = a.daysAgo === 1 ? 0 : 1;
    const bIsYest = b.daysAgo === 1 ? 0 : 1;
    return aIsYest - bIsYest || a.daysAgo - b.daysAgo || b.durationMin - a.durationMin;
  });

  for (const w of sorted) {
    const isDemanding =
      w.category === 'Strength' ||
      w.category === 'HIIT' ||
      w.category === 'Cardio' ||
      (w.rpe !== null && w.rpe >= 6);
    if (!isDemanding || w.body_focus === 'mobility' || w.body_focus === 'recovery') continue;

    for (const m of w.muscle_groups) {
      if (m !== 'full_body') fatiguedMuscles.add(m);
    }

    if (!fatiguedFocus) {
      if (w.body_focus === 'lower_body' || w.body_focus === 'upper_body' || w.body_focus === 'core') {
        fatiguedFocus = w.body_focus;
        sourceLabel = w.daysAgo === 1 ? 'yesterday' : 'recently';
      } else {
        const hasLower = w.muscle_groups.some((m) => LOWER_MUSCLE_SET.has(m));
        const hasUpper = w.muscle_groups.some((m) => UPPER_MUSCLE_SET.has(m));
        if (hasLower && !hasUpper) {
          fatiguedFocus = 'lower_body';
          sourceLabel = w.daysAgo === 1 ? 'yesterday' : 'recently';
        } else if (hasUpper && !hasLower) {
          fatiguedFocus = 'upper_body';
          sourceLabel = w.daysAgo === 1 ? 'yesterday' : 'recently';
        }
      }
    }
  }

  return { fatiguedFocus, fatiguedMuscles, sourceLabel };
}

function isHeavyOrModerateCandidate(candidate: DailyBriefCatalogCandidate): boolean {
  return (
    candidate.body_focus !== 'mobility' &&
    candidate.body_focus !== 'recovery' &&
    candidate.category !== 'Mobility' &&
    candidate.category !== 'Meditation' &&
    !(candidate.category === 'Yoga' && candidate.difficulty === 'Beginner')
  );
}

function scoreCandidateForRole(
  candidate: DailyBriefCatalogCandidate,
  tier: ReadinessTier,
  role: 'primary' | 'alternative',
  fatigue: FatiguedMuscleProfile
): number {
  const cat = candidate.category;
  const isRecoveryCat = cat === 'Yoga' || cat === 'Mobility' || cat === 'Meditation';
  const isPushCat = cat === 'HIIT' || cat === 'Strength';
  const isBalancedCat = cat === 'Cardio' || cat === 'Strength' || cat === 'Yoga';

  let score = 0;

  if (role === 'primary') {
    if (tier === 'recovery') {
      if (isRecoveryCat) score += 60;
      if (candidate.difficulty === 'Beginner') score += 20;
      if (candidate.durationMin <= 25) score += 10;
    } else if (tier === 'push') {
      if (isPushCat) score += 55;
      if (cat === 'Cardio') score += 35;
      if (candidate.difficulty === 'Advanced' || candidate.difficulty === 'Intermediate') {
        score += 20;
      }
      if (candidate.type === 'session') score += 8;
    } else {
      if (isBalancedCat) score += 50;
      if (candidate.difficulty === 'Intermediate' || candidate.difficulty === 'Beginner') {
        score += 15;
      }
      if (candidate.durationMin >= 15 && candidate.durationMin <= 35) score += 12;
    }
  } else {
    if (tier === 'recovery') {
      if (cat === 'Meditation' || cat === 'Mobility' || cat === 'Yoga') score += 60;
      if (candidate.durationMin <= 18) score += 20;
    } else {
      if (isRecoveryCat) score += 55;
      else if (cat === 'Cardio' && candidate.difficulty === 'Beginner') score += 35;
      if (candidate.durationMin <= 22) score += 15;
    }
  }

  // Muscle-group recovery rotation awareness (last 48h)
  if (fatigue.fatiguedFocus && isHeavyOrModerateCandidate(candidate)) {
    if (candidate.body_focus === fatigue.fatiguedFocus) {
      // Strongly avoid recommending heavy work on the exact same body focus back-to-back
      score -= 85;
    } else {
      const candidateSpecific = candidate.muscle_groups.filter((m) => m !== 'full_body');
      const overlappingCount = candidateSpecific.filter((m) => fatigue.fatiguedMuscles.has(m)).length;

      if (overlappingCount > 0 && candidate.body_focus !== 'full_body') {
        score -= 55;
      } else if (
        (fatigue.fatiguedFocus === 'lower_body' &&
          (candidate.body_focus === 'upper_body' || candidate.body_focus === 'core')) ||
        (fatigue.fatiguedFocus === 'upper_body' &&
          (candidate.body_focus === 'lower_body' || candidate.body_focus === 'core')) ||
        (fatigue.fatiguedFocus === 'core' &&
          (candidate.body_focus === 'upper_body' || candidate.body_focus === 'lower_body'))
      ) {
        // Smart complementary split bonus
        score += 42;
      }
    }
  } else if (fatigue.fatiguedFocus && candidate.body_focus === 'mobility') {
    score += 18;
  }

  return score;
}

export function determineDeterministicReadinessTier(
  payload: DailyBriefTelemetryPayload
): ReadinessTier {
  let score = 70;

  if (payload.vitals?.readinessScore !== null && payload.vitals?.readinessScore !== undefined) {
    score = payload.vitals.readinessScore;
  } else if (payload.sleep.sleepScore !== null) {
    score = payload.sleep.sleepScore;
  }

  const target = payload.sleep.targetDurationMin || DEFAULT_SLEEP_GOAL_MIN;
  if (payload.sleep.lastNightDurationMin !== null) {
    const delta = payload.sleep.lastNightDurationMin - target;
    if (delta <= -120) score -= 18;
    else if (delta <= -60) score -= 9;
    else if (delta >= 0) score += 6;
  }

  if (payload.sleep.sleepDebt7dMin !== null) {
    if (payload.sleep.sleepDebt7dMin <= -180) score -= 14;
    else if (payload.sleep.sleepDebt7dMin <= -90) score -= 7;
    else if (payload.sleep.sleepDebt7dMin >= 30) score += 5;
  }

  const elevatedCount = payload.sleep.diagnostics.filter((d) => d.severity === 'elevated').length;
  const watchCount = payload.sleep.diagnostics.filter((d) => d.severity === 'watch').length;
  score -= elevatedCount * 10 + Math.min(3, watchCount) * 4;

  if (
    payload.vitals?.hrvMs &&
    payload.vitals?.hrvBaselineMs &&
    payload.vitals.hrvBaselineMs > 0
  ) {
    const ratio = payload.vitals.hrvMs / payload.vitals.hrvBaselineMs;
    if (ratio < 0.85) score -= 10;
    else if (ratio >= 1.05) score += 7;
  }

  if (
    payload.vitals?.restingHr &&
    payload.vitals?.restingHrBaseline &&
    payload.vitals.restingHrBaseline > 0
  ) {
    const rhrDelta = payload.vitals.restingHr - payload.vitals.restingHrBaseline;
    if (rhrDelta >= 5) score -= 8;
    else if (rhrDelta <= -2) score += 4;
  }

  if (payload.training.yesterdayWorkout) {
    const yCat = payload.training.yesterdayWorkout.category;
    const yRpe = payload.training.yesterdayWorkout.rpe ?? 6;
    if (
      (yCat === 'HIIT' || yCat === 'Strength') &&
      yRpe >= 8 &&
      payload.training.yesterdayWorkout.durationMin >= 30
    ) {
      score -= 6;
    }
  }

  if (score >= 78) return 'push';
  if (score >= 58) return 'moderate';
  return 'recovery';
}

function buildSmartSplitReason(
  pick: DailyBriefCatalogCandidate,
  fatigue: FatiguedMuscleProfile
): string | null {
  if (!fatigue.fatiguedFocus) return null;
  if (pick.body_focus === fatigue.fatiguedFocus) return null;

  const prevLabel = formatBodyFocusLabel(fatigue.fatiguedFocus).toLowerCase();
  const nextLabel = formatBodyFocusLabel(pick.body_focus).toLowerCase();
  const when = fatigue.sourceLabel ?? 'recently';

  if (pick.body_focus === 'mobility') {
    return `Gives your ${prevLabel} muscles a recovery window after training them ${when} with gentle ${pick.durationMin}-minute ${pick.category.toLowerCase()} work.`;
  }
  return `Smart split: gives your ${prevLabel} a recovery break after training it ${when} while targeting ${nextLabel} ${pick.category.toLowerCase()} today.`;
}

function pickDeterministicWorkouts(
  payload: DailyBriefTelemetryPayload,
  tier: ReadinessTier
): DailyBriefRecommendedWorkout[] {
  const candidates = payload.catalogCandidates;
  if (candidates.length === 0) return [];

  const fatigue = deriveFatiguedMuscleProfile(payload.training.recentWorkouts ?? []);

  const primarySorted = [...candidates].sort(
    (a, b) =>
      scoreCandidateForRole(b, tier, 'primary', fatigue) -
      scoreCandidateForRole(a, tier, 'primary', fatigue)
  );
  const primary = primarySorted[0];

  const remaining = candidates.filter((c) => c.id !== primary.id);
  const altSorted = [...remaining].sort((a, b) => {
    const diffBoostA = a.category !== primary.category ? 12 : 0;
    const diffBoostB = b.category !== primary.category ? 12 : 0;
    return (
      scoreCandidateForRole(b, tier, 'alternative', fatigue) +
      diffBoostB -
      (scoreCandidateForRole(a, tier, 'alternative', fatigue) + diffBoostA)
    );
  });
  const alternative = altSorted[0];

  const sleepStr =
    payload.sleep.lastNightDurationMin !== null
      ? formatMinutesToHm(payload.sleep.lastNightDurationMin)
      : 'your current recovery baseline';

  const smartPrimaryReason = buildSmartSplitReason(primary, fatigue);
  const primaryReason =
    smartPrimaryReason ??
    (tier === 'recovery'
      ? `Matches today's recovery priority after ${sleepStr} of sleep with low-strain ${primary.category.toLowerCase()} movement.`
      : tier === 'push'
        ? `Capitalizes on your strong readiness and ${payload.training.activeMinutes7d} active minutes this week with focused ${primary.category.toLowerCase()} work.`
        : `Balances your ${payload.training.activeMinutes7d} weekly active minutes and ${sleepStr} of sleep with controlled ${primary.category.toLowerCase()} volume.`);

  const picks: DailyBriefRecommendedWorkout[] = [
    {
      id: primary.id,
      type: primary.type,
      title: primary.title,
      reason: primaryReason,
    },
  ];

  if (alternative) {
    const smartAltReason =
      alternative.body_focus === 'mobility' && fatigue.fatiguedFocus
        ? `A lighter ${alternative.durationMin}-minute ${alternative.category.toLowerCase()} option to flush out ${formatBodyFocusLabel(fatigue.fatiguedFocus).toLowerCase()} soreness and support tonight's sleep target.`
        : null;
    const altReason =
      smartAltReason ??
      (tier === 'recovery'
        ? `A gentle ${alternative.durationMin}-minute ${alternative.category.toLowerCase()} alternative to release tension and support tonight's sleep target.`
        : `A lighter ${alternative.durationMin}-minute ${alternative.category.toLowerCase()} option if energy dips or you want an active mobility swap.`);
    picks.push({
      id: alternative.id,
      type: alternative.type,
      title: alternative.title,
      reason: altReason,
    });
  }

  return picks;
}

/**
 * Generates a clean deterministic Morning Readiness Brief from anonymized telemetry +
 * real catalog candidates (with muscle-group recovery rotation). Used in Demo Mode,
 * unauthenticated views, and as a resilient fallback whenever Gemini is unavailable.
 */
export function generateDeterministicDailyBrief(
  payload: DailyBriefTelemetryPayload
): DailyBriefRecord {
  const tier = determineDeterministicReadinessTier(payload);
  const targetLabel = formatMinutesToHm(payload.sleep.targetDurationMin || DEFAULT_SLEEP_GOAL_MIN);
  const sleepLabel =
    payload.sleep.lastNightDurationMin !== null
      ? formatMinutesToHm(payload.sleep.lastNightDurationMin)
      : null;
  const debtMin = payload.sleep.sleepDebt7dMin;
  const windDownLabel =
    payload.sleep.circadianWindDownStart && payload.sleep.circadianWindDownEnd
      ? `${payload.sleep.circadianWindDownStart}–${payload.sleep.circadianWindDownEnd}`
      : payload.sleep.circadianWindDownStart ?? '45 minutes before bed';

  const headline =
    tier === 'push'
      ? 'Primed for High-Quality Output Today'
      : tier === 'moderate'
        ? 'Steady Aerobic & Skill-Building Window'
        : 'Prioritize Recovery & Gentle Mobility';

  const sleepSentence = sleepLabel
    ? `You logged ${sleepLabel} of sleep against your ${targetLabel} target${
        debtMin !== null && debtMin < -30
          ? `, with ${formatMinutesToHm(Math.abs(debtMin))} of 7-day sleep debt still on the books`
          : debtMin !== null && debtMin >= 30
            ? `, keeping a ${formatMinutesToHm(debtMin)} weekly sleep buffer`
            : ''
      }.`
    : `No overnight sleep log is recorded yet against your ${targetLabel} target, so today's pacing leans on your recent training rhythm.`;

  const trainingSentence = `Over the last 7 days you accumulated ${payload.training.activeMinutes7d} active minutes and ${payload.training.weeklyCalories7d.toLocaleString()} kcal across ${payload.training.workoutsCount7d} logged ${
    payload.training.workoutsCount7d === 1 ? 'session' : 'sessions'
  }${
    payload.training.yesterdayWorkout
      ? `, including yesterday's ${payload.training.yesterdayWorkout.durationMin}-minute ${payload.training.yesterdayWorkout.category} workout`
      : ''
  }.`;

  const vitalsClause =
    payload.vitals?.hrvMs && payload.vitals?.hrvBaselineMs
      ? ` Wearable HRV sits at ${payload.vitals.hrvMs} ms versus your ${payload.vitals.hrvBaselineMs} ms baseline${
          payload.vitals.restingHr ? ` with a ${payload.vitals.restingHr} bpm resting heart rate` : ''
        }.`
      : '';

  const rationaleSentence =
    tier === 'push'
      ? 'Your recovery signals support challenging intervals or progressive resistance work while keeping warm-up and cool-down crisp.'
      : tier === 'moderate'
        ? 'A controlled Zone 2–3 effort or technique-focused strength block builds fitness today without digging a deeper recovery hole.'
        : 'Dialing intensity down to Zone 1–2 movement and mobility helps your body absorb recent training strain and rebound stronger tomorrow.';

  const summary = `${sleepSentence} ${trainingSentence}${vitalsClause} ${rationaleSentence}`;

  const dayPlan: DailyBriefDayPlan =
    tier === 'push'
      ? {
          morning:
            'Hydrate with 500 ml of water plus electrolytes and get 10 minutes of natural daylight to lock in morning alertness.',
          training:
            'Aim for a focused 25–40 minute session reaching Zone 3–4 (RPE 7–8), bookended by a thorough 5-minute warm-up and cool-down.',
          evening: `Begin your wind-down around ${windDownLabel} and dim screens early so you protect your full ${targetLabel} sleep target after today's higher output.`,
        }
      : tier === 'moderate'
        ? {
            morning:
              'Start with water, light movement, and a steady caffeine cutoff at least 8 hours before bedtime to keep energy even.',
            training:
              'Keep effort controlled in Zone 2–3 (RPE 5–7) for 20–30 minutes, prioritizing clean movement quality over chasing max heart rate.',
            evening: `Anchor your evening routine near ${windDownLabel} and keep the room cool to hit your ${targetLabel} sleep goal tonight.`,
          }
        : {
            morning:
              'Ease in with hydration, natural light, and 5 minutes of gentle mobility or slow nasal breathing before tackling heavy tasks.',
            training:
              'Stay in Zone 1–2 active recovery (RPE 3–4) with yoga, stretching, or an easy walk to promote circulation without adding strain.',
            evening: `Protect an earlier wind-down window near ${windDownLabel} so you can close the gap toward your ${targetLabel} sleep target tonight.`,
          };

  return {
    briefDate: payload.briefDate,
    readinessTier: tier,
    headline,
    summary,
    dayPlan,
    recommendedWorkouts: pickDeterministicWorkouts(payload, tier),
    modelUsed: 'deterministic-fallback',
    source: 'fallback',
  };
}

function buildCacheKey(briefDate: string, userId?: string | null): string {
  const scope = userId ? userId : 'guest';
  return `${STORAGE_KEY_PREFIX}:${scope}:${briefDate}`;
}

export function getCachedDailyBrief(
  briefDate: string,
  userId?: string | null
): DailyBriefRecord | null {
  const key = buildCacheKey(briefDate, userId);
  const mem = memoryBriefCache.get(key);
  if (mem) return mem;

  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DailyBriefRecord;
    if (
      parsed &&
      parsed.briefDate === briefDate &&
      typeof parsed.headline === 'string' &&
      typeof parsed.summary === 'string' &&
      parsed.dayPlan &&
      Array.isArray(parsed.recommendedWorkouts)
    ) {
      memoryBriefCache.set(key, parsed);
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveCachedDailyBrief(
  brief: DailyBriefRecord,
  userId?: string | null,
  persistToStorage = true
): void {
  const key = buildCacheKey(brief.briefDate, userId);
  memoryBriefCache.set(key, brief);

  if (!persistToStorage) return;
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(brief));
  } catch {
    // ignore storage quota errors
  }
}

export function clearDailyBriefCacheForTests(): void {
  memoryBriefCache.clear();
  inFlightRequests.clear();
}

interface RawEdgeBriefResponse {
  brief?: {
    id?: string;
    brief_date?: string;
    readiness_tier?: string;
    headline?: string;
    summary?: string;
    day_plan?: { morning?: string; training?: string; evening?: string };
    recommended_workouts?: Array<{
      id?: string;
      type?: string;
      title?: string;
      reason?: string;
    }>;
    model_used?: string | null;
    created_at?: string;
  };
  cached?: boolean;
  source?: 'ai' | 'cache' | 'fallback';
}

function normalizeEdgeBriefResponse(
  raw: RawEdgeBriefResponse | null,
  payload: DailyBriefTelemetryPayload
): DailyBriefRecord | null {
  const b = raw?.brief;
  if (!b) return null;

  const tier = b.readiness_tier;
  if (tier !== 'recovery' && tier !== 'moderate' && tier !== 'push') {
    return null;
  }
  if (!b.headline || !b.summary || !b.day_plan?.morning || !b.day_plan?.training || !b.day_plan?.evening) {
    return null;
  }

  const candidateMap = new Map(payload.catalogCandidates.map((c) => [c.id, c]));
  const recs: DailyBriefRecommendedWorkout[] = [];
  const seen = new Set<string>();
  for (const item of b.recommended_workouts ?? []) {
    if (!item?.id || seen.has(item.id)) continue;
    const matched = candidateMap.get(item.id);
    if (!matched) continue;
    seen.add(item.id);
    recs.push({
      id: matched.id,
      type: matched.type,
      title: matched.title,
      reason:
        item.reason?.trim() ||
        `Aligned with today's ${formatReadinessTierLabel(tier).toLowerCase()} plan.`,
    });
  }

  const fallbackRecs = recs.length >= 2 ? recs : pickDeterministicWorkouts(payload, tier);
  const finalRecs =
    recs.length >= 2
      ? recs.slice(0, 2)
      : [
          ...recs,
          ...fallbackRecs.filter((f) => !seen.has(f.id)),
        ].slice(0, 2);

  return {
    id: b.id,
    briefDate: b.brief_date || payload.briefDate,
    readinessTier: tier,
    headline: b.headline,
    summary: b.summary,
    dayPlan: {
      morning: b.day_plan.morning,
      training: b.day_plan.training,
      evening: b.day_plan.evening,
    },
    recommendedWorkouts: finalRecs,
    modelUsed: b.model_used ?? null,
    createdAt: b.created_at,
    source: raw?.source ?? (raw?.cached ? 'cache' : 'ai'),
  };
}

/**
 * Fetches today's AI Morning Readiness Brief via the `daily-brief` Edge Function
 * (caching by `YYYY-MM-DD` in memory & localStorage so tab switching never re-triggers),
 * or returns the deterministic local brief in Demo Mode / unauthenticated Pro preview.
 *
 * Strictly gated on `options.isPro`: free users never trigger `daily-brief` calls and
 * immediately receive `null`.
 */
export async function fetchDailyBrief(
  payload: DailyBriefTelemetryPayload,
  options: {
    isPro: boolean;
    isAuthenticated: boolean;
    isDemoMode: boolean;
    userId?: string | null;
  }
): Promise<DailyBriefRecord | null> {
  if (!options.isPro) {
    return null;
  }

  if (options.isDemoMode || !options.isAuthenticated || !options.userId) {
    return generateDeterministicDailyBrief(payload);
  }

  const cached = getCachedDailyBrief(payload.briefDate, options.userId);
  if (cached) {
    return cached;
  }

  const key = buildCacheKey(payload.briefDate, options.userId);
  const pending = inFlightRequests.get(key);
  if (pending) {
    return pending;
  }

  const requestPromise = (async (): Promise<DailyBriefRecord | null> => {
    try {
      const supabase = getEcosystemClient();
      if (!supabase) {
        const fb = generateDeterministicDailyBrief(payload);
        saveCachedDailyBrief(fb, options.userId, false);
        return fb;
      }

      const session = await getSession();
      if (!session?.access_token) {
        const fb = generateDeterministicDailyBrief(payload);
        saveCachedDailyBrief(fb, options.userId, false);
        return fb;
      }

      const { data, error } = await supabase.functions.invoke<
        RawEdgeBriefResponse & { error?: string }
      >('daily-brief', {
        body: payload,
      });

      if (data?.error === 'pro_required') {
        return null;
      }

      if (error) {
        const status = (error as { context?: { status?: number } })?.context?.status;
        if (status === 403 || /pro_required/i.test(error.message ?? '')) {
          return null;
        }
        console.warn('[DailyBrief] Edge Function invocation failed:', error.message);
        const fb = generateDeterministicDailyBrief(payload);
        saveCachedDailyBrief(fb, options.userId, false);
        return fb;
      }

      if (!data) {
        const fb = generateDeterministicDailyBrief(payload);
        saveCachedDailyBrief(fb, options.userId, false);
        return fb;
      }

      const normalized = normalizeEdgeBriefResponse(data, payload);
      if (!normalized) {
        const fb = generateDeterministicDailyBrief(payload);
        saveCachedDailyBrief(fb, options.userId, false);
        return fb;
      }

      // Only persist real AI/DB-cached briefs to localStorage; keep fallback in memory for this session only
      const shouldPersist = normalized.source === 'ai' || normalized.source === 'cache';
      saveCachedDailyBrief(normalized, options.userId, shouldPersist);
      return normalized;
    } catch (err) {
      console.warn(
        '[DailyBrief] Falling back to deterministic brief:',
        err instanceof Error ? err.message : String(err)
      );
      const fb = generateDeterministicDailyBrief(payload);
      saveCachedDailyBrief(fb, options.userId, false);
      return fb;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, requestPromise);
  return requestPromise;
}
