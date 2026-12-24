import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDailySeededShuffle,
  buildOfficialYouTubeEmbedUrl,
  buildTightenedYouTubeSearchQuery,
  capChannelConcentration,
  CATEGORY_SUB_QUERIES,
  deriveUploadsPlaylistId,
  filterCuratedPoolVideos,
  filterOutYouTubeShorts,
  filterValidWorkoutVideos,
  filterWorkoutCatalog,
  getDailyCategoryQuery,
  hasConflictingCategoryTitle,
  hasWorkoutSessionSignal,
  inferWorkoutDifficulty,
  isNonWorkoutTalkingHead,
  isYouTubeShort,
  parseIso8601DurationToSec,
  resolveYouTubeVideoDuration,
  shouldAutoUpsertCategorySearch,
  STARTER_YOUTUBE_CATALOG,
  YOUTUBE_NEGATIVE_SEARCH_TERMS,
} from './youtubeCatalog';
import {
  EXERCISE_CATEGORIES,
  filterCuratedSessions,
  generateDailyCuratedSessions,
  generateDailyCuratedSessionsForDate,
  isNicheCuratedExclusion,
} from './curatedSessions';
import type { FitnessVideo } from '../types/somatra';
import { CREATOR_CACHE_TTL_DAYS, isCreatorCacheFresh } from './fitnessSync';
import {
  computeEstimatedCalories,
  computeHrZoneDistribution,
  computeWorkoutTimeMetrics,
  deriveEffortFromHrZone,
  RESTING_MEDITATION_KCAL_PER_MIN,
} from './workoutMetrics';

test('YouTube catalog builds 100% ToS-compliant official embed URLs configured for YT.Player JS API', () => {
  const url = buildOfficialYouTubeEmbedUrl('ml6cT4AZdqI', { autoplay: true });
  assert.ok(url.startsWith('https://www.youtube-nocookie.com/embed/ml6cT4AZdqI?'));
  assert.ok(url.includes('controls=0'));
  assert.ok(url.includes('disablekb=1'));
  assert.ok(url.includes('fs=0'));
  assert.ok(url.includes('rel=0'));
  assert.ok(url.includes('modestbranding=1'));
  assert.ok(url.includes('enablejsapi=1'));
  assert.ok(url.includes('playsinline=1'));
});

test('inferWorkoutDifficulty deterministically classifies Advanced, Beginner, and Intermediate workouts', () => {
  // Advanced signals
  assert.equal(
    inferWorkoutDifficulty('20-Min Brutal Tabata Burnout (No Rest)', '', 1200, 'HIIT'),
    'Advanced'
  );
  assert.equal(
    inferWorkoutDifficulty('30-Min Heavy Dumbbell Hypertrophy', '', 1800, 'Strength'),
    'Advanced'
  );
  assert.equal(
    inferWorkoutDifficulty('40-Min Power Yoga Flow', '', 2400, 'Yoga'),
    'Advanced'
  );
  assert.equal(
    inferWorkoutDifficulty('40-Min Full Body Athletic Conditioning', 'Sweat intervals', 2400, 'HIIT'),
    'Advanced'
  );

  // Beginner signals
  assert.equal(
    inferWorkoutDifficulty('15-Min Beginner Full Body Low Impact', 'Apartment friendly', 900, 'Cardio'),
    'Beginner'
  );
  assert.equal(
    inferWorkoutDifficulty('20-Min Morning Mobility Flow', 'Joint health', 1200, 'Mobility'),
    'Beginner'
  );
  assert.equal(
    inferWorkoutDifficulty('18-Min Evening Wind-Down Stretch', '', 1080, 'Mobility'),
    'Beginner'
  );

  // Intermediate fallback
  assert.equal(
    inferWorkoutDifficulty('25-Min Full Body Dumbbell Circuit', 'Steady pace', 1500, 'Strength'),
    'Intermediate'
  );
  assert.equal(
    inferWorkoutDifficulty('25-Min Cardio Sweat Follow Along', 'Zone 2 to Zone 3', 1500, 'Cardio'),
    'Intermediate'
  );
});

