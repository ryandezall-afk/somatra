import type {
  BodyFocusQuickFilter,
  CuratedDailySession,
  FitnessVideo,
  VideoTagRecord,
  WorkoutCategory,
  WorkoutDifficulty,
} from '../types/somatra';
import {
  createSeededRng,
  deduplicateVideosByYoutubeId,
  filterCuratedPoolVideos,
  getLocalDateKey,
  matchesDurationLength,
  matchesEquipmentFilter,
  STARTER_YOUTUBE_CATALOG,
  type WorkoutLengthRange,
} from './youtubeCatalog';
import {
  matchesBodyFocusQuickFilter,
  normalizeSearchQuery,
  resolveVideoTags,
  scoreVideoSearchMatch,
} from './videoTags';

export const EXERCISE_CATEGORIES: WorkoutCategory[] = [
  'HIIT',
  'Strength',
  'Yoga',
  'Mobility',
  'Cardio',
  'Meditation',
];

interface SessionBlueprint {
  title: string;
  subtitle: string;
  description: string;
}

const SESSION_BLUEPRINTS: Record<WorkoutCategory, SessionBlueprint[]> = {
  HIIT: [
    {
      title: 'Athletic HIIT + Decompression Flow',
      subtitle: 'Daily HIIT Session · Sweat & Reset',
      description:
        'High-output interval conditioning paired with guided joint decompression to accelerate heart-rate recovery.',
    },
    {
      title: 'Metabolic Igniter + Mobility Finisher',
      subtitle: 'Daily HIIT Session · Intervals & Release',
      description:
        'Structured anaerobic work blocks seamlessly followed by a parasympathetic cool-down.',
    },
  ],
  Strength: [
    {
      title: 'Compound Strength + Thoracic Opener',
      subtitle: 'Daily Strength Session · Lift & Mobilize',
      description:
        'Progressive resistance training paired with targeted spine and hip recovery for resilient joints.',
    },
    {
      title: 'Functional Strength & Core Reset',
      subtitle: 'Daily Strength Session · Power & Balance',
      description:
        'Full-body muscular overload complemented by restorative movement to lock in range of motion.',
    },
  ],
  Yoga: [
    {
      title: 'Vinyasa Flow + Deep Unwind Duo',
      subtitle: 'Daily Yoga Session · Breath & Fluidity',
      description:
        'Breath-anchored vinyasa practice paired with slow restorative holds to elevate HRV and calm the nervous system.',
    },
    {
      title: 'Mind-Body Strength & Restoration',
      subtitle: 'Daily Yoga Session · Flow & Release',
      description:
        'Standing balance and core yoga sequences followed by deep hip and hamstring decompression.',
    },
  ],
  Mobility: [
    {
      title: 'Joint Decompression + Gentle Flow',
      subtitle: 'Daily Mobility Session · Open & Restore',
      description:
        'End-range hip, ankle, and thoracic mobility paired with a fluid recovery sequence.',
    },
    {
      title: 'Full-Body Alignment & Reset Stack',
      subtitle: 'Daily Mobility Session · Prime & Unwind',
      description:
        'Active joint preparation combined with slow passive holds for effortless movement quality.',
    },
  ],
  Cardio: [
    {
      title: 'Aerobic Engine + Mobility Cool-Down',
      subtitle: 'Daily Cardio Session · Endurance & Stretch',
      description:
        'Sustained Zone 2–4 cardiovascular conditioning followed by guided lower-body and back decompression.',
    },
    {
      title: 'Athletic Conditioning & Recovery Flow',
      subtitle: 'Daily Cardio Session · Tempo & Unwind',
      description:
        'Rhythmic endurance blocks paired with a calming stretch to bring heart rate smoothly back to baseline.',
    },
  ],
  Meditation: [
    {
      title: 'Guided Breathwork + Mindfulness Reset',
      subtitle: 'Daily Meditation Session · Calm & Presence',
      description:
        'Guided breathwork paired with a calming mindfulness meditation to downregulate stress and support HRV recovery.',
    },
    {
      title: 'Body Scan & Deep Relaxation Duo',
      subtitle: 'Daily Meditation Session · Unwind & Restore',
      description:
        'Nervous-system reset combining structured breathing exercises with restorative guided relaxation.',
    },
  ],
};

function shuffleWithRng<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

const MAX_CURATED_SESSION_DURATION_SEC = 45 * 60; // ~45 min target cap for combined 2-video sessions
const MAX_FINISHER_DURATION_SEC = 18 * 60; // prefer finishers <= 18 min

