import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCatalogCandidates,
  buildDailyBriefPayload,
  clearDailyBriefCacheForTests,
  determineDeterministicReadinessTier,
  fetchDailyBrief,
  generateDeterministicDailyBrief,
  getCachedDailyBrief,
  hasSleepDataForDate,
  resolveDailyBriefGateState,
  saveCachedDailyBrief,
} from './dailyBrief';
import {
  clearNotifiedBriefDatesForTests,
  DEFAULT_MORNING_BRIEF_PREFERENCES,
  extractMorningBriefPreferencesFromMetadata,
  onDailyBriefGenerated,
} from './briefNotifications';
import { generateDailyCuratedSessions } from './curatedSessions';
import { STARTER_YOUTUBE_CATALOG } from './youtubeCatalog';
import { computeEstimatedSleepScore } from './sleepAnalytics';
import type {
  HealthVitalsSnapshot,
  ManualSleepLog,
  SleepSessionTelemetry,
  WorkoutLogEntry,
} from '../types/somatra';

function makeWorkoutLog(overrides: Partial<WorkoutLogEntry> = {}): WorkoutLogEntry {
  return {
    id: 'w-1',
    workoutTitle: '35-Minute Dumbbell Hypertrophy',
    category: 'Strength',
    source: 'youtube',
    sourceType: 'youtube',
    durationSec: 2100,
    caloriesBurned: 360,
    avgHr: 144,
    maxHr: 170,
    hrZones: { z1: 10, z2: 25, z3: 35, z4: 22, z5: 8 },
    rpe: 8,
    wearableProvider: 'apple_watch',
    completedAt: '2026-12-24T15:00:00.000Z',
    ...overrides,
  };
}

function makeWearableSleep(overrides: Partial<SleepSessionTelemetry> = {}): SleepSessionTelemetry {
  return {
    sessionDate: '2026-12-25',
    bedtimeLabel: '10:30 PM',
    wakeTimeLabel: '6:30 AM',
    sleepScore: 88,
    totalDurationMin: 480,
    efficiencyPct: 93,
    avgHr: 52,
    lowestHr: 47,
    hrDipMinuteOffset: 105,
    avgSpo2: 98,
    avgHrvMs: 74,
    respiratoryRate: 14.0,
    breathingDisturbancesPerHr: 0,
    stageTotalsMin: { Awake: 15, REM: 115, Core: 235, Deep: 115 },
    hypnogram: [
      { startHourOffset: 0, durationMin: 115, stage: 'Deep' },
      { startHourOffset: 2, durationMin: 235, stage: 'Core' },
      { startHourOffset: 6, durationMin: 115, stage: 'REM' },
      { startHourOffset: 7.75, durationMin: 15, stage: 'Awake' },
    ],
    overnightHrCurve: [56, 51, 47, 50, 54],
    overnightSpo2Curve: [98, 98, 97, 98],
    flags: [],
    ...overrides,
  };
}

function makeVitals(overrides: Partial<HealthVitalsSnapshot> = {}): HealthVitalsSnapshot {
  return {
    recordedDate: '2026-12-25',
    readinessScore: 86,
    strainScore: 11.4,
    hrvMs: 74,
    hrvBaselineMs: 64,
    restingHr: 50,
    spo2Pct: 98,
    wristTempDeltaC: 0.0,
    vo2Max: 48,
    respiratoryRate: 14.0,
    stressEdaScore: 22,
    ecgStatus: 'Sinus Rhythm',
    hrvTrend7d: [62, 65, 64, 66, 68, 70, 74],
    ...overrides,
  };
}