test('filterWorkoutCatalog filters by category, equipment, duration, and search query', () => {
  const yogaOnly = filterWorkoutCatalog(STARTER_YOUTUBE_CATALOG, { category: 'Yoga' });
  assert.ok(yogaOnly.length >= 1);
  assert.ok(yogaOnly.every((v) => v.category === 'Yoga'));

  const shortNoEquip = filterWorkoutCatalog(STARTER_YOUTUBE_CATALOG, {
    equipment: 'No Equipment',
    maxDurationMin: 30,
  });
  assert.ok(shortNoEquip.length >= 1);
  assert.ok(shortNoEquip.every((v) => v.equipment.length === 0 && v.durationSec <= 1800));

  const searchHrv = filterWorkoutCatalog(STARTER_YOUTUBE_CATALOG, { query: 'hrv' });
  assert.ok(searchHrv.length >= 1);
});

test('parseIso8601DurationToSec parses YouTube Data API v3 ISO durations', () => {
  assert.equal(parseIso8601DurationToSec('PT25M30S'), 1530);
  assert.equal(parseIso8601DurationToSec('PT1H5M'), 3900);
});

test('applyDailySeededShuffle is deterministic for a user+date and pushes recently completed videos down', () => {
  const completedId = STARTER_YOUTUBE_CATALOG[0].youtubeVideoId;
  const run1 = applyDailySeededShuffle(STARTER_YOUTUBE_CATALOG, {
    userId: 'user-123',
    dateKey: '2026-12-22',
    recentlyCompletedIds: [completedId],
  });
  const run2 = applyDailySeededShuffle(STARTER_YOUTUBE_CATALOG, {
    userId: 'user-123',
    dateKey: '2026-12-22',
    recentlyCompletedIds: [completedId],
  });
  assert.deepEqual(
    run1.map((v) => v.youtubeVideoId),
    run2.map((v) => v.youtubeVideoId)
  );
  assert.equal(run1[run1.length - 1].youtubeVideoId, completedId);
});

test('deriveUploadsPlaylistId converts UC channel IDs to UU uploads playlist IDs', () => {
  assert.equal(
    deriveUploadsPlaylistId('UCpis3RcTw6t47XO0R_KY4WQ'),
    'UUpis3RcTw6t47XO0R_KY4WQ'
  );
  assert.equal(deriveUploadsPlaylistId('invalid-id'), null);
});

test('getDailyCategoryQuery returns a valid sub-query for each category', () => {
  const q1 = getDailyCategoryQuery('HIIT', '2026-12-22');
  const q2 = getDailyCategoryQuery('HIIT', '2026-12-22');
  assert.equal(q1, q2);
  assert.ok(q1.toLowerCase().includes('hiit'));
});

test('generateDailyCuratedSessions produces 1 multi-video session per exercise type (6 total) with zero same-day duplicates', () => {
  const dayA = generateDailyCuratedSessions('2026-12-22', STARTER_YOUTUBE_CATALOG);
  const dayARepeat = generateDailyCuratedSessions('2026-12-22', STARTER_YOUTUBE_CATALOG);

  assert.equal(EXERCISE_CATEGORIES.length, 6);
  assert.ok(EXERCISE_CATEGORIES.includes('Meditation'));
  assert.equal(dayA.length, 6);
  assert.deepEqual(
    dayA.map((s) => s.videos.map((v) => v.youtubeVideoId)),
    dayARepeat.map((s) => s.videos.map((v) => v.youtubeVideoId))
  );

  const allIdsToday = new Set<string>();
  for (const session of dayA) {
    assert.ok(session.videos.length >= 2, `Session ${session.id} must have at least 2 videos`);
    assert.equal(session.isPlatformCurated, true);
    assert.equal(session.isMultiVideoFlow, true);
    for (const v of session.videos) {
      assert.ok(
        !allIdsToday.has(v.youtubeVideoId),
        `Duplicate youtubeVideoId ${v.youtubeVideoId} across categories on the same day`
      );
      allIdsToday.add(v.youtubeVideoId);
    }
  }

  const mapByCat = generateDailyCuratedSessionsForDate('2026-12-22', STARTER_YOUTUBE_CATALOG);
  for (const cat of EXERCISE_CATEGORIES) {
    assert.equal(mapByCat[cat].length, 1);
  }
});

