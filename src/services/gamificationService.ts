import { getEcosystemClient, getSession } from '../lib/ecosystem';
import type {
  DailyWellnessSnapshot,
  HrZoneDistribution,
  SleepSessionTelemetry,
  WorkoutLogEntry,
  WorkoutSourceType,
} from '../types/somatra';

// ============================================================================
// TYPES
// ============================================================================

export type LeagueTierId = 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Obsidian';

export interface LeagueTierMeta {
  id: LeagueTierId;
  displayName: string;
  sortOrder: number;
  accentHex: string;
  secondaryHex: string;
  promotePct: number;
  demotePct: number;
  maxCohortSize: number;
  description: string;
  perkLabel: string;
}

export interface LeaderboardMember {
  userId: string;
  username: string;
  initials: string;
  avatarUrl?: string | null;
  weeklyXp: number;
  activeMinutes: number;
  workoutsCount: number;
  tier: LeagueTierId;
  obsidianCrowns: number;
  isCurrentUser: boolean;
  rank: number;
}

export interface LeagueCohortSnapshot {
  cohortId: string;
  weekStartDate: string;
  tier: LeagueTierId;
  cohortNumber: number;
  maxMembers: number;
  memberCount: number;
  promotePct: number;
  demotePct: number;
  members: LeaderboardMember[];
  source: 'supabase' | 'local';
}

export type AchievementCategory =
  | 'Consistency'
  | 'Volume & Training'
  | 'Freestyle Track'
  | 'Intensity & Recovery'
  | 'Leagues & Social';

export type AchievementRarity = 'common' | 'rare' | 'epic' | 'legendary';

export type AchievementIconKey =
  | 'sparkles'
  | 'flame'
  | 'shield'
  | 'sun'
  | 'calendar'
  | 'award'
  | 'medal'
  | 'crown'
  | 'clock'
  | 'compass'
  | 'activity'
  | 'dumbbell'
  | 'footprints'
  | 'wind'
  | 'zap'
  | 'moon'
  | 'droplets'
  | 'users'
  | 'trending'
  | 'gem';

export interface AchievementItem {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  targetValue: number;
  unitLabel: string;
  xpReward: number;
  rarity: AchievementRarity;
  iconKey: AchievementIconKey;
  sortOrder: number;
  progressValue: number;
  unlockedAt: string | null;
  unlocked: boolean;
  progressPct: number;
}

export interface AthleteSearchResult {
  userId: string;
  username: string;
  friendCode: string;
  currentTier: LeagueTierId;
  avatarUrl?: string | null;
}

export interface FriendRequestItem {
  id: string;
  direction: 'incoming' | 'outgoing';
  otherUserId: string;
  username: string;
  friendCode: string;
  tier: LeagueTierId;
  createdAt: string;
}

export interface GamificationProfile {
  username: string;
  friendCode: string;
  totalXp: number;
  weeklyXp: number;
  dailyWorkoutXpEarned: number;
  dailyWorkoutXpCap: number;
  currentTier: LeagueTierId;
  obsidianCrowns: number;
  level: number;
}

export interface WorkoutXpInput {
  durationSec: number;
  sourceType: WorkoutSourceType;
  avgHr: number | null;
  hrZones: HrZoneDistribution | null;
  streakDays: number;
}

export interface WorkoutXpBreakdown {
  activeMinutes: number;
  baseXp: number;
  completionBonus: number;
  intensityMultiplier: number;
  intensityLabel: string;
  streakMultiplier: number;
  rawXp: number;
}

// ============================================================================
// CONSTANTS & SEEDED CATALOGS (Matches 008_somatra_gamification SQL)
// ============================================================================

export const WORKOUT_BASE_XP_PER_MIN = 5;
export const WORKOUT_BASE_XP_CAP = 450;
export const DAILY_WORKOUT_XP_CAP = 1000;
export const MAX_COHORT_SIZE = 100;

export const LEAGUE_TIERS_CATALOG: LeagueTierMeta[] = [
  {
    id: 'Bronze',
    displayName: 'Bronze',
    sortOrder: 1,
    accentHex: '#CD7F32',
    secondaryHex: '#92400E',
    promotePct: 20,
    demotePct: 0,
    maxCohortSize: 100,
    description: 'Starter division for building your weekly rhythm. Zero demotion risk.',
    perkLabel: 'No demotion · Top 20% promote',
  },
  {
    id: 'Silver',
    displayName: 'Silver',
    sortOrder: 2,
    accentHex: '#CBD5E1',
    secondaryHex: '#64748B',
    promotePct: 20,
    demotePct: 15,
    maxCohortSize: 100,
    description: 'Consistent athletes locking in multi-session training weeks.',
    perkLabel: 'Top 20% promote · Bottom 15% demote',
  },
  {
    id: 'Gold',
    displayName: 'Gold',
    sortOrder: 3,
    accentHex: '#F59E0B',
    secondaryHex: '#B45309',
    promotePct: 20,
    demotePct: 15,
    maxCohortSize: 100,
    description: 'Dedicated competitors pushing volume, intensity, and streaks.',
    perkLabel: 'Top 20% promote · Bottom 15% demote',
  },
  {
    id: 'Platinum',
    displayName: 'Platinum',
    sortOrder: 4,
    accentHex: '#38BDF8',
    secondaryHex: '#0284C7',
    promotePct: 20,
    demotePct: 15,
    maxCohortSize: 100,
    description: 'High-output performers competing for the apex division.',
    perkLabel: 'Top 20% promote · Bottom 15% demote',
  },
  {
    id: 'Obsidian',
    displayName: 'Obsidian',
    sortOrder: 5,
    accentHex: '#EF233C',
    secondaryHex: '#9F1239',
    promotePct: 0,
    demotePct: 15,
    maxCohortSize: 100,
    description: 'Apex division. Top 10 athletes earn a permanent weekly Obsidian Crown.',
    perkLabel: 'Top 10 earn Obsidian Crown · Bottom 15% demote',
  },
];

