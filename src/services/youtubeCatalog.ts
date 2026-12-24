import type { FitnessVideo, WorkoutCategory, WorkoutDifficulty } from '../types/somatra';
import { nativeFetch } from '../lib/nativeFetch';
import { computeEstimatedCalories } from './workoutMetrics';

/**
 * YouTube ToS Compliance Guarantees:
 * 1. Stores ONLY official YouTube Video IDs and public metadata — never downloads, caches, or strips audio/video streams.
 * 2. Playback MUST exclusively use the official YouTube IFrame Embed (`https://www.youtube.com/embed/{id}` or `youtube-nocookie.com`).
 * 3. Workout library access is 100% free (never gated behind Somatra Pro).
 */
export const STARTER_YOUTUBE_CATALOG: FitnessVideo[] = [
  {
    id: 'vid-hiit-01',
    youtubeVideoId: 'ml6cT4AZdqI',
    title: '30-Minute Full Body HIIT Sweat — No Equipment Igniter',
    thumbnailUrl: 'https://i.ytimg.com/vi/ml6cT4AZdqI/hqdefault.jpg',
    durationSec: 1800,
    channelTitle: 'SELF Workouts',
    channelId: 'UC9N2VEh3Q2H2vV-self',
    category: 'HIIT',
    difficulty: 'Intermediate',
    equipment: [],
    muscleFocus: ['Full Body', 'Core', 'Quads'],
    estimatedCalories: 340,
    recoveryFit: 'Push Hard',
    tags: ['No Equipment', 'Metabolic', 'Zone 4 Intervals'],
    description:
      'High-energy athletic intervals with structured work-to-rest ratios designed to elevate VO2 max and peak heart-rate output.',
  },
  {
    id: 'vid-str-02',
    youtubeVideoId: 'gC_L9qAHVJ8',
    title: '35-Minute Dumbbell Hypertrophy — Upper & Posterior Chain',
    thumbnailUrl: 'https://i.ytimg.com/vi/gC_L9qAHVJ8/hqdefault.jpg',
    durationSec: 2100,
    channelTitle: 'Caroline Girvan',
    channelId: 'UCpis3RcTw6t47XO0R_KY4WQ',
    category: 'Strength',
    difficulty: 'Advanced',
    equipment: ['Dumbbells', 'Mat'],
    muscleFocus: ['Back', 'Shoulders', 'Glutes', 'Hamstrings'],
    estimatedCalories: 385,
    recoveryFit: 'Push Hard',
    tags: ['Progressive Overload', 'Tempo Control', 'Hypertrophy'],
    description:
      'Controlled compound dumbbell supersets targeting posterior chain strength and muscular endurance with zero fluff.',
  },
  {
    id: 'vid-yoga-03',
    youtubeVideoId: 'v7AYKMP6rOE',
    title: '22-Minute Morning Yoga Flow for Nervous System & HRV Recovery',
    thumbnailUrl: 'https://i.ytimg.com/vi/v7AYKMP6rOE/hqdefault.jpg',
    durationSec: 1320,
    channelTitle: 'Yoga With Adriene',
    channelId: 'UCFKE7WVJfvaHW5q283SxchA',
    category: 'Yoga',
    difficulty: 'Beginner',
    equipment: ['Yoga Mat'],
    muscleFocus: ['Spine', 'Hips', 'Hamstrings'],
    estimatedCalories: 115,
    recoveryFit: 'Active Recovery',
    tags: ['HRV Boost', 'Parasympathetic', 'Breathwork'],
    description:
      'Gentle nasal-breathing vinyasa sequence engineered to lower resting cortisol and accelerate overnight HRV rebound.',
  },
  {
    id: 'vid-str-04',
    youtubeVideoId: 'UItWltVZZmE',
    title: '20-Minute Full Body Sculpt & Core Stability (Apartment Friendly)',
    thumbnailUrl: 'https://i.ytimg.com/vi/UItWltVZZmE/hqdefault.jpg',
    durationSec: 1200,
    channelTitle: 'MadFit',
    channelId: 'UCpQ34afVgk8cRQBjSJ1xuJQ',
    category: 'Strength',
    difficulty: 'Beginner',
    equipment: ['Mat'],
    muscleFocus: ['Core', 'Glutes', 'Shoulders'],
    estimatedCalories: 195,
    recoveryFit: 'Balanced',
    tags: ['Low Impact', 'No Jumping', 'Core Control'],
    description:
      'Zero-jumping bodyweight strength flow ideal for balanced readiness days and joint-friendly muscular activation.',
  },
  {
    id: 'vid-mob-05',
    youtubeVideoId: 'sTANio_2E0Q',
    title: '15-Minute Full Body Mobility & Thoracic Decompression',
    thumbnailUrl: 'https://i.ytimg.com/vi/sTANio_2E0Q/hqdefault.jpg',
    durationSec: 900,
    channelTitle: 'Tom Merrick',
    channelId: 'UCU0DZhN-8KFLYO6beSaYljg',
    category: 'Mobility',
    difficulty: 'Beginner',
    equipment: ['Mat'],
    muscleFocus: ['Hips', 'Thoracic Spine', 'Ankles'],
    estimatedCalories: 85,
    recoveryFit: 'Active Recovery',
    tags: ['Joint Health', 'Post-Session', 'Range of Motion'],
    description:
      'End-range hip 90/90 transitions, thoracic rotations, and ankle dorsiflexion openers for resilient movement quality.',
  },
  {
    id: 'vid-car-06',
    youtubeVideoId: 'IT94xC35u6k',
    title: '25-Minute Athletic Cardio Conditioning — Zone 2 to Zone 4',
    thumbnailUrl: 'https://i.ytimg.com/vi/IT94xC35u6k/hqdefault.jpg',
    durationSec: 1500,
    channelTitle: 'growingannanas',
    channelId: 'UCsLF0qPTpkYKq81HsjgzhwQ',
    category: 'Cardio',
    difficulty: 'Intermediate',
    equipment: [],
    muscleFocus: ['Cardiovascular', 'Calves', 'Core'],
    estimatedCalories: 295,
    recoveryFit: 'Balanced',
    tags: ['VO2 Max', 'Endurance', 'No Equipment'],
    description:
      'Sustained aerobic rhythm blocks punctuated by crisp athletic surges to build aerobic base and stroke volume.',
  },
  {
    id: 'vid-str-07',
    youtubeVideoId: '2pLT-olgUJs',
    title: '30-Minute Kettlebell & Dumbbell Functional Strength Circuit',
    thumbnailUrl: 'https://i.ytimg.com/vi/2pLT-olgUJs/hqdefault.jpg',
    durationSec: 1800,
    channelTitle: 'Juice & Toya',
    channelId: 'UCcfvJW6c2hd_8AJ3M2y2BfA',
    category: 'Strength',
    difficulty: 'Intermediate',
    equipment: ['Dumbbells', 'Kettlebell'],
    muscleFocus: ['Full Body', 'Glutes', 'Core'],
    estimatedCalories: 330,
    recoveryFit: 'Push Hard',
    tags: ['Functional Power', 'Full Body', 'Athletic'],
    description:
      'Dynamic unilateral hinges, carries, and presses that build real-world power and trunk stability.',
  },
  {
    id: 'vid-mob-08',
    youtubeVideoId: 'L_xrDAtykMI',
    title: '18-Minute Evening Wind-Down Stretch for Deep Sleep Architecture',
    thumbnailUrl: 'https://i.ytimg.com/vi/L_xrDAtykMI/hqdefault.jpg',
    durationSec: 1080,
    channelTitle: 'Mady Morrison',
    channelId: 'UCHSw4355bf0Rm69930ed4UQ',
    category: 'Mobility',
    difficulty: 'Beginner',
    equipment: ['Yoga Mat'],
    muscleFocus: ['Lower Back', 'Neck', 'Hamstrings'],
    estimatedCalories: 75,
    recoveryFit: 'Active Recovery',
    tags: ['Pre-Sleep', 'Downregulation', 'Deep Sleep Prep'],
    description:
      'Slow passive holds and extended exhales designed to accelerate your nocturnal heart-rate dip before bed.',
  },
  {
    id: 'vid-hiit-09',
    youtubeVideoId: 'cbKkB3POqaY',
    title: '20-Minute Tabata HIIT Conditioning — Zero Equipment Burn',
    thumbnailUrl: 'https://i.ytimg.com/vi/cbKkB3POqaY/hqdefault.jpg',
    durationSec: 1200,
    channelTitle: 'growingannanas',
    channelId: 'UCsLF0qPTpkYKq81HsjgzhwQ',
    category: 'HIIT',
    difficulty: 'Advanced',
    equipment: [],
    muscleFocus: ['Full Body', 'Core', 'Legs'],
    estimatedCalories: 265,
    recoveryFit: 'Push Hard',
    tags: ['Tabata', 'No Equipment', 'High Output'],
    description:
      'Crisp 40/20 interval blocks built to spike anaerobic capacity and keep heart rate in Zones 3–5.',
  },
  {
    id: 'vid-yoga-10',
    youtubeVideoId: 'Eml2xnoLpYE',
    title: '25-Minute Power Vinyasa Yoga for Core & Hip Stability',
    thumbnailUrl: 'https://i.ytimg.com/vi/Eml2xnoLpYE/hqdefault.jpg',
    durationSec: 1500,
    channelTitle: 'Yoga With Adriene',
    channelId: 'UCFKE7WVJfvaHW5q283SxchA',
    category: 'Yoga',
    difficulty: 'Intermediate',
    equipment: ['Yoga Mat'],
    muscleFocus: ['Core', 'Hips', 'Shoulders'],
    estimatedCalories: 165,
    recoveryFit: 'Balanced',
    tags: ['Vinyasa', 'Balance', 'Core Flow'],
    description:
      'Breath-synced standing balances and slow chaturanga transitions for active strength and mobility.',
  },
  {
    id: 'vid-car-11',
    youtubeVideoId: 'M0uO8X3_tEA',
    title: '20-Minute Low Impact Cardio Sweat — Apartment Friendly',
    thumbnailUrl: 'https://i.ytimg.com/vi/M0uO8X3_tEA/hqdefault.jpg',
    durationSec: 1200,
    channelTitle: 'MadFit',
    channelId: 'UCpQ34afVgk8cRQBjSJ1xuJQ',
    category: 'Cardio',
    difficulty: 'Beginner',
    equipment: [],
    muscleFocus: ['Cardiovascular', 'Glutes', 'Core'],
    estimatedCalories: 215,
    recoveryFit: 'Balanced',
    tags: ['Low Impact', 'Zone 2', 'No Jumping'],
    description:
      'Joint-friendly rhythmic cardio sequences that keep you moving continuously without high-impact landings.',
  },
  {
    id: 'vid-hiit-12',
    youtubeVideoId: '7TLk7pscICk',
    title: '15-Minute Express Athletic HIIT & Core Finisher',
    thumbnailUrl: 'https://i.ytimg.com/vi/7TLk7pscICk/hqdefault.jpg',
    durationSec: 900,
    channelTitle: 'Juice & Toya',
    channelId: 'UCcfvJW6c2hd_8AJ3M2y2BfA',
    category: 'HIIT',
    difficulty: 'Advanced',
    equipment: [],
    muscleFocus: ['Core', 'Full Body', 'Power'],
    estimatedCalories: 210,
    recoveryFit: 'Push Hard',
    tags: ['Express', 'Athletic', 'Finisher'],
    description:
      'Short, sharp conditioning blocks ideal as a standalone morning spark or post-strength finisher.',
  },
  {
    id: 'vid-med-13',
    youtubeVideoId: 'ZToicYcHIOU',
    title: '10-Minute Daily Mindfulness Meditation Follow Along — Be Present',
    thumbnailUrl: 'https://i.ytimg.com/vi/ZToicYcHIOU/hqdefault.jpg',
    durationSec: 600,
    channelTitle: 'Calm',
    channelId: 'UChSpME_SosDRVhkjg4OCWrA',
    category: 'Meditation',
    difficulty: 'Beginner',
    equipment: [],
    muscleFocus: ['Nervous System', 'Breath', 'Mindfulness'],
    estimatedCalories: 12,
    recoveryFit: 'Active Recovery',
    tags: ['Mindfulness', 'Breathwork', 'HRV Recovery'],
    description:
      'Guided mindfulness meditation follow along with gentle breath awareness to calm the nervous system and build daily presence.',
  },
  {
    id: 'vid-med-14',
    youtubeVideoId: 'O-6f5wQXSu8',
    title: '10-Minute Guided Meditation for Stress Relief & Deep Relaxation',
    thumbnailUrl: 'https://i.ytimg.com/vi/O-6f5wQXSu8/hqdefault.jpg',
    durationSec: 600,
    channelTitle: 'Goodful',
    channelId: 'UCEMArgthL3z1tICPxVTuqYg',
    category: 'Meditation',
    difficulty: 'Beginner',
    equipment: [],
    muscleFocus: ['Nervous System', 'Breath', 'Relaxation'],
    estimatedCalories: 12,
    recoveryFit: 'Active Recovery',
    tags: ['Stress Relief', 'Guided Meditation', 'Downregulation'],
    description:
      'Soothing guided body scan and slow breathing exercise designed to lower stress and promote deep relaxation.',
  },
  {
    id: 'vid-med-15',
    youtubeVideoId: 'inpok4MKVLM',
    title: '5-Minute Guided Breathwork & Mindfulness Reset Anywhere',
    thumbnailUrl: 'https://i.ytimg.com/vi/inpok4MKVLM/hqdefault.jpg',
    durationSec: 300,
    channelTitle: 'Goodful',
    channelId: 'UCEMArgthL3z1tICPxVTuqYg',
    category: 'Meditation',
    difficulty: 'Beginner',
    equipment: [],
    muscleFocus: ['Breath', 'Mindfulness'],
    estimatedCalories: 6,
    recoveryFit: 'Active Recovery',
    tags: ['Express', 'Breathwork', 'Mindful Reset'],
    description:
      'Quick 5-minute guided meditation and breathing exercise to reset focus and restore calm between sessions.',
  },
];