test('generateDailyCuratedSessions avoids repeating videos from the previous 7 days when pool is large enough', () => {
  // Build a synthetic pool of 100 distinct videos across all 5 categories
  const bigPool: FitnessVideo[] = [];
  for (let i = 0; i < 100; i += 1) {
    const cat = EXERCISE_CATEGORIES[i % EXERCISE_CATEGORIES.length];
    bigPool.push({
      ...STARTER_YOUTUBE_CATALOG[0],
      id: `pool-${i}`,
      youtubeVideoId: `ytVidId_${String(i).padStart(4, '0')}`,
      title: `${cat} Workout #${i}`,
      category: cat,
      durationSec: i % 3 === 0 ? 600 : 1500,
    });
  }

  const recentIds = new Set<string>(bigPool.slice(0, 30).map((v) => v.youtubeVideoId));
  const todaySessions = generateDailyCuratedSessions('2026-12-22', bigPool, {
    recentVideoIds: recentIds,
  });

  assert.equal(todaySessions.length, 6);
  for (const s of todaySessions) {
    assert.ok(s.videos.length >= 2);
    for (const v of s.videos) {
      assert.ok(
        !recentIds.has(v.youtubeVideoId),
        `Expected ${v.youtubeVideoId} not to repeat from recent 7-day set`
      );
    }
  }
});

test('filterCuratedSessions filters platform curated sessions by query, category, and difficulty', () => {
  const sessions = generateDailyCuratedSessions('2026-12-22', STARTER_YOUTUBE_CATALOG);
  const hiitOnly = filterCuratedSessions(sessions, { category: 'HIIT' });
  assert.equal(hiitOnly.length, 1);
  assert.equal(hiitOnly[0].category, 'HIIT');

  const queryMatch = filterCuratedSessions(sessions, { query: 'yoga' });
  assert.ok(queryMatch.length >= 1);
});

test('filterOutYouTubeShorts excludes videos under 210s or tagged with #shorts in title/description', () => {
  const base = STARTER_YOUTUBE_CATALOG[0];
  const shortByDuration: FitnessVideo = {
    ...base,
    id: 'short-dur',
    youtubeVideoId: 'shortDur123',
    title: '60-Second Abs Burn',
    description: 'Quick core clip',
    durationSec: 209,
  };
  const shortByTitle: FitnessVideo = {
    ...base,
    id: 'short-title',
    youtubeVideoId: 'shortTitle1',
    title: '5-Min Mobility Tip #Shorts',
    description: 'Full walkthrough',
    durationSec: 300,
  };
  const shortByDesc: FitnessVideo = {
    ...base,
    id: 'short-desc',
    youtubeVideoId: 'shortDesc12',
    title: '10-Min Core Drill',
    description: 'Subscribe for more #shorts fitness clips',
    durationSec: 600,
  };
  const validWorkout: FitnessVideo = {
    ...base,
    id: 'valid-210',
    youtubeVideoId: 'validVid210',
    title: 'Quick 3.5-Min Mobility Primer',
    description: 'Full length primer',
    durationSec: 210,
  };

  assert.equal(isYouTubeShort(shortByDuration), true);
  assert.equal(isYouTubeShort(shortByTitle), true);
  assert.equal(isYouTubeShort(shortByDesc), true);
  assert.equal(isYouTubeShort(validWorkout), false);

  const filtered = filterOutYouTubeShorts([
    shortByDuration,
    shortByTitle,
    shortByDesc,
    validWorkout,
  ]);
  assert.deepEqual(
    filtered.map((v) => v.youtubeVideoId),
    ['validVid210']
  );
});

