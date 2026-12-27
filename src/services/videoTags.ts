import { getEcosystemClient, getSession } from '../lib/ecosystem';
import type {
  BodyFocusQuickFilter,
  FitnessVideo,
  NormalizedMuscleGroup,
  VideoBodyFocus,
  VideoTagCategory,
  VideoTagDifficulty,
  VideoTagEquipment,
  VideoTagRecord,
  WorkoutCategory,
} from '../types/somatra';

export const NORMALIZED_MUSCLE_GROUPS: readonly NormalizedMuscleGroup[] = [
  'arms',
  'biceps',
  'triceps',
  'shoulders',
  'chest',
  'back',
  'core',
  'legs',
  'quads',
  'hamstrings',
  'glutes',
  'calves',
  'full_body',
] as const;

export const VIDEO_BODY_FOCUSES: readonly VideoBodyFocus[] = [
  'upper_body',
  'lower_body',
  'full_body',
  'core',
  'mobility',
  'recovery',
] as const;

export const BODY_FOCUS_QUICK_FILTERS: ReadonlyArray<{
  id: BodyFocusQuickFilter;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'full_body', label: 'Full Body' },
  { id: 'upper_body', label: 'Upper' },
  { id: 'arms', label: 'Arms' },
  { id: 'core', label: 'Core' },
  { id: 'legs', label: 'Legs' },
];

const EXPLICIT_MEDITATION_TITLE_PATTERN =
  /\b(meditation|mindfulness|breathwork|breathing|sleep[\s-]*meditation|guided[\s-]*relaxation|yoga[\s-]*nidra|body[\s-]*scan)\b/i;

const EXPLICIT_FULL_BODY_TITLE_PATTERN =
  /\b(full[\s-]*body|total[\s-]*body|whole[\s-]*body)\b/i;

const EXPLICIT_UPPER_TITLE_PATTERN =
  /\b(upper[\s-]*body|arms?|biceps?|triceps?|forearms?|shoulders?|chest|back|push|pull)\b/i;

const EXPLICIT_LOWER_TITLE_PATTERN =
  /\b(lower[\s-]*body|legs?|glutes?|booty|quads?|hamstrings?|calves)\b/i;

const EXPLICIT_CORE_TITLE_PATTERN =
  /\b(core|abs?|abdominals?|obliques?|six[\s-]*pack)\b/i;

const TITLE_ARMS_STRICT_PATTERN = /\b(arms?|biceps?|triceps?|forearms?)\b/i;
const TITLE_LEGS_STRICT_PATTERN =
  /\b(lower[\s-]*body|legs?|quads?|quadriceps?|hamstrings?|glutes?|calves)\b/i;
const TITLE_CORE_STRICT_PATTERN = /\b(core|abs?|abdominals?|obliques?|six[\s-]*pack)\b/i;
const TITLE_UPPER_STRICT_PATTERN =
  /\b(upper[\s-]*body|arms?|biceps?|triceps?|forearms?|shoulders?|chest|back)\b/i;

const UPPER_MUSCLES = new Set<NormalizedMuscleGroup>([
  'arms',
  'biceps',
  'triceps',
  'shoulders',
  'chest',
  'back',
]);
const LOWER_MUSCLES = new Set<NormalizedMuscleGroup>([
  'legs',
  'quads',
  'hamstrings',
  'glutes',
  'calves',
]);

const VALID_MUSCLE_SET = new Set<string>(NORMALIZED_MUSCLE_GROUPS);
const VALID_BODY_FOCUS_SET = new Set<string>(VIDEO_BODY_FOCUSES);
const VALID_EQUIPMENT_SET = new Set<string>([
  'bodyweight',
  'dumbbells',
  'kettlebell',
  'resistance_bands',
  'barbell',
  'mat',
]);
const VALID_CATEGORY_SET = new Set<string>([
  'strength',
  'hiit',
  'mobility',
  'cardio',
  'yoga',
  'recovery',
]);
const VALID_DIFFICULTY_SET = new Set<string>(['beginner', 'intermediate', 'advanced']);

const LOCAL_VIDEO_TAGS_KEY = 'somatra_video_tags_v1';
const requestedTagVideoIds = new Set<string>();

export interface VideoTagSeedInput {
  youtube_video_id: string;
  title: string;
  description?: string;
  channelTitle?: string;
  category?: WorkoutCategory;
  equipment?: string[];
  muscleFocus?: string[];
  difficulty?: string;
}

export interface NormalizedSearchQuery {
  raw: string;
  cleanedPhrase: string;
  tokens: string[];
  muscleTokens: NormalizedMuscleGroup[];
  bodyFocusTokens: VideoBodyFocus[];
  equipmentTokens: VideoTagEquipment[];
  categoryTokens: VideoTagCategory[];
}

const SEARCH_FILLER_WORDS = new Set([
  'workout',
  'workouts',
  'routine',
  'routines',
  'exercise',
  'exercises',
  'session',
  'sessions',
  'training',
  'video',
  'videos',
  'follow',
  'along',
  'class',
  'classes',
  'for',
  'the',
  'a',
  'an',
  'with',
  'day',
  'days',
  'guided',
  'guide',
  'home',
  'at',
]);

const PHRASE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bno[\s-]+equipment\b/gi, 'bodyweight'],
  [/\bzero[\s-]+equipment\b/gi, 'bodyweight'],
  [/\bno[\s-]+weights?\b/gi, 'bodyweight'],
  [/\bbody[\s-]+weight\b/gi, 'bodyweight'],
  [/\bupper[\s-]+body\b/gi, 'upper_body'],
  [/\blower[\s-]+body\b/gi, 'lower_body'],
  [/\bfull[\s-]+body\b/gi, 'full_body'],
  [/\btotal[\s-]+body\b/gi, 'full_body'],
  [/\bwhole[\s-]+body\b/gi, 'full_body'],
  [/\bresistance[\s-]+bands?\b/gi, 'resistance_bands'],
  [/\bbooty[\s-]+bands?\b/gi, 'resistance_bands'],
  [/\bmini[\s-]+bands?\b/gi, 'resistance_bands'],
  [/\byoga[\s-]+mat\b/gi, 'mat'],
  [/\bposterior[\s-]+chain\b/gi, 'glutes hamstrings back'],
];

