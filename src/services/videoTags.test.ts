import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyTitleTagGuard,
  getCompactCardTagPills,
  matchesBodyFocusQuickFilter,
  mergeVideoTagsIntoVideos,
  normalizeSearchQuery,
  resolveVideoTags,
  scoreVideoSearchMatch,
  tagVideoDeterministically,
} from './videoTags';
import { filterWorkoutCatalog, normalizeHydratedVideos } from './youtubeCatalog';
import { filterCuratedSessions } from './curatedSessions';
import type { CuratedDailySession, FitnessVideo, VideoTagRecord } from '../types/somatra';

function makeVideo(overrides: Partial<FitnessVideo>): FitnessVideo {
  return {
    id: 'v-1',
    youtubeVideoId: 'abc123def45',
    title: '20-Minute Full Body Workout',
    thumbnailUrl: 'https://i.ytimg.com/vi/abc123def45/hqdefault.jpg',
    durationSec: 1200,
    channelTitle: 'Somatra Studio',
    channelId: 'UCtest12345',
    category: 'Strength',
    difficulty: 'Intermediate',
    equipment: [],
    muscleFocus: ['Full Body'],
    estimatedCalories: 220,
    recoveryFit: 'Balanced',
    tags: [],
    description: '',
    ...overrides,
  };
}

test('tagVideoDeterministically accurately tags upper-body arms, lower-body glutes/legs, and no-equipment HIIT', () => {
  const armsTag = tagVideoDeterministically({
    youtube_video_id: 'armsVid0001',
    title: '20-Minute Dumbbell Biceps & Triceps Arm Sculpt',
    description: 'Isolated upper body arm workout focusing on biceps, triceps, and shoulders.',
  });
  assert.equal(armsTag.body_focus, 'upper_body');
  assert.ok(armsTag.muscle_groups.includes('arms'));
  assert.ok(armsTag.muscle_groups.includes('biceps'));
  assert.ok(armsTag.muscle_groups.includes('triceps'));
  assert.ok(armsTag.muscle_groups.includes('shoulders'));
  assert.ok(armsTag.equipment.includes('dumbbells'));
  assert.ok(armsTag.search_keywords.includes('arm workout'));
  assert.deepEqual(getCompactCardTagPills(armsTag), ['Upper Body', 'Arms']);

  const legsTag = tagVideoDeterministically({
    youtube_video_id: 'legsVid0002',
    title: '30-Minute Lower Body Glutes & Hamstrings Leg Day (Resistance Bands)',
    description: 'Squats, lunges, and glute bridges for strong legs and quads.',
  });
  assert.equal(legsTag.body_focus, 'lower_body');
  assert.ok(legsTag.muscle_groups.includes('legs'));
  assert.ok(legsTag.muscle_groups.includes('glutes'));
  assert.ok(legsTag.muscle_groups.includes('hamstrings'));
  assert.ok(legsTag.muscle_groups.includes('quads'));
  assert.ok(legsTag.equipment.includes('resistance_bands'));
  assert.ok(legsTag.search_keywords.includes('leg day'));
  assert.deepEqual(getCompactCardTagPills(legsTag), ['Lower Body', 'Glutes']);

  const hiitTag = tagVideoDeterministically({
    youtube_video_id: 'hiitVid0003',
    title: '15-Minute Tabata HIIT — Zero Equipment Apartment Friendly',
    description: 'High intensity full body cardio intervals with no equipment.',
  });
  assert.equal(hiitTag.category, 'hiit');
  assert.equal(hiitTag.body_focus, 'full_body');
  assert.ok(hiitTag.equipment.includes('bodyweight'));
  assert.ok(hiitTag.search_keywords.includes('no equipment'));
});

test('normalizeSearchQuery strips filler words and normalizes singular/plural & equipment synonyms', () => {
  const armQuery = normalizeSearchQuery('arm workout');
  assert.deepEqual(armQuery.tokens, ['arms']);
  assert.deepEqual(armQuery.muscleTokens, ['arms']);

  const legQuery = normalizeSearchQuery('leg exercises routine');
  assert.deepEqual(legQuery.tokens, ['legs']);
  assert.deepEqual(legQuery.muscleTokens, ['legs']);

  const noEqHiit = normalizeSearchQuery('no equipment hiit workouts');
  assert.deepEqual(noEqHiit.tokens, ['bodyweight', 'hiit']);
  assert.deepEqual(noEqHiit.equipmentTokens, ['bodyweight']);
  assert.deepEqual(noEqHiit.categoryTokens, ['hiit']);

  const absQuery = normalizeSearchQuery('abs routine');
  assert.deepEqual(absQuery.tokens, ['core']);
  assert.deepEqual(absQuery.bodyFocusTokens, ['core']);
});