test('shouldAutoUpsertCategorySearch allows only structured category tabs and blocks free-text searches', () => {
  for (const cat of EXERCISE_CATEGORIES) {
    assert.equal(shouldAutoUpsertCategorySearch('', cat), true);
    assert.equal(shouldAutoUpsertCategorySearch('   ', cat), true);
    assert.equal(shouldAutoUpsertCategorySearch('kettlebell swings', cat), false);
  }
  assert.equal(shouldAutoUpsertCategorySearch('', 'All'), false);
  assert.equal(shouldAutoUpsertCategorySearch('random query', 'All'), false);
});

test('isCreatorCacheFresh enforces 20-day TTL strictly', () => {
  const now = Date.UTC(2026, 11, 22, 12, 0, 0);
  const fresh19DaysAgo = new Date(now - (CREATOR_CACHE_TTL_DAYS - 1) * 86_400_000).toISOString();
  const stale21DaysAgo = new Date(now - (CREATOR_CACHE_TTL_DAYS + 1) * 86_400_000).toISOString();
  assert.equal(isCreatorCacheFresh(fresh19DaysAgo, now), true);
  assert.equal(isCreatorCacheFresh(stale21DaysAgo, now), false);
});

test('workoutMetrics computes real HR zone distribution and returns null when no wearable HR exists', () => {
  assert.equal(computeHrZoneDistribution([]), null);

  const dist = computeHrZoneDistribution([105, 125, 142, 160, 175]);
  assert.ok(dist !== null);
  assert.equal(dist.z1 + dist.z2 + dist.z3 + dist.z4 + dist.z5, 100);
  assert.equal(dist.z1, 20);
  assert.equal(dist.z2, 20);
  assert.equal(dist.z3, 20);
  assert.equal(dist.z4, 20);
  assert.equal(dist.z5, 20);
});

test('workoutMetrics derives effort level from HR zones and computes elapsed/remaining timers', () => {
  assert.deepEqual(deriveEffortFromHrZone(1), { level: 'Easy', rpe: 3 });
  assert.deepEqual(deriveEffortFromHrZone(4), { level: 'Hard', rpe: 8 });
  assert.deepEqual(deriveEffortFromHrZone(5), { level: 'Max', rpe: 10 });

  const metrics = computeWorkoutTimeMetrics(765, 1800);
  assert.equal(metrics.elapsedSec, 765);
  assert.equal(metrics.totalSec, 1800);
  assert.equal(metrics.remainingSec, 1035);
  assert.equal(metrics.progressPct, 43);
});

test('buildTightenedYouTubeSearchQuery appends negative search terms and preserves guided/meditation intent', () => {
  const generic = buildTightenedYouTubeSearchQuery('kettlebell');
  assert.ok(generic.includes('workout'));
  assert.ok(generic.includes(YOUTUBE_NEGATIVE_SEARCH_TERMS));

  const medQuery = buildTightenedYouTubeSearchQuery('sleep calm', 'Meditation');
  assert.ok(medQuery.includes('guided meditation follow along'));
  assert.ok(medQuery.includes('-podcast'));
  assert.ok(medQuery.includes('-explained'));

  const dailyMed = getDailyCategoryQuery('Meditation', '2026-12-22');
  assert.ok(CATEGORY_SUB_QUERIES.Meditation.includes(dailyMed));
  const tightenedDailyMed = buildTightenedYouTubeSearchQuery(dailyMed, 'Meditation');
  assert.ok(!tightenedDailyMed.includes('workout'));
  assert.ok(tightenedDailyMed.includes(YOUTUBE_NEGATIVE_SEARCH_TERMS));
});