test('buildCatalogCandidates returns 8-12 balanced real workouts and sessions with unique IDs', () => {
  const sessions = generateDailyCuratedSessions('2026-12-25', STARTER_YOUTUBE_CATALOG);
  const candidates = buildCatalogCandidates(STARTER_YOUTUBE_CATALOG, sessions, 12);

  assert.ok(candidates.length >= 8 && candidates.length <= 12);
  const ids = new Set(candidates.map((c) => c.id));
  assert.equal(ids.size, candidates.length);
  assert.ok(candidates.some((c) => c.type === 'session'));
  assert.ok(candidates.some((c) => c.type === 'workout'));
  // Ensure recovery and higher-intensity categories are both represented
  assert.ok(
    candidates.some((c) => c.category === 'Yoga' || c.category === 'Mobility' || c.category === 'Meditation')
  );
  assert.ok(candidates.some((c) => c.category === 'HIIT' || c.category === 'Strength'));
});

test('buildDailyBriefPayload produces strictly anonymized telemetry with zero PII', () => {
  const sessions = generateDailyCuratedSessions('2026-12-25', STARTER_YOUTUBE_CATALOG);
  const manualLogs: Record<string, ManualSleepLog> = {
    '2026-12-25': {
      sessionDate: '2026-12-25',
      bedtime: '22:30',
      wakeTime: '06:30',
      totalDurationMin: 480,
      subjectiveRating: 4,
      tags: ['Cool Room'],
      updatedAt: '2026-12-25T07:00:00Z',
    },
    '2026-12-24': {
      sessionDate: '2026-12-24',
      bedtime: '22:45',
      wakeTime: '06:30',
      totalDurationMin: 465,
      subjectiveRating: 4,
      updatedAt: '2026-12-24T07:00:00Z',
    },
    '2026-12-23': {
      sessionDate: '2026-12-23',
      bedtime: '22:15',
      wakeTime: '06:15',
      totalDurationMin: 480,
      subjectiveRating: 5,
      updatedAt: '2026-12-23T07:00:00Z',
    },
  };

  const logs: WorkoutLogEntry[] = [
    makeWorkoutLog({
      id: 'w-yesterday',
      category: 'Strength',
      durationSec: 2100, // 35 min
      caloriesBurned: 380,
      rpe: 8,
      completedAt: '2026-12-24T18:00:00.000Z',
    }),
    makeWorkoutLog({
      id: 'w-3d-ago',
      category: 'Cardio',
      durationSec: 1500, // 25 min
      caloriesBurned: 260,
      rpe: 6,
      completedAt: '2026-12-22T18:00:00.000Z',
    }),
    makeWorkoutLog({
      id: 'w-old-excluded',
      category: 'HIIT',
      durationSec: 1800,
      caloriesBurned: 400,
      rpe: 9,
      completedAt: '2026-12-10T18:00:00.000Z',
    }),
  ];

  const payload = buildDailyBriefPayload({
    briefDate: '2026-12-25',
    selectedGoals: ['strength', 'better_sleep'],
    hasTelemetry: true,
    sleepTelemetry: makeWearableSleep(),
    wearableSleepSessions: {
      '2026-12-25': makeWearableSleep(),
      '2026-12-24': makeWearableSleep({ sessionDate: '2026-12-24', lowestHr: 51, avgHr: 55 }),
      '2026-12-23': makeWearableSleep({ sessionDate: '2026-12-23', lowestHr: 52, avgHr: 56 }),
    },
    manualSleepLogs: manualLogs,
    vitalsTelemetry: makeVitals(),
    workoutLogs: logs,
    videos: STARTER_YOUTUBE_CATALOG,
    todayPlatformSessions: sessions,
  });

  // Zero PII check on serialized payload keys
  const serialized = JSON.stringify(payload);
  assert.ok(!serialized.includes('email'));
  assert.ok(!serialized.includes('user_id'));
  assert.ok(!serialized.includes('userId'));
  assert.ok(!serialized.includes('birthDate'));
  assert.ok(!serialized.includes('full_name'));

  assert.equal(payload.briefDate, '2026-12-25');
  assert.deepEqual(payload.focuses, ['Strength & Hypertrophy', 'Deep Sleep & Architecture']);
  assert.equal(payload.sleep.lastNightDurationMin, 480);
  assert.equal(payload.sleep.targetDurationMin, 480);
  assert.equal(payload.training.activeMinutes7d, 60);
  assert.equal(payload.training.weeklyCalories7d, 640);
  assert.equal(payload.training.workoutsCount7d, 2);
  assert.equal(payload.training.yesterdayWorkout?.category, 'Strength');
  assert.equal(payload.training.yesterdayWorkout?.durationMin, 35);
  assert.ok(payload.training.hrZones7d !== null);
  assert.equal(payload.vitals?.hrvMs, 74);
  assert.equal(payload.vitals?.hrvBaselineMs, 64);
  assert.equal(payload.vitals?.restingHr, 50);
  assert.equal(payload.vitals?.restingHrBaseline, 52);
  assert.ok(payload.catalogCandidates.length >= 8 && payload.catalogCandidates.length <= 12);
});