const NICHE_CURATED_TITLE_PATTERN =
  /\b(pregnancy|pregnant|prenatal|postnatal|postpartum|seniors?|elderly|chair)\b/i;

/**
 * Excludes niche-audience workouts (pregnancy/prenatal/postpartum/seniors/chair) from
 * general-audience flagship Daily Curated Sessions while keeping them available in manual search.
 */
export function isNicheCuratedExclusion(video: Pick<FitnessVideo, 'title'>): boolean {
  return NICHE_CURATED_TITLE_PATTERN.test(video.title ?? '');
}

function getChannelKey(video: Pick<FitnessVideo, 'channelId' | 'channelTitle'>): string {
  return (video.channelId?.trim() || video.channelTitle.trim()).toLowerCase();
}

function isWarmupPrimer(video: FitnessVideo): boolean {
  if (video.category === 'Meditation') return false;
  const text = `${video.title} ${video.description}`.toLowerCase();
  const isShort = video.durationSec >= 300 && video.durationSec <= 720; // 5-12 min
  return (
    isShort &&
    (text.includes('warm') ||
      text.includes('primer') ||
      text.includes('activation') ||
      video.category === 'Mobility')
  );
}

function isMainWorkout(video: FitnessVideo): boolean {
  if (video.category === 'Meditation') {
    return video.durationSec >= 300 && video.durationSec <= 1800; // 5-30 min guided session
  }
  return video.durationSec >= 900 && video.durationSec <= 2100; // 15-35 min
}

function isCooldownFinisher(video: FitnessVideo): boolean {
  // Physical workout cool-downs must be actual Mobility/Yoga/stretching, never Meditation audio
  if (video.category === 'Meditation') return false;
  const titleLower = video.title.toLowerCase();
  const isShortOrMod = video.durationSec >= 300 && video.durationSec <= MAX_FINISHER_DURATION_SEC; // 5-18 min
  return (
    isShortOrMod &&
    (video.category === 'Mobility' ||
      video.category === 'Yoga' ||
      titleLower.includes('cool') ||
      titleLower.includes('stretch') ||
      titleLower.includes('recovery') ||
      titleLower.includes('wind-down'))
  );
}

function deriveSessionDifficulty(videos: FitnessVideo[]): WorkoutDifficulty {
  if (videos.some((v) => v.difficulty === 'Advanced')) return 'Advanced';
  if (videos.some((v) => v.difficulty === 'Intermediate')) return 'Intermediate';
  return 'Beginner';
}

function parseDateKeyLocal(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
}

/**
 * Picks a single best candidate from `candidates`, preferring videos not in `usedToday`,
 * not in `recentIds`, and from a different channel than `avoidChannelKey` when supplied.
 * Gracefully relaxes `avoidChannelKey` and `recentIds` only if no match exists, while strictly
 * respecting `usedToday` whenever any unused video remains in the pool.
 */
function pickBestCandidate(
  candidates: FitnessVideo[],
  usedToday: Set<string>,
  recentIds: Set<string>,
  rng: () => number,
  avoidChannelKey?: string
): FitnessVideo | null {
  if (candidates.length === 0) return null;

  const isDiffChannel = (v: FitnessVideo) =>
    !avoidChannelKey || getChannelKey(v) !== avoidChannelKey;

  if (avoidChannelKey) {
    const freshUnusedDiff = candidates.filter(
      (v) => !usedToday.has(v.youtubeVideoId) && !recentIds.has(v.youtubeVideoId) && isDiffChannel(v)
    );
    if (freshUnusedDiff.length > 0) {
      return shuffleWithRng(freshUnusedDiff, rng)[0];
    }
  }

  const freshAndUnused = candidates.filter(
    (v) => !usedToday.has(v.youtubeVideoId) && !recentIds.has(v.youtubeVideoId)
  );
  if (freshAndUnused.length > 0) {
    return shuffleWithRng(freshAndUnused, rng)[0];
  }

  if (avoidChannelKey) {
    const unusedDiff = candidates.filter(
      (v) => !usedToday.has(v.youtubeVideoId) && isDiffChannel(v)
    );
    if (unusedDiff.length > 0) {
      return shuffleWithRng(unusedDiff, rng)[0];
    }
  }

  const unusedToday = candidates.filter((v) => !usedToday.has(v.youtubeVideoId));
  if (unusedToday.length > 0) {
    return shuffleWithRng(unusedToday, rng)[0];
  }

  return null;
}