test('isNonWorkoutTalkingHead and filterValidWorkoutVideos block podcasts, clips, vlogs, and talking-head channels', () => {
  const base = STARTER_YOUTUBE_CATALOG[0];
  const blockedSamples: Array<Pick<FitnessVideo, 'title' | 'channelTitle'>> = [
    { title: 'Huberman Lab Podcast on Zone 2 Training', channelTitle: 'Fitness Lab' },
    { title: '30-Min Workout', channelTitle: 'Joe Rogan Clips' },
    { title: 'Interview with Olympic Sprinter', channelTitle: 'Track World' },
    { title: 'Full Day of Eating Vlog & What I Eat', channelTitle: 'FitLife' },
    { title: 'Stop Doing These 5 Squat Mistakes', channelTitle: 'Coach Dan' },
    { title: 'Science of Hypertrophy Explained', channelTitle: 'Muscle Lab' },
    { title: 'Exercise Tier List & Q&A', channelTitle: 'Gym Bro' },
    { title: 'Best Dumbbells Unboxing & Review', channelTitle: 'Gear Guide' },
    { title: '90-Day Diet Transformation Documentary', channelTitle: 'Fit TV' },
    { title: 'Training Ep. 42 Reaction', channelTitle: 'Coach Channel' },
    { title: 'Episode 12: Recovery Myths', channelTitle: 'Health Show' },
  ];

  for (const sample of blockedSamples) {
    assert.equal(
      isNonWorkoutTalkingHead(sample),
      true,
      `Expected talking-head sample "${sample.title}" / "${sample.channelTitle}" to be blocked`
    );
  }

  // Must NOT false-positive on genuine workouts or meditations (e.g. "Deep Sleep.")
  assert.equal(
    isNonWorkoutTalkingHead({
      title: '15-Minute Yoga Nidra for Deep Sleep.',
      channelTitle: 'Calm',
    }),
    false
  );
  for (const starter of STARTER_YOUTUBE_CATALOG) {
    assert.equal(
      isNonWorkoutTalkingHead(starter),
      false,
      `Starter video "${starter.title}" should not be blocked`
    );
  }

  const mixed: FitnessVideo[] = [
    { ...base, id: 'ok-1', youtubeVideoId: 'okVid000001', title: '20-Min HIIT Workout Follow Along' },
    { ...base, id: 'bad-1', youtubeVideoId: 'badVid00001', title: 'Fitness Podcast Ep. 10' },
    { ...base, id: 'bad-2', youtubeVideoId: 'badVid00002', channelTitle: 'Daily Fitness Clips' },
  ];
  const valid = filterValidWorkoutVideos(mixed);
  assert.deepEqual(
    valid.map((v) => v.youtubeVideoId),
    ['okVid000001']
  );
});

test('hasWorkoutSessionSignal and filterCuratedPoolVideos accept workouts and guided meditations while rejecting non-sessions', () => {
  const base = STARTER_YOUTUBE_CATALOG[0];

  // Every starter video must pass the curated pool gate
  const starterClean = filterCuratedPoolVideos(STARTER_YOUTUBE_CATALOG);
  assert.equal(starterClean.length, STARTER_YOUTUBE_CATALOG.length);

  // Meditation & breathwork signals pass cleanly
  const meditationSamples: FitnessVideo[] = [
    {
      ...base,
      id: 'med-1',
      youtubeVideoId: 'medVid00001',
      category: 'Meditation',
      title: 'Guided Meditation for Stress',
      description: 'Calm your nervous system',
    },
    {
      ...base,
      id: 'med-2',
      youtubeVideoId: 'medVid00002',
      category: 'Meditation',
      title: 'Evening Breathwork Session',
      description: 'Slow box breathing exercise for relaxation',
    },
    {
      ...base,
      id: 'med-3',
      youtubeVideoId: 'medVid00003',
      category: 'Meditation',
      title: 'Sleep Yoga Nidra & Body Scan',
      description: 'Mindfulness before bed',
    },
  ];
  for (const m of meditationSamples) {
    assert.equal(hasWorkoutSessionSignal(m), true, `Expected "${m.title}" to pass signal check`);
  }

  // Vague non-session video without workout/meditation signal is rejected from curated pool
  const nonSession: FitnessVideo = {
    ...base,
    id: 'no-sig',
    youtubeVideoId: 'noSig000001',
    title: 'My Morning Coffee and Gym Bag Setup',
    description: 'Chatting about my favorite water bottle and shoes',
  };
  assert.equal(hasWorkoutSessionSignal(nonSession), false);

  const filtered = filterCuratedPoolVideos([...meditationSamples, nonSession]);
  assert.deepEqual(
    filtered.map((v) => v.youtubeVideoId),
    ['medVid00001', 'medVid00002', 'medVid00003']
  );
});