const TOKEN_SYNONYM_MAP: Record<string, string> = {
  arm: 'arms',
  arms: 'arms',
  bicep: 'biceps',
  biceps: 'biceps',
  tricep: 'triceps',
  triceps: 'triceps',
  shoulder: 'shoulders',
  shoulders: 'shoulders',
  delt: 'shoulders',
  delts: 'shoulders',
  deltoid: 'shoulders',
  deltoids: 'shoulders',
  pec: 'chest',
  pecs: 'chest',
  chest: 'chest',
  lat: 'back',
  lats: 'back',
  back: 'back',
  ab: 'core',
  abs: 'core',
  abdominal: 'core',
  abdominals: 'core',
  oblique: 'core',
  obliques: 'core',
  core: 'core',
  sixpack: 'core',
  leg: 'legs',
  legs: 'legs',
  thigh: 'legs',
  thighs: 'legs',
  quad: 'quads',
  quads: 'quads',
  quadricep: 'quads',
  quadriceps: 'quads',
  hamstring: 'hamstrings',
  hamstrings: 'hamstrings',
  glute: 'glutes',
  glutes: 'glutes',
  booty: 'glutes',
  butt: 'glutes',
  calf: 'calves',
  calves: 'calves',
  upper: 'upper_body',
  upper_body: 'upper_body',
  lower: 'lower_body',
  lower_body: 'lower_body',
  fullbody: 'full_body',
  full_body: 'full_body',
  bodyweight: 'bodyweight',
  dumbbell: 'dumbbells',
  dumbbells: 'dumbbells',
  weights: 'dumbbells',
  weight: 'dumbbells',
  kettlebell: 'kettlebell',
  kettlebells: 'kettlebell',
  band: 'resistance_bands',
  bands: 'resistance_bands',
  resistance_bands: 'resistance_bands',
  barbell: 'barbell',
  barbells: 'barbell',
  mat: 'mat',
  stretch: 'mobility',
  stretching: 'mobility',
  flexibility: 'mobility',
  mobility: 'mobility',
  meditation: 'recovery',
  breathwork: 'recovery',
  mindfulness: 'recovery',
  recovery: 'recovery',
  hiit: 'hiit',
  tabata: 'hiit',
  cardio: 'cardio',
  strength: 'strength',
  yoga: 'yoga',
};

export function formatMuscleGroupLabel(muscle: NormalizedMuscleGroup): string {
  switch (muscle) {
    case 'full_body':
      return 'Full Body';
    case 'arms':
      return 'Arms';
    case 'biceps':
      return 'Biceps';
    case 'triceps':
      return 'Triceps';
    case 'shoulders':
      return 'Shoulders';
    case 'chest':
      return 'Chest';
    case 'back':
      return 'Back';
    case 'core':
      return 'Core';
    case 'legs':
      return 'Legs';
    case 'quads':
      return 'Quads';
    case 'hamstrings':
      return 'Hamstrings';
    case 'glutes':
      return 'Glutes';
    case 'calves':
      return 'Calves';
  }
}

export function formatBodyFocusLabel(focus: VideoBodyFocus): string {
  switch (focus) {
    case 'upper_body':
      return 'Upper Body';
    case 'lower_body':
      return 'Lower Body';
    case 'full_body':
      return 'Full Body';
    case 'core':
      return 'Core';
    case 'mobility':
      return 'Mobility';
    case 'recovery':
      return 'Recovery';
  }
}

/**
 * Produces 1-2 compact, readable pills for WorkoutCatalogCard without crowding 412px mobile cards.
 */
export function getCompactCardTagPills(tags: VideoTagRecord): string[] {
  const pills: string[] = [];
  const focusLabel = formatBodyFocusLabel(tags.body_focus);
  pills.push(focusLabel);

  const preferredSpecificOrder: NormalizedMuscleGroup[] = [
    'arms',
    'glutes',
    'legs',
    'core',
    'back',
    'shoulders',
    'chest',
    'biceps',
    'triceps',
    'quads',
    'hamstrings',
    'calves',
  ];

  for (const mg of preferredSpecificOrder) {
    if (!tags.muscle_groups.includes(mg)) continue;
    const label = formatMuscleGroupLabel(mg);
    if (label.toLowerCase() === focusLabel.toLowerCase()) continue;
    // Avoid redundant "Legs" next to "Lower Body" if a more specific muscle like Glutes is present
    if (
      mg === 'legs' &&
      tags.body_focus === 'lower_body' &&
      tags.muscle_groups.some((m) => m === 'glutes' || m === 'quads' || m === 'hamstrings')
    ) {
      continue;
    }
    pills.push(label);
    break;
  }

  return pills.slice(0, 2);
}

function mapCategoryToTagCategory(category?: WorkoutCategory): VideoTagCategory | null {
  if (!category) return null;
  switch (category) {
    case 'HIIT':
      return 'hiit';
    case 'Strength':
      return 'strength';
    case 'Yoga':
      return 'yoga';
    case 'Mobility':
      return 'mobility';
    case 'Cardio':
      return 'cardio';
    case 'Meditation':
      return 'recovery';
  }
}