test('generateDeterministicDailyBrief selects recovery tier and gentle catalog workouts when sleep is poor and diagnostics elevated', () => {
  const sessions = generateDailyCuratedSessions('2026-12-25', STARTER_YOUTUBE_CATALOG);
  const payload = buildDailyBriefPayload({
    briefDate: '2026-12-25',
    selectedGoals: ['hiit', 'better_sleep'],
    hasTelemetry: true,
    sleepTelemetry: makeWearableSleep({
      sleepScore: 54,
      totalDurationMin: 315, // 5h 15m (-2h 45m vs 8h target)
      hrDipMinuteOffset: 195,
      efficiencyPct: 76,
    }),
    wearableSleepSessions: {
      '2026-12-25': makeWearableSleep({ sleepScore: 54, totalDurationMin: 315 }),
      '2026-12-24': makeWearableSleep({ sessionDate: '2026-12-24', totalDurationMin: 340, lowestHr: 48 }),
      '2026-12-23': makeWearableSleep({ sessionDate: '2026-12-23', totalDurationMin: 350, lowestHr: 49 }),
    },
    manualSleepLogs: {},
    vitalsTelemetry: makeVitals({
      readinessScore: 52,
      hrvMs: 46,
      hrvBaselineMs: 65,
      restingHr: 57,
    }),
    workoutLogs: [
      makeWorkoutLog({
        category: 'HIIT',
        durationSec: 2100,
        rpe: 9,
        completedAt: '2026-12-24T17:00:00.000Z',
      }),
    ],
    videos: STARTER_YOUTUBE_CATALOG,
    todayPlatformSessions: sessions,
  });

  assert.equal(determineDeterministicReadinessTier(payload), 'recovery');

  const brief = generateDeterministicDailyBrief(payload);
  assert.equal(brief.readinessTier, 'recovery');
  assert.equal(brief.source, 'fallback');
  assert.equal(brief.modelUsed, 'deterministic-fallback');
  assert.ok(brief.headline.length >= 10);
  assert.ok(brief.summary.includes('5h 15m'));
  assert.ok(brief.dayPlan.morning.length > 20);
  assert.ok(brief.dayPlan.training.includes('Zone 1–2'));
  assert.ok(brief.dayPlan.evening.includes('8h 00m'));
  assert.equal(brief.recommendedWorkouts.length, 2);

  // Every recommended workout ID must exist verbatim in catalogCandidates
  const candidateMap = new Map(payload.catalogCandidates.map((c) => [c.id, c]));
  for (const rec of brief.recommendedWorkouts) {
    const match = candidateMap.get(rec.id);
    assert.ok(match, `Expected candidate ${rec.id} to exist in catalogCandidates`);
    assert.equal(rec.title, match.title);
    assert.equal(rec.type, match.type);
    assert.ok(rec.reason.length > 15);
  }

  // Primary pick on recovery day should be Yoga, Mobility, or Meditation
  const primaryCandidate = candidateMap.get(brief.recommendedWorkouts[0].id)!;
  assert.ok(
    ['Yoga', 'Mobility', 'Meditation'].includes(primaryCandidate.category),
    `Expected recovery category, got ${primaryCandidate.category}`
  );
});