test('filterWorkoutCatalog ranks exact body-part and muscle-group matches at the top for "arm workout" and "leg"', () => {
  const genericFullBodyWithArmMention = makeVideo({
    id: 'v-generic',
    youtubeVideoId: 'genFull0001',
    title: '25-Minute Full Body Dumbbell Circuit',
    description: 'Hits legs, core, and arms in one total body circuit.',
    muscleFocus: ['Full Body'],
    equipment: ['Dumbbells'],
  });

  const dedicatedArms = makeVideo({
    id: 'v-arms',
    youtubeVideoId: 'dedArms0002',
    title: '18-Minute Sculpted Biceps & Triceps',
    description: 'Focused upper body dumbbells session for toned arms.',
    muscleFocus: ['Arms', 'Biceps', 'Triceps'],
    equipment: ['Dumbbells'],
  });

  const dedicatedLegs = makeVideo({
    id: 'v-legs',
    youtubeVideoId: 'dedLegs0003',
    title: '28-Minute Lower Body Glutes & Quads Burn',
    description: 'Heavy squats, RDLs, and lunges for lower body strength.',
    muscleFocus: ['Glutes', 'Quads', 'Hamstrings'],
    equipment: ['Dumbbells'],
  });

  const coreOnly = makeVideo({
    id: 'v-core',
    youtubeVideoId: 'dedCore0004',
    title: '12-Minute Deep Core & Abs Stability (No Equipment)',
    description: 'Bodyweight planks and dead bugs.',
    muscleFocus: ['Core'],
    equipment: [],
  });

  const catalog = [genericFullBodyWithArmMention, dedicatedLegs, coreOnly, dedicatedArms];

  // Searching "arm workout" should rank dedicated upper_body arms workout #1
  const armResults = filterWorkoutCatalog(catalog, { query: 'arm workout' });
  assert.ok(armResults.length >= 1);
  assert.equal(armResults[0].id, 'v-arms');
  assert.ok(
    scoreVideoSearchMatch(dedicatedArms, 'arm workout') >
      scoreVideoSearchMatch(genericFullBodyWithArmMention, 'arm workout')
  );

  // Searching singular "leg" should match and rank dedicated lower_body leg workout #1
  const legResults = filterWorkoutCatalog(catalog, { query: 'leg' });
  assert.ok(legResults.length >= 1);
  assert.equal(legResults[0].id, 'v-legs');

  // Searching "no equipment" matches bodyweight workouts cleanly
  const bwResults = filterWorkoutCatalog(catalog, { query: 'no equipment' });
  assert.equal(bwResults.length, 1);
  assert.equal(bwResults[0].id, 'v-core');

  // Quick body-focus filter chips filter accurately
  assert.equal(matchesBodyFocusQuickFilter(dedicatedArms, 'arms'), true);
  assert.equal(matchesBodyFocusQuickFilter(dedicatedLegs, 'arms'), false);
  assert.equal(matchesBodyFocusQuickFilter(dedicatedLegs, 'legs'), true);
  assert.equal(matchesBodyFocusQuickFilter(coreOnly, 'core'), true);
  assert.equal(matchesBodyFocusQuickFilter(dedicatedArms, 'upper_body'), true);
});

test('explicit title precedence tags Upper Body, Lower Body, and Mindfulness strictly without full_body', () => {
  const upperYoga = tagVideoDeterministically({
    youtube_video_id: 'upperYoga01',
    title: '25-Minute Upper Body Yoga',
    description: 'Subscribe for more full body yoga flows and stretches.',
    category: 'Yoga',
    muscleFocus: ['Full Body'],
  });
  assert.equal(upperYoga.body_focus, 'upper_body');
  assert.equal(upperYoga.muscle_groups.includes('full_body'), false);

  const upperCircuit = tagVideoDeterministically({
    youtube_video_id: 'upperCirc02',
    title: '30 minute Upper Body Circuit Training',
    description: 'Follow along circuit for strength and endurance.',
    category: 'Strength',
    muscleFocus: ['Full Body'],
  });
  assert.equal(upperCircuit.body_focus, 'upper_body');
  assert.equal(upperCircuit.muscle_groups.includes('full_body'), false);

  const lowerStrength = tagVideoDeterministically({
    youtube_video_id: 'lowerStr003',
    title: 'Lower Body Strength',
    description: 'Great full body energy boost with dumbbells.',
    category: 'Strength',
    muscleFocus: ['Full Body'],
  });
  assert.equal(lowerStrength.body_focus, 'lower_body');
  assert.equal(lowerStrength.muscle_groups.includes('full_body'), false);

  const mindfulness = tagVideoDeterministically({
    youtube_video_id: 'mindful0004',
    title: 'Mindfulness Reset',
    description: 'Calm breath awareness and gentle grounding.',
    category: 'Meditation',
  });
  assert.equal(mindfulness.body_focus, 'recovery');
  assert.equal(mindfulness.category, 'recovery');
  assert.deepEqual(mindfulness.muscle_groups, []);

  // normalizeHydratedVideos should also avoid hardcoding Full Body on split titles
  const hydrated = normalizeHydratedVideos(
    [
      { youtubeVideoId: 'hydUpper001', title: '25-Minute Upper Body Yoga', durationSec: 1500 },
      { youtubeVideoId: 'hydLower002', title: 'Lower Body Strength', durationSec: 1800 },
    ],
    ['hydUpper001', 'hydLower002']
  );
  assert.equal(hydrated[0].muscleFocus.includes('Full Body'), false);
  assert.equal(hydrated[1].muscleFocus.includes('Full Body'), false);
});