function inferBodyFocusFromMuscles(
  muscles: NormalizedMuscleGroup[],
  category: VideoTagCategory,
  titleLower: string
): VideoBodyFocus {
  if (category === 'recovery' || EXPLICIT_MEDITATION_TITLE_PATTERN.test(titleLower)) {
    return 'recovery';
  }

  // Explicit split terms in title take precedence over generic full_body / yoga fallbacks
  const hasFullBodyTitle = EXPLICIT_FULL_BODY_TITLE_PATTERN.test(titleLower);
  if (!hasFullBodyTitle) {
    const hasUpperTitle = EXPLICIT_UPPER_TITLE_PATTERN.test(titleLower);
    const hasLowerTitle = EXPLICIT_LOWER_TITLE_PATTERN.test(titleLower);
    const hasCoreTitle = EXPLICIT_CORE_TITLE_PATTERN.test(titleLower);

    if (hasUpperTitle && !hasLowerTitle) return 'upper_body';
    if (hasLowerTitle && !hasUpperTitle) return 'lower_body';
    if (hasCoreTitle && !hasUpperTitle && !hasLowerTitle) return 'core';
  }

  if (category === 'mobility') return 'mobility';
  if (
    category === 'yoga' &&
    /\b(stretch|decompress|restorative|wind[\s-]?down|mobility|recovery|sleep)\b/i.test(titleLower)
  ) {
    return 'mobility';
  }
  if (hasFullBodyTitle) {
    return 'full_body';
  }

  const hasUpper = muscles.some((m) => UPPER_MUSCLES.has(m));
  const hasLower = muscles.some((m) => LOWER_MUSCLES.has(m));
  const hasCore = muscles.includes('core');

  if (hasUpper && !hasLower) return 'upper_body';
  if (hasLower && !hasUpper) return 'lower_body';
  if (hasCore && !hasUpper && !hasLower) return 'core';
  if (muscles.includes('full_body') || (hasUpper && hasLower)) return 'full_body';
  if (category === 'yoga') return 'mobility';
  return 'full_body';
}

function buildSearchKeywords(row: {
  muscle_groups: NormalizedMuscleGroup[];
  body_focus: VideoBodyFocus;
  category: VideoTagCategory;
  equipment: VideoTagEquipment[];
  difficulty: VideoTagDifficulty;
}): string[] {
  const kw = new Set<string>();

  if (row.body_focus === 'upper_body') {
    kw.add('upper body');
    kw.add('upper body workout');
  } else if (row.body_focus === 'lower_body') {
    kw.add('lower body');
    kw.add('leg day');
    kw.add('leg workout');
  } else if (row.body_focus === 'core') {
    kw.add('core workout');
    kw.add('abs');
  } else if (row.body_focus === 'recovery') {
    kw.add('recovery');
    kw.add('meditation');
    kw.add('mindfulness');
    kw.add('breathwork');
  } else if (row.body_focus === 'mobility') {
    kw.add('mobility');
    kw.add('stretching');
    kw.add('recovery');
  } else {
    kw.add('full body');
    kw.add('total body');
  }

  for (const mg of row.muscle_groups) {
    if (mg === 'arms' || mg === 'biceps' || mg === 'triceps') {
      kw.add('arm workout');
      kw.add('arms');
    }
    if (mg === 'legs' || mg === 'quads' || mg === 'hamstrings' || mg === 'glutes') {
      kw.add('leg workout');
      kw.add('legs');
    }
    if (mg === 'glutes') kw.add('glutes');
    if (mg === 'core') kw.add('abs');
    if (mg !== 'full_body') kw.add(mg.replace(/_/g, ' '));
  }

  if (row.equipment.includes('bodyweight')) {
    kw.add('no equipment');
    kw.add('bodyweight');
  }
  for (const eq of row.equipment) {
    if (eq !== 'bodyweight') kw.add(eq.replace(/_/g, ' '));
  }

  kw.add(row.category);
  kw.add(row.difficulty);

  return Array.from(kw).slice(0, 12);
}

function extractMusclesFromText(text: string): Set<NormalizedMuscleGroup> {
  const muscles = new Set<NormalizedMuscleGroup>();
  if (/\b(arms?|biceps?|triceps?|forearms?)\b/i.test(text)) muscles.add('arms');
  if (/\bbiceps?\b/i.test(text)) {
    muscles.add('biceps');
    muscles.add('arms');
  }
  if (/\btriceps?\b/i.test(text)) {
    muscles.add('triceps');
    muscles.add('arms');
  }
  if (/\b(shoulders?|delts?|deltoids?)\b/i.test(text)) muscles.add('shoulders');
  if (/\b(chest|pecs?|push[\s-]?ups?)\b/i.test(text)) muscles.add('chest');
  if (/\b(back|lats?|rows?|posterior\s+chain|thoracic|spine)\b/i.test(text)) muscles.add('back');
  if (/\b(core|abs?|abdominals?|obliques?|six[\s-]?pack|plank)\b/i.test(text)) muscles.add('core');
  if (/\b(legs?|lower[\s-]?body|thighs?|squats?|lunges?)\b/i.test(text)) muscles.add('legs');
  if (/\b(quads?|quadriceps?)\b/i.test(text)) {
    muscles.add('quads');
    muscles.add('legs');
  }
  if (/\b(hamstrings?|rdl|deadlifts?)\b/i.test(text)) {
    muscles.add('hamstrings');
    muscles.add('legs');
  }
  if (/\b(glutes?|booty|butt|hips?|posterior\s+chain)\b/i.test(text)) {
    muscles.add('glutes');
    muscles.add('legs');
  }
  if (/\b(calves|calf|ankles?)\b/i.test(text)) {
    muscles.add('calves');
    muscles.add('legs');
  }
  return muscles;
}

/**
 * Title-contradiction guard applied to both freshly tagged and cached `video_tags` rows:
 * - Meditation / mindfulness / breathwork videos ALWAYS resolve to `body_focus: 'recovery'` and `muscle_groups: []`.
 * - Explicit single-split titles (`Upper Body`, `Lower Body`, `Arms`, `Legs`, `Glutes`, `Core`/`Abs`)
 *   without `Full Body` / `Total Body` NEVER keep `'full_body'` in `muscle_groups` or `body_focus`.
 */
