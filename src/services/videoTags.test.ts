import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCompactCardTagPills,
  matchesBodyFocusQuickFilter,
  normalizeSearchQuery,
  scoreVideoSearchMatch,
  tagVideoDeterministically,
} from './videoTags';
import { filterWorkoutCatalog } from './youtubeCatalog';
import type { FitnessVideo } from '../types/somatra';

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
