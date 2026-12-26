// ============================================================================
// Supabase Edge Function: daily-brief
// File: somatra/supabase/functions/daily-brief/index.ts
//
// Once-a-day AI Morning Readiness Brief backed by Supabase Cloud (`daily_briefs`)
// and Google Gemini (`gemini-2.5-flash-lite` by default).
//
// Security, Privacy & Intelligence:
// - Verifies caller's Supabase user JWT (`Authorization: Bearer <token>`).
// - Enforces Pro subscription server-side against `public.profiles` (`is_pro` / `pro_expires_at`)
//   and returns `403 { error: 'pro_required' }` BEFORE checking `daily_briefs` or calling Gemini.
// - Enforces per-user RLS via user-scoped Supabase client on `daily_briefs`.
// - Checks `(user.id, brief_date)` cache BEFORE calling Gemini.
// - Strips all unknown fields and never sends PII (name, email, user_id, DOB)
//   to Gemini — only anonymized sleep/training/vitals telemetry + catalog items.
// - Muscle-recovery awareness: reads `training.recentWorkouts` (last 48h muscle_groups
//   and body_focus) and `catalogCandidates` tags to avoid recommending heavy back-to-back
//   work on the exact same body focus / muscle groups.
// - Falls back to a clean deterministic brief on missing key or Gemini failure
//   without caching error fallbacks in the database.
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type ReadinessTier = 'recovery' | 'moderate' | 'push';
type CandidateType = 'workout' | 'session';
type DiagnosticSeverity = 'optimal' | 'watch' | 'elevated';
type BodyFocus = 'upper_body' | 'lower_body' | 'full_body' | 'core' | 'mobility';

interface SleepDiagnosticInput {
  title: string;
  severity: DiagnosticSeverity;
  metricValue?: string;
}

interface SleepTelemetryInput {
  lastNightDurationMin: number | null;
  targetDurationMin: number;
  sleepScore: number | null;
  sleepDebt7dMin: number | null;
  trackedNights7d: number;
  circadianWindDownStart: string | null;
  circadianWindDownEnd: string | null;
  avgBedtime: string | null;
  diagnostics: SleepDiagnosticInput[];
}

interface HrZonesInput {
  z1: number;
  z2: number;
  z3: number;
  z4: number;
  z5: number;
}

interface RecentWorkoutInput {
  date: string;
  daysAgo: number;
  category: string;
  durationMin: number;
  rpe: number | null;
  body_focus: BodyFocus;
  muscle_groups: string[];
}

interface TrainingTelemetryInput {
  activeMinutes7d: number;
  weeklyCalories7d: number;
  workoutsCount7d: number;
  hrZones7d: HrZonesInput | null;
  yesterdayWorkout: {
    category: string;
    durationMin: number;
    rpe?: number | null;
  } | null;
  recentWorkouts: RecentWorkoutInput[];
}

interface VitalsTelemetryInput {
  restingHr: number | null;
  restingHrBaseline: number | null;
  hrvMs: number | null;
  hrvBaselineMs: number | null;
  readinessScore: number | null;
  strainScore: number | null;
}

interface CatalogCandidateInput {
  id: string;
  type: CandidateType;
  title: string;
  category: string;
  durationMin: number;
  difficulty: string;
  muscle_groups: string[];
  body_focus: BodyFocus;
  equipment: string[];
}

interface AnonymizedBriefPayload {
  briefDate: string;
  focuses: string[];
  sleep: SleepTelemetryInput;
  training: TrainingTelemetryInput;
  vitals: VitalsTelemetryInput | null;
  catalogCandidates: CatalogCandidateInput[];
}

interface DayPlan {
  morning: string;
  training: string;
  evening: string;
}

interface RecommendedWorkout {
  id: string;
  type: CandidateType;
  title: string;
  reason: string;
}