export function applyTitleTagGuard(
  tags: VideoTagRecord,
  video: Pick<FitnessVideo, 'title'> & { category?: WorkoutCategory }
): VideoTagRecord {
  const titleLower = (video.title ?? '').toLowerCase();

  // 1. Meditation / Mindfulness / Breathwork -> recovery with empty physical muscle_groups
  if (
    video.category === 'Meditation' ||
    tags.category === 'recovery' ||
    EXPLICIT_MEDITATION_TITLE_PATTERN.test(titleLower)
  ) {
    if (
      tags.body_focus === 'recovery' &&
      tags.category === 'recovery' &&
      tags.muscle_groups.length === 0
    ) {
      return tags;
    }
    const next: VideoTagRecord = {
      ...tags,
      category: 'recovery',
      body_focus: 'recovery',
      muscle_groups: [],
    };
    return {
      ...next,
      search_keywords: buildSearchKeywords(next),
    };
  }

  // 2. Explicit single-split title precedence (when title does NOT say Full Body / Total Body)
  const hasFullBodyTitle = EXPLICIT_FULL_BODY_TITLE_PATTERN.test(titleLower);
  if (hasFullBodyTitle) return tags;

  const hasUpperTitle = EXPLICIT_UPPER_TITLE_PATTERN.test(titleLower);
  const hasLowerTitle = EXPLICIT_LOWER_TITLE_PATTERN.test(titleLower);
  const hasCoreTitle = EXPLICIT_CORE_TITLE_PATTERN.test(titleLower);

  if (hasUpperTitle && !hasLowerTitle) {
    const filtered = tags.muscle_groups.filter((m) => m !== 'full_body' && !LOWER_MUSCLES.has(m));
    const set = new Set<NormalizedMuscleGroup>(filtered);
    if (TITLE_ARMS_STRICT_PATTERN.test(titleLower) && !set.has('arms')) {
      set.add('arms');
    }
    if (set.size === 0) {
      if (TITLE_ARMS_STRICT_PATTERN.test(titleLower)) {
        set.add('arms');
      } else {
        set.add('shoulders');
        set.add('back');
        set.add('chest');
      }
    }
    const nextMuscles = Array.from(set);
    if (
      tags.body_focus === 'upper_body' &&
      nextMuscles.length === tags.muscle_groups.length &&
      nextMuscles.every((m, i) => m === tags.muscle_groups[i])
    ) {
      return tags;
    }
    const next: VideoTagRecord = {
      ...tags,
      body_focus: 'upper_body',
      muscle_groups: nextMuscles,
    };
    return { ...next, search_keywords: buildSearchKeywords(next) };
  }

  if (hasLowerTitle && !hasUpperTitle) {
    const filtered = tags.muscle_groups.filter((m) => m !== 'full_body' && !UPPER_MUSCLES.has(m));
    const set = new Set<NormalizedMuscleGroup>(filtered);
    if (set.size === 0) {
      set.add('legs');
    }
    const nextMuscles = Array.from(set);
    if (
      tags.body_focus === 'lower_body' &&
      nextMuscles.length === tags.muscle_groups.length &&
      nextMuscles.every((m, i) => m === tags.muscle_groups[i])
    ) {
      return tags;
    }
    const next: VideoTagRecord = {
      ...tags,
      body_focus: 'lower_body',
      muscle_groups: nextMuscles,
    };
    return { ...next, search_keywords: buildSearchKeywords(next) };
  }

  if (hasCoreTitle && !hasUpperTitle && !hasLowerTitle) {
    const filtered = tags.muscle_groups.filter(
      (m) => m !== 'full_body' && !UPPER_MUSCLES.has(m) && !LOWER_MUSCLES.has(m)
    );
    const set = new Set<NormalizedMuscleGroup>(filtered);
    set.add('core');
    const nextMuscles = Array.from(set);
    if (
      tags.body_focus === 'core' &&
      nextMuscles.length === tags.muscle_groups.length &&
      nextMuscles.every((m, i) => m === tags.muscle_groups[i])
    ) {
      return tags;
    }
    const next: VideoTagRecord = {
      ...tags,
      body_focus: 'core',
      muscle_groups: nextMuscles,
    };
    return { ...next, search_keywords: buildSearchKeywords(next) };
  }

  return tags;
}

/**
 * Clean deterministic keyword-based workout tagger used both offline / in Demo Mode
 * and as a fallback whenever Gemini is unavailable.
 */