export const ACHIEVEMENTS_CATALOG: Array<Omit<AchievementItem, 'progressValue' | 'unlockedAt' | 'unlocked' | 'progressPct'>> = [
  // Consistency (6)
  { id: 'first_spark', title: 'First Spark', description: 'Complete your very first Somatra workout.', category: 'Consistency', targetValue: 1, unitLabel: 'workout', xpReward: 50, rarity: 'common', iconKey: 'sparkles', sortOrder: 10 },
  { id: 'streak_3', title: '3-Day Momentum', description: 'Train 3 consecutive days in a row.', category: 'Consistency', targetValue: 3, unitLabel: 'days', xpReward: 100, rarity: 'common', iconKey: 'flame', sortOrder: 20 },
  { id: 'streak_7', title: '7-Day Streak', description: 'Maintain a 7-day consecutive training streak.', category: 'Consistency', targetValue: 7, unitLabel: 'days', xpReward: 200, rarity: 'rare', iconKey: 'flame', sortOrder: 30 },
  { id: 'streak_30', title: '30-Day Iron Habit', description: 'Stay consistent for 30 consecutive training days.', category: 'Consistency', targetValue: 30, unitLabel: 'days', xpReward: 500, rarity: 'epic', iconKey: 'shield', sortOrder: 40 },
  { id: 'early_riser', title: 'Early Riser', description: 'Complete 3 workouts before 8:00 AM.', category: 'Consistency', targetValue: 3, unitLabel: 'AM logs', xpReward: 150, rarity: 'rare', iconKey: 'sun', sortOrder: 50 },
  { id: 'weekend_warrior', title: 'Weekend Warrior', description: 'Log workouts on both Saturday and Sunday in the same week.', category: 'Consistency', targetValue: 2, unitLabel: 'days', xpReward: 150, rarity: 'rare', iconKey: 'calendar', sortOrder: 60 },

  // Volume & Training (5)
  { id: 'workouts_10', title: '10 Workouts Completed', description: 'Log 10 total workouts across Guided or Track sessions.', category: 'Volume & Training', targetValue: 10, unitLabel: 'workouts', xpReward: 150, rarity: 'common', iconKey: 'award', sortOrder: 70 },
  { id: 'workouts_50', title: '50 Workouts Completed', description: 'Reach 50 completed workouts in your training log.', category: 'Volume & Training', targetValue: 50, unitLabel: 'workouts', xpReward: 400, rarity: 'epic', iconKey: 'medal', sortOrder: 80 },
  { id: 'century_club', title: 'Century Club', description: 'Join the elite with 100 completed workouts.', category: 'Volume & Training', targetValue: 100, unitLabel: 'workouts', xpReward: 1000, rarity: 'legendary', iconKey: 'crown', sortOrder: 90 },
  { id: 'hour_of_power', title: 'Hour of Power', description: 'Accumulate 60+ active workout minutes in a single day.', category: 'Volume & Training', targetValue: 60, unitLabel: 'min/day', xpReward: 150, rarity: 'rare', iconKey: 'clock', sortOrder: 100 },
  { id: 'well_rounded', title: 'Well-Rounded', description: 'Complete Strength, HIIT, Yoga, and Mobility workouts.', category: 'Volume & Training', targetValue: 4, unitLabel: 'styles', xpReward: 250, rarity: 'rare', iconKey: 'compass', sortOrder: 110 },

  // Freestyle Track (4)
  { id: 'off_the_script', title: 'Off the Script', description: 'Complete your first Freestyle Track session.', category: 'Freestyle Track', targetValue: 1, unitLabel: 'session', xpReward: 75, rarity: 'common', iconKey: 'activity', sortOrder: 120 },
  { id: 'gym_regular', title: 'Gym Regular', description: 'Log 10 Strength or Gym training sessions.', category: 'Freestyle Track', targetValue: 10, unitLabel: 'sessions', xpReward: 250, rarity: 'rare', iconKey: 'dumbbell', sortOrder: 130 },
  { id: 'road_runner', title: 'Road Runner', description: 'Complete 5 Outdoor Run or Running Track sessions.', category: 'Freestyle Track', targetValue: 5, unitLabel: 'runs', xpReward: 200, rarity: 'rare', iconKey: 'footprints', sortOrder: 140 },
  { id: 'still_mind', title: 'Still Mind', description: 'Complete 5 Meditation or Yoga sessions.', category: 'Freestyle Track', targetValue: 5, unitLabel: 'sessions', xpReward: 150, rarity: 'rare', iconKey: 'wind', sortOrder: 150 },

  // Intensity & Recovery (3)
  { id: 'zone4_finisher', title: 'Zone 4 Finisher', description: 'Spend 10+ minutes in Heart Rate Zone 4 or 5 in one session.', category: 'Intensity & Recovery', targetValue: 10, unitLabel: 'Z4/5 min', xpReward: 200, rarity: 'rare', iconKey: 'zap', sortOrder: 160 },
  { id: 'sleep_architect', title: 'Sleep Architect', description: 'Record 3 nights with an 85+ Sleep Score.', category: 'Intensity & Recovery', targetValue: 3, unitLabel: 'nights', xpReward: 250, rarity: 'epic', iconKey: 'moon', sortOrder: 170 },
  { id: 'hydration_streak', title: 'Hydration Streak', description: 'Hit your daily hydration goal on 5 different days.', category: 'Intensity & Recovery', targetValue: 5, unitLabel: 'days', xpReward: 150, rarity: 'rare', iconKey: 'droplets', sortOrder: 180 },

  // Leagues & Social (3)
  { id: 'social_butterfly', title: 'Social Butterfly', description: 'Connect with your first friend on Somatra.', category: 'Leagues & Social', targetValue: 1, unitLabel: 'friend', xpReward: 100, rarity: 'common', iconKey: 'users', sortOrder: 190 },
  { id: 'moving_up', title: 'Moving Up', description: 'Earn a weekly League promotion to a higher tier.', category: 'Leagues & Social', targetValue: 1, unitLabel: 'promotion', xpReward: 300, rarity: 'epic', iconKey: 'trending', sortOrder: 200 },
  { id: 'obsidian_elite', title: 'Obsidian Elite', description: 'Reach the apex Obsidian League tier.', category: 'Leagues & Social', targetValue: 1, unitLabel: 'tier', xpReward: 1000, rarity: 'legendary', iconKey: 'gem', sortOrder: 210 },
];