test('generateDeterministicDailyBrief selects push tier when well-rested with strong HRV', () => {
  const sessions = generateDailyCuratedSessions('2026-12-25', STARTER_YOUTUBE_CATALOG);
  const payload = buildDailyBriefPayload({
    briefDate: '2026-12-25',
    selectedGoals: ['strength', 'hiit'],
    hasTelemetry: true,
    sleepTelemetry: makeWearableSleep({
      sleepScore: 92,
      totalDurationMin: 505,
    }),
    wearableSleepSessions: {
      '2026-12-25': makeWearableSleep({ sleepScore: 92, totalDurationMin: 505 }),
      '2026-12-24': makeWearableSleep({ sessionDate: '2026-12-24', totalDurationMin: 490 }),
      '2026-12-23': makeWearableSleep({ sessionDate: '2026-12-23', totalDurationMin: 495 }),
    },
    manualSleepLogs: {},
    vitalsTelemetry: makeVitals({
      readinessScore: 89,
      hrvMs: 78,
      hrvBaselineMs: 65,
      restingHr: 48,
    }),
    workoutLogs: [
      makeWorkoutLog({
        category: 'Yoga',
        durationSec: 1320,
        rpe: 3,
        completedAt: '2026-12-24T09:00:00.000Z',
      }),
    ],
    videos: STARTER_YOUTUBE_CATALOG,
    todayPlatformSessions: sessions,
  });

  const brief = generateDeterministicDailyBrief(payload);
  assert.equal(brief.readinessTier, 'push');
  assert.equal(brief.recommendedWorkouts.length, 2);

  const candidateMap = new Map(payload.catalogCandidates.map((c) => [c.id, c]));
  const primaryCandidate = candidateMap.get(brief.recommendedWorkouts[0].id)!;
  const altCandidate = candidateMap.get(brief.recommendedWorkouts[1].id)!;
  assert.ok(
    ['HIIT', 'Strength', 'Cardio'].includes(primaryCandidate.category),
    `Expected high-output primary category, got ${primaryCandidate.category}`
  );
  assert.notEqual(primaryCandidate.id, altCandidate.id);
});

test('fetchDailyBrief returns local deterministic brief in Demo Mode and honors date-keyed cache', async () => {
  clearDailyBriefCacheForTests();
  const sessions = generateDailyCuratedSessions('2026-12-25', STARTER_YOUTUBE_CATALOG);
  const payload = buildDailyBriefPayload({
    briefDate: '2026-12-25',
    selectedGoals: ['mobility'],
    hasTelemetry: false,
    sleepTelemetry: null,
    wearableSleepSessions: {},
    manualSleepLogs: {},
    vitalsTelemetry: null,
    workoutLogs: [],
    videos: STARTER_YOUTUBE_CATALOG,
    todayPlatformSessions: sessions,
  });

  const demoBrief = await fetchDailyBrief(payload, {
    isPro: true,
    isAuthenticated: false,
    isDemoMode: true,
    userId: null,
  });
  assert.ok(demoBrief);
  assert.equal(demoBrief.source, 'fallback');
  assert.equal(demoBrief.briefDate, '2026-12-25');

  // Verify per-user date-keyed cache hit avoids network call
  const cachedAiBrief = {
    ...demoBrief,
    headline: 'Cached AI Readiness Brief',
    modelUsed: 'gemini-2.5-flash-lite',
    source: 'ai' as const,
  };
  saveCachedDailyBrief(cachedAiBrief, 'user-abc', false);
  assert.equal(getCachedDailyBrief('2026-12-25', 'user-abc')?.headline, 'Cached AI Readiness Brief');
  assert.equal(getCachedDailyBrief('2026-12-26', 'user-abc'), null);

  const fetched = await fetchDailyBrief(payload, {
    isPro: true,
    isAuthenticated: true,
    isDemoMode: false,
    userId: 'user-abc',
  });
  assert.ok(fetched);
  assert.equal(fetched.headline, 'Cached AI Readiness Brief');
  assert.equal(fetched.source, 'ai');
});