export function tagVideoDeterministically(input: VideoTagSeedInput): VideoTagRecord {
  const titleLower = (input.title ?? '').toLowerCase();
  const descLower = (input.description ?? '').toLowerCase();
  const focusHint = (input.muscleFocus ?? []).join(' ').toLowerCase();
  const eqHint = (input.equipment ?? []).join(' ').toLowerCase();
  const combined = `${input.title ?? ''} ${input.description ?? ''} ${input.channelTitle ?? ''} ${focusHint} ${eqHint}`.toLowerCase();

  // 1. Category
  const isMeditation =
    input.category === 'Meditation' || EXPLICIT_MEDITATION_TITLE_PATTERN.test(titleLower);
  let category: VideoTagCategory = isMeditation
    ? 'recovery'
    : (mapCategoryToTagCategory(input.category) ?? 'strength');
  if (!input.category && !isMeditation) {
    if (/\byoga\b/i.test(titleLower)) {
      category = 'yoga';
    } else if (/\b(hiit|tabata|amrap|emom|metabolic\s+igniter)\b/i.test(titleLower)) {
      category = 'hiit';
    } else if (
      /\b(mobility|stretch(?:ing)?|flexibility|decompression|wind[\s-]?down|cool[\s-]?down)\b/i.test(
        titleLower
      )
    ) {
      category = 'mobility';
    } else if (/\b(cardio|aerobic|liss|walk(?:ing)?\s+workout|conditioning|endurance)\b/i.test(titleLower)) {
      category = 'cardio';
    }
  }

  // 2. Muscle groups & Body Focus (explicit title split precedence BEFORE full_body)
  const muscles = new Set<NormalizedMuscleGroup>();
  let body_focus: VideoBodyFocus;

  if (isMeditation || category === 'recovery') {
    category = 'recovery';
    body_focus = 'recovery';
    // Leave muscles strictly empty for meditation/mindfulness/breathwork
  } else {
    const hasFullBodyTitle = EXPLICIT_FULL_BODY_TITLE_PATTERN.test(titleLower);
    const hasUpperTitle = EXPLICIT_UPPER_TITLE_PATTERN.test(titleLower);
    const hasLowerTitle = EXPLICIT_LOWER_TITLE_PATTERN.test(titleLower);
    const hasCoreTitle = EXPLICIT_CORE_TITLE_PATTERN.test(titleLower);

    const titleMuscles = extractMusclesFromText(titleLower);
    const descAndHintMuscles = extractMusclesFromText(`${descLower} ${focusHint}`);
    for (const m of titleMuscles) muscles.add(m);
    for (const m of descAndHintMuscles) muscles.add(m);

    if (!hasFullBodyTitle && hasUpperTitle && !hasLowerTitle) {
      muscles.delete('full_body');
      for (const m of LOWER_MUSCLES) {
        if (!titleMuscles.has(m)) muscles.delete(m);
      }
      if (muscles.size === 0 || (muscles.size === 1 && muscles.has('core'))) {
        if (TITLE_ARMS_STRICT_PATTERN.test(titleLower)) {
          muscles.add('arms');
        } else {
          muscles.add('shoulders');
          muscles.add('back');
          muscles.add('chest');
        }
      }
      body_focus = 'upper_body';
    } else if (!hasFullBodyTitle && hasLowerTitle && !hasUpperTitle) {
      muscles.delete('full_body');
      for (const m of UPPER_MUSCLES) {
        if (!titleMuscles.has(m)) muscles.delete(m);
      }
      if (muscles.size === 0 || (muscles.size === 1 && muscles.has('core'))) {
        muscles.add('legs');
      }
      body_focus = 'lower_body';
    } else if (!hasFullBodyTitle && hasCoreTitle && !hasUpperTitle && !hasLowerTitle) {
      muscles.delete('full_body');
      for (const m of UPPER_MUSCLES) {
        if (!titleMuscles.has(m)) muscles.delete(m);
      }
      for (const m of LOWER_MUSCLES) {
        if (!titleMuscles.has(m)) muscles.delete(m);
      }
      muscles.add('core');
      body_focus = 'core';
    } else {
      const hasUpper = Array.from(muscles).some((m) => UPPER_MUSCLES.has(m));
      const hasLower = Array.from(muscles).some((m) => LOWER_MUSCLES.has(m));
      if (
        hasFullBodyTitle ||
        EXPLICIT_FULL_BODY_TITLE_PATTERN.test(`${descLower} ${focusHint}`) ||
        (hasUpper && hasLower) ||
        muscles.size === 0
      ) {
        muscles.add('full_body');
      }
      body_focus = inferBodyFocusFromMuscles(Array.from(muscles), category, titleLower);
    }
  }

  const muscleList = Array.from(muscles);

  // 3. Equipment
  const equipment = new Set<VideoTagEquipment>();
  if (/\bdumbbells?\b/i.test(combined)) equipment.add('dumbbells');
  if (/\bkettlebells?\b/i.test(combined)) equipment.add('kettlebell');
  if (/\b(resistance\s+bands?|booty\s+bands?|mini\s+bands?|\bbands?\b)\b/i.test(combined)) {
    equipment.add('resistance_bands');
  }
  if (/\bbarbells?\b/i.test(combined)) equipment.add('barbell');
  if (/\b(yoga\s+mat|\bmat\b)\b/i.test(combined) || category === 'yoga') equipment.add('mat');
  if (
    /\b(no\s+equipment|bodyweight|zero\s+equipment|apartment\s+friendly)\b/i.test(combined) ||
    equipment.size === 0 ||
    (equipment.size === 1 && equipment.has('mat'))
  ) {
    equipment.add('bodyweight');
  }

  // 4. Difficulty
  const diffHint = (input.difficulty ?? '').trim().toLowerCase();
  let difficulty: VideoTagDifficulty;
  if (diffHint === 'beginner' || diffHint === 'intermediate' || diffHint === 'advanced') {
    difficulty = diffHint;
  } else if (
    /\b(advanced|brutal|extreme|killer|insane|tabata|hypertrophy|heavy|burnout|shred)\b/i.test(
      titleLower
    )
  ) {
    difficulty = 'advanced';
  } else if (
    /\b(beginner|gentle|easy|recovery|stretch|restorative|low\s+impact|all\s+levels|wind[\s-]?down|apartment\s+friendly|no\s+jumping)\b/i.test(
      titleLower
    ) ||
    category === 'mobility' ||
    category === 'recovery' ||
    category === 'yoga'
  ) {
    difficulty = 'beginner';
  } else {
    difficulty = 'intermediate';
  }

  const equipmentList = Array.from(equipment);
  return {
    youtube_video_id: input.youtube_video_id,
    muscle_groups: muscleList,
    body_focus,
    category,
    equipment: equipmentList,
    difficulty,
    search_keywords: buildSearchKeywords({
      muscle_groups: muscleList,
      body_focus,
      category,
      equipment: equipmentList,
      difficulty,
    }),
  };
}

export function resolveVideoTags(
  video: FitnessVideo,
  cachedTagsMap?: Record<string, VideoTagRecord>
): VideoTagRecord {
  const fromMap = cachedTagsMap?.[video.youtubeVideoId];
  if (fromMap) return applyTitleTagGuard(fromMap, video);
  if (video.aiTags) return applyTitleTagGuard(video.aiTags, video);
  return tagVideoDeterministically({
    youtube_video_id: video.youtubeVideoId,
    title: video.title,
    description: video.description,
    channelTitle: video.channelTitle,
    category: video.category,
    equipment: video.equipment,
    muscleFocus: video.muscleFocus,
    difficulty: video.difficulty,
  });
}