// ============================================================================
// PURE XP & LEAGUE MATH (Mirrors Postgres `008_somatra_gamification` triggers)
// ============================================================================

export function getStreakMultiplier(streakDays: number): number {
  if (streakDays >= 30) return 1.5;
  if (streakDays >= 14) return 1.3;
  if (streakDays >= 7) return 1.2;
  if (streakDays >= 3) return 1.1;
  return 1.0;
}

export function calculateWorkoutXp(input: WorkoutXpInput): WorkoutXpBreakdown {
  const activeMinutes = Math.max(0, Math.floor((input.durationSec || 0) / 60));
  const baseXp = Math.min(WORKOUT_BASE_XP_CAP, activeMinutes * WORKOUT_BASE_XP_PER_MIN);

  let completionBonus = 0;
  if (input.sourceType === 'session') {
    completionBonus = 50;
  } else if (input.sourceType === 'freestyle') {
    completionBonus = input.durationSec >= 300 ? 20 : 0;
  } else {
    completionBonus = 25;
  }

  let intensityMultiplier = 1.0;
  let intensityLabel = 'Standard';
  if (input.avgHr != null) {
    const z3 = input.hrZones?.z3 ?? 0;
    const z45 = (input.hrZones?.z4 ?? 0) + (input.hrZones?.z5 ?? 0);
    if (input.avgHr >= 150 || z45 >= 35) {
      intensityMultiplier = 1.3;
      intensityLabel = 'Vigorous (+30%)';
    } else if (input.avgHr >= 125 || z3 >= 30) {
      intensityMultiplier = 1.15;
      intensityLabel = 'Moderate (+15%)';
    }
  }

  const streakMultiplier = getStreakMultiplier(Math.max(1, input.streakDays));
  const rawXp = Math.max(
    0,
    Math.round((baseXp + completionBonus) * intensityMultiplier * streakMultiplier)
  );

  return {
    activeMinutes,
    baseXp,
    completionBonus,
    intensityMultiplier,
    intensityLabel,
    streakMultiplier,
    rawXp,
  };
}

/**
 * Applies the 1,000 XP/day workout cap guardrail across a list of workout logs.
 * Achievement XP is tracked separately and excluded from the daily workout cap.
 */
export function computeCappedWorkoutXpTotals(
  logs: WorkoutLogEntry[],
  streakDays: number,
  weekStartDate: string
): {
  totalWorkoutXp: number;
  weeklyWorkoutXp: number;
  todayWorkoutXp: number;
  weeklyActiveMinutes: number;
  weeklyWorkoutsCount: number;
} {
  const todayKey = new Date().toISOString().slice(0, 10);
  const dailyBucket: Record<string, number> = {};
  let totalWorkoutXp = 0;
  let weeklyWorkoutXp = 0;
  let todayWorkoutXp = 0;
  let weeklyActiveMinutes = 0;
  let weeklyWorkoutsCount = 0;

  // Process oldest-first so daily cap applies chronologically
  const sorted = [...logs].sort(
    (a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt)
  );

  for (const log of sorted) {
    const dateKey = (log.completedAt || new Date().toISOString()).slice(0, 10);
    const sourceType: WorkoutSourceType =
      log.sourceType ??
      (log.source === 'youtube' || log.youtubeVideoId
        ? log.videos && log.videos.length > 1
          ? 'session'
          : 'youtube'
        : 'freestyle');

    const breakdown = calculateWorkoutXp({
      durationSec: log.durationSec,
      sourceType,
      avgHr: log.avgHr,
      hrZones: log.hrZones,
      streakDays,
    });

    const alreadyToday = dailyBucket[dateKey] ?? 0;
    const awarded = Math.max(0, Math.min(breakdown.rawXp, DAILY_WORKOUT_XP_CAP - alreadyToday));
    dailyBucket[dateKey] = alreadyToday + awarded;

    totalWorkoutXp += awarded;
    if (dateKey === todayKey) {
      todayWorkoutXp += awarded;
    }
    if (dateKey >= weekStartDate) {
      weeklyWorkoutXp += awarded;
      weeklyActiveMinutes += Math.max(1, Math.round(log.durationSec / 60));
      weeklyWorkoutsCount += 1;
    }
  }

  return {
    totalWorkoutXp,
    weeklyWorkoutXp,
    todayWorkoutXp,
    weeklyActiveMinutes,
    weeklyWorkoutsCount,
  };
}