/**
 * Generates 1 structured multi-video (2+ distinct videos) platform session per exercise category
 * for a single date, enforcing no duplicate videos within a session or across categories on the same day,
 * avoiding `recentVideoIds`, preferring distinct channels within each session, and capping combined
 * session duration around ~45 min.
 */
function generateSingleDayCuratedSessions(
  dateKey: string,
  pool: FitnessVideo[],
  recentVideoIds: Set<string>
): CuratedDailySession[] {
  const eligiblePool = filterCuratedPoolVideos(pool).filter((v) => !isNicheCuratedExclusion(v));
  const uniquePool = deduplicateVideosByYoutubeId(
    eligiblePool.length >= 2 ? eligiblePool : STARTER_YOUTUBE_CATALOG
  );
  // Ensure we always have enough distinct videos to form 6 x 2-video sessions without cross-category duplicates
  const minRequired = EXERCISE_CATEGORIES.length * 2;
  const effectivePool =
    uniquePool.length >= minRequired
      ? uniquePool
      : deduplicateVideosByYoutubeId([...uniquePool, ...STARTER_YOUTUBE_CATALOG]);

  const usedToday = new Set<string>();
  const sessions: CuratedDailySession[] = [];

  for (const category of EXERCISE_CATEGORIES) {
    const rng = createSeededRng(`somatra-platform:${dateKey}:${category}`);
    const bpList = SESSION_BLUEPRINTS[category];
    const bp = bpList[Math.floor(rng() * bpList.length)] ?? bpList[0];

    const catVideos = effectivePool.filter((v) => v.category === category);
    const mainCandidates = catVideos.filter(isMainWorkout);
    const warmupCandidates = effectivePool.filter(isWarmupPrimer);
    const cooldownCandidates = effectivePool.filter(isCooldownFinisher);

    // 1. Pick primary/main workout for this category (preferring 15-35 min main workout)
    const mainVideo =
      pickBestCandidate(mainCandidates, usedToday, recentVideoIds, rng) ??
      pickBestCandidate(catVideos, usedToday, recentVideoIds, rng) ??
      pickBestCandidate(effectivePool, usedToday, recentVideoIds, rng);

    if (!mainVideo) continue;
    usedToday.add(mainVideo.youtubeVideoId);

    const mainChannelKey = getChannelKey(mainVideo);
    const fitsDurationCap = (v: FitnessVideo) =>
      mainVideo.durationSec + v.durationSec <= MAX_CURATED_SESSION_DURATION_SEC;

    // 2. Pair logically:
    //    - For Meditation: pair with another Meditation session (preferring different channel & <= 45 min total)
    //    - Otherwise prefer 5-12 min Warm-up/Primer + Main Workout, OR Main Workout + 5-18 min Cool-down/Mobility/Yoga finisher
    const preferWarmupFirst =
      category !== 'Meditation' && rng() < 0.35 && warmupCandidates.length > 0;
    let pairedVideos: FitnessVideo[] = [mainVideo];

    if (preferWarmupFirst) {
      const cappedWarmups = warmupCandidates.filter(fitsDurationCap);
      const primer =
        pickBestCandidate(cappedWarmups, usedToday, recentVideoIds, rng, mainChannelKey) ??
        pickBestCandidate(warmupCandidates, usedToday, recentVideoIds, rng, mainChannelKey);
      if (primer) {
        usedToday.add(primer.youtubeVideoId);
        pairedVideos = [primer, mainVideo];
      }
    }

    if (pairedVideos.length < 2) {
      // Pick complementary cool-down / mobility / yoga finisher (preferring <= 18 min & combined <= 45 min)
      const complementaryPool =
        category === 'Meditation'
          ? catVideos.filter((v) => v.youtubeVideoId !== mainVideo.youtubeVideoId)
          : category === 'Yoga' || category === 'Mobility'
            ? effectivePool.filter(
                (v) =>
                  (v.category === 'Yoga' || v.category === 'Mobility') &&
                  v.youtubeVideoId !== mainVideo.youtubeVideoId
              )
            : cooldownCandidates.filter((v) => v.youtubeVideoId !== mainVideo.youtubeVideoId);

      const shortCappedComplementary = complementaryPool.filter(
        (v) => v.durationSec <= MAX_FINISHER_DURATION_SEC && fitsDurationCap(v)
      );
      const cappedComplementary = complementaryPool.filter(fitsDurationCap);

      const finisher =
        pickBestCandidate(shortCappedComplementary, usedToday, recentVideoIds, rng, mainChannelKey) ??
        pickBestCandidate(cappedComplementary, usedToday, recentVideoIds, rng, mainChannelKey) ??
        pickBestCandidate(complementaryPool, usedToday, recentVideoIds, rng, mainChannelKey) ??
        pickBestCandidate(
          catVideos.filter((v) => v.youtubeVideoId !== mainVideo.youtubeVideoId && fitsDurationCap(v)),
          usedToday,
          recentVideoIds,
          rng,
          mainChannelKey
        ) ??
        pickBestCandidate(
          catVideos.filter((v) => v.youtubeVideoId !== mainVideo.youtubeVideoId),
          usedToday,
          recentVideoIds,
          rng,
          mainChannelKey
        ) ??
        pickBestCandidate(
          effectivePool.filter((v) => v.youtubeVideoId !== mainVideo.youtubeVideoId),
          usedToday,
          recentVideoIds,
          rng,
          mainChannelKey
        );

      if (finisher) {
        usedToday.add(finisher.youtubeVideoId);
        // Order logically: if finisher is a short primer (<= 10 min) and main is longer, put primer first;
        // otherwise Main Workout followed by Cool-down/Finisher
        if (isWarmupPrimer(finisher) && !isCooldownFinisher(finisher)) {
          pairedVideos = [finisher, mainVideo];
        } else {
          pairedVideos = [mainVideo, finisher];
        }
      }
    }

    // Strict guarantee: NEVER a 1-video session (fallback to any distinct video from effectivePool)
    if (pairedVideos.length < 2) {
      const fallback = effectivePool.find(
        (v) => v.youtubeVideoId !== mainVideo.youtubeVideoId
      );
      if (fallback) {
        pairedVideos = [mainVideo, fallback];
      }
    }

    const totalDurationSec = pairedVideos.reduce((acc, v) => acc + v.durationSec, 0);
    const totalEstimatedCalories = pairedVideos.reduce(
      (acc, v) => acc + v.estimatedCalories,
      0
    );

    sessions.push({
      id: `platform-${dateKey}-${category.toLowerCase()}`,
      dateKey,
      category,
      slotIndex: 0,
      title: bp.title,
      subtitle: bp.subtitle,
      description: bp.description,
      difficulty: deriveSessionDifficulty(pairedVideos),
      isPlatformCurated: true,
      isMultiVideoFlow: pairedVideos.length >= 2,
      videos: pairedVideos,
      totalDurationSec,
      totalEstimatedCalories,
    });
  }

  return sessions;
}