test('applyTitleTagGuard and mergeVideoTagsIntoVideos strip stale full_body badges from split and meditation videos', () => {
  const upperVideo = makeVideo({
    id: 'v-upper-stale',
    youtubeVideoId: 'staleUp0001',
    title: '25-Minute Upper Body Yoga',
    category: 'Yoga',
    muscleFocus: ['Full Body'],
  });
  const staleCache: Record<string, VideoTagRecord> = {
    staleUp0001: {
      youtube_video_id: 'staleUp0001',
      muscle_groups: ['full_body'],
      body_focus: 'full_body',
      category: 'yoga',
      equipment: ['mat', 'bodyweight'],
      difficulty: 'beginner',
      search_keywords: ['full body'],
    },
  };

  const merged = mergeVideoTagsIntoVideos([upperVideo], staleCache);
  assert.equal(merged[0].aiTags?.body_focus, 'upper_body');
  assert.equal(merged[0].aiTags?.muscle_groups.includes('full_body'), false);
  assert.equal(getCompactCardTagPills(resolveVideoTags(upperVideo, staleCache))[0], 'Upper Body');

  const medVideo = makeVideo({
    id: 'v-med-stale',
    youtubeVideoId: 'staleMed001',
    title: '10-Minute Mindfulness Reset',
    category: 'Meditation',
  });
  const guardedMed = applyTitleTagGuard(
    {
      youtube_video_id: 'staleMed001',
      muscle_groups: ['arms', 'full_body'],
      body_focus: 'full_body',
      category: 'strength',
      equipment: ['bodyweight'],
      difficulty: 'beginner',
      search_keywords: ['arms'],
    },
    medVideo
  );
  assert.equal(guardedMed.body_focus, 'recovery');
  assert.deepEqual(guardedMed.muscle_groups, []);
});