export function getCurrentWeekStartUtc(now: Date = new Date()): string {
  const utcDay = now.getUTCDay(); // 0 = Sun, 1 = Mon, ...
  const diffToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  const monday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + diffToMonday)
  );
  return monday.toISOString().slice(0, 10);
}

export function computeZoneCutoffs(
  totalMembers: number,
  tier: LeagueTierId
): { promoteCutoffRank: number; demoteStartRank: number; obsidianCrownCutoffRank: number } {
  const tierMeta = LEAGUE_TIERS_CATALOG.find((t) => t.id === tier) ?? LEAGUE_TIERS_CATALOG[0];

  let promoteCutoffRank = 0;
  if (tierMeta.promotePct > 0 && totalMembers > 0) {
    promoteCutoffRank =
      totalMembers >= 4
        ? Math.min(totalMembers - 1, Math.max(3, Math.ceil(totalMembers * (tierMeta.promotePct / 100))))
        : Math.ceil(totalMembers * (tierMeta.promotePct / 100));
  }

  let demoteStartRank = totalMembers + 1;
  if (tierMeta.demotePct > 0 && totalMembers >= 5) {
    const demoteCount = Math.max(1, Math.floor(totalMembers * (tierMeta.demotePct / 100)));
    demoteStartRank = totalMembers - demoteCount + 1;
  }

  const obsidianCrownCutoffRank = tier === 'Obsidian' ? Math.min(10, totalMembers) : 0;

  return { promoteCutoffRank, demoteStartRank, obsidianCrownCutoffRank };
}