test('Free (non-Pro) users never trigger daily-brief calls and always resolve to locked_pro state', async () => {
  clearDailyBriefCacheForTests();
  const sessions = generateDailyCuratedSessions('2026-12-25', STARTER_YOUTUBE_CATALOG);
  const payload = buildDailyBriefPayload({
    briefDate: '2026-12-25',
    selectedGoals: ['strength', 'better_sleep'],
    hasTelemetry: true,
    sleepTelemetry: makeWearableSleep(),
    wearableSleepSessions: { '2026-12-25': makeWearableSleep() },
    manualSleepLogs: {},
    vitalsTelemetry: makeVitals(),
    workoutLogs: [],
    videos: STARTER_YOUTUBE_CATALOG,
    todayPlatformSessions: sessions,
  });

  // Gate state is always locked_pro for free users even when sleep synced & auto-generate enabled
  assert.equal(
    resolveDailyBriefGateState({
      isPro: false,
      enabled: true,
      hasTodaySleepData: true,
      hasBrief: false,
    }),
    'locked_pro'
  );
  assert.equal(
    resolveDailyBriefGateState({
      isPro: true,
      enabled: true,
      hasTodaySleepData: false,
      hasBrief: false,
    }),
    'awaiting_sleep'
  );
  assert.equal(
    resolveDailyBriefGateState({
      isPro: true,
      enabled: false,
      hasTodaySleepData: true,
      hasBrief: false,
    }),
    'paused'
  );
  assert.equal(
    resolveDailyBriefGateState({
      isPro: true,
      enabled: true,
      hasTodaySleepData: true,
      hasBrief: true,
    }),
    'ready'
  );

  // fetchDailyBrief immediately returns null for free users without calling Edge Function or generating a brief
  const freeAuthed = await fetchDailyBrief(payload, {
    isPro: false,
    isAuthenticated: true,
    isDemoMode: false,
    userId: 'free-user-1',
  });
  assert.equal(freeAuthed, null);
  assert.equal(getCachedDailyBrief('2026-12-25', 'free-user-1'), null);

  const freeDemo = await fetchDailyBrief(payload, {
    isPro: false,
    isAuthenticated: false,
    isDemoMode: true,
    userId: null,
  });
  assert.equal(freeDemo, null);
});