export type WorkoutLengthRange = 'any' | 'under_15' | '15_30' | '30_45' | '45_plus';

export type WorkoutContentType = 'all' | 'sessions' | 'videos';

export interface WorkoutFilterCriteria {
  query?: string;
  category?: WorkoutCategory | 'All';
  contentType?: WorkoutContentType;
  difficulty?: WorkoutDifficulty | 'All';
  maxDurationMin?: number | null;
  lengthRange?: WorkoutLengthRange;
  equipment?: string;
  channelTitle?: string | 'All';
}

export function matchesDurationLength(
  durationSec: number,
  lengthRange?: WorkoutLengthRange
): boolean {
  if (!lengthRange || lengthRange === 'any') return true;
  switch (lengthRange) {
    case 'under_15':
      return durationSec < 15 * 60;
    case '15_30':
      return durationSec >= 15 * 60 && durationSec <= 30 * 60;
    case '30_45':
      return durationSec >= 30 * 60 && durationSec <= 45 * 60;
    case '45_plus':
      return durationSec >= 45 * 60;
    default:
      return true;
  }
}

export function normalizeEquipmentTag(tag: string): string {
  const trimmed = tag.trim();
  const lower = trimmed.toLowerCase();
  if (lower === 'mat' || lower === 'yoga mat') return 'Yoga Mat';
  if (lower.includes('band')) return 'Resistance Bands';
  if (lower.includes('dumbbell')) return 'Dumbbells';
  if (lower.includes('kettlebell')) return 'Kettlebell';
  return trimmed;
}