export function getInitials(name: string): string {
  const cleaned = name.trim().replace(/^@/, '');
  if (!cleaned) return 'AT';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

// ============================================================================
// LOCAL ACHIEVEMENT EVALUATOR (Offline / Demo Fallback)
// ============================================================================

export function evaluateLocalAchievements(params: {
  workoutLogs: WorkoutLogEntry[];
  streakDays: number;
  sleepTelemetry: SleepSessionTelemetry | null;
  dailyWellness: DailyWellnessSnapshot | null;
  acceptedFriendsCount: number;
  currentTier: LeagueTierId;
}): AchievementItem[] {
  const {
    workoutLogs,
    streakDays,
    sleepTelemetry,
    dailyWellness,
    acceptedFriendsCount,
    currentTier,
  } = params;

  const totalWorkouts = workoutLogs.length;

  const amWorkouts = workoutLogs.filter((l) => {
    const d = new Date(l.completedAt);
    return !Number.isNaN(d.getTime()) && d.getHours() < 8;
  }).length;

  // Weekend warrior: Sat (6) & Sun (0) in the same week
  const weekendByWeek = new Map<string, Set<number>>();
  for (const log of workoutLogs) {
    const d = new Date(log.completedAt);
    if (Number.isNaN(d.getTime())) continue;
    const dow = d.getDay();
    if (dow === 0 || dow === 6) {
      const wk = getCurrentWeekStartUtc(d);
      if (!weekendByWeek.has(wk)) weekendByWeek.set(wk, new Set());
      weekendByWeek.get(wk)!.add(dow);
    }
  }
  let maxWeekendDays = 0;
  for (const set of weekendByWeek.values()) {
    maxWeekendDays = Math.max(maxWeekendDays, set.size);
  }

  // Hour of Power: max active minutes in a single day
  const minsByDay = new Map<string, number>();
  for (const log of workoutLogs) {
    const key = (log.completedAt || '').slice(0, 10);
    minsByDay.set(key, (minsByDay.get(key) ?? 0) + Math.round(log.durationSec / 60));
  }
  let maxDailyMinutes = 0;
  for (const mins of minsByDay.values()) {
    maxDailyMinutes = Math.max(maxDailyMinutes, mins);
  }

  // Well-Rounded: Strength, HIIT, Yoga, Mobility
  const coreStyles = new Set(
    workoutLogs
      .map((l) => l.category)
      .filter((c) => c === 'Strength' || c === 'HIIT' || c === 'Yoga' || c === 'Mobility')
  ).size;

  const freestyleCount = workoutLogs.filter(
    (l) => l.sourceType === 'freestyle' || l.source === 'manual' || l.source === 'wearable'
  ).length;

  const strengthCount = workoutLogs.filter(
    (l) =>
      l.category === 'Strength' ||
      ['strength', 'gym', 'weights'].includes((l.activityType ?? '').toLowerCase())
  ).length;

  const runCount = workoutLogs.filter(
    (l) =>
      (l.activityType ?? '').toLowerCase().includes('run') ||
      l.workoutTitle.toLowerCase().includes('run')
  ).length;

  const mindfulCount = workoutLogs.filter(
    (l) => l.category === 'Yoga' || l.category === 'Meditation'
  ).length;

  // Zone 4/5 Finisher: max Z4+Z5 minutes in a single workout
  let maxZ45Min = 0;
  for (const log of workoutLogs) {
    if (log.hrZones) {
      const z45Pct = (log.hrZones.z4 ?? 0) + (log.hrZones.z5 ?? 0);
      const mins = Math.round((log.durationSec / 60) * (z45Pct / 100));
      maxZ45Min = Math.max(maxZ45Min, mins);
    }
  }

  const sleepGoodNights = sleepTelemetry && sleepTelemetry.sleepScore >= 85 ? 1 : 0;
  const hydrationGoodDays =
    dailyWellness && dailyWellness.hydrationMl >= dailyWellness.hydrationGoalMl ? 1 : 0;

  const tierOrder =
    LEAGUE_TIERS_CATALOG.find((t) => t.id === currentTier)?.sortOrder ?? 1;

  const progressById: Record<string, number> = {
    first_spark: totalWorkouts,
    streak_3: streakDays,
    streak_7: streakDays,
    streak_30: streakDays,
    early_riser: amWorkouts,
    weekend_warrior: maxWeekendDays,
    workouts_10: totalWorkouts,
    workouts_50: totalWorkouts,
    century_club: totalWorkouts,
    hour_of_power: maxDailyMinutes,
    well_rounded: coreStyles,
    off_the_script: freestyleCount,
    gym_regular: strengthCount,
    road_runner: runCount,
    still_mind: mindfulCount,
    zone4_finisher: maxZ45Min,
    sleep_architect: sleepGoodNights,
    hydration_streak: hydrationGoodDays,
    social_butterfly: acceptedFriendsCount,
    moving_up: tierOrder >= 2 ? 1 : 0,
    obsidian_elite: currentTier === 'Obsidian' ? 1 : 0,
  };

  return ACHIEVEMENTS_CATALOG.map((meta) => {
    const rawProgress = progressById[meta.id] ?? 0;
    const progressValue = Math.max(0, Math.min(rawProgress, meta.targetValue));
    const unlocked = progressValue >= meta.targetValue;
    const progressPct = Math.min(100, Math.round((progressValue / meta.targetValue) * 100));
    return {
      ...meta,
      progressValue,
      unlocked,
      unlockedAt: unlocked ? new Date().toISOString() : null,
      progressPct,
    };
  });
}

// ============================================================================
// LOCAL DEMO SOCIAL & COHORT STORAGE (Graceful Offline / Demo Mode Fallback)
// ============================================================================

const LOCAL_FRIEND_CODE_KEY = 'somatra_friend_code_v1';
const LOCAL_FRIENDS_KEY = 'somatra_demo_friends_v1';
const LOCAL_REQUESTS_KEY = 'somatra_demo_friend_requests_v1';

const DEMO_DIRECTORY: AthleteSearchResult[] = [
  { userId: 'demo-u-jordan', username: 'jordan_lee', friendCode: 'SMT-4821', currentTier: 'Gold' },
  { userId: 'demo-u-priya', username: 'priya_nair', friendCode: 'SMT-7319', currentTier: 'Silver' },
  { userId: 'demo-u-liam', username: 'liam_ortiz', friendCode: 'SMT-2094', currentTier: 'Bronze' },
  { userId: 'demo-u-maya', username: 'maya_chen', friendCode: 'SMT-9156', currentTier: 'Obsidian' },
  { userId: 'demo-u-devon', username: 'devon_brooks', friendCode: 'SMT-6640', currentTier: 'Platinum' },
];

const DEMO_COHORT_PEERS: Array<{
  userId: string;
  username: string;
  weeklyXp: number;
  activeMinutes: number;
  workoutsCount: number;
  obsidianCrowns: number;
}> = [
  { userId: 'peer-1', username: 'maya_chen', weeklyXp: 1640, activeMinutes: 195, workoutsCount: 5, obsidianCrowns: 2 },
  { userId: 'peer-2', username: 'devon_brooks', weeklyXp: 1420, activeMinutes: 168, workoutsCount: 4, obsidianCrowns: 1 },
  { userId: 'peer-3', username: 'elena_vance', weeklyXp: 1185, activeMinutes: 142, workoutsCount: 4, obsidianCrowns: 0 },
  { userId: 'peer-4', username: 'marcus_cole', weeklyXp: 940, activeMinutes: 118, workoutsCount: 3, obsidianCrowns: 0 },
  { userId: 'peer-5', username: 'sora_sato', weeklyXp: 790, activeMinutes: 98, workoutsCount: 3, obsidianCrowns: 0 },
  { userId: 'peer-6', username: 'noah_keller', weeklyXp: 615, activeMinutes: 82, workoutsCount: 2, obsidianCrowns: 0 },
  { userId: 'peer-7', username: 'chloe_park', weeklyXp: 460, activeMinutes: 64, workoutsCount: 2, obsidianCrowns: 0 },
  { userId: 'peer-8', username: 'diego_ruiz', weeklyXp: 310, activeMinutes: 45, workoutsCount: 1, obsidianCrowns: 0 },
  { userId: 'peer-9', username: 'tessa_lind', weeklyXp: 190, activeMinutes: 28, workoutsCount: 1, obsidianCrowns: 0 },
];

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function getOrCreateLocalFriendCode(): string {
  const existing = safeReadJson<string | null>(LOCAL_FRIEND_CODE_KEY, null);
  if (existing && /^SMT-[A-Z0-9]{4}$/.test(existing)) return existing;
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  const generated = `SMT-${suffix}`;
  safeWriteJson(LOCAL_FRIEND_CODE_KEY, generated);
  return generated;
}

export function getLocalDemoFriends(): Array<{
  userId: string;
  username: string;
  friendCode: string;
  tier: LeagueTierId;
  weeklyXp: number;
  activeMinutes: number;
}> {
  return safeReadJson(LOCAL_FRIENDS_KEY, []);
}

export function getLocalDemoRequests(): FriendRequestItem[] {
  return safeReadJson<FriendRequestItem[]>(LOCAL_REQUESTS_KEY, [
    {
      id: 'demo-req-1',
      direction: 'incoming',
      otherUserId: 'demo-u-jordan',
      username: 'jordan_lee',
      friendCode: 'SMT-4821',
      tier: 'Gold',
      createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
    },
  ]);
}

export function buildLocalLeagueCohort(params: {
  username: string;
  weeklyXp: number;
  activeMinutes: number;
  workoutsCount: number;
  tier: LeagueTierId;
}): LeagueCohortSnapshot {
  const weekStartDate = getCurrentWeekStartUtc();
  const tierMeta = LEAGUE_TIERS_CATALOG.find((t) => t.id === params.tier) ?? LEAGUE_TIERS_CATALOG[0];

  const rawMembers: Array<Omit<LeaderboardMember, 'rank'>> = [
    ...DEMO_COHORT_PEERS.map((p) => ({
      userId: p.userId,
      username: p.username,
      initials: getInitials(p.username),
      weeklyXp: p.weeklyXp,
      activeMinutes: p.activeMinutes,
      workoutsCount: p.workoutsCount,
      tier: params.tier,
      obsidianCrowns: p.obsidianCrowns,
      isCurrentUser: false,
    })),
    {
      userId: 'me',
      username: params.username,
      initials: getInitials(params.username),
      weeklyXp: params.weeklyXp,
      activeMinutes: params.activeMinutes,
      workoutsCount: params.workoutsCount,
      tier: params.tier,
      obsidianCrowns: 0,
      isCurrentUser: true,
    },
  ];

  const members: LeaderboardMember[] = rawMembers
    .sort((a, b) => b.weeklyXp - a.weeklyXp || b.activeMinutes - a.activeMinutes)
    .map((m, i) => ({ ...m, rank: i + 1 }));

  return {
    cohortId: `local-${weekStartDate}-${params.tier}-1`,
    weekStartDate,
    tier: params.tier,
    cohortNumber: 1,
    maxMembers: MAX_COHORT_SIZE,
    memberCount: members.length,
    promotePct: tierMeta.promotePct,
    demotePct: tierMeta.demotePct,
    members,
    source: 'local',
  };
}

export function buildLocalFriendsLeaderboard(params: {
  username: string;
  weeklyXp: number;
  activeMinutes: number;
  workoutsCount: number;
  tier: LeagueTierId;
}): LeaderboardMember[] {
  const accepted = getLocalDemoFriends();
  if (accepted.length === 0) return [];

  const rows: Array<Omit<LeaderboardMember, 'rank'>> = [
    ...accepted.map((f) => ({
      userId: f.userId,
      username: f.username,
      initials: getInitials(f.username),
      weeklyXp: f.weeklyXp,
      activeMinutes: f.activeMinutes,
      workoutsCount: Math.max(1, Math.round(f.activeMinutes / 30)),
      tier: f.tier,
      obsidianCrowns: f.tier === 'Obsidian' ? 1 : 0,
      isCurrentUser: false,
    })),
    {
      userId: 'me',
      username: params.username,
      initials: getInitials(params.username),
      weeklyXp: params.weeklyXp,
      activeMinutes: params.activeMinutes,
      workoutsCount: params.workoutsCount,
      tier: params.tier,
      obsidianCrowns: 0,
      isCurrentUser: true,
    },
  ];

  return rows
    .sort((a, b) => b.weeklyXp - a.weeklyXp || b.activeMinutes - a.activeMinutes)
    .map((r, idx) => ({ ...r, rank: idx + 1 }));
}

// ============================================================================
// SUPABASE LIVE FETCHERS & MUTATIONS (With Graceful Offline Fallback)
// ============================================================================

export async function fetchGamificationProfileFromSupabase(): Promise<Partial<GamificationProfile> | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('username, friend_code, total_xp, current_tier, obsidian_crowns')
    .eq('id', session.user.id)
    .maybeSingle();

  if (error || !data) return null;

  const today = new Date().toISOString().slice(0, 10);
  const { data: ledgerRows } = await supabase
    .from('xp_ledger')
    .select('xp_amount')
    .eq('user_id', session.user.id)
    .eq('awarded_date', today)
    .eq('source', 'workout');

  const dailyWorkoutXpEarned = Array.isArray(ledgerRows)
    ? ledgerRows.reduce((acc, r) => acc + (Number(r.xp_amount) || 0), 0)
    : 0;

  const totalXp = Number(data.total_xp) || 0;
  return {
    username: data.username ? String(data.username) : undefined,
    friendCode: data.friend_code ? String(data.friend_code) : undefined,
    totalXp,
    dailyWorkoutXpEarned,
    dailyWorkoutXpCap: DAILY_WORKOUT_XP_CAP,
    currentTier: (data.current_tier as LeagueTierId) || 'Bronze',
    obsidianCrowns: Number(data.obsidian_crowns) || 0,
    level: Math.max(1, Math.floor(totalXp / 500) + 1),
  };
}