export function mergeVideoTagsIntoVideos(
  videos: FitnessVideo[],
  tagsMap: Record<string, VideoTagRecord>
): FitnessVideo[] {
  return videos.map((video) => {
    const rawResolved = tagsMap[video.youtubeVideoId] ?? video.aiTags;
    if (rawResolved) {
      const guarded = applyTitleTagGuard(rawResolved, video);
      return video.aiTags === guarded ? video : { ...video, aiTags: guarded };
    }
    return {
      ...video,
      aiTags: resolveVideoTags(video),
    };
  });
}

/**
 * Aggregates muscle groups, body focus, equipment, and keywords across a multi-video curated session.
 */
export function aggregateSessionVideoTags(
  videos: FitnessVideo[],
  cachedTagsMap?: Record<string, VideoTagRecord>
): {
  muscle_groups: NormalizedMuscleGroup[];
  body_focus: VideoBodyFocus;
  equipment: VideoTagEquipment[];
  search_keywords: string[];
} {
  const muscles = new Set<NormalizedMuscleGroup>();
  const equipment = new Set<VideoTagEquipment>();
  const keywords = new Set<string>();
  const focusCounts = new Map<VideoBodyFocus, number>();

  for (const video of videos) {
    const tags = resolveVideoTags(video, cachedTagsMap);
    for (const m of tags.muscle_groups) muscles.add(m);
    for (const e of tags.equipment) equipment.add(e);
    for (const k of tags.search_keywords) keywords.add(k);
    focusCounts.set(tags.body_focus, (focusCounts.get(tags.body_focus) ?? 0) + 1);
  }

  const muscleList = Array.from(muscles);
  let body_focus: VideoBodyFocus = 'full_body';
  if (focusCounts.size === 1) {
    body_focus = Array.from(focusCounts.keys())[0];
  } else {
    const nonPassiveFocuses = Array.from(focusCounts.keys()).filter(
      (f) => f !== 'mobility' && f !== 'recovery'
    );
    if (nonPassiveFocuses.length === 1) {
      body_focus = nonPassiveFocuses[0];
    } else if (nonPassiveFocuses.length === 0) {
      body_focus = focusCounts.has('recovery') && !focusCounts.has('mobility') ? 'recovery' : 'mobility';
    } else {
      body_focus = 'full_body';
    }
  }

  return {
    muscle_groups:
      muscleList.length > 0 ? muscleList : body_focus === 'recovery' ? [] : ['full_body'],
    body_focus,
    equipment: equipment.size > 0 ? Array.from(equipment) : ['bodyweight'],
    search_keywords: Array.from(keywords).slice(0, 14),
  };
}

/**
 * Normalizes user search queries for workout discovery:
 * - Maps multi-word phrases ("no equipment" -> "bodyweight", "upper body" -> "upper_body", etc.)
 * - Strips filler words ("workout", "routine", "exercises", "day", ...)
 * - Normalizes singular/plural & synonyms ("arm" -> "arms", "leg" -> "legs", "abs" -> "core", ...)
 */