export function matchesEquipmentFilter(
  videoEquipment: string[],
  selectedEquipment?: string
): boolean {
  if (!selectedEquipment || selectedEquipment === 'All' || selectedEquipment === 'All Equipment') {
    return true;
  }
  const target = selectedEquipment.trim().toLowerCase();
  if (target === 'no equipment' || target === 'bodyweight') {
    return videoEquipment.length === 0;
  }
  if (target === 'mat' || target === 'yoga mat') {
    return videoEquipment.some((eq) => eq.toLowerCase().includes('mat'));
  }
  return videoEquipment.some((eq) => {
    const normalized = normalizeEquipmentTag(eq).toLowerCase();
    return normalized === target || eq.toLowerCase().includes(target);
  });
}

export function filterWorkoutCatalog(
  videos: FitnessVideo[],
  criteria: WorkoutFilterCriteria
): FitnessVideo[] {
  const q = (criteria.query ?? '').trim().toLowerCase();

  return videos.filter((video) => {
    if (criteria.category && criteria.category !== 'All' && video.category !== criteria.category) {
      return false;
    }
    if (
      criteria.difficulty &&
      criteria.difficulty !== 'All' &&
      video.difficulty !== criteria.difficulty
    ) {
      return false;
    }
    if (
      typeof criteria.maxDurationMin === 'number' &&
      criteria.maxDurationMin > 0 &&
      video.durationSec > criteria.maxDurationMin * 60
    ) {
      return false;
    }
    if (!matchesDurationLength(video.durationSec, criteria.lengthRange)) {
      return false;
    }
    if (criteria.channelTitle && criteria.channelTitle !== 'All') {
      if (video.channelTitle.toLowerCase() !== criteria.channelTitle.toLowerCase()) {
        return false;
      }
    }
    if (!matchesEquipmentFilter(video.equipment, criteria.equipment)) {
      return false;
    }
    if (q) {
      const haystack = [
        video.title,
        video.channelTitle,
        video.category,
        video.difficulty,
        ...video.tags,
        ...video.muscleFocus,
        ...video.equipment,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Deterministic YYYY-MM-DD key in local time so daily rotations & shuffles refresh every morning.
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Deterministic 32-bit FNV-1a string hash.
 */
export function hashStringToSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Seeded Mulberry32 PRNG returning floats in [0, 1).
 */
export function createSeededRng(seedStr: string): () => number {
  let a = hashStringToSeed(seedStr) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Negative YouTube search terms appended to exclude podcasts, clips, vlogs,
 * interviews, reactions, and talking-head explainers at search time.
 */
export const YOUTUBE_NEGATIVE_SEARCH_TERMS =
  '-podcast -clips -interview -vlog -reaction -explained -shorts -#shorts';

/**
 * Rotated sub-queries per category biased toward actual guided workouts / sessions
 * with a mix of quick (10–15 min) and standard (20–30 min) duration anchors so
 * busy users get short follow-alongs while keeping Shorts out of search results.
 */
export const CATEGORY_SUB_QUERIES: Record<WorkoutCategory | 'All', string[]> = {
  All: [
    '20 min full body workout follow along',
    '15 min home fitness workout follow along',
    '30 min athletic conditioning workout follow along',
    '20 min functional strength and cardio workout',
    '10 min total body sweat workout follow along',
  ],
  HIIT: [
    '20 min HIIT workout follow along',
    '15 min tabata HIIT workout follow along',
    '30 min athletic HIIT conditioning workout follow along',
    '10 min no equipment HIIT workout follow along',
    '20 min full body HIIT intervals workout',
  ],
  Strength: [
    '30 min dumbbell strength workout follow along',
    '20 min full body strength workout follow along',
    '30 min hypertrophy home workout follow along',
    '15 min functional strength circuit workout follow along',
    '10 min bodyweight strength workout follow along',
  ],
  Yoga: [
    'morning yoga flow follow along',
    'vinyasa yoga workout follow along',
    'power yoga strength flow workout',
    'recovery yoga stretch routine follow along',
    'full body flexibility yoga flow',
  ],
  Mobility: [
    'full body mobility routine follow along',
    'hip and thoracic mobility workout follow along',
    'dynamic stretching mobility routine',
    'joint decompression mobility flow follow along',
    'daily mobility flexibility workout routine',
  ],
  Cardio: [
    '20 min athletic cardio conditioning workout follow along',
    '15 min low impact cardio workout follow along',
    '30 min zone 2 aerobic cardio workout follow along',
    '10 min home cardio sweat workout follow along',
    '25 min endurance cardio follow along workout',
  ],
  Meditation: [
    'guided meditation follow along',
    'breathwork session follow along',
    'sleep meditation yoga nidra',
    'mindfulness body scan meditation follow along',
    'guided relaxation breathing exercise',
  ],
};

export function getDailyCategoryQuery(
  category: WorkoutCategory | 'All',
  dateKey: string = getLocalDateKey()
): string {
  const pool = CATEGORY_SUB_QUERIES[category] ?? CATEGORY_SUB_QUERIES.All;
  const idx = hashStringToSeed(`${dateKey}:${category}`) % pool.length;
  return pool[idx];
}

/**
 * Applies a deterministic daily seeded shuffle (`userId + YYYY-MM-DD`) and pushes
 * recently completed videos toward the bottom so every morning feels fresh.
 */
export function applyDailySeededShuffle(
  videos: FitnessVideo[],
  options: {
    userId?: string | null;
    dateKey?: string;
    recentlyCompletedIds?: Set<string> | string[];
  }
): FitnessVideo[] {
  if (videos.length <= 1) return videos;
  const dateKey = options.dateKey ?? getLocalDateKey();
  const userKey = options.userId?.trim() || 'guest';
  const completedSet =
    options.recentlyCompletedIds instanceof Set
      ? options.recentlyCompletedIds
      : new Set(options.recentlyCompletedIds ?? []);

  const fresh: FitnessVideo[] = [];
  const recentlyDone: FitnessVideo[] = [];
  for (const v of videos) {
    if (completedSet.has(v.youtubeVideoId)) {
      recentlyDone.push(v);
    } else {
      fresh.push(v);
    }
  }

  const shuffleInPlace = (arr: FitnessVideo[], salt: string) => {
    const rng = createSeededRng(`${userKey}:${dateKey}:${salt}`);
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  };

  shuffleInPlace(fresh, 'fresh');
  shuffleInPlace(recentlyDone, 'done');

  return [...fresh, ...recentlyDone];
}

/**
 * Parses ISO 8601 duration strings from YouTube Data API v3 (`PT25M30S` -> `1530`).
 */
export function parseIso8601DurationToSec(iso: string): number {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso.trim());
  if (!match) return 1200;
  const hours = Number(match[1] ?? 0);
  const mins = Number(match[2] ?? 0);
  const secs = Number(match[3] ?? 0);
  return Math.max(60, hours * 3600 + mins * 60 + secs);
}

/**
 * Deterministic difficulty classifier used for all live YouTube search results and hydrated videos.
 * - Meditation: short-circuited to Beginner (or Intermediate only for explicitly advanced/long breathwork titles).
 * - Title signals take precedence over generic creator description boilerplate so LISS/Beginner/All-Levels
 *   workouts are not misclassified as Advanced.
 * - Description matching is restricted to strict unambiguous advanced training tokens (tabata, emom, amrap, hypertrophy).
 */
const TITLE_ADVANCED_PATTERN =
  /\b(advanced|hard|intense|brutal|extreme|killer|insane|tabata|emom|amrap|hypertrophy|heavy|burnout|shred)\b|no\s+rest|power\s+yoga/i;

const TITLE_EXPLICIT_ADVANCED_OVERRIDE =
  /\b(advanced|brutal|extreme|killer|insane)\b/i;

const STRICT_DESC_ADVANCED_PATTERN =
  /\b(tabata|emom|amrap|hypertrophy)\b/i;

const LONG_INTENSE_PATTERN =
  /\b(intense|sweat|burn|conditioning|circuit|challenge|interval|metabolic|overload|athletic|hiit|compound|explosive|plyo|endurance)\b/i;

const TITLE_BEGINNER_PATTERN =
  /\b(beginner|beginners|easy|gentle|recovery|stretch|stretching|basics|intro|restorative|liss)\b|low\s+impact|steady\s+state|all\s+levels|wind[\s-]?down|apartment\s+friendly|no\s+jumping/i;

const MEDITATION_INTERMEDIATE_TITLE_PATTERN =
  /\b(advanced|intense|wim\s+hof|holotropic|power\s+breath|breath\s+hold)\b/i;

const YOGA_MOBILITY_INTENSE_PATTERN =
  /\b(power|intense|advanced|hard|athletic|strength|sculpt|burn|fiery|strong)\b/i;

export function inferWorkoutDifficulty(
  title: string,
  description: string,
  durationSec: number,
  category: WorkoutCategory
): WorkoutDifficulty {
  const cleanTitle = title.trim();
  const cleanDesc = description.trim();

  // 1. Short-circuit Meditation before physical-intensity rules
  if (category === 'Meditation') {
    if (
      MEDITATION_INTERMEDIATE_TITLE_PATTERN.test(cleanTitle) ||
      (durationSec >= 25 * 60 && /\b(breathwork|pranayama)\b/i.test(cleanTitle))
    ) {
      return 'Intermediate';
    }
    return 'Beginner';
  }

  // 2. Explicit title beginner/low-impact/all-levels signals take precedence over generic description text
  if (
    TITLE_BEGINNER_PATTERN.test(cleanTitle) &&
    !TITLE_EXPLICIT_ADVANCED_OVERRIDE.test(cleanTitle)
  ) {
    return 'Beginner';
  }

  // 3. Title advanced signals or strict unambiguous description tokens
  if (
    TITLE_ADVANCED_PATTERN.test(cleanTitle) ||
    STRICT_DESC_ADVANCED_PATTERN.test(cleanDesc)
  ) {
    return 'Advanced';
  }

  // 4. Strength-specific advanced cues (challenge/supersets or 30+ min weighted sessions without beginner/low-impact cues)
  if (
    category === 'Strength' &&
    (/\b(challenge|supersets?|overload)\b/i.test(cleanTitle) ||
      (durationSec >= 30 * 60 &&
        /\b(dumbbells?|barbells?|kettlebells?|weights?)\b/i.test(cleanTitle)))
  ) {
    return 'Advanced';
  }

  // 5. Long (>=35 min) HIIT/Strength sessions with intense title cues
  if (
    (category === 'HIIT' || category === 'Strength') &&
    durationSec >= 35 * 60 &&
    LONG_INTENSE_PATTERN.test(cleanTitle)
  ) {
    return 'Advanced';
  }

  // 6. Standard Mobility/Yoga without intense/power title keywords
  if (
    (category === 'Mobility' || category === 'Yoga') &&
    !YOGA_MOBILITY_INTENSE_PATTERN.test(cleanTitle)
  ) {
    return 'Beginner';
  }

  return 'Intermediate';
}

/**
 * Builds a strict YouTube ToS-compliant official embed URL (`youtube-nocookie.com`)
 * configured for Somatra's custom YouTube IFrame Player JS API controls.
 */
export function buildOfficialYouTubeEmbedUrl(
  youtubeVideoId: string,
  options?: { autoplay?: boolean; origin?: string }
): string {
  const safeId = youtubeVideoId.replace(/[^a-zA-Z0-9_-]/g, '');
  const params = new URLSearchParams({
    controls: '0',
    disablekb: '1',
    fs: '0',
    rel: '0',
    modestbranding: '1',
    enablejsapi: '1',
    playsinline: '1',
    autoplay: options?.autoplay ? '1' : '0',
  });
  if (options?.origin) {
    params.set('origin', options.origin);
  }
  return `https://www.youtube-nocookie.com/embed/${safeId}?${params.toString()}`;
}

/**
 * Optional YouTube Data API v3 metadata sync service.
 * Hydrates official video titles, thumbnails, channel titles, and ISO durations
 * for up to 50 video IDs in a single 1-unit batch call.
 */
export async function fetchYouTubeDataApiMetadata(
  youtubeVideoIds: string[],
  explicitApiKey?: string
): Promise<Partial<FitnessVideo>[]> {
  const apiKey = getYouTubeApiKey(explicitApiKey);
  if (!apiKey || youtubeVideoIds.length === 0) {
    return [];
  }

  const cleanIds = Array.from(
    new Set(
      youtubeVideoIds
        .map((id) => id.trim())
        .filter((id) => /^[a-zA-Z0-9_-]{6,20}$/.test(id))
    )
  ).slice(0, 50);

  if (cleanIds.length === 0) return [];

  const url = new URL('https://www.googleapis.com/youtube/v3/videos');
  url.searchParams.set('part', 'snippet,contentDetails,status');
  url.searchParams.set('id', cleanIds.join(','));
  url.searchParams.set('key', apiKey);

  const response = await nativeFetch(url.toString());
  if (!response.ok) {
    throw new Error(`YouTube Data API v3 returned HTTP ${response.status}`);
  }

  const payload = (await response.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        channelTitle?: string;
        channelId?: string;
        description?: string;
        thumbnails?: { high?: { url?: string }; medium?: { url?: string } };
      };
      contentDetails?: { duration?: string };
      status?: { embeddable?: boolean };
    }>;
  };

  return (payload.items ?? [])
    .filter((item) => item.status?.embeddable !== false)
    .map((item) => ({
      youtubeVideoId: item.id,
      title: item.snippet?.title ?? 'Workout Video',
      channelTitle: item.snippet?.channelTitle ?? 'YouTube Creator',
      channelId: item.snippet?.channelId ?? '',
      description: item.snippet?.description ?? '',
      thumbnailUrl:
        item.snippet?.thumbnails?.high?.url ??
        item.snippet?.thumbnails?.medium?.url ??
        `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
      durationSec: parseIso8601DurationToSec(item.contentDetails?.duration ?? 'PT20M'),
    }));
}

export function formatDurationLabel(durationSec: number): string {
  const mins = Math.max(1, Math.round(durationSec / 60));
  return `${mins} min`;
}

export function formatClockTimer(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getYouTubeApiKey(explicitApiKey?: string): string {
  const staticVal = import.meta.env && import.meta.env.VITE_YOUTUBE_API_KEY;
  return explicitApiKey?.trim() || (typeof staticVal === 'string' ? staticVal.trim() : '');
}

/**
 * Detects when a video's title explicitly belongs to a conflicting category compared to `forcedCategory`
 * (e.g., a Yoga or Meditation video returned inside a Cardio/HIIT/Strength search, or a pure Dumbbell
 * Strength video returned inside a Cardio search).
 */
export function hasConflictingCategoryTitle(
  title: string,
  forcedCategory: WorkoutCategory
): boolean {
  const lower = title.toLowerCase();

  const isMeditationTitle =
    /\b(meditation|mindfulness|breathwork|breathing|yoga\s+nidra|body\s+scan|pranayama)\b/i.test(
      lower
    );
  const isYogaTitle = /\byoga\b/i.test(lower);
  const isHiitTitle = /\b(hiit|tabata)\b/i.test(lower);
  const isCardioTitle = /\b(cardio|aerobic|liss|walk(?:ing)?\s+workout|conditioning)\b/i.test(lower);
  const isPureStrengthTitle =
    /\b(dumbbell|kettlebell|barbell|hypertrophy|weight\s+training|strength\s+training)\b/i.test(
      lower
    );
  const isMobilityTitle = /\b(mobility|stretching|flexibility)\b/i.test(lower);
  const isPhysicalStretchOrWorkoutTitle =
    /\b(stretch(?:ing)?|flexibility|mobility|workout)\b/i.test(lower);

  if (forcedCategory === 'Cardio') {
    if (isYogaTitle || isMeditationTitle) return true;
    if (isMobilityTitle && !isCardioTitle && !isHiitTitle) return true;
    if (isPureStrengthTitle && !isCardioTitle && !isHiitTitle) return true;
    return false;
  }

  if (forcedCategory === 'HIIT') {
    if (isYogaTitle || isMeditationTitle) return true;
    if (isMobilityTitle && !isHiitTitle && !isCardioTitle) return true;
    return false;
  }

  if (forcedCategory === 'Strength') {
    if ((isYogaTitle || isMeditationTitle) && !isPureStrengthTitle) return true;
    return false;
  }

  if (forcedCategory === 'Meditation') {
    if (
      (isPhysicalStretchOrWorkoutTitle || isHiitTitle || isCardioTitle || isPureStrengthTitle) &&
      !isMeditationTitle
    ) {
      return true;
    }
    return false;
  }

  if (forcedCategory === 'Yoga') {
    if ((isHiitTitle || isCardioTitle) && !isYogaTitle) return true;
    return false;
  }

  if (forcedCategory === 'Mobility') {
    if ((isHiitTitle || isCardioTitle) && !isMobilityTitle && !lower.includes('stretch')) {
      return true;
    }
    return false;
  }

  return false;
}

function normalizeHydratedVideos(
  hydrated: Partial<FitnessVideo>[],
  fallbackIds: string[],
  forcedCategory?: WorkoutCategory | 'All',
  idPrefix = 'yt-live',
  tagLabel = 'YouTube Live'
): FitnessVideo[] {
  const results: FitnessVideo[] = [];

  for (let idx = 0; idx < hydrated.length; idx += 1) {
    const meta = hydrated[idx];
    const durationSec = meta.durationSec ?? 1200;
    const title = meta.title ?? 'YouTube Workout';
    const lower = title.toLowerCase();
    const videoId = meta.youtubeVideoId ?? fallbackIds[idx] ?? `vid-${idx}`;

    // Drop off-category leakage when searching a specific structured category
    if (
      forcedCategory &&
      forcedCategory !== 'All' &&
      hasConflictingCategoryTitle(title, forcedCategory)
    ) {
      continue;
    }

    const combinedLower = `${title} ${meta.description ?? ''}`.toLowerCase();
    const inferredCategory: WorkoutCategory =
      lower.includes('meditation') ||
      lower.includes('mindfulness') ||
      lower.includes('breathwork') ||
      lower.includes('breathing exercise') ||
      lower.includes('yoga nidra') ||
      lower.includes('body scan') ||
      (lower.includes('relaxation') && !lower.includes('stretch') && !lower.includes('yoga'))
        ? 'Meditation'
        : lower.includes('yoga')
          ? 'Yoga'
          : lower.includes('hiit') || lower.includes('tabata')
            ? 'HIIT'
            : lower.includes('mobility') || lower.includes('stretch') || lower.includes('flexibility')
              ? 'Mobility'
              : lower.includes('cardio') || lower.includes('aerobic') || lower.includes('walk')
                ? 'Cardio'
                : combinedLower.includes('guided meditation') || combinedLower.includes('yoga nidra')
                  ? 'Meditation'
                  : 'Strength';

    const category: WorkoutCategory =
      forcedCategory && forcedCategory !== 'All' ? forcedCategory : inferredCategory;

    const equipment: string[] = [];
    if (lower.includes('dumbbell')) equipment.push('Dumbbells');
    if (lower.includes('kettlebell')) equipment.push('Kettlebell');
    if (lower.includes('band')) equipment.push('Resistance Bands');
    if (lower.includes('mat') || category === 'Yoga') equipment.push('Yoga Mat');

    const difficulty: WorkoutDifficulty = inferWorkoutDifficulty(
      title,
      meta.description ?? '',
      durationSec,
      category
    );

    results.push({
      id: `${idPrefix}-${videoId}`,
      youtubeVideoId: videoId,
      title,
      thumbnailUrl: meta.thumbnailUrl ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      durationSec,
      channelTitle: meta.channelTitle ?? 'YouTube Creator',
      channelId: meta.channelId ?? '',
      category,
      difficulty,
      equipment,
      muscleFocus: category === 'Meditation' ? ['Nervous System', 'Breath'] : ['Full Body'],
      estimatedCalories: computeEstimatedCalories(durationSec, category),
      recoveryFit:
        category === 'Yoga' || category === 'Mobility' || category === 'Meditation'
          ? 'Active Recovery'
          : category === 'HIIT'
            ? 'Push Hard'
            : 'Balanced',
      tags: [tagLabel, category],
      description: meta.description ?? '',
    });
  }

  return results;
}

export type YouTubeVideoDurationParam = 'any' | 'short' | 'medium' | 'long';

/**
 * Resolves the optimal YouTube `videoDuration` parameter to block Shorts (<4 min)
 * at search time while keeping 5–15 min quick workouts and full-length sessions available.
 * - Returns `'medium'` (4–20 min) for `<= 15 min` user filter, `Mobility`/`Meditation` categories,
 *   or short-duration sub-queries (`5/8/10/12/15 min`).
 */
export function resolveYouTubeVideoDuration(
  query: string,
  category?: WorkoutCategory | 'All',
  maxDurationMin?: number | null
): YouTubeVideoDurationParam | undefined {
  if (typeof maxDurationMin === 'number' && maxDurationMin > 0 && maxDurationMin <= 15) {
    return 'medium';
  }
  if (category === 'Mobility' || category === 'Meditation') {
    return 'medium';
  }
  if (/\b(?:5|8|10|12|15)[\s-]?(?:min|minute|minutes)\b/i.test(query)) {
    return 'medium';
  }
  return undefined;
}

export interface YouTubeSearchPageResult {
  videos: FitnessVideo[];
  nextPageToken: string | null;
}

// Per-session in-memory cache keyed by normalized `query + category + videoDuration`
const liveSearchMemoryCache = new Map<string, YouTubeSearchPageResult>();

export function buildSearchCacheKey(
  query: string,
  category: WorkoutCategory | 'All',
  videoDuration?: YouTubeVideoDurationParam
): string {
  const durPart = videoDuration && videoDuration !== 'any' ? `::${videoDuration}` : '';
  return `${category.toLowerCase()}::${query.trim().toLowerCase()}${durPart}`;
}

export function getCachedYouTubeSearch(
  query: string,
  category: WorkoutCategory | 'All',
  videoDuration?: YouTubeVideoDurationParam
): YouTubeSearchPageResult | null {
  return liveSearchMemoryCache.get(buildSearchCacheKey(query, category, videoDuration)) ?? null;
}

export function setCachedYouTubeSearch(
  query: string,
  category: WorkoutCategory | 'All',
  result: YouTubeSearchPageResult,
  videoDuration?: YouTubeVideoDurationParam
): void {
  liveSearchMemoryCache.set(buildSearchCacheKey(query, category, videoDuration), result);
}

export const MIN_FULL_WORKOUT_DURATION_SEC = 210; // 3.5 minutes — excludes YouTube Shorts

export const NON_WORKOUT_BLOCKLIST_KEYWORDS = [
  'podcast',
  'clips',
  'interview',
  'vlog',
  'q&a',
  'reaction',
  'tier list',
  'mistakes',
  'stop doing',
  'science of',
  'explained',
  'what i eat',
  'diet',
  'review',
  'unboxing',
  'transformation',
  'documentary',
  'episode',
  'ep.',
] as const;

const NON_WORKOUT_BLOCKLIST_PATTERN =
  /\b(?:podcasts?|clips|interviews?|vlogs?|q&a|reactions?|tier\s+lists?|mistakes?|stop\s+doing|science\s+of|explained|what\s+i\s+eat|diets?|reviews?|unboxing|transformations?|documentary|episodes?)\b|(?:^|[^a-z0-9])ep\./i;

export const WORKOUT_SESSION_SIGNALS = [
  'follow along',
  'workout',
  'routine',
  'flow',
  'stretch',
  'mobility',
  'hiit',
  'tabata',
  'pilates',
  'cardio',
  'full body',
  'upper body',
  'lower body',
  'core',
  'abs',
  'warm up',
  'cool down',
  'min ',
  'minute',
  'meditation',
  'guided meditation',
  'mindfulness',
  'breathwork',
  'breathing exercise',
  'yoga nidra',
  'body scan',
  'relaxation',
] as const;

const WORKOUT_SESSION_SIGNAL_PATTERN =
  /\b(?:follow\s+along|workout|routine|flow|stretch(?:ing)?|mobility|hiit|tabata|pilates|cardio|full[\s-]body|upper[\s-]body|lower[\s-]body|core|abs|warm[\s-]?up|cool[\s-]?down|minutes?|meditation|guided\s+meditation|mindfulness|breathwork|breathing\s+exercise|yoga\s+nidra|body\s+scan|relaxation)\b|(?:\b\d+[\s-]?min\b|\bmin\s)/i;

export function isYouTubeShort(
  video: Pick<FitnessVideo, 'durationSec' | 'title' | 'description'>
): boolean {
  if (video.durationSec < MIN_FULL_WORKOUT_DURATION_SEC) {
    return true;
  }
  const titleLower = (video.title ?? '').toLowerCase();
  const descLower = (video.description ?? '').toLowerCase();
  return titleLower.includes('#shorts') || descLower.includes('#shorts');
}

export function isNonWorkoutTalkingHead(
  video: Pick<FitnessVideo, 'title' | 'channelTitle'>
): boolean {
  const title = video.title ?? '';
  const channelTitle = video.channelTitle ?? '';
  return (
    NON_WORKOUT_BLOCKLIST_PATTERN.test(title) ||
    NON_WORKOUT_BLOCKLIST_PATTERN.test(channelTitle)
  );
}

export function hasWorkoutSessionSignal(
  video: Pick<FitnessVideo, 'title' | 'description'>
): boolean {
  const combined = `${video.title ?? ''} ${video.description ?? ''}`;
  return WORKOUT_SESSION_SIGNAL_PATTERN.test(combined);
}

export function filterOutYouTubeShorts(videos: FitnessVideo[]): FitnessVideo[] {
  return videos.filter((v) => !isYouTubeShort(v));
}

/**
 * Post-hydration filter: removes YouTube Shorts AND podcasts, clips, vlogs,
 * and other talking-head/non-workout videos by title or channel name.
 */
export function filterValidWorkoutVideos(videos: FitnessVideo[]): FitnessVideo[] {
  return videos.filter((v) => !isYouTubeShort(v) && !isNonWorkoutTalkingHead(v));
}

/**
 * Curated Pool & Auto-Upsert gate: requires a valid non-Short, non-talking-head video
 * whose title or description contains at least one genuine workout or guided meditation signal.
 */
export function filterCuratedPoolVideos(videos: FitnessVideo[]): FitnessVideo[] {
  return videos.filter(
    (v) => !isYouTubeShort(v) && !isNonWorkoutTalkingHead(v) && hasWorkoutSessionSignal(v)
  );
}

const STRUCTURED_CATEGORIES = new Set<WorkoutCategory>([
  'HIIT',
  'Strength',
  'Yoga',
  'Mobility',
  'Cardio',
  'Meditation',
]);

/**
 * Guardrail against junk pollution in the shared `fitness_videos` pool:
 * Auto-upserts live search results ONLY when loading a structured Category tab
 * (HIIT, Strength, Yoga, Mobility, Cardio, Meditation) with no free-text user search query.
 */
export function shouldAutoUpsertCategorySearch(
  rawUserQuery: string,
  category: WorkoutCategory | 'All'
): boolean {
  if (rawUserQuery.trim().length > 0) return false;
  return category !== 'All' && STRUCTURED_CATEGORIES.has(category);
}

/**
 * Tightens YouTube search queries so they bias toward actual guided workouts / meditations
 * and exclude podcasts, clips, interviews, vlogs, reactions, and explainers at search time.
 */
export function buildTightenedYouTubeSearchQuery(
  rawQuery: string,
  category?: WorkoutCategory | 'All'
): string {
  const trimmed = rawQuery.trim();
  if (!trimmed) return '';
  const qLower = trimmed.toLowerCase();

  const hasGuidedQualifier =
    qLower.includes('workout') ||
    qLower.includes('follow along') ||
    qLower.includes('yoga') ||
    qLower.includes('mobility') ||
    qLower.includes('meditation') ||
    qLower.includes('breathwork') ||
    qLower.includes('mindfulness') ||
    qLower.includes('pilates') ||
    qLower.includes('stretch') ||
    qLower.includes('routine');

  let base = trimmed;
  if (!hasGuidedQualifier) {
    base =
      category === 'Meditation'
        ? `${trimmed} guided meditation follow along`
        : `${trimmed} workout follow along`;
  }

  return base.includes('-podcast')
    ? base
    : `${base} ${YOUTUBE_NEGATIVE_SEARCH_TERMS}`;
}

export function deduplicateVideosByYoutubeId(videos: FitnessVideo[]): FitnessVideo[] {
  const seen = new Set<string>();
  const out: FitnessVideo[] = [];
  for (const v of videos) {
    if (!seen.has(v.youtubeVideoId)) {
      seen.add(v.youtubeVideoId);
      out.push(v);
    }
  }
  return out;
}

/**
 * Caps per-channel concentration in the top slice of search results (default: max 3 videos
 * per channel in the top 15) so a single creator doesn't dominate a category feed.
 * Overflow videos are deferred after the top window rather than discarded.
 */
export function capChannelConcentration(
  videos: FitnessVideo[],
  maxPerChannelInTop = 3,
  topWindow = 15
): FitnessVideo[] {
  if (videos.length <= maxPerChannelInTop) return videos;

  const top: FitnessVideo[] = [];
  const deferred: FitnessVideo[] = [];
  const counts = new Map<string, number>();

  for (const v of videos) {
    if (top.length >= topWindow) {
      deferred.push(v);
      continue;
    }
    const key = (v.channelId?.trim() || v.channelTitle.trim().toLowerCase() || v.id).toLowerCase();
    const current = counts.get(key) ?? 0;
    if (current < maxPerChannelInTop) {
      counts.set(key, current + 1);
      top.push(v);
    } else {
      deferred.push(v);
    }
  }

  return [...top, ...deferred];
}

/**
 * Live YouTube Data API v3 search for embeddable fitness workouts.
 * Defaults to 50 results, supports `pageToken` pagination, and returns `{ videos, nextPageToken }`.
 */
export async function searchYouTubeWorkouts(
  query: string,
  options?: {
    maxResults?: number;
    channelId?: string;
    pageToken?: string;
    category?: WorkoutCategory | 'All';
    videoDuration?: YouTubeVideoDurationParam;
    maxDurationMin?: number | null;
    explicitApiKey?: string;
  }
): Promise<YouTubeSearchPageResult> {
  const apiKey = getYouTubeApiKey(options?.explicitApiKey);
  const trimmed = query.trim();
  if (!apiKey || (!trimmed && !options?.channelId)) {
    return { videos: [], nextPageToken: null };
  }

  const maxResults = Math.min(50, Math.max(1, options?.maxResults ?? 50));
  const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  searchUrl.searchParams.set('part', 'snippet');
  searchUrl.searchParams.set('type', 'video');
  searchUrl.searchParams.set('videoEmbeddable', 'true');
  searchUrl.searchParams.set('maxResults', String(maxResults));
  if (trimmed) {
    const finalQuery = buildTightenedYouTubeSearchQuery(trimmed, options?.category);
    searchUrl.searchParams.set('q', finalQuery);
  }
  if (options?.channelId) {
    searchUrl.searchParams.set('channelId', options.channelId);
    searchUrl.searchParams.set('order', 'date');
  } else {
    const durationParam =
      options?.videoDuration ??
      resolveYouTubeVideoDuration(trimmed, options?.category, options?.maxDurationMin);
    if (durationParam && durationParam !== 'any') {
      searchUrl.searchParams.set('videoDuration', durationParam);
    }
  }
  if (options?.pageToken) {
    searchUrl.searchParams.set('pageToken', options.pageToken);
  }
  searchUrl.searchParams.set('key', apiKey);

  const res = await nativeFetch(searchUrl.toString());
  if (!res.ok) {
    throw new Error(`YouTube Search API returned HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    nextPageToken?: string;
    items?: Array<{ id?: { videoId?: string } }>;
  };

  const videoIds = (data.items ?? [])
    .map((item) => item.id?.videoId)
    .filter((id): id is string => Boolean(id));

  if (videoIds.length === 0) {
    return { videos: [], nextPageToken: null };
  }

  // Hydrate exact durations & high-res metadata in one 1-unit batch call (up to 50 IDs)
  const hydrated = await fetchYouTubeDataApiMetadata(videoIds, apiKey);
  const filtered = filterValidWorkoutVideos(
    deduplicateVideosByYoutubeId(
      normalizeHydratedVideos(hydrated, videoIds, options?.category, 'yt-live', 'YouTube Live')
    )
  );
  const videos = options?.channelId ? filtered : capChannelConcentration(filtered, 3, 15);

  return {
    videos,
    nextPageToken: data.nextPageToken ?? null,
  };
}

/**
 * Derives a YouTube channel's Uploads playlist ID (`UC...` -> `UU...`)
 * so fetching 50 uploads via `playlistItems.list` costs only 1 quota unit instead of 100.
 */
export function deriveUploadsPlaylistId(channelId: string): string | null {
  const trimmed = channelId.trim();
  if (trimmed.startsWith('UC') && trimmed.length >= 10) {
    return `UU${trimmed.slice(2)}`;
  }
  return null;
}

/**
 * Quota-efficient Creator Uploads fetch:
 * 1. Prefers `playlistItems.list` on `UU...` Uploads playlist (1 quota unit for 50 videos) + `videos.list` hydration (1 unit).
 * 2. Falls back to `search` with `channelId` if `channelId` doesn't start with `UC` or `playlistItems.list` fails.
 */
export async function fetchCreatorUploadsFromYouTube(
  channelId: string,
  options?: {
    channelTitle?: string;
    pageToken?: string;
    maxResults?: number;
    explicitApiKey?: string;
  }
): Promise<YouTubeSearchPageResult & { uploadsPlaylistId: string | null }> {
  const apiKey = getYouTubeApiKey(options?.explicitApiKey);
  const uploadsPlaylistId = deriveUploadsPlaylistId(channelId);
  if (!apiKey) {
    return { videos: [], nextPageToken: null, uploadsPlaylistId };
  }

  const maxResults = Math.min(50, Math.max(1, options?.maxResults ?? 50));

  if (uploadsPlaylistId) {
    try {
      const plUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
      plUrl.searchParams.set('part', 'contentDetails');
      plUrl.searchParams.set('playlistId', uploadsPlaylistId);
      plUrl.searchParams.set('maxResults', String(maxResults));
      if (options?.pageToken) {
        plUrl.searchParams.set('pageToken', options.pageToken);
      }
      plUrl.searchParams.set('key', apiKey);

      const res = await nativeFetch(plUrl.toString());
      if (res.ok) {
        const data = (await res.json()) as {
          nextPageToken?: string;
          items?: Array<{ contentDetails?: { videoId?: string } }>;
        };
        const videoIds = (data.items ?? [])
          .map((item) => item.contentDetails?.videoId)
          .filter((id): id is string => Boolean(id));

        if (videoIds.length > 0) {
          const hydrated = await fetchYouTubeDataApiMetadata(videoIds, apiKey);
          const videos = filterValidWorkoutVideos(
            deduplicateVideosByYoutubeId(
              normalizeHydratedVideos(hydrated, videoIds, 'All', 'yt-creator', 'Creator Upload')
            )
          );
          return {
            videos,
            nextPageToken: data.nextPageToken ?? null,
            uploadsPlaylistId,
          };
        }
      }
    } catch {
      // Fall through to search fallback below
    }
  }

  // Fallback to search with channelId
  const fallback = await searchYouTubeWorkouts(options?.channelTitle ?? 'workout', {
    channelId: channelId.startsWith('UC') ? channelId : undefined,
    pageToken: options?.pageToken,
    maxResults,
    explicitApiKey: apiKey,
  });

  return {
    ...fallback,
    uploadsPlaylistId,
  };
}