export async function fetchLeagueLeaderboardFromSupabase(): Promise<LeagueCohortSnapshot | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const { data, error } = await supabase.rpc('get_my_league_leaderboard');
  if (error || !data || typeof data !== 'object') {
    return null;
  }

  const raw = data as Record<string, unknown>;
  const rawMembers = Array.isArray(raw.members) ? (raw.members as Array<Record<string, unknown>>) : [];

  return {
    cohortId: String(raw.cohortId ?? ''),
    weekStartDate: String(raw.weekStartDate ?? getCurrentWeekStartUtc()),
    tier: (raw.tier as LeagueTierId) || 'Bronze',
    cohortNumber: Number(raw.cohortNumber) || 1,
    maxMembers: Number(raw.maxMembers) || MAX_COHORT_SIZE,
    memberCount: Number(raw.memberCount) || rawMembers.length,
    promotePct: Number(raw.promotePct) ?? 20,
    demotePct: Number(raw.demotePct) ?? 0,
    members: rawMembers.map((m, idx) => {
      const username = String(m.username ?? 'Athlete');
      return {
        userId: String(m.userId ?? `u-${idx}`),
        username,
        initials: getInitials(username),
        avatarUrl: m.avatarUrl ? String(m.avatarUrl) : null,
        weeklyXp: Number(m.weeklyXp) || 0,
        activeMinutes: Number(m.activeMinutes) || 0,
        workoutsCount: Number(m.workoutsCount) || 0,
        tier: (m.tier as LeagueTierId) || 'Bronze',
        obsidianCrowns: Number(m.obsidianCrowns) || 0,
        isCurrentUser: Boolean(m.isCurrentUser),
        rank: Number(m.rank) || idx + 1,
      };
    }),
    source: 'supabase',
  };
}