test('strict body-focus filters exclude Meditation and avoid substring false matches (warm/score) for videos and curated sessions', () => {
  const armsVideo = makeVideo({
    id: 'v-arms-strict',
    youtubeVideoId: 'armsStrict1',
    title: '20-Minute Dumbbell Biceps & Triceps Arm Sculpt',
    category: 'Strength',
    muscleFocus: ['Arms', 'Biceps', 'Triceps'],
  });
  const warmupVideo = makeVideo({
    id: 'v-warmup-trap',
    youtubeVideoId: 'warmupTrap2',
    title: '10-Minute Warming Up & Mobility Flow',
    description: 'Gentle warm-up before training.',
    category: 'Mobility',
    muscleFocus: ['Mobility'],
  });
  const scoreCardioVideo = makeVideo({
    id: 'v-score-trap',
    youtubeVideoId: 'scoreTrap03',
    title: '20-Minute Cardio Score Builder',
    description: 'Boost your cardio score with steady pacing.',
    category: 'Cardio',
    muscleFocus: ['Cardiovascular'],
  });
  const legsVideo = makeVideo({
    id: 'v-legs-strict',
    youtubeVideoId: 'legsStrict4',
    title: '25-Minute Lower Body Glutes & Quads Strength',
    category: 'Strength',
    muscleFocus: ['Glutes', 'Quads'],
  });
  const coreVideo = makeVideo({
    id: 'v-core-strict',
    youtubeVideoId: 'coreStrict5',
    title: '15-Minute Deep Core & Abs Finisher',
    category: 'Strength',
    muscleFocus: ['Core'],
  });
  const upperVideo = makeVideo({
    id: 'v-upper-strict',
    youtubeVideoId: 'upperStric6',
    title: '25-Minute Upper Body Back & Shoulders',
    category: 'Strength',
    muscleFocus: ['Back', 'Shoulders'],
  });
  const fullBodyVideo = makeVideo({
    id: 'v-full-strict',
    youtubeVideoId: 'fullStric07',
    title: '30-Minute Full Body HIIT Conditioning',
    category: 'HIIT',
    muscleFocus: ['Full Body'],
  });
  const meditationVideo = makeVideo({
    id: 'v-med-strict',
    youtubeVideoId: 'medStrict08',
    title: '10-Minute Guided Mindfulness & Breathwork Reset',
    description: 'Release tension in your arms, shoulders, legs, and core while breathing.',
    category: 'Meditation',
    muscleFocus: ['Breath', 'Mindfulness'],
  });

  const allVideos = [
    armsVideo,
    warmupVideo,
    scoreCardioVideo,
    legsVideo,
    coreVideo,
    upperVideo,
    fullBodyVideo,
    meditationVideo,
  ];

  // 1. Arms: only genuine arm-focused video; excludes Meditation, warm-up, full-body, legs, core
  const armsFiltered = filterWorkoutCatalog(allVideos, { bodyFocusFilter: 'arms' });
  assert.deepEqual(
    armsFiltered.map((v) => v.id),
    ['v-arms-strict']
  );

  // 2. Legs
  const legsFiltered = filterWorkoutCatalog(allVideos, { bodyFocusFilter: 'legs' });
  assert.deepEqual(
    legsFiltered.map((v) => v.id),
    ['v-legs-strict']
  );

  // 3. Core (must NOT match "Score")
  const coreFiltered = filterWorkoutCatalog(allVideos, { bodyFocusFilter: 'core' });
  assert.deepEqual(
    coreFiltered.map((v) => v.id),
    ['v-core-strict']
  );

  // 4. Upper (matches upper_body + arms + shoulders/back)
  const upperFiltered = filterWorkoutCatalog(allVideos, { bodyFocusFilter: 'upper_body' });
  assert.deepEqual(
    upperFiltered.map((v) => v.id),
    ['v-arms-strict', 'v-upper-strict']
  );

  // 5. Full Body (excludes single-split Upper/Lower/Core/Arms and Meditation)
  const fullBodyFiltered = filterWorkoutCatalog(allVideos, { bodyFocusFilter: 'full_body' });
  assert.ok(fullBodyFiltered.some((v) => v.id === 'v-full-strict'));
  assert.equal(fullBodyFiltered.some((v) => v.id === 'v-med-strict'), false);
  assert.equal(fullBodyFiltered.some((v) => v.id === 'v-upper-strict'), false);
  assert.equal(fullBodyFiltered.some((v) => v.id === 'v-legs-strict'), false);
  assert.equal(fullBodyFiltered.some((v) => v.id === 'v-core-strict'), false);

  // 6. Curated Multi-Video Sessions: match based on primary workout video & exclude Meditation
  const makeSession = (
    id: string,
    category: CuratedDailySession['category'],
    videos: FitnessVideo[]
  ): CuratedDailySession => ({
    id,
    dateKey: '2026-12-26',
    category,
    slotIndex: 0,
    title: `${category} Session`,
    subtitle: 'Daily Session',
    description: 'Curated session',
    difficulty: 'Intermediate',
    isPlatformCurated: true,
    isMultiVideoFlow: true,
    videos,
    totalDurationSec: videos.reduce((a, v) => a + v.durationSec, 0),
    totalEstimatedCalories: videos.reduce((a, v) => a + v.estimatedCalories, 0),
  });

  const sessions: CuratedDailySession[] = [
    makeSession('s-arms', 'Strength', [warmupVideo, armsVideo]),
    makeSession('s-legs', 'Strength', [legsVideo, warmupVideo]),
    makeSession('s-core', 'Strength', [coreVideo, warmupVideo]),
    makeSession('s-upper', 'Strength', [upperVideo, warmupVideo]),
    makeSession('s-full', 'HIIT', [fullBodyVideo, warmupVideo]),
    makeSession('s-med', 'Meditation', [meditationVideo, meditationVideo]),
  ];

  assert.deepEqual(
    filterCuratedSessions(sessions, { bodyFocusFilter: 'arms' }).map((s) => s.id),
    ['s-arms']
  );
  assert.deepEqual(
    filterCuratedSessions(sessions, { bodyFocusFilter: 'legs' }).map((s) => s.id),
    ['s-legs']
  );
  assert.deepEqual(
    filterCuratedSessions(sessions, { bodyFocusFilter: 'core' }).map((s) => s.id),
    ['s-core']
  );
  assert.deepEqual(
    filterCuratedSessions(sessions, { bodyFocusFilter: 'upper_body' }).map((s) => s.id),
    ['s-arms', 's-upper']
  );
  assert.deepEqual(
    filterCuratedSessions(sessions, { bodyFocusFilter: 'full_body' }).map((s) => s.id),
    ['s-full']
  );
  // Zero matching sessions returns empty array so UI hides Curated Sessions section
  assert.deepEqual(
    filterCuratedSessions([sessions[5]], { bodyFocusFilter: 'arms' }),
    []
  );
});