/**
 * Generates 1 deterministic platform-curated multi-video session per exercise type (5 total)
 * for `dateKey`. Automatically avoids repeating videos used in the previous 7 days whenever
 * the catalog pool has enough videos.
 */
export function generateDailyCuratedSessions(
  dateKey: string,
  catalog: FitnessVideo[],
  options?: { recentVideoIds?: Set<string> | string[] }
): CuratedDailySession[] {
  const recentIds = new Set<string>(
    options?.recentVideoIds ? Array.from(options.recentVideoIds) : []
  );

  // If caller didn't supply prior-7-day IDs, compute them deterministically from the prior 7 days
  if (recentIds.size === 0) {
    const baseDate = parseDateKeyLocal(dateKey);
    const rollingRecent = new Set<string>();
    for (let offset = 7; offset >= 1; offset -= 1) {
      const pastDate = new Date(baseDate);
      pastDate.setDate(pastDate.getDate() - offset);
      const pastKey = getLocalDateKey(pastDate);
      const pastSessions = generateSingleDayCuratedSessions(pastKey, catalog, rollingRecent);
      for (const s of pastSessions) {
        for (const v of s.videos) {
          rollingRecent.add(v.youtubeVideoId);
          recentIds.add(v.youtubeVideoId);
        }
      }
    }
  }

  return generateSingleDayCuratedSessions(dateKey, catalog, recentIds);
}

/**
 * Map-shaped helper keyed by WorkoutCategory (1 curated session per category).
 */
export function generateDailyCuratedSessionsForDate(
  dateKey: string,
  catalog: FitnessVideo[],
  options?: { recentVideoIds?: Set<string> | string[] }
): Record<WorkoutCategory, CuratedDailySession[]> {
  const list = generateDailyCuratedSessions(dateKey, catalog, options);
  const result = {} as Record<WorkoutCategory, CuratedDailySession[]>;
  for (const cat of EXERCISE_CATEGORIES) {
    result[cat] = list.filter((s) => s.category === cat);
  }
  return result;
}