export async function fetchFriendsLeaderboardFromSupabase(): Promise<LeaderboardMember[] | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const { data, error } = await supabase.rpc('get_friends_leaderboard');
  if (error || !Array.isArray(data)) return null;

  // If only current user is returned (no accepted friends yet), return empty array to show empty state
  if (data.length <= 1) return [];

  return (data as Array<Record<string, unknown>>).map((m, idx) => {
    const username = String(m.username ?? 'Athlete');
    return {
      userId: String(m.userId ?? `f-${idx}`),
      username,
      initials: getInitials(username),
      avatarUrl: m.avatarUrl ? String(m.avatarUrl) : null,
      weeklyXp: Number(m.weeklyXp) || 0,
      activeMinutes: Number(m.activeMinutes) || 0,
      workoutsCount: Number(m.workoutsCount) || 0,
      tier: (m.tier as LeagueTierId) || 'Bronze',
      obsidianCrowns: Number(m.obsidianCrowns) || 0,
      isCurrentUser: Boolean(m.isCurrentUser),
      rank: Number(m.rank) || idx + 1,
    };
  });
}

export async function fetchAchievementsFromSupabase(): Promise<AchievementItem[] | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const [catalogRes, progressRes] = await Promise.all([
    supabase.from('achievements').select('*').order('sort_order', { ascending: true }),
    supabase
      .from('user_achievements')
      .select('achievement_id, progress_value, unlocked_at')
      .eq('user_id', session.user.id),
  ]);

  if (catalogRes.error || !catalogRes.data || catalogRes.data.length === 0) {
    return null;
  }

  const progressMap = new Map<string, { progressValue: number; unlockedAt: string | null }>();
  if (!progressRes.error && Array.isArray(progressRes.data)) {
    for (const row of progressRes.data) {
      progressMap.set(String(row.achievement_id), {
        progressValue: Number(row.progress_value) || 0,
        unlockedAt: row.unlocked_at ? String(row.unlocked_at) : null,
      });
    }
  }

  return catalogRes.data.map((row) => {
    const id = String(row.id);
    const targetValue = Math.max(1, Number(row.target_value) || 1);
    const userProg = progressMap.get(id);
    const progressValue = Math.min(targetValue, userProg?.progressValue ?? 0);
    const unlockedAt = userProg?.unlockedAt ?? null;
    const unlocked = Boolean(unlockedAt) || progressValue >= targetValue;
    return {
      id,
      title: String(row.title),
      description: String(row.description),
      category: (row.category as AchievementCategory) || 'Consistency',
      targetValue,
      unitLabel: String(row.unit_label ?? 'sessions'),
      xpReward: Number(row.xp_reward) || 50,
      rarity: (row.rarity as AchievementRarity) || 'common',
      iconKey: (row.icon_key as AchievementIconKey) || 'award',
      sortOrder: Number(row.sort_order) || 100,
      progressValue,
      unlockedAt,
      unlocked,
      progressPct: Math.min(100, Math.round((progressValue / targetValue) * 100)),
    };
  });
}