test('daily-brief muscle-group rotation avoids back-to-back heavy lower_body recommendations and explains the smart split', () => {
  const lowerBodyVideo = {
    id: 'vid-lower-heavy',
    youtubeVideoId: 'lowerLeg001',
    title: '35-Minute Heavy Lower Body Glutes, Quads & Hamstrings Hypertrophy',
    thumbnailUrl: 'https://i.ytimg.com/vi/lowerLeg001/hqdefault.jpg',
    durationSec: 2100,
    channelTitle: 'Somatra Strength',
    channelId: 'UCstr01',
    category: 'Strength' as const,
    difficulty: 'Advanced' as const,
    equipment: ['Dumbbells'],
    muscleFocus: ['Legs', 'Glutes', 'Quads', 'Hamstrings'],
    estimatedCalories: 360,
    recoveryFit: 'Push Hard' as const,
    tags: ['Lower Body'],
    description: 'Heavy squats, lunges, and glutes leg day.',
  };

  const upperBodyVideo = {
    id: 'vid-upper-arms',
    youtubeVideoId: 'upperArm002',
    title: '30-Minute Upper Body Strength — Arms, Chest, Shoulders & Back',
    thumbnailUrl: 'https://i.ytimg.com/vi/upperArm002/hqdefault.jpg',
    durationSec: 1800,
    channelTitle: 'Somatra Strength',
    channelId: 'UCstr01',
    category: 'Strength' as const,
    difficulty: 'Intermediate' as const,
    equipment: ['Dumbbells'],
    muscleFocus: ['Arms', 'Chest', 'Shoulders', 'Back'],
    estimatedCalories: 310,
    recoveryFit: 'Balanced' as const,
    tags: ['Upper Body'],
    description: 'Dumbbell presses, rows, biceps and triceps.',
  };

  const mobilityVideo = {
    id: 'vid-mob-recovery',
    youtubeVideoId: 'mobRec00003',
    title: '15-Minute Hip & Hamstring Mobility Decompression Stretch',
    thumbnailUrl: 'https://i.ytimg.com/vi/mobRec00003/hqdefault.jpg',
    durationSec: 900,
    channelTitle: 'Somatra Mobility',
    channelId: 'UCmob01',
    category: 'Mobility' as const,
    difficulty: 'Beginner' as const,
    equipment: ['Yoga Mat'],
    muscleFocus: ['Hips', 'Hamstrings'],
    estimatedCalories: 75,
    recoveryFit: 'Active Recovery' as const,
    tags: ['Mobility'],
    description: 'Gentle lower body recovery stretch.',
  };

  const payload = buildDailyBriefPayload({
    briefDate: '2026-12-25',
    selectedGoals: ['strength'],
    hasTelemetry: true,
    sleepTelemetry: makeWearableSleep({ sleepScore: 90, totalDurationMin: 500 }),
    wearableSleepSessions: {
      '2026-12-25': makeWearableSleep({ sleepScore: 90, totalDurationMin: 500 }),
    },
    manualSleepLogs: {},
    vitalsTelemetry: makeVitals({ readinessScore: 88, hrvMs: 76, hrvBaselineMs: 65 }),
    workoutLogs: [
      makeWorkoutLog({
        id: 'log-yest-legs',
        youtubeVideoId: 'lowerLeg001',
        workoutTitle: '35-Minute Heavy Lower Body Glutes, Quads & Hamstrings Hypertrophy',
        category: 'Strength',
        durationSec: 2100,
        rpe: 8,
        completedAt: '2026-12-24T17:00:00.000Z',
      }),
    ],
    videos: [lowerBodyVideo, upperBodyVideo, mobilityVideo],
    todayPlatformSessions: [],
  });

  // Verify recentWorkouts carries 48h muscle_groups & body_focus
  assert.equal(payload.training.recentWorkouts.length, 1);
  assert.equal(payload.training.recentWorkouts[0].body_focus, 'lower_body');
  assert.ok(payload.training.recentWorkouts[0].muscle_groups.includes('legs'));
  assert.ok(payload.training.recentWorkouts[0].muscle_groups.includes('glutes'));

  // Verify catalogCandidates carry muscle_groups, body_focus, and equipment
  const upperCandidate = payload.catalogCandidates.find((c) => c.id === 'vid-upper-arms');
  const lowerCandidate = payload.catalogCandidates.find((c) => c.id === 'vid-lower-heavy');
  assert.ok(upperCandidate);
  assert.ok(lowerCandidate);
  assert.equal(upperCandidate.body_focus, 'upper_body');
  assert.ok(upperCandidate.muscle_groups.includes('arms'));
  assert.ok(upperCandidate.equipment.includes('dumbbells'));
  assert.equal(lowerCandidate.body_focus, 'lower_body');

  // Verify deterministic coach avoids back-to-back heavy lower_body and recommends upper_body instead
  const brief = generateDeterministicDailyBrief(payload);
  assert.equal(brief.recommendedWorkouts.length, 2);
  assert.notEqual(brief.recommendedWorkouts[0].id, 'vid-lower-heavy');
  assert.equal(brief.recommendedWorkouts[0].id, 'vid-upper-arms');
  assert.match(brief.recommendedWorkouts[0].reason, /lower body/i);
  assert.match(brief.recommendedWorkouts[0].reason, /upper body/i);
});