export function normalizeSearchQuery(rawQuery: string): NormalizedSearchQuery {
  const raw = rawQuery.trim();
  if (!raw) {
    return {
      raw: '',
      cleanedPhrase: '',
      tokens: [],
      muscleTokens: [],
      bodyFocusTokens: [],
      equipmentTokens: [],
      categoryTokens: [],
    };
  }

  let normalized = raw.toLowerCase();
  for (const [pattern, replacement] of PHRASE_REPLACEMENTS) {
    normalized = normalized.replace(pattern, ` ${replacement} `);
  }

  const rawTokens = normalized
    .replace(/[^a-z0-9_\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const tokens: string[] = [];
  const seen = new Set<string>();

  for (const tok of rawTokens) {
    if (SEARCH_FILLER_WORDS.has(tok)) continue;
    const mapped = TOKEN_SYNONYM_MAP[tok] ?? tok;
    if (!mapped || seen.has(mapped)) continue;
    seen.add(mapped);
    tokens.push(mapped);
  }

  // Fallback: if user typed only filler words like "workout", keep the raw cleaned token
  if (tokens.length === 0 && rawTokens.length > 0) {
    tokens.push(rawTokens[0]);
  }

  const muscleTokens: NormalizedMuscleGroup[] = [];
  const bodyFocusTokens: VideoBodyFocus[] = [];
  const equipmentTokens: VideoTagEquipment[] = [];
  const categoryTokens: VideoTagCategory[] = [];

  for (const tok of tokens) {
    if (VALID_MUSCLE_SET.has(tok)) {
      muscleTokens.push(tok as NormalizedMuscleGroup);
    }
    if (VALID_BODY_FOCUS_SET.has(tok)) {
      bodyFocusTokens.push(tok as VideoBodyFocus);
    }
    if (VALID_EQUIPMENT_SET.has(tok)) {
      equipmentTokens.push(tok as VideoTagEquipment);
    }
    if (VALID_CATEGORY_SET.has(tok)) {
      categoryTokens.push(tok as VideoTagCategory);
    }
  }

  return {
    raw,
    cleanedPhrase: tokens.map((t) => t.replace(/_/g, ' ')).join(' '),
    tokens,
    muscleTokens,
    bodyFocusTokens,
    equipmentTokens,
    categoryTokens,
  };
}

/**
 * Scores a workout against a normalized search query across title, channel, category,
 * muscle_groups, body_focus, equipment, and search_keywords.
 * Exact muscle_group / body_focus matches receive the highest rank so targeted queries
 * like "arm workout" or "leg" bubble the best body-part workouts straight to the top.
 */
export function scoreVideoSearchMatch(
  video: FitnessVideo,
  queryOrRaw: string | NormalizedSearchQuery,
  tagsOverride?: VideoTagRecord
): number {
  const nq = typeof queryOrRaw === 'string' ? normalizeSearchQuery(queryOrRaw) : queryOrRaw;
  if (nq.tokens.length === 0) return 1;

  const tags = tagsOverride ?? resolveVideoTags(video);
  const titleLower = video.title.toLowerCase();
  const channelLower = video.channelTitle.toLowerCase();
  const categoryLower = video.category.toLowerCase();
  const muscleFocusLower = video.muscleFocus.join(' ').toLowerCase();
  const videoTagsLower = video.tags.join(' ').toLowerCase();
  const equipmentRawLower = video.equipment.join(' ').toLowerCase();
  const keywordSet = new Set(tags.search_keywords.map((k) => k.toLowerCase()));
  const keywordsJoined = tags.search_keywords.join(' ').toLowerCase();

  let totalScore = 0;

  for (const token of nq.tokens) {
    const readableToken = token.replace(/_/g, ' ');
    let tokenScore = 0;

    // 1. Exact muscle_groups match (top priority)
    if (VALID_MUSCLE_SET.has(token)) {
      const mg = token as NormalizedMuscleGroup;
      if (tags.muscle_groups.includes(mg)) {
        tokenScore = Math.max(tokenScore, 100);
        // Dedicated body-focus bonus (e.g., upper_body arm video beats generic full_body video)
        if (
          (UPPER_MUSCLES.has(mg) && tags.body_focus === 'upper_body') ||
          (LOWER_MUSCLES.has(mg) && tags.body_focus === 'lower_body') ||
          (mg === 'core' && tags.body_focus === 'core') ||
          (mg === 'full_body' && tags.body_focus === 'full_body')
        ) {
          tokenScore += 25;
        }
      }
    }

    // 2. Exact body_focus match
    if (VALID_BODY_FOCUS_SET.has(token)) {
      const bf = token as VideoBodyFocus;
      if (tags.body_focus === bf) {
        tokenScore = Math.max(tokenScore, 110);
      } else if (bf === 'upper_body' && tags.muscle_groups.some((m) => UPPER_MUSCLES.has(m))) {
        tokenScore = Math.max(tokenScore, 70);
      } else if (bf === 'lower_body' && tags.muscle_groups.some((m) => LOWER_MUSCLES.has(m))) {
        tokenScore = Math.max(tokenScore, 70);
      }
    }

    // 3. Exact equipment match
    if (VALID_EQUIPMENT_SET.has(token)) {
      const eq = token as VideoTagEquipment;
      if (tags.equipment.includes(eq)) {
        tokenScore = Math.max(tokenScore, 75);
      } else if (eq === 'bodyweight' && video.equipment.length === 0) {
        tokenScore = Math.max(tokenScore, 70);
      }
    }

    // 4. Category match
    if (VALID_CATEGORY_SET.has(token)) {
      if (tags.category === token || categoryLower === token) {
        tokenScore = Math.max(tokenScore, 70);
      } else if (token === 'recovery' && categoryLower === 'meditation') {
        tokenScore = Math.max(tokenScore, 65);
      }
    }

    // 5. search_keywords exact or substring match
    if (keywordSet.has(readableToken) || keywordSet.has(`${readableToken} workout`)) {
      tokenScore = Math.max(tokenScore, 65);
    } else if (keywordsJoined.includes(readableToken)) {
      tokenScore = Math.max(tokenScore, 45);
    }

    // 6. Title, channel, category, muscleFocus, raw tags, equipment fallback match
    if (titleLower.includes(readableToken)) {
      tokenScore = Math.max(tokenScore, 50);
    } else if (
      muscleFocusLower.includes(readableToken) ||
      categoryLower.includes(readableToken) ||
      equipmentRawLower.includes(readableToken)
    ) {
      tokenScore = Math.max(tokenScore, 35);
    } else if (channelLower.includes(readableToken) || videoTagsLower.includes(readableToken)) {
      tokenScore = Math.max(tokenScore, 25);
    }

    // Every query token must match (AND semantics)
    if (tokenScore === 0) return 0;
    totalScore += tokenScore;
  }

  // Extra phrase bonus if exact raw cleaned phrase appears in title or search_keywords
  if (nq.cleanedPhrase && (titleLower.includes(nq.cleanedPhrase) || keywordSet.has(nq.cleanedPhrase))) {
    totalScore += 20;
  }

  return totalScore;
}

export function matchesBodyFocusQuickFilter(
  video: FitnessVideo,
  filter?: BodyFocusQuickFilter,
  tagsOverride?: VideoTagRecord
): boolean {
  if (!filter || filter === 'all') return true;
  const tags = tagsOverride ? applyTitleTagGuard(tagsOverride, video) : resolveVideoTags(video);
  const titleLower = (video.title ?? '').toLowerCase();

  // Never let Meditation / mindfulness / breathwork videos match physical body-focus filters
  if (
    video.category === 'Meditation' ||
    tags.category === 'recovery' ||
    tags.body_focus === 'recovery' ||
    EXPLICIT_MEDITATION_TITLE_PATTERN.test(titleLower)
  ) {
    return false;
  }

  switch (filter) {
    case 'arms':
      return (
        tags.muscle_groups.some((m) => m === 'arms' || m === 'biceps' || m === 'triceps') ||
        (tags.body_focus !== 'full_body' && TITLE_ARMS_STRICT_PATTERN.test(titleLower))
      );
    case 'legs':
      return (
        tags.body_focus === 'lower_body' ||
        tags.muscle_groups.some((m) => LOWER_MUSCLES.has(m)) ||
        (tags.body_focus !== 'full_body' && TITLE_LEGS_STRICT_PATTERN.test(titleLower))
      );
    case 'core':
      return (
        tags.body_focus === 'core' ||
        tags.muscle_groups.includes('core') ||
        (tags.body_focus !== 'full_body' && TITLE_CORE_STRICT_PATTERN.test(titleLower))
      );
    case 'upper_body':
      return (
        tags.body_focus === 'upper_body' ||
        tags.muscle_groups.some((m) => UPPER_MUSCLES.has(m)) ||
        (tags.body_focus !== 'full_body' && TITLE_UPPER_STRICT_PATTERN.test(titleLower))
      );
    case 'full_body':
      return tags.body_focus === 'full_body' || tags.muscle_groups.includes('full_body');
  }
}

export function getLocalVideoTagsCache(): Record<string, VideoTagRecord> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(LOCAL_VIDEO_TAGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, VideoTagRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalVideoTagsCache(tagsMap: Record<string, VideoTagRecord>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    // Cap local cache at 400 entries to stay lightweight
    const entries = Object.entries(tagsMap);
    const trimmed = entries.length > 400 ? Object.fromEntries(entries.slice(-400)) : tagsMap;
    localStorage.setItem(LOCAL_VIDEO_TAGS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

function normalizeRemoteTagRow(row: Record<string, unknown>): VideoTagRecord | null {
  const id = typeof row.youtube_video_id === 'string' ? row.youtube_video_id.trim() : '';
  if (!id) return null;

  const muscle_groups = (Array.isArray(row.muscle_groups) ? row.muscle_groups : []).filter(
    (m): m is NormalizedMuscleGroup => typeof m === 'string' && VALID_MUSCLE_SET.has(m)
  );
  const body_focus: VideoBodyFocus =
    typeof row.body_focus === 'string' && VALID_BODY_FOCUS_SET.has(row.body_focus)
      ? (row.body_focus as VideoBodyFocus)
      : 'full_body';
  const category: VideoTagCategory =
    typeof row.category === 'string' && VALID_CATEGORY_SET.has(row.category)
      ? (row.category as VideoTagCategory)
      : 'strength';
  const equipment = (Array.isArray(row.equipment) ? row.equipment : []).filter(
    (e): e is VideoTagEquipment => typeof e === 'string' && VALID_EQUIPMENT_SET.has(e)
  );
  const difficulty: VideoTagDifficulty =
    typeof row.difficulty === 'string' && VALID_DIFFICULTY_SET.has(row.difficulty)
      ? (row.difficulty as VideoTagDifficulty)
      : 'intermediate';
  const search_keywords = (Array.isArray(row.search_keywords) ? row.search_keywords : []).filter(
    (k): k is string => typeof k === 'string' && k.trim().length > 0
  );

  return {
    youtube_video_id: id,
    muscle_groups:
      muscle_groups.length > 0
        ? muscle_groups
        : body_focus === 'recovery' || category === 'recovery'
          ? []
          : ['full_body'],
    body_focus,
    category,
    equipment: equipment.length > 0 ? equipment : ['bodyweight'],
    difficulty,
    search_keywords,
    tagged_at: typeof row.tagged_at === 'string' ? row.tagged_at : undefined,
  };
}

/**
 * Reads cached `video_tags` rows from Supabase (`SELECT` is allowed for both anon & authenticated).
 */
export async function fetchCachedVideoTagsFromSupabase(
  youtubeVideoIds: string[]
): Promise<Record<string, VideoTagRecord>> {
  const supabase = getEcosystemClient();
  if (!supabase || youtubeVideoIds.length === 0) return {};

  const cleanIds = Array.from(
    new Set(youtubeVideoIds.map((id) => id.trim()).filter((id) => /^[a-zA-Z0-9_-]{6,20}$/.test(id)))
  ).slice(0, 200);
  if (cleanIds.length === 0) return {};

  try {
    const { data, error } = await supabase
      .from('video_tags')
      .select(
        'youtube_video_id, muscle_groups, body_focus, category, equipment, difficulty, search_keywords, tagged_at'
      )
      .in('youtube_video_id', cleanIds);

    if (error || !data) return {};

    const out: Record<string, VideoTagRecord> = {};
    for (const raw of data) {
      const normalized = normalizeRemoteTagRow(raw as Record<string, unknown>);
      if (normalized) {
        out[normalized.youtube_video_id] = normalized;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Triggers the `tag-videos` Supabase Edge Function in the background (batches of up to 15)
 * for any newly fetched YouTube videos not yet present in `existingTagsMap`.
 */
export async function requestBackgroundVideoTagging(
  videos: FitnessVideo[],
  existingTagsMap: Record<string, VideoTagRecord>
): Promise<Record<string, VideoTagRecord>> {
  const supabase = getEcosystemClient();
  if (!supabase || videos.length === 0) return {};

  const session = await getSession();
  if (!session?.access_token) return {};

  const uncached: FitnessVideo[] = [];
  const seen = new Set<string>();
  for (const v of videos) {
    const id = v.youtubeVideoId?.trim();
    if (!id || !/^[a-zA-Z0-9_-]{6,20}$/.test(id)) continue;
    if (seen.has(id) || existingTagsMap[id] || requestedTagVideoIds.has(id)) continue;
    seen.add(id);
    requestedTagVideoIds.add(id);
    uncached.push(v);
  }

  if (uncached.length === 0) return {};

  const merged: Record<string, VideoTagRecord> = {};
  const BATCH_SIZE = 15;

  for (let i = 0; i < uncached.length; i += BATCH_SIZE) {
    const chunk = uncached.slice(i, i + BATCH_SIZE).map((v) => ({
      youtube_video_id: v.youtubeVideoId,
      title: v.title,
      description: v.description,
      channelTitle: v.channelTitle,
    }));

    try {
      const { data, error } = await supabase.functions.invoke<{ tags?: Record<string, unknown>[] }>(
        'tag-videos',
        { body: { videos: chunk } }
      );
      if (error || !data?.tags) continue;
      for (const raw of data.tags) {
        const normalized = normalizeRemoteTagRow(raw);
        if (normalized) {
          merged[normalized.youtube_video_id] = normalized;
        }
      }
    } catch {
      // Non-fatal background enrichment — deterministic tags remain active
    }
  }

  return merged;
}

export function clearRequestedVideoTagsForTests(): void {
  requestedTagVideoIds.clear();
}