test('Meditation category uses low resting calorie multiplier and defaults to Beginner difficulty', () => {
  const med10MinKcal = computeEstimatedCalories(600, 'Meditation');
  const hiit10MinKcal = computeEstimatedCalories(600, 'HIIT');
  assert.equal(med10MinKcal, Math.round(10 * RESTING_MEDITATION_KCAL_PER_MIN));
  assert.ok(med10MinKcal < hiit10MinKcal / 5);

  assert.equal(
    inferWorkoutDifficulty('15-Min Guided Breathwork & Body Scan', 'Deep relaxation', 900, 'Meditation'),
    'Beginner'
  );
  // Generic description words ("hard", "intense", "heavy") must NOT classify Meditation as Advanced
  assert.equal(
    inferWorkoutDifficulty(
      'Instant Relaxation: 5-Minute Guided Breathwork for Nervous System',
      'Release heavy stress after a hard and intense day',
      535,
      'Meditation'
    ),
    'Beginner'
  );
  assert.equal(
    inferWorkoutDifficulty('20-Min Wim Hof Breathwork Hold', '', 1200, 'Meditation'),
    'Intermediate'
  );
});

test('inferWorkoutDifficulty prioritizes title beginner/LISS cues over generic description boilerplate', () => {
  assert.equal(
    inferWorkoutDifficulty(
      '30 Min CARDIO WORKOUT at Home [LOW IMPACT STEADY STATE] LISS',
      'Work hard and push through this intense sweat session',
      2244,
      'Cardio'
    ),
    'Beginner'
  );
  assert.equal(
    inferWorkoutDifficulty(
      '30 min. Full Body Functional Strength Training | NO REPEAT',
      'Great for beginners and advanced lifters — work hard and sweat!',
      1892,
      'Strength'
    ),
    'Intermediate'
  );
  assert.equal(
    inferWorkoutDifficulty(
      '20-Min Full Body Workout',
      'Includes 4 rounds of EMOM conditioning',
      1200,
      'HIIT'
    ),
    'Advanced'
  );
  // Strength 30+ min weighted workouts & challenge/superset cues classify as Advanced (unless beginner/low-impact)
  assert.equal(
    inferWorkoutDifficulty(
      '30-Min Full Body Dumbbell Workout | Push + Pull',
      '',
      1800,
      'Strength'
    ),
    'Advanced'
  );
  assert.equal(
    inferWorkoutDifficulty(
      '15-Min Full Body Strength Challenge',
      '',
      900,
      'Strength'
    ),
    'Advanced'
  );
  assert.equal(
    inferWorkoutDifficulty(
      '30-Min Beginner Dumbbell Workout (Low Impact)',
      '',
      1800,
      'Strength'
    ),
    'Beginner'
  );
});

test('resolveYouTubeVideoDuration and YOUTUBE_NEGATIVE_SEARCH_TERMS block Shorts while keeping quick workouts', () => {
  assert.ok(YOUTUBE_NEGATIVE_SEARCH_TERMS.includes('-shorts'));
  assert.ok(YOUTUBE_NEGATIVE_SEARCH_TERMS.includes('-#shorts'));

  assert.equal(resolveYouTubeVideoDuration('HIIT workout', 'HIIT', 15), 'medium');
  assert.equal(resolveYouTubeVideoDuration('10 min HIIT workout follow along', 'HIIT'), 'medium');
  assert.equal(resolveYouTubeVideoDuration('15 min low impact cardio workout', 'Cardio'), 'medium');
  assert.equal(resolveYouTubeVideoDuration('daily mobility routine', 'Mobility'), 'medium');
  assert.equal(resolveYouTubeVideoDuration('breathwork follow along', 'Meditation'), 'medium');
  assert.equal(resolveYouTubeVideoDuration('30 min dumbbell strength workout', 'Strength'), undefined);
});