test('hasSleepDataForDate detects today wearable sync or manual sleep log accurately', () => {
  assert.equal(
    hasSleepDataForDate('2026-12-25', {
      hasTelemetry: false,
      sleepTelemetry: null,
      wearableSleepSessions: {},
      manualSleepLogs: {},
    }),
    false
  );

  // Manual sleep log for today triggers true even without a wearable
  assert.equal(
    hasSleepDataForDate('2026-12-25', {
      hasTelemetry: false,
      sleepTelemetry: null,
      wearableSleepSessions: {},
      manualSleepLogs: {
        '2026-12-25': {
          sessionDate: '2026-12-25',
          bedtime: '23:00',
          wakeTime: '07:00',
          totalDurationMin: 480,
          subjectiveRating: 4,
          updatedAt: '2026-12-25T07:05:00Z',
        },
      },
    }),
    true
  );

  // Wearable sleep for yesterday does not falsely satisfy today's date
  assert.equal(
    hasSleepDataForDate('2026-12-25', {
      hasTelemetry: true,
      sleepTelemetry: makeWearableSleep({ sessionDate: '2026-12-24' }),
      wearableSleepSessions: { '2026-12-24': makeWearableSleep({ sessionDate: '2026-12-24' }) },
      manualSleepLogs: {},
    }),
    false
  );

  // Wearable sleep synced for today triggers true
  assert.equal(
    hasSleepDataForDate('2026-12-25', {
      hasTelemetry: true,
      sleepTelemetry: makeWearableSleep({ sessionDate: '2026-12-25' }),
      wearableSleepSessions: { '2026-12-25': makeWearableSleep({ sessionDate: '2026-12-25' }) },
      manualSleepLogs: {},
    }),
    true
  );
});

test('onDailyBriefGenerated honors notifyWhenReady preference and deduplicates per calendar date', () => {
  clearNotifiedBriefDatesForTests();
  const sampleBrief = generateDeterministicDailyBrief(
    buildDailyBriefPayload({
      briefDate: '2026-12-25',
      selectedGoals: ['better_sleep'],
      hasTelemetry: false,
      sleepTelemetry: null,
      wearableSleepSessions: {},
      manualSleepLogs: {},
      vitalsTelemetry: null,
      workoutLogs: [],
      videos: STARTER_YOUTUBE_CATALOG,
      todayPlatformSessions: [],
    })
  );

  // Disabled notification opt-in does not fire
  assert.equal(
    onDailyBriefGenerated(sampleBrief, { enabled: true, notifyWhenReady: false }),
    false
  );

  // Enabled opt-in fires once for today, then deduplicates subsequent calls
  assert.equal(
    onDailyBriefGenerated(sampleBrief, DEFAULT_MORNING_BRIEF_PREFERENCES),
    true
  );
  assert.equal(
    onDailyBriefGenerated(sampleBrief, DEFAULT_MORNING_BRIEF_PREFERENCES),
    false
  );

  // Metadata extractor parses persisted Supabase preferences cleanly
  assert.deepEqual(
    extractMorningBriefPreferencesFromMetadata({
      morning_brief_preferences: { enabled: false, notifyWhenReady: true },
    }),
    { enabled: false, notifyWhenReady: true }
  );
  assert.equal(extractMorningBriefPreferencesFromMetadata({}), null);
});

test('buildDailyBriefPayload uses unified 0-100 manual sleep score and emits zero /5 strings', () => {
  const manualLogs: Record<string, ManualSleepLog> = {
    '2026-12-25': {
      sessionDate: '2026-12-25',
      bedtime: '23:30',
      wakeTime: '06:00',
      totalDurationMin: 390,
      subjectiveRating: 2,
      tags: ['Late Caffeine'],
      updatedAt: '2026-12-25T06:15:00Z',
    },
  };

  const payload = buildDailyBriefPayload({
    briefDate: '2026-12-25',
    selectedGoals: ['better_sleep'],
    hasTelemetry: false,
    sleepTelemetry: null,
    wearableSleepSessions: {},
    manualSleepLogs: manualLogs,
    vitalsTelemetry: null,
    workoutLogs: [],
    videos: STARTER_YOUTUBE_CATALOG,
    todayPlatformSessions: [],
  });

  assert.equal(payload.sleep.sleepScore, computeEstimatedSleepScore(390, 2));
  assert.ok(payload.sleep.sleepScore !== null && payload.sleep.sleepScore >= 0 && payload.sleep.sleepScore <= 100);
  const serialized = JSON.stringify(payload);
  assert.equal(serialized.includes('/5'), false);
});