export async function fetchFriendRequestsFromSupabase(): Promise<FriendRequestItem[] | null> {
  const supabase = getEcosystemClient();
  if (!supabase) return null;
  const session = await getSession();
  if (!session?.user?.id) return null;

  const { data, error } = await supabase.rpc('get_my_friend_requests');
  if (error || !Array.isArray(data)) return null;

  return (data as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    direction: row.direction === 'incoming' ? 'incoming' : 'outgoing',
    otherUserId: String(row.otherUserId),
    username: String(row.username ?? 'Athlete'),
    friendCode: String(row.friendCode ?? 'SMT-0000'),
    tier: (row.tier as LeagueTierId) || 'Bronze',
    createdAt: String(row.createdAt ?? new Date().toISOString()),
  }));
}

export async function searchAthletes(query: string): Promise<AthleteSearchResult[]> {
  const clean = query.trim().replace(/^@/, '');
  if (clean.length < 2) return [];

  const supabase = getEcosystemClient();
  const session = await getSession();

  if (supabase && session?.user?.id) {
    const { data, error } = await supabase.rpc('search_athletes_for_invite', {
      p_query: clean,
    });
    if (!error && Array.isArray(data)) {
      return (data as Array<Record<string, unknown>>).map((row) => ({
        userId: String(row.user_id),
        username: String(row.username ?? 'Athlete'),
        friendCode: String(row.friend_code ?? ''),
        currentTier: (row.current_tier as LeagueTierId) || 'Bronze',
        avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
      }));
    }
  }

  // Offline / Demo fallback search
  const lower = clean.toLowerCase();
  return DEMO_DIRECTORY.filter(
    (u) =>
      u.username.toLowerCase().includes(lower) ||
      u.friendCode.toLowerCase() === lower ||
      u.friendCode.toLowerCase().includes(lower)
  );
}

export async function sendFriendRequest(
  target: AthleteSearchResult
): Promise<{ ok: boolean; message: string }> {
  const supabase = getEcosystemClient();
  const session = await getSession();

  if (supabase && session?.user?.id) {
    const { error } = await supabase.from('friendships').insert({
      user_id: session.user.id,
      friend_id: target.userId,
      status: 'pending',
    });

    if (error) {
      if (error.code === '23505') {
        return { ok: false, message: `Request already sent to @${target.username}.` };
      }
      return { ok: false, message: error.message };
    }
    return { ok: true, message: `Friend request sent to @${target.username}!` };
  }

  // Offline / Demo mode fallback
  const existingFriends = getLocalDemoFriends();
  if (existingFriends.some((f) => f.userId === target.userId)) {
    return { ok: false, message: `@${target.username} is already your friend.` };
  }
  const existingReqs = getLocalDemoRequests();
  if (existingReqs.some((r) => r.otherUserId === target.userId)) {
    return { ok: false, message: `Request already pending with @${target.username}.` };
  }
  const updated: FriendRequestItem[] = [
    {
      id: `demo-req-${Date.now()}`,
      direction: 'outgoing',
      otherUserId: target.userId,
      username: target.username,
      friendCode: target.friendCode,
      tier: target.currentTier,
      createdAt: new Date().toISOString(),
    },
    ...existingReqs,
  ];
  safeWriteJson(LOCAL_REQUESTS_KEY, updated);
  return { ok: true, message: `Friend request sent to @${target.username}!` };
}

export async function respondToFriendRequest(
  request: FriendRequestItem,
  action: 'accept' | 'decline'
): Promise<boolean> {
  const supabase = getEcosystemClient();
  const session = await getSession();

  if (supabase && session?.user?.id && !request.id.startsWith('demo-req-')) {
    if (action === 'accept') {
      const { error } = await supabase
        .from('friendships')
        .update({ status: 'accepted' })
        .eq('id', request.id);
      return !error;
    } else {
      const { error } = await supabase
        .from('friendships')
        .delete()
        .eq('id', request.id);
      return !error;
    }
  }

  // Offline / Demo mode fallback
  const remaining = getLocalDemoRequests().filter((r) => r.id !== request.id);
  safeWriteJson(LOCAL_REQUESTS_KEY, remaining);

  if (action === 'accept') {
    const friends = getLocalDemoFriends();
    if (!friends.some((f) => f.userId === request.otherUserId)) {
      friends.push({
        userId: request.otherUserId,
        username: request.username,
        friendCode: request.friendCode,
        tier: request.tier,
        weeklyXp: 1120,
        activeMinutes: 135,
      });
      safeWriteJson(LOCAL_FRIENDS_KEY, friends);
    }
  }
  return true;
}

export function buildInviteShareUrl(friendCode: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://somatra.app';
  return `${origin}/invite/${encodeURIComponent(friendCode)}`;
}