test('hasConflictingCategoryTitle blocks off-category leakage when forcedCategory is set', () => {
  assert.equal(
    hasConflictingCategoryTitle('20 Min Yoga For Athletes to Improve Mobility & Aid Recovery', 'Cardio'),
    true
  );
  assert.equal(
    hasConflictingCategoryTitle('Ultimate Full-Body Dumbbell Workout | Andy Speer', 'Cardio'),
    true
  );
  assert.equal(
    hasConflictingCategoryTitle('30 Min Full Body HIIT Cardio Workout', 'Cardio'),
    false
  );
  assert.equal(
    hasConflictingCategoryTitle('15 Min Guided Meditation for Sleep', 'HIIT'),
    true
  );
  // Stretching/mobility/workout titles without meditation/breathwork cues are blocked from Meditation
  assert.equal(
    hasConflictingCategoryTitle('10 Minute Total Body Stretch! [Daily Flexibility Routine]', 'Meditation'),
    true
  );
  assert.equal(
    hasConflictingCategoryTitle('15 Min Mobility Workout Follow Along', 'Meditation'),
    true
  );
  assert.equal(
    hasConflictingCategoryTitle('10 Min Guided Breathing & Relaxation Stretch', 'Meditation'),
    false
  );
});

test('capChannelConcentration limits a single channel to max 3 in top 15 without discarding overflow', () => {
  const base = STARTER_YOUTUBE_CATALOG[0];
  const videos: FitnessVideo[] = [];
  for (let i = 0; i < 8; i += 1) {
    videos.push({
      ...base,
      id: `chA-${i}`,
      youtubeVideoId: `vidA_${i}`,
      channelId: 'UC_SAME_CHANNEL',
      channelTitle: 'Dominant Creator',
    });
  }
  for (let i = 0; i < 12; i += 1) {
    videos.push({
      ...base,
      id: `chOther-${i}`,
      youtubeVideoId: `vidOther_${i}`,
      channelId: `UC_OTHER_${i}`,
      channelTitle: `Other Creator ${i}`,
    });
  }

  const capped = capChannelConcentration(videos, 3, 15);
  assert.equal(capped.length, videos.length);
  const top15SameCount = capped.slice(0, 15).filter((v) => v.channelId === 'UC_SAME_CHANNEL').length;
  assert.equal(top15SameCount, 3);
});

test('curatedSessions excludes niche titles, excludes Meditation from physical cool-downs, caps ~45 min, and prefers distinct channels', () => {
  assert.equal(isNicheCuratedExclusion({ title: '10 Min Breathwork for Pregnancy & Birth' }), true);
  assert.equal(isNicheCuratedExclusion({ title: 'Weight Training for Seniors & Beginners' }), true);
  assert.equal(isNicheCuratedExclusion({ title: '15 Min Chair Yoga Stretch' }), true);
  assert.equal(isNicheCuratedExclusion({ title: '20 Min Full Body Mobility Flow' }), false);

  const base = STARTER_YOUTUBE_CATALOG[0];
  const pool: FitnessVideo[] = [
    ...STARTER_YOUTUBE_CATALOG,
    {
      ...base,
      id: 'niche-preg',
      youtubeVideoId: 'nichePreg01',
      title: '15 Min Guided Meditation for Pregnancy & Birth',
      category: 'Meditation',
      durationSec: 900,
      channelId: 'UC_NICHE',
      channelTitle: 'Niche Channel',
    },
    {
      ...base,
      id: 'med-cool-trap',
      youtubeVideoId: 'medTrap0001',
      title: '10 Min Breathwork Recovery Stretch Meditation',
      description: 'cool down recovery stretch',
      category: 'Meditation',
      durationSec: 600,
      channelId: 'UC_MED_TRAP',
      channelTitle: 'Med Trap',
    },
    {
      ...base,
      id: 'yoga-long-1',
      youtubeVideoId: 'yogaLong001',
      title: '35 Min Power Yoga Flow',
      category: 'Yoga',
      durationSec: 2100,
      channelId: 'UC_YOGA_A',
      channelTitle: 'Yoga A',
    },
    {
      ...base,
      id: 'yoga-long-2',
      youtubeVideoId: 'yogaLong002',
      title: '30 Min Vinyasa Yoga Flow',
      category: 'Yoga',
      durationSec: 1800,
      channelId: 'UC_YOGA_B',
      channelTitle: 'Yoga B',
    },
    {
      ...base,
      id: 'yoga-short-1',
      youtubeVideoId: 'yogaShort01',
      title: '10 Min Gentle Unwind Yoga Stretch',
      category: 'Yoga',
      durationSec: 600,
      channelId: 'UC_YOGA_C',
      channelTitle: 'Yoga C',
    },
    {
      ...base,
      id: 'mob-short-1',
      youtubeVideoId: 'mobShort001',
      title: '10 Min Post-Workout Mobility Cool Down',
      category: 'Mobility',
      durationSec: 600,
      channelId: 'UC_MOB_C',
      channelTitle: 'Mobility C',
    },
  ];

  const sessions = generateDailyCuratedSessions('2026-12-22', pool);
  for (const s of sessions) {
    // No niche titles
    for (const v of s.videos) {
      assert.equal(isNicheCuratedExclusion(v), false, `Niche title leaked: ${v.title}`);
    }
    // Physical workouts must NOT pair with Meditation
    if (s.category === 'HIIT' || s.category === 'Strength' || s.category === 'Cardio') {
      assert.ok(
        s.videos.every((v) => v.category !== 'Meditation'),
        `Physical session ${s.category} paired with Meditation`
      );
    }
    // Combined duration stays within 45 min cap when short finishers exist
    assert.ok(
      s.totalDurationSec <= 45 * 60,
      `Session ${s.category} exceeded 45 min cap (${s.totalDurationSec}s)`
    );
  }
});