/**
 * Identifies the primary workout video in a multi-video curated session
 * (skipping short warm-up primers so body-focus filtering reflects the main workout).
 */
export function getPrimarySessionVideo(session: CuratedDailySession): FitnessVideo | null {
  if (session.videos.length === 0) return null;
  if (session.videos.length === 1) return session.videos[0];

  const matchingCategory = session.videos.filter((v) => v.category === session.category);
  const nonPrimerMatching = matchingCategory.filter((v) => !isWarmupPrimer(v));
  const pool =
    nonPrimerMatching.length > 0
      ? nonPrimerMatching
      : matchingCategory.length > 0
        ? matchingCategory
        : session.videos;

  return pool.reduce((best, cur) => (cur.durationSec > best.durationSec ? cur : best), pool[0]);
}

/**
 * Filters platform curated sessions by search query, category, difficulty, length, and equipment for the Workouts page.
 */
export function filterCuratedSessions(
  sessions: CuratedDailySession[],
  criteria: {
    query?: string;
    category?: WorkoutCategory | 'All';
    bodyFocusFilter?: BodyFocusQuickFilter;
    difficulty?: WorkoutDifficulty | 'All';
    lengthRange?: WorkoutLengthRange;
    equipment?: string;
    tagsMap?: Record<string, VideoTagRecord>;
  }
): CuratedDailySession[] {
  const nq = normalizeSearchQuery(criteria.query ?? '');
  const hasQuery = nq.tokens.length > 0;
  const matched: Array<{ session: CuratedDailySession; score: number; index: number }> = [];

  for (let index = 0; index < sessions.length; index += 1) {
    const s = sessions[index];
    if (criteria.category && criteria.category !== 'All' && s.category !== criteria.category) {
      continue;
    }
    if (criteria.bodyFocusFilter && criteria.bodyFocusFilter !== 'all') {
      if (s.category === 'Meditation') {
        continue;
      }
      const primaryVideo = getPrimarySessionVideo(s);
      if (!primaryVideo) {
        continue;
      }
      const resolvedTags = resolveVideoTags(primaryVideo, criteria.tagsMap);
      if (!matchesBodyFocusQuickFilter(primaryVideo, criteria.bodyFocusFilter, resolvedTags)) {
        continue;
      }
    }
    if (
      criteria.difficulty &&
      criteria.difficulty !== 'All' &&
      s.difficulty !== criteria.difficulty
    ) {
      continue;
    }
    if (!matchesDurationLength(s.totalDurationSec, criteria.lengthRange)) {
      continue;
    }
    if (
      criteria.equipment &&
      criteria.equipment !== 'All' &&
      criteria.equipment !== 'All Equipment'
    ) {
      const target = criteria.equipment.trim().toLowerCase();
      if (target === 'no equipment' || target === 'bodyweight') {
        if (!s.videos.every((v) => v.equipment.length === 0)) continue;
      } else {
        if (!s.videos.some((v) => matchesEquipmentFilter(v.equipment, criteria.equipment))) {
          continue;
        }
      }
    }
    if (hasQuery) {
      const maxVideoScore = s.videos.reduce(
        (best, v) => Math.max(best, scoreVideoSearchMatch(v, nq)),
        0
      );
      const sessionHaystack = [s.title, s.subtitle, s.description, s.category, s.difficulty]
        .join(' ')
        .toLowerCase();
      const sessionTextMatchesAll = nq.tokens.every((t) =>
        sessionHaystack.includes(t.replace(/_/g, ' '))
      );
      const score = Math.max(maxVideoScore, sessionTextMatchesAll ? 45 : 0);
      if (score <= 0) continue;
      matched.push({ session: s, score, index });
    } else {
      matched.push({ session: s, score: 0, index });
    }
  }

  if (hasQuery) {
    matched.sort((a, b) => b.score - a.score || a.index - b.index);
  }
  return matched.map((m) => m.session);
}

/**
 * Generates an array of past date keys (e.g., yesterday back `daysBack` days).
 */
export function getPastDateKeys(daysBack = 7, fromDate: Date = new Date()): string[] {
  const keys: string[] = [];
  for (let i = 1; i <= daysBack; i += 1) {
    const d = new Date(fromDate);
    d.setDate(d.getDate() - i);
    keys.push(getLocalDateKey(d));
  }
  return keys;
}

export function formatCuratedDateLabel(dateKey: string): string {
  const todayKey = getLocalDateKey();
  if (dateKey === todayKey) return 'Today';
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}