interface DailyBriefOutput {
  id?: string;
  brief_date: string;
  readiness_tier: ReadinessTier;
  headline: string;
  summary: string;
  day_plan: DayPlan;
  recommended_workouts: RecommendedWorkout[];
  model_used: string | null;
  created_at?: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_AI_MODEL = 'gemini-2.5-flash-lite';
const GEMINI_TIMEOUT_MS = 18_000;

const VALID_BODY_FOCUSES = new Set<BodyFocus>([
  'upper_body',
  'lower_body',
  'full_body',
  'core',
  'mobility',
]);

const UPPER_MUSCLES = new Set(['arms', 'biceps', 'triceps', 'shoulders', 'chest', 'back']);
const LOWER_MUSCLES = new Set(['legs', 'quads', 'hamstrings', 'glutes', 'calves']);

const SYSTEM_PROMPT = [
  'You are Somatra Coach, a general-wellness and fitness readiness coach.',
  'STRICT SAFETY RULE: Provide general wellness, recovery, and fitness coaching ONLY.',
  'Never make medical diagnoses, prescribe treatments, mention clinical conditions, or make clinical claims.',
  'Be supportive, direct, practical, and specific to the user\'s actual numbers provided in the telemetry JSON.',
  'MUSCLE-RECOVERY AWARENESS: Inspect training.recentWorkouts (workouts completed in the last 48 hours, including their body_focus and muscle_groups) alongside each catalogCandidate\'s body_focus, muscle_groups, and equipment.',
  'Avoid recommending a heavy session targeting the exact same body_focus or primary muscle_groups trained yesterday (for example, if yesterday was lower_body / legs, prioritize upper_body, core, or mobility today and explicitly mention that smart muscle-recovery split in the pick\'s reason).',
  'Return strictly valid JSON matching the requested schema with these exact requirements:',
  '- readiness_tier: one of "recovery", "moderate", or "push" (displayed to the user as "Recovery Focus", "Steady Day", and "Peak Readiness").',
  '- headline: punchy 4-8 word title for today.',
  '- summary: thorough 3-4 sentence analysis connecting last night\'s sleep and recovery signals to the user\'s 7-day training load, clearly explaining why today\'s intensity fits.',
  '- day_plan: object with "morning", "training", and "evening" keys. Write 1-2 practical sentences for each, explicitly referencing the user\'s circadian wind-down window (if available) or nightly sleep target, and specifying a target effort level or heart-rate zone for training.',
  '- recommended_workouts: array of exactly 2 picks chosen STRICTLY from the provided catalogCandidates array by exact "id" (never invent IDs). Pick #1 is the primary recommendation matching today\'s readiness_tier AND respecting muscle-group recovery from the last 48 hours; Pick #2 is a lighter or alternative option. For each pick, include its exact id, type, title, and a 1-sentence reason tied directly to today\'s stats (and muscle split when applicable).',
].join(' ');

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

function asCleanString(val: unknown, maxLen = 160): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function asFiniteNumber(val: unknown, min = -100000, max = 100000): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return Math.max(min, Math.min(max, val));
}