test('filterWorkoutCatalog and filterCuratedSessions support lengthRange buckets and normalized equipment filters', () => {
  const under15 = filterWorkoutCatalog(STARTER_YOUTUBE_CATALOG, { lengthRange: 'under_15' });
  assert.ok(under15.length >= 1);
  assert.ok(under15.every((v) => v.durationSec < 15 * 60));

  const mid15to30 = filterWorkoutCatalog(STARTER_YOUTUBE_CATALOG, { lengthRange: '15_30' });
  assert.ok(mid15to30.length >= 1);
  assert.ok(mid15to30.every((v) => v.durationSec >= 15 * 60 && v.durationSec <= 30 * 60));

  const long30to45 = filterWorkoutCatalog(STARTER_YOUTUBE_CATALOG, { lengthRange: '30_45' });
  assert.ok(long30to45.length >= 1);
  assert.ok(long30to45.every((v) => v.durationSec >= 30 * 60 && v.durationSec <= 45 * 60));

  const bodyweight = filterWorkoutCatalog(STARTER_YOUTUBE_CATALOG, { equipment: 'Bodyweight' });
  assert.ok(bodyweight.length >= 1);
  assert.ok(bodyweight.every((v) => v.equipment.length === 0));

  const yogaMat = filterWorkoutCatalog(STARTER_YOUTUBE_CATALOG, { equipment: 'Yoga Mat' });
  assert.ok(yogaMat.length >= 1);
  assert.ok(yogaMat.every((v) => v.equipment.some((e) => e.toLowerCase().includes('mat'))));

  const kettlebell = filterWorkoutCatalog(STARTER_YOUTUBE_CATALOG, { equipment: 'Kettlebell' });
  assert.ok(kettlebell.length >= 1);
  assert.ok(kettlebell.every((v) => v.equipment.includes('Kettlebell')));

  const sessions = generateDailyCuratedSessions('2026-12-22', STARTER_YOUTUBE_CATALOG);
  const sessions30to45 = filterCuratedSessions(sessions, { lengthRange: '30_45' });
  assert.ok(
    sessions30to45.every((s) => s.totalDurationSec >= 30 * 60 && s.totalDurationSec <= 45 * 60)
  );
  const sessionsMat = filterCuratedSessions(sessions, { equipment: 'Yoga Mat' });
  assert.ok(
    sessionsMat.every((s) =>
      s.videos.some((v) => v.equipment.some((e) => e.toLowerCase().includes('mat')))
    )
  );
});