function asCleanStringArray(val: unknown, maxItems = 10, maxLen = 32): string[] {
  if (!Array.isArray(val)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of val) {
    const clean = asCleanString(item, maxLen)?.toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

function asBodyFocus(val: unknown): BodyFocus {
  const s = asCleanString(val, 24)?.toLowerCase();
  if (s && VALID_BODY_FOCUSES.has(s as BodyFocus)) {
    return s as BodyFocus;
  }
  return 'full_body';
}

function sanitizePayload(raw: unknown): AnonymizedBriefPayload | { error: string } {
  if (!raw || typeof raw !== 'object') {
    return { error: 'Invalid request body' };
  }
  const obj = raw as Record<string, unknown>;

  const rawDate = asCleanString(obj.briefDate, 20) ?? new Date().toISOString().slice(0, 10);
  if (!DATE_PATTERN.test(rawDate)) {
    return { error: 'briefDate must be in YYYY-MM-DD format' };
  }

  const focuses = Array.isArray(obj.focuses)
    ? obj.focuses
        .map((f) => asCleanString(f, 48))
        .filter((f): f is string => Boolean(f))
        .slice(0, 6)
    : [];

  const rawSleep = (obj.sleep && typeof obj.sleep === 'object'
    ? obj.sleep
    : {}) as Record<string, unknown>;

  const rawDiags = Array.isArray(rawSleep.diagnostics) ? rawSleep.diagnostics : [];
  const diagnostics: SleepDiagnosticInput[] = rawDiags
    .map((d) => {
      if (!d || typeof d !== 'object') return null;
      const item = d as Record<string, unknown>;
      const title = asCleanString(item.title, 80);
      const sevRaw = asCleanString(item.severity, 16);
      const severity: DiagnosticSeverity =
        sevRaw === 'elevated' || sevRaw === 'watch' || sevRaw === 'optimal' ? sevRaw : 'watch';
      if (!title) return null;
      const metricValue = asCleanString(item.metricValue, 64) ?? undefined;
      return { title, severity, ...(metricValue ? { metricValue } : {}) };
    })
    .filter((d): d is SleepDiagnosticInput => Boolean(d))
    .slice(0, 8);

  const sleep: SleepTelemetryInput = {
    lastNightDurationMin: asFiniteNumber(rawSleep.lastNightDurationMin, 0, 1440),
    targetDurationMin: asFiniteNumber(rawSleep.targetDurationMin, 240, 720) ?? 480,
    sleepScore: asFiniteNumber(rawSleep.sleepScore, 0, 100),
    sleepDebt7dMin: asFiniteNumber(rawSleep.sleepDebt7dMin, -2400, 2400),
    trackedNights7d: Math.round(asFiniteNumber(rawSleep.trackedNights7d, 0, 14) ?? 0),
    circadianWindDownStart: asCleanString(rawSleep.circadianWindDownStart, 20),
    circadianWindDownEnd: asCleanString(rawSleep.circadianWindDownEnd, 20),
    avgBedtime: asCleanString(rawSleep.avgBedtime, 20),
    diagnostics,
  };

  const rawTraining = (obj.training && typeof obj.training === 'object'
    ? obj.training
    : {}) as Record<string, unknown>;

  let hrZones7d: HrZonesInput | null = null;
  if (rawTraining.hrZones7d && typeof rawTraining.hrZones7d === 'object') {
    const z = rawTraining.hrZones7d as Record<string, unknown>;
    const z1 = Math.round(asFiniteNumber(z.z1, 0, 100) ?? 0);
    const z2 = Math.round(asFiniteNumber(z.z2, 0, 100) ?? 0);
    const z3 = Math.round(asFiniteNumber(z.z3, 0, 100) ?? 0);
    const z4 = Math.round(asFiniteNumber(z.z4, 0, 100) ?? 0);
    const z5 = Math.round(asFiniteNumber(z.z5, 0, 100) ?? 0);
    if (z1 + z2 + z3 + z4 + z5 > 0) {
      hrZones7d = { z1, z2, z3, z4, z5 };
    }
  }

  let yesterdayWorkout: TrainingTelemetryInput['yesterdayWorkout'] = null;
  if (rawTraining.yesterdayWorkout && typeof rawTraining.yesterdayWorkout === 'object') {
    const yw = rawTraining.yesterdayWorkout as Record<string, unknown>;
    const category = asCleanString(yw.category, 32);
    const durationMin = asFiniteNumber(yw.durationMin, 1, 600);
    if (category && durationMin !== null) {
      yesterdayWorkout = {
        category,
        durationMin: Math.round(durationMin),
        rpe: asFiniteNumber(yw.rpe, 1, 10),
      };
    }
  }

  const rawRecent = Array.isArray(rawTraining.recentWorkouts) ? rawTraining.recentWorkouts : [];
  const recentWorkouts: RecentWorkoutInput[] = [];
  for (const item of rawRecent) {
    if (!item || typeof item !== 'object') continue;
    const rw = item as Record<string, unknown>;
    const date = asCleanString(rw.date, 20);
    const category = asCleanString(rw.category, 32);
    const durationMin = asFiniteNumber(rw.durationMin, 1, 600);
    if (!date || !DATE_PATTERN.test(date) || !category || durationMin === null) continue;
    recentWorkouts.push({
      date,
      daysAgo: Math.max(0, Math.min(2, Math.round(asFiniteNumber(rw.daysAgo, 0, 2) ?? 1))),
      category,
      durationMin: Math.round(durationMin),
      rpe: asFiniteNumber(rw.rpe, 1, 10),
      body_focus: asBodyFocus(rw.body_focus),
      muscle_groups: asCleanStringArray(rw.muscle_groups, 10, 24),
    });
    if (recentWorkouts.length >= 6) break;
  }

  const training: TrainingTelemetryInput = {
    activeMinutes7d: Math.round(asFiniteNumber(rawTraining.activeMinutes7d, 0, 5000) ?? 0),
    weeklyCalories7d: Math.round(asFiniteNumber(rawTraining.weeklyCalories7d, 0, 50000) ?? 0),
    workoutsCount7d: Math.round(asFiniteNumber(rawTraining.workoutsCount7d, 0, 50) ?? 0),
    hrZones7d,
    yesterdayWorkout,
    recentWorkouts,
  };

  let vitals: VitalsTelemetryInput | null = null;
  if (raw.vitals && typeof raw.vitals === 'object') {
    const rv = raw.vitals as Record<string, unknown>;
    const restingHr = asFiniteNumber(rv.restingHr, 25, 160);
    const restingHrBaseline = asFiniteNumber(rv.restingHrBaseline, 25, 160);
    const hrvMs = asFiniteNumber(rv.hrvMs, 5, 300);
    const hrvBaselineMs = asFiniteNumber(rv.hrvBaselineMs, 5, 300);
    const readinessScore = asFiniteNumber(rv.readinessScore, 0, 100);
    const strainScore = asFiniteNumber(rv.strainScore, 0, 21);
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

  const rawCandidates = Array.isArray(obj.catalogCandidates) ? obj.catalogCandidates : [];
  const seenIds = new Set<string>();
  const catalogCandidates: CatalogCandidateInput[] = [];
  for (const item of rawCandidates) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const id = asCleanString(c.id, 120);
    const title = asCleanString(c.title, 140);
    const category = asCleanString(c.category, 32) ?? 'Strength';
    const type: CandidateType = c.type === 'session' ? 'session' : 'workout';
    const durationMin = Math.max(1, Math.round(asFiniteNumber(c.durationMin, 1, 240) ?? 20));
    const difficulty = asCleanString(c.difficulty, 24) ?? 'Intermediate';
    if (!id || !title || seenIds.has(id)) continue;
    seenIds.add(id);
    catalogCandidates.push({
      id,
      type,
      title,
      category,
      durationMin,
      difficulty,
      muscle_groups: asCleanStringArray(c.muscle_groups, 10, 24),
      body_focus: asBodyFocus(c.body_focus),
      equipment: asCleanStringArray(c.equipment, 8, 24),
    });
    if (catalogCandidates.length >= 12) break;
  }

  return {
    briefDate: rawDate,
    focuses,
    sleep,
    training,
    vitals,
    catalogCandidates,
  };
}

function formatHm(totalMin: number): string {
  const safe = Math.max(0, Math.round(totalMin));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return h === 0 ? `${m}m` : `${h}h ${String(m).padStart(2, '0')}m`;
}

function formatReadinessTierLabel(tier: ReadinessTier): string {
  switch (tier) {
    case 'push':
      return 'Peak Readiness';
    case 'moderate':
      return 'Steady Day';
    case 'recovery':
      return 'Recovery Focus';
  }
}

function formatBodyFocusReadable(focus: BodyFocus): string {
  switch (focus) {
    case 'upper_body':
      return 'upper body';
    case 'lower_body':
      return 'lower body';
    case 'full_body':
      return 'full body';
    case 'core':
      return 'core';
    case 'mobility':
      return 'mobility';
  }
}

interface FatiguedMuscleProfile {
  fatiguedFocus: 'upper_body' | 'lower_body' | 'core' | null;
  fatiguedMuscles: Set<string>;
  sourceLabel: string | null;
}

function deriveFatiguedMuscleProfile(recentWorkouts: RecentWorkoutInput[]): FatiguedMuscleProfile {
  const fatiguedMuscles = new Set<string>();
  let fatiguedFocus: 'upper_body' | 'lower_body' | 'core' | null = null;
  let sourceLabel: string | null = null;

  const sorted = [...recentWorkouts].sort((a, b) => {
    const aIsYest = a.daysAgo === 1 ? 0 : 1;
    const bIsYest = b.daysAgo === 1 ? 0 : 1;
    return aIsYest - bIsYest || a.daysAgo - b.daysAgo || b.durationMin - a.durationMin;
  });

  for (const w of sorted) {
    const catLower = w.category.toLowerCase();
    const isDemanding =
      catLower === 'strength' ||
      catLower === 'hiit' ||
      catLower === 'cardio' ||
      (w.rpe !== null && w.rpe >= 6);
    if (!isDemanding || w.body_focus === 'mobility') continue;

    for (const m of w.muscle_groups) {
      if (m !== 'full_body') fatiguedMuscles.add(m);
    }

    if (!fatiguedFocus) {
      if (w.body_focus === 'lower_body' || w.body_focus === 'upper_body' || w.body_focus === 'core') {
        fatiguedFocus = w.body_focus;
        sourceLabel = w.daysAgo === 1 ? 'yesterday' : 'recently';
      } else {
        const hasLower = w.muscle_groups.some((m) => LOWER_MUSCLES.has(m));
        const hasUpper = w.muscle_groups.some((m) => UPPER_MUSCLES.has(m));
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

function isHeavyOrModerateCandidate(candidate: CatalogCandidateInput): boolean {
  const cat = candidate.category.toLowerCase();
  const diff = candidate.difficulty.toLowerCase();
  return (
    candidate.body_focus !== 'mobility' &&
    cat !== 'mobility' &&
    cat !== 'meditation' &&
    !(cat === 'yoga' && diff === 'beginner')
  );
}

function scoreCandidateForRole(
  candidate: CatalogCandidateInput,
  tier: ReadinessTier,
  role: 'primary' | 'alternative',
  fatigue: FatiguedMuscleProfile
): number {
  const cat = candidate.category.toLowerCase();
  const diff = candidate.difficulty.toLowerCase();
  const isRecoveryCat = cat === 'yoga' || cat === 'mobility' || cat === 'meditation';
  const isPushCat = cat === 'hiit' || cat === 'strength';
  const isBalancedCat = cat === 'cardio' || cat === 'strength' || cat === 'yoga';

  let score = 0;

  if (role === 'primary') {
    if (tier === 'recovery') {
      if (isRecoveryCat) score += 60;
      if (diff === 'beginner') score += 20;
      if (candidate.durationMin <= 25) score += 10;
    } else if (tier === 'push') {
      if (isPushCat) score += 55;
      if (cat === 'cardio') score += 35;
      if (diff === 'advanced' || diff === 'intermediate') score += 20;
      if (candidate.type === 'session') score += 8;
    } else {
      if (isBalancedCat) score += 50;
      if (diff === 'intermediate' || diff === 'beginner') score += 15;
      if (candidate.durationMin >= 15 && candidate.durationMin <= 35) score += 12;
    }
  } else {
    if (tier === 'recovery') {
      if (cat === 'meditation' || cat === 'mobility' || cat === 'yoga') score += 60;
      if (candidate.durationMin <= 18) score += 20;
    } else {
      if (isRecoveryCat) score += 55;
      else if (cat === 'cardio' && diff === 'beginner') score += 35;
      if (candidate.durationMin <= 22) score += 15;
    }
  }

  // Muscle-recovery awareness (last 48h)
  if (fatigue.fatiguedFocus && isHeavyOrModerateCandidate(candidate)) {
    if (candidate.body_focus === fatigue.fatiguedFocus) {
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
        score += 42;
      }
    }
  } else if (fatigue.fatiguedFocus && candidate.body_focus === 'mobility') {
    score += 18;
  }

  return score;
}

function buildSmartSplitReason(
  pick: CatalogCandidateInput,
  fatigue: FatiguedMuscleProfile
): string | null {
  if (!fatigue.fatiguedFocus) return null;
  if (pick.body_focus === fatigue.fatiguedFocus) return null;

  const prevLabel = formatBodyFocusReadable(fatigue.fatiguedFocus);
  const nextLabel = formatBodyFocusReadable(pick.body_focus);
  const when = fatigue.sourceLabel ?? 'recently';

  if (pick.body_focus === 'mobility') {
    return `Gives your ${prevLabel} muscles a recovery window after training them ${when} with gentle ${pick.durationMin}-minute ${pick.category.toLowerCase()} work.`;
  }
  return `Smart split: gives your ${prevLabel} a recovery break after training it ${when} while targeting ${nextLabel} ${pick.category.toLowerCase()} today.`;
}

function pickDeterministicWorkouts(
  candidates: CatalogCandidateInput[],
  tier: ReadinessTier,
  payload: AnonymizedBriefPayload
): RecommendedWorkout[] {
  if (candidates.length === 0) return [];

  const fatigue = deriveFatiguedMuscleProfile(payload.training.recentWorkouts);

  const primarySorted = [...candidates].sort(
    (a, b) =>
      scoreCandidateForRole(b, tier, 'primary', fatigue) -
      scoreCandidateForRole(a, tier, 'primary', fatigue)
  );
  const primary = primarySorted[0];

  const remaining = candidates.filter((c) => c.id !== primary.id);
  const altSorted = [...remaining].sort((a, b) => {
    const diffCategoryBoostA = a.category !== primary.category ? 12 : 0;
    const diffCategoryBoostB = b.category !== primary.category ? 12 : 0;
    return (
      scoreCandidateForRole(b, tier, 'alternative', fatigue) +
      diffCategoryBoostB -
      (scoreCandidateForRole(a, tier, 'alternative', fatigue) + diffCategoryBoostA)
    );
  });
  const alternative = altSorted[0];

  const sleepStr =
    payload.sleep.lastNightDurationMin !== null
      ? formatHm(payload.sleep.lastNightDurationMin)
      : 'your current recovery baseline';

  const smartPrimaryReason = buildSmartSplitReason(primary, fatigue);
  const primaryReason =
    smartPrimaryReason ??
    (tier === 'recovery'
      ? `Matches today's recovery priority after ${sleepStr} of sleep by emphasizing low-strain ${primary.category.toLowerCase()} movement.`
      : tier === 'push'
        ? `Capitalizes on your strong readiness and ${payload.training.activeMinutes7d} active minutes this week with focused ${primary.category.toLowerCase()} work.`
        : `Balances your ${payload.training.activeMinutes7d} weekly active minutes and ${sleepStr} of sleep with controlled ${primary.category.toLowerCase()} volume.`);

  const picks: RecommendedWorkout[] = [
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
        ? `A lighter ${alternative.durationMin}-minute ${alternative.category.toLowerCase()} option to flush out ${formatBodyFocusReadable(fatigue.fatiguedFocus)} soreness and support tonight's sleep target.`
        : null;
    const altReason =
      smartAltReason ??
      (tier === 'recovery'
        ? `A gentle ${alternative.durationMin}-minute ${alternative.category.toLowerCase()} alternative to downshift tension and support tonight's sleep target.`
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

function determineReadinessTier(payload: AnonymizedBriefPayload): ReadinessTier {
  let score = 70;

  if (payload.vitals?.readinessScore !== null && payload.vitals?.readinessScore !== undefined) {
    score = payload.vitals.readinessScore;
  } else if (payload.sleep.sleepScore !== null) {
    score = payload.sleep.sleepScore;
  }

  const sleepTarget = payload.sleep.targetDurationMin || 480;
  if (payload.sleep.lastNightDurationMin !== null) {
    const delta = payload.sleep.lastNightDurationMin - sleepTarget;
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
    const yCat = payload.training.yesterdayWorkout.category.toLowerCase();
    const yRpe = payload.training.yesterdayWorkout.rpe ?? 6;
    if ((yCat === 'hiit' || yCat === 'strength') && yRpe >= 8 && payload.training.yesterdayWorkout.durationMin >= 30) {
      score -= 6;
    }
  }

  if (score >= 78) return 'push';
  if (score >= 58) return 'moderate';
  return 'recovery';
}

function buildDeterministicBrief(payload: AnonymizedBriefPayload): DailyBriefOutput {
  const tier = determineReadinessTier(payload);
  const targetLabel = formatHm(payload.sleep.targetDurationMin || 480);
  const sleepLabel =
    payload.sleep.lastNightDurationMin !== null
      ? formatHm(payload.sleep.lastNightDurationMin)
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
          ? `, with ${formatHm(Math.abs(debtMin))} of 7-day sleep debt still on the books`
          : debtMin !== null && debtMin >= 30
            ? `, keeping a ${formatHm(debtMin)} weekly sleep buffer`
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

  const day_plan: DayPlan =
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
    brief_date: payload.briefDate,
    readiness_tier: tier,
    headline,
    summary,
    day_plan,
    recommended_workouts: pickDeterministicWorkouts(payload.catalogCandidates, tier, payload),
    model_used: 'deterministic-fallback',
  };
}

function validateAndNormalizeAiOutput(
  parsed: unknown,
  payload: AnonymizedBriefPayload,
  modelUsed: string
): DailyBriefOutput | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;

  const tierRaw = asCleanString(obj.readiness_tier, 16)?.toLowerCase();
  if (tierRaw !== 'recovery' && tierRaw !== 'moderate' && tierRaw !== 'push') {
    return null;
  }
  const readiness_tier: ReadinessTier = tierRaw;

  const headline = asCleanString(obj.headline, 120);
  const summary = asCleanString(obj.summary, 1200);
  if (!headline || !summary) return null;

  const rawPlan =
    obj.day_plan && typeof obj.day_plan === 'object'
      ? (obj.day_plan as Record<string, unknown>)
      : null;
  const morning = asCleanString(rawPlan?.morning, 400);
  const training = asCleanString(rawPlan?.training, 400);
  const evening = asCleanString(rawPlan?.evening, 400);
  if (!morning || !training || !evening) return null;

  const candidateMap = new Map<string, CatalogCandidateInput>(
    payload.catalogCandidates.map((c) => [c.id, c])
  );

  const rawRecs = Array.isArray(obj.recommended_workouts) ? obj.recommended_workouts : [];
  const validatedRecs: RecommendedWorkout[] = [];
  const usedIds = new Set<string>();

  for (const rec of rawRecs) {
    if (!rec || typeof rec !== 'object') continue;
    const item = rec as Record<string, unknown>;
    const id = asCleanString(item.id, 120);
    if (!id || usedIds.has(id)) continue;
    const candidate = candidateMap.get(id);
    if (!candidate) continue;
    const reason =
      asCleanString(item.reason, 260) ??
      `Aligned with today's ${formatReadinessTierLabel(readiness_tier).toLowerCase()} plan and your recent training load.`;
    usedIds.add(id);
    validatedRecs.push({
      id: candidate.id,
      type: candidate.type,
      title: candidate.title,
      reason,
    });
    if (validatedRecs.length >= 2) break;
  }

  if (validatedRecs.length < 2 && payload.catalogCandidates.length > 0) {
    const fallbackPicks = pickDeterministicWorkouts(
      payload.catalogCandidates,
      readiness_tier,
      payload
    );
    for (const pick of fallbackPicks) {
      if (!usedIds.has(pick.id)) {
        usedIds.add(pick.id);
        validatedRecs.push(pick);
        if (validatedRecs.length >= 2) break;
      }
    }
  }

  return {
    brief_date: payload.briefDate,
    readiness_tier,
    headline,
    summary,
    day_plan: { morning, training, evening },
    recommended_workouts: validatedRecs,
    model_used: modelUsed,
  };
}

async function generateBriefWithGemini(
  payload: AnonymizedBriefPayload,
  geminiApiKey: string,
  aiModel: string
): Promise<DailyBriefOutput | null> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    aiModel
  )}:generateContent`;

  const responseSchema = {
    type: 'OBJECT',
    properties: {
      readiness_tier: {
        type: 'STRING',
        enum: ['recovery', 'moderate', 'push'],
      },
      headline: { type: 'STRING' },
      summary: { type: 'STRING' },
      day_plan: {
        type: 'OBJECT',
        properties: {
          morning: { type: 'STRING' },
          training: { type: 'STRING' },
          evening: { type: 'STRING' },
        },
        required: ['morning', 'training', 'evening'],
      },
      recommended_workouts: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            id: { type: 'STRING' },
            type: { type: 'STRING', enum: ['workout', 'session'] },
            title: { type: 'STRING' },
            reason: { type: 'STRING' },
          },
          required: ['id', 'type', 'title', 'reason'],
        },
      },
    },
    required: ['readiness_tier', 'headline', 'summary', 'day_plan', 'recommended_workouts'],
  };

  const userPrompt = [
    'Generate today\'s personalized Morning Readiness Brief strictly from this anonymized telemetry JSON.',
    'Choose recommended_workouts strictly from catalogCandidates using exact id values, and respect muscle-group recovery based on training.recentWorkouts.',
    JSON.stringify(payload),
  ].join('\n\n');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': geminiApiKey,
      },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_PROMPT }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema,
          temperature: 0.4,
          maxOutputTokens: 1024,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn(
        `[daily-brief] Gemini returned HTTP ${res.status}: ${errText.slice(0, 240)}`
      );
      return null;
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>;
        };
      }>;
    };

    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      console.warn('[daily-brief] Gemini returned empty response text');
      return null;
    }

    const parsed = JSON.parse(rawText);
    return validateAndNormalizeAiOutput(parsed, payload, aiModel);
  } catch (err) {
    console.warn(
      '[daily-brief] Gemini generation error:',
      err instanceof Error ? err.message : String(err)
    );
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const geminiApiKey = (Deno.env.get('GEMINI_API_KEY') ?? '').trim();
    const aiModel = (Deno.env.get('AI_MODEL') ?? DEFAULT_AI_MODEL).trim() || DEFAULT_AI_MODEL;

    if (!supabaseUrl || (!supabaseAnonKey && !serviceRoleKey)) {
      return jsonResponse({ error: 'Server configuration error: missing Supabase credentials' }, 500);
    }

    // 1. Verify authenticated Supabase user JWT
    const authHeader = req.headers.get('Authorization') ?? '';
    const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!tokenMatch) {
      return jsonResponse({ error: 'Unauthorized: missing Bearer token' }, 401);
    }
    const jwt = tokenMatch[1];

    const authClient = createClient(supabaseUrl, serviceRoleKey ?? supabaseAnonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: authData, error: authError } = await authClient.auth.getUser(jwt);
    if (authError || !authData?.user) {
      return jsonResponse({ error: 'Unauthorized: invalid or expired session token' }, 401);
    }
    const userId = authData.user.id;

    // 1b. Enforce Pro subscription entitlement BEFORE checking daily_briefs or calling Gemini
    const { data: profileRow, error: profileErr } = await authClient
      .from('profiles')
      .select('is_pro, pro_expires_at')
      .eq('id', userId)
      .maybeSingle();

    if (profileErr) {
      console.warn('[daily-brief] Pro entitlement lookup failed:', profileErr.message);
    }

    const appMetaPro = authData.user.app_metadata?.is_pro === true;
    const profileProActive =
      profileRow?.is_pro === true &&
      (!profileRow.pro_expires_at || Date.parse(String(profileRow.pro_expires_at)) > Date.now());
    const hasProEntitlement = profileProActive || appMetaPro;

    if (!hasProEntitlement) {
      return jsonResponse({ error: 'pro_required' }, 403);
    }

    // Use user-scoped client (enforcing RLS) whenever ANON key is present
    const dbClient = supabaseAnonKey
      ? createClient(supabaseUrl, supabaseAnonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: {
            headers: {
              Authorization: `Bearer ${jwt}`,
            },
          },
        })
      : authClient;

    // 2. Parse and strictly sanitize anonymized telemetry payload (zero PII)
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }

    const sanitized = sanitizePayload(rawBody);
    if ('error' in sanitized) {
      return jsonResponse({ error: sanitized.error }, 400);
    }

    // 3. Once-a-day cache check in `daily_briefs` BEFORE calling Gemini
    const { data: existingRow, error: selectErr } = await dbClient
      .from('daily_briefs')
      .select(
        'id, brief_date, readiness_tier, headline, summary, day_plan, recommended_workouts, model_used, created_at'
      )
      .eq('user_id', userId)
      .eq('brief_date', sanitized.briefDate)
      .maybeSingle();

    if (selectErr) {
      console.warn('[daily-brief] Cache lookup failed:', selectErr.message);
    }

    if (existingRow) {
      return jsonResponse({
        brief: existingRow,
        cached: true,
        source: 'cache',
      });
    }

    // 4. Generate brief via Gemini (with resilient deterministic fallback if key missing or API fails)
    const hasUsableKey =
      geminiApiKey.length > 0 &&
      !geminiApiKey.includes('PASTE_YOUR_GEMINI_KEY_HERE') &&
      !geminiApiKey.includes('YOUR_GEMINI_KEY');

    let aiBrief: DailyBriefOutput | null = null;
    if (hasUsableKey) {
      aiBrief = await generateBriefWithGemini(sanitized, geminiApiKey, aiModel);
    }

    if (!aiBrief) {
      // Do NOT cache error/missing-key fallbacks in `daily_briefs`
      const fallbackBrief = buildDeterministicBrief(sanitized);
      return jsonResponse({
        brief: fallbackBrief,
        cached: false,
        source: 'fallback',
      });
    }

    // 5. Persist validated AI brief to `daily_briefs` (handle concurrent race on unique constraint)
    const { data: insertedRow, error: insertErr } = await dbClient
      .from('daily_briefs')
      .insert({
        user_id: userId,
        brief_date: aiBrief.brief_date,
        readiness_tier: aiBrief.readiness_tier,
        headline: aiBrief.headline,
        summary: aiBrief.summary,
        day_plan: aiBrief.day_plan,
        recommended_workouts: aiBrief.recommended_workouts,
        model_used: aiBrief.model_used,
      })
      .select(
        'id, brief_date, readiness_tier, headline, summary, day_plan, recommended_workouts, model_used, created_at'
      )
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        const { data: racedRow } = await dbClient
          .from('daily_briefs')
          .select(
            'id, brief_date, readiness_tier, headline, summary, day_plan, recommended_workouts, model_used, created_at'
          )
          .eq('user_id', userId)
          .eq('brief_date', sanitized.briefDate)
          .maybeSingle();
        if (racedRow) {
          return jsonResponse({
            brief: racedRow,
            cached: true,
            source: 'cache',
          });
        }
      }
      console.warn('[daily-brief] Failed to insert daily_briefs row:', insertErr.message);
      return jsonResponse({
        brief: aiBrief,
        cached: false,
        source: 'ai',
      });
    }

    return jsonResponse({
      brief: insertedRow,
      cached: false,
      source: 'ai',
    });
  } catch (err) {
    console.error('[daily-brief] Unhandled error:', err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal daily-brief error' },
      500
    );
  }
});
