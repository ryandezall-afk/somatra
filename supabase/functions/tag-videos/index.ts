// ============================================================================
// Supabase Edge Function: tag-videos
// File: somatra/supabase/functions/tag-videos/index.ts
//
// AI-powered workout video tagger backed by Supabase (`public.video_tags`) and
// Google Gemini (`gemini-2.5-flash-lite` by default).
//
// Workflow:
// - Verifies caller's Supabase JWT so unauthenticated traffic cannot burn Gemini quota.
// - Accepts up to 15 videos: `[{ youtube_video_id, title, description, channelTitle }]`.
// - Checks `public.video_tags` first and skips all already-cached videos.
// - Sends all uncached videos in ONE batched Gemini call (`responseMimeType: "application/json"`).
// - Uses a deterministic keyword-fallback tagger whenever Gemini is unavailable or misses an item.
// - Upserts results into `public.video_tags` via `service_role` and returns all tags.
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type MuscleGroup =
  | 'arms'
  | 'biceps'
  | 'triceps'
  | 'shoulders'
  | 'chest'
  | 'back'
  | 'core'
  | 'legs'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'calves'
  | 'full_body';

type BodyFocus = 'upper_body' | 'lower_body' | 'full_body' | 'core' | 'mobility' | 'recovery';
type TagCategory = 'strength' | 'hiit' | 'mobility' | 'cardio' | 'yoga' | 'recovery';
type TagEquipment =
  | 'bodyweight'
  | 'dumbbells'
  | 'kettlebell'
  | 'resistance_bands'
  | 'barbell'
  | 'mat';
type TagDifficulty = 'beginner' | 'intermediate' | 'advanced';

interface VideoTagInput {
  youtube_video_id: string;
  title: string;
  description: string;
  channelTitle: string;
}

interface VideoTagRow {
  youtube_video_id: string;
  muscle_groups: MuscleGroup[];
  body_focus: BodyFocus;
  category: TagCategory;
  equipment: TagEquipment[];
  difficulty: TagDifficulty;
  search_keywords: string[];
  tagged_at?: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MAX_BATCH_SIZE = 15;
const DEFAULT_AI_MODEL = 'gemini-2.5-flash-lite';
const GEMINI_TIMEOUT_MS = 20_000;

const VALID_MUSCLE_GROUPS = new Set<MuscleGroup>([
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
]);

const VALID_BODY_FOCUSES = new Set<BodyFocus>([
  'upper_body',
  'lower_body',
  'full_body',
  'core',
  'mobility',
  'recovery',
]);

const VALID_CATEGORIES = new Set<TagCategory>([
  'strength',
  'hiit',
  'mobility',
  'cardio',
  'yoga',
  'recovery',
]);

const VALID_EQUIPMENT = new Set<TagEquipment>([
  'bodyweight',
  'dumbbells',
  'kettlebell',
  'resistance_bands',
  'barbell',
  'mat',
]);

const VALID_DIFFICULTIES = new Set<TagDifficulty>(['beginner', 'intermediate', 'advanced']);

const UPPER_MUSCLES = new Set<MuscleGroup>([
  'arms',
  'biceps',
  'triceps',
  'shoulders',
  'chest',
  'back',
]);
const LOWER_MUSCLES = new Set<MuscleGroup>(['legs', 'quads', 'hamstrings', 'glutes', 'calves']);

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

const SYSTEM_PROMPT = [
  'You are Somatra\'s fitness taxonomy engine.',
  'Given a JSON array of YouTube workout videos (youtube_video_id, title, description, channelTitle), return a JSON array of structured workout tags—one object per input video with the exact same youtube_video_id.',
  'STRICT ALLOWED VALUES:',
  '- muscle_groups: subset of ["arms","biceps","triceps","shoulders","chest","back","core","legs","quads","hamstrings","glutes","calves","full_body"]. Include parent groups when specific muscles are targeted (e.g., if biceps/triceps -> also include "arms"; if glutes/quads/hamstrings -> also include "legs").',
  '- body_focus: exactly one of "upper_body", "lower_body", "full_body", "core", "mobility", "recovery".',
  '- category: exactly one of "strength", "hiit", "mobility", "cardio", "yoga", "recovery".',
  '- equipment: subset of ["bodyweight","dumbbells","kettlebell","resistance_bands","barbell","mat"]. Use ["bodyweight"] when no weights are required.',
  '- difficulty: exactly one of "beginner", "intermediate", "advanced".',
  '- search_keywords: 4 to 8 natural lowercase search phrases/synonyms users would type to find this workout (e.g., "arm workout", "leg day", "upper body", "no equipment", "glutes", "home cardio").',
  'CRITICAL CLASSIFICATION RULES:',
  '1. Explicit split terms in the video title ALWAYS take precedence over "full_body": if the title explicitly mentions "Upper Body", "Arms", "Biceps", "Triceps", "Shoulders", "Chest", or "Back" (without "Full Body"/"Total Body"), set body_focus="upper_body" and DO NOT include "full_body" in muscle_groups. If the title mentions "Lower Body", "Legs", "Glutes", "Quads", "Hamstrings", or "Calves" (without "Full Body"/"Total Body"), set body_focus="lower_body" and DO NOT include "full_body". If the title mentions "Core" or "Abs" (without "Full Body" or upper/lower), set body_focus="core" and DO NOT include "full_body".',
  '2. Only assign "full_body" when the title/description explicitly says "full body" / "total body" / "whole body", OR when it genuinely combines both upper and lower body muscles with no single-split title.',
  '3. Meditation, mindfulness, breathwork, breathing exercises, sleep meditation, and guided relaxation MUST have category="recovery", body_focus="recovery", and muscle_groups=[] (empty array—never physical muscle groups).',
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

function asCleanString(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function sanitizeBatch(raw: unknown): VideoTagInput[] {
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  const list = Array.isArray(obj.videos) ? obj.videos : [];
  const seen = new Set<string>();
  const out: VideoTagInput[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const v = item as Record<string, unknown>;
    const id = asCleanString(v.youtube_video_id ?? v.youtubeVideoId, 32);
    const title = asCleanString(v.title, 180);
    if (!id || !/^[a-zA-Z0-9_-]{6,20}$/.test(id) || !title || seen.has(id)) continue;
    seen.add(id);
    out.push({
      youtube_video_id: id,
      title,
      description: asCleanString(v.description, 420),
      channelTitle: asCleanString(v.channelTitle ?? v.channel_title, 100),
    });
    if (out.length >= MAX_BATCH_SIZE) break;
  }

  return out;
}

function normalizeMuscleGroupToken(raw: string): MuscleGroup | null {
  const s = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (VALID_MUSCLE_GROUPS.has(s as MuscleGroup)) return s as MuscleGroup;
  if (s === 'arm') return 'arms';
  if (s === 'bicep') return 'biceps';
  if (s === 'tricep') return 'triceps';
  if (s === 'shoulder' || s === 'delts' || s === 'deltoids') return 'shoulders';
  if (s === 'pecs' || s === 'pectorals') return 'chest';
  if (s === 'lats' || s === 'upper_back' || s === 'lower_back') return 'back';
  if (s === 'abs' || s === 'abdominals' || s === 'obliques') return 'core';
  if (s === 'leg' || s === 'lower_body') return 'legs';
  if (s === 'quad' || s === 'quadriceps') return 'quads';
  if (s === 'hamstring') return 'hamstrings';
  if (s === 'glute' || s === 'booty' || s === 'butt' || s === 'posterior_chain') return 'glutes';
  if (s === 'calf') return 'calves';
  if (s === 'total_body' || s === 'whole_body' || s === 'fullbody') return 'full_body';
  return null;
}

function normalizeEquipmentToken(raw: string): TagEquipment | null {
  const s = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (VALID_EQUIPMENT.has(s as TagEquipment)) return s as TagEquipment;
  if (s === 'no_equipment' || s === 'none' || s === 'body_weight') return 'bodyweight';
  if (s === 'dumbbell' || s === 'weights' || s === 'free_weights') return 'dumbbells';
  if (s === 'kettlebells' || s === 'kb') return 'kettlebell';
  if (s === 'band' || s === 'bands' || s === 'resistance_band' || s === 'booty_band') {
    return 'resistance_bands';
  }
  if (s === 'barbells') return 'barbell';
  if (s === 'yoga_mat' || s === 'exercise_mat') return 'mat';
  return null;
}

function inferBodyFocusFromMuscles(
  muscles: MuscleGroup[],
  category: TagCategory,
  titleLower: string
): BodyFocus {
  if (category === 'recovery' || EXPLICIT_MEDITATION_TITLE_PATTERN.test(titleLower)) {
    return 'recovery';
  }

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
  if (category === 'yoga' && /\b(stretch|decompress|restorative|wind[\s-]?down|mobility|recovery)\b/i.test(titleLower)) {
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
  muscle_groups: MuscleGroup[];
  body_focus: BodyFocus;
  category: TagCategory;
  equipment: TagEquipment[];
  difficulty: TagDifficulty;
  extra?: string[];
}): string[] {
  const kw = new Set<string>();

  for (const raw of row.extra ?? []) {
    const clean = raw.trim().toLowerCase();
    if (clean.length >= 2 && clean.length <= 48) kw.add(clean);
  }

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

function extractMusclesFromText(text: string): Set<MuscleGroup> {
  const muscles = new Set<MuscleGroup>();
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

function enforceTitleConsistency(row: VideoTagRow, input: VideoTagInput): VideoTagRow {
  const titleLower = input.title.toLowerCase();

  if (row.category === 'recovery' || EXPLICIT_MEDITATION_TITLE_PATTERN.test(titleLower)) {
    const next: VideoTagRow = {
      ...row,
      category: 'recovery',
      body_focus: 'recovery',
      muscle_groups: [],
    };
    return {
      ...next,
      search_keywords: buildSearchKeywords({ ...next, extra: row.search_keywords }),
    };
  }

  const hasFullBodyTitle = EXPLICIT_FULL_BODY_TITLE_PATTERN.test(titleLower);
  if (hasFullBodyTitle) return row;

  const hasUpperTitle = EXPLICIT_UPPER_TITLE_PATTERN.test(titleLower);
  const hasLowerTitle = EXPLICIT_LOWER_TITLE_PATTERN.test(titleLower);
  const hasCoreTitle = EXPLICIT_CORE_TITLE_PATTERN.test(titleLower);

  if (hasUpperTitle && !hasLowerTitle) {
    const set = new Set<MuscleGroup>(
      row.muscle_groups.filter((m) => m !== 'full_body' && !LOWER_MUSCLES.has(m))
    );
    if (TITLE_ARMS_STRICT_PATTERN.test(titleLower)) set.add('arms');
    if (set.size === 0) {
      set.add('shoulders');
      set.add('back');
      set.add('chest');
    }
    const next: VideoTagRow = {
      ...row,
      body_focus: 'upper_body',
      muscle_groups: Array.from(set),
    };
    return {
      ...next,
      search_keywords: buildSearchKeywords({ ...next, extra: row.search_keywords }),
    };
  }

  if (hasLowerTitle && !hasUpperTitle) {
    const set = new Set<MuscleGroup>(
      row.muscle_groups.filter((m) => m !== 'full_body' && !UPPER_MUSCLES.has(m))
    );
    if (set.size === 0) set.add('legs');
    const next: VideoTagRow = {
      ...row,
      body_focus: 'lower_body',
      muscle_groups: Array.from(set),
    };
    return {
      ...next,
      search_keywords: buildSearchKeywords({ ...next, extra: row.search_keywords }),
    };
  }

  if (hasCoreTitle && !hasUpperTitle && !hasLowerTitle) {
    const set = new Set<MuscleGroup>(
      row.muscle_groups.filter((m) => m !== 'full_body' && !UPPER_MUSCLES.has(m) && !LOWER_MUSCLES.has(m))
    );
    set.add('core');
    const next: VideoTagRow = {
      ...row,
      body_focus: 'core',
      muscle_groups: Array.from(set),
    };
    return {
      ...next,
      search_keywords: buildSearchKeywords({ ...next, extra: row.search_keywords }),
    };
  }

  return row;
}

function tagVideoDeterministically(input: VideoTagInput): VideoTagRow {
  const titleLower = input.title.toLowerCase();
  const descLower = input.description.toLowerCase();
  const combined = `${input.title} ${input.description} ${input.channelTitle}`.toLowerCase();

  // 1. Category
  const isMeditation = EXPLICIT_MEDITATION_TITLE_PATTERN.test(titleLower);
  let category: TagCategory = isMeditation ? 'recovery' : 'strength';
  if (!isMeditation) {
    if (/\byoga\b/i.test(titleLower)) {
      category = 'yoga';
    } else if (/\b(hiit|tabata|amrap|emom|metabolic\s+igniter)\b/i.test(titleLower)) {
      category = 'hiit';
    } else if (/\b(mobility|stretch(?:ing)?|flexibility|decompression|wind[\s-]?down|cool[\s-]?down)\b/i.test(titleLower)) {
      category = 'mobility';
    } else if (/\b(cardio|aerobic|liss|walk(?:ing)?\s+workout|conditioning|endurance)\b/i.test(titleLower)) {
      category = 'cardio';
    }
  }

  // 2. Muscle groups & Body Focus (explicit title split precedence BEFORE full_body)
  const muscles = new Set<MuscleGroup>();
  let body_focus: BodyFocus;

  if (isMeditation || category === 'recovery') {
    category = 'recovery';
    body_focus = 'recovery';
  } else {
    const hasFullBodyTitle = EXPLICIT_FULL_BODY_TITLE_PATTERN.test(titleLower);
    const hasUpperTitle = EXPLICIT_UPPER_TITLE_PATTERN.test(titleLower);
    const hasLowerTitle = EXPLICIT_LOWER_TITLE_PATTERN.test(titleLower);
    const hasCoreTitle = EXPLICIT_CORE_TITLE_PATTERN.test(titleLower);

    const titleMuscles = extractMusclesFromText(titleLower);
    const descMuscles = extractMusclesFromText(descLower);
    for (const m of titleMuscles) muscles.add(m);
    for (const m of descMuscles) muscles.add(m);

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
        EXPLICIT_FULL_BODY_TITLE_PATTERN.test(descLower) ||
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
  const equipment = new Set<TagEquipment>();
  if (/\bdumbbells?\b/i.test(combined)) equipment.add('dumbbells');
  if (/\bkettlebells?\b/i.test(combined)) equipment.add('kettlebell');
  if (/\b(resistance\s+bands?|booty\s+bands?|mini\s+bands?)\b/i.test(combined)) {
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
  let difficulty: TagDifficulty = 'intermediate';
  if (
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

function normalizeAiTagRow(raw: unknown, fallbackInput: VideoTagInput): VideoTagRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = asCleanString(obj.youtube_video_id, 32);
  if (id !== fallbackInput.youtube_video_id) return null;

  const fallback = tagVideoDeterministically(fallbackInput);

  const rawMuscles = Array.isArray(obj.muscle_groups) ? obj.muscle_groups : [];
  const muscleSet = new Set<MuscleGroup>();
  for (const m of rawMuscles) {
    if (typeof m !== 'string') continue;
    const norm = normalizeMuscleGroupToken(m);
    if (norm) muscleSet.add(norm);
  }
  if (muscleSet.has('biceps') || muscleSet.has('triceps')) muscleSet.add('arms');
  if (
    muscleSet.has('quads') ||
    muscleSet.has('hamstrings') ||
    muscleSet.has('glutes') ||
    muscleSet.has('calves')
  ) {
    muscleSet.add('legs');
  }
  const muscle_groups = muscleSet.size > 0 ? Array.from(muscleSet) : fallback.muscle_groups;

  const rawCat = asCleanString(obj.category, 24).toLowerCase();
  const category: TagCategory = VALID_CATEGORIES.has(rawCat as TagCategory)
    ? (rawCat as TagCategory)
    : rawCat === 'meditation'
      ? 'recovery'
      : fallback.category;

  const rawFocus = asCleanString(obj.body_focus, 24).toLowerCase().replace(/[\s-]+/g, '_');
  const body_focus: BodyFocus = VALID_BODY_FOCUSES.has(rawFocus as BodyFocus)
    ? (rawFocus as BodyFocus)
    : inferBodyFocusFromMuscles(muscle_groups, category, fallbackInput.title.toLowerCase());

  const rawEq = Array.isArray(obj.equipment) ? obj.equipment : [];
  const eqSet = new Set<TagEquipment>();
  for (const e of rawEq) {
    if (typeof e !== 'string') continue;
    const norm = normalizeEquipmentToken(e);
    if (norm) eqSet.add(norm);
  }
  const equipment = eqSet.size > 0 ? Array.from(eqSet) : fallback.equipment;

  const rawDiff = asCleanString(obj.difficulty, 24).toLowerCase();
  const difficulty: TagDifficulty = VALID_DIFFICULTIES.has(rawDiff as TagDifficulty)
    ? (rawDiff as TagDifficulty)
    : fallback.difficulty;

  const rawKeywords = Array.isArray(obj.search_keywords)
    ? obj.search_keywords.filter((k): k is string => typeof k === 'string')
    : [];

  return enforceTitleConsistency(
    {
      youtube_video_id: id,
      muscle_groups,
      body_focus,
      category,
      equipment,
      difficulty,
      search_keywords: buildSearchKeywords({
        muscle_groups,
        body_focus,
        category,
        equipment,
        difficulty,
        extra: rawKeywords,
      }),
    },
    fallbackInput
  );
}

async function tagBatchWithGemini(
  batch: VideoTagInput[],
  geminiApiKey: string,
  aiModel: string
): Promise<Map<string, VideoTagRow>> {
  const resultMap = new Map<string, VideoTagRow>();
  if (batch.length === 0) return resultMap;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    aiModel
  )}:generateContent`;

  const responseSchema = {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        youtube_video_id: { type: 'STRING' },
        muscle_groups: {
          type: 'ARRAY',
          items: {
            type: 'STRING',
            enum: Array.from(VALID_MUSCLE_GROUPS),
          },
        },
        body_focus: {
          type: 'STRING',
          enum: Array.from(VALID_BODY_FOCUSES),
        },
        category: {
          type: 'STRING',
          enum: Array.from(VALID_CATEGORIES),
        },
        equipment: {
          type: 'ARRAY',
          items: {
            type: 'STRING',
            enum: Array.from(VALID_EQUIPMENT),
          },
        },
        difficulty: {
          type: 'STRING',
          enum: Array.from(VALID_DIFFICULTIES),
        },
        search_keywords: {
          type: 'ARRAY',
          items: { type: 'STRING' },
        },
      },
      required: [
        'youtube_video_id',
        'muscle_groups',
        'body_focus',
        'category',
        'equipment',
        'difficulty',
        'search_keywords',
      ],
    },
  };

  const inputById = new Map(batch.map((v) => [v.youtube_video_id, v]));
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
            parts: [
              {
                text: `Tag these ${batch.length} workout videos and return a JSON array with one entry per youtube_video_id:\n\n${JSON.stringify(batch)}`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema,
          temperature: 0.2,
          maxOutputTokens: 2048,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn(`[tag-videos] Gemini returned HTTP ${res.status}: ${errText.slice(0, 240)}`);
      return resultMap;
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>;
        };
      }>;
    };

    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return resultMap;

    const parsed = JSON.parse(rawText);
    if (!Array.isArray(parsed)) return resultMap;

    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const id = asCleanString((item as Record<string, unknown>).youtube_video_id, 32);
      const sourceVideo = inputById.get(id);
      if (!sourceVideo) continue;
      const normalized = normalizeAiTagRow(item, sourceVideo);
      if (normalized) {
        resultMap.set(id, normalized);
      }
    }
  } catch (err) {
    console.warn(
      '[tag-videos] Gemini batch tagging error:',
      err instanceof Error ? err.message : String(err)
    );
  } finally {
    clearTimeout(timeout);
  }

  return resultMap;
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
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const geminiApiKey = (Deno.env.get('GEMINI_API_KEY') ?? '').trim();
    const aiModel = (Deno.env.get('AI_MODEL') ?? DEFAULT_AI_MODEL).trim() || DEFAULT_AI_MODEL;

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Server configuration error: missing Supabase credentials' }, 500);
    }

    // Verify authenticated Supabase user JWT (prevents public abuse of Gemini quota)
    const authHeader = req.headers.get('Authorization') ?? '';
    const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!tokenMatch) {
      return jsonResponse({ error: 'Unauthorized: missing Bearer token' }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: authData, error: authError } = await adminClient.auth.getUser(tokenMatch[1]);
    if (authError || !authData?.user) {
      return jsonResponse({ error: 'Unauthorized: invalid or expired session token' }, 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }

    const batch = sanitizeBatch(rawBody);
    if (batch.length === 0) {
      return jsonResponse({ tags: [], cachedCount: 0, newlyTaggedCount: 0, source: 'cache' });
    }

    const requestedIds = batch.map((v) => v.youtube_video_id);

    // 1. Check `video_tags` cache first and skip already-cached videos
    const { data: existingRows, error: selectErr } = await adminClient
      .from('video_tags')
      .select(
        'youtube_video_id, muscle_groups, body_focus, category, equipment, difficulty, search_keywords, tagged_at'
      )
      .in('youtube_video_id', requestedIds);

    if (selectErr) {
      console.warn('[tag-videos] Cache lookup failed:', selectErr.message);
    }

    const cachedById = new Map<string, VideoTagRow>();
    const inputById = new Map(batch.map((v) => [v.youtube_video_id, v]));
    for (const row of existingRows ?? []) {
      const id = String(row.youtube_video_id);
      const rawCached: VideoTagRow = {
        youtube_video_id: id,
        muscle_groups: Array.isArray(row.muscle_groups)
          ? (row.muscle_groups as MuscleGroup[])
          : row.body_focus === 'recovery' || row.category === 'recovery'
            ? []
            : ['full_body'],
        body_focus: (row.body_focus as BodyFocus) || 'full_body',
        category: (row.category as TagCategory) || 'strength',
        equipment: Array.isArray(row.equipment) ? (row.equipment as TagEquipment[]) : ['bodyweight'],
        difficulty: (row.difficulty as TagDifficulty) || 'intermediate',
        search_keywords: Array.isArray(row.search_keywords) ? (row.search_keywords as string[]) : [],
        tagged_at: row.tagged_at ? String(row.tagged_at) : undefined,
      };
      const sourceInput = inputById.get(id);
      cachedById.set(id, sourceInput ? enforceTitleConsistency(rawCached, sourceInput) : rawCached);
    }

    const uncached = batch.filter((v) => !cachedById.has(v.youtube_video_id));
    if (uncached.length === 0) {
      return jsonResponse({
        tags: requestedIds
          .map((id) => cachedById.get(id))
          .filter((t): t is VideoTagRow => Boolean(t)),
        cachedCount: cachedById.size,
        newlyTaggedCount: 0,
        source: 'cache',
      });
    }

    // 2. Tag all uncached videos in ONE batched Gemini call (with deterministic keyword fallback)
    const hasUsableKey =
      geminiApiKey.length > 0 &&
      !geminiApiKey.includes('PASTE_YOUR_GEMINI_KEY_HERE') &&
      !geminiApiKey.includes('YOUR_GEMINI_KEY');

    const aiTaggedMap = hasUsableKey
      ? await tagBatchWithGemini(uncached, geminiApiKey, aiModel)
      : new Map<string, VideoTagRow>();

    const newlyTagged: VideoTagRow[] = [];
    const nowIso = new Date().toISOString();

    for (const video of uncached) {
      const aiRow = aiTaggedMap.get(video.youtube_video_id);
      const resolved = aiRow ?? tagVideoDeterministically(video);
      newlyTagged.push({ ...resolved, tagged_at: nowIso });
    }

    // 3. Upsert newly tagged rows into `video_tags` via service_role
    if (newlyTagged.length > 0) {
      const { error: upsertErr } = await adminClient.from('video_tags').upsert(
        newlyTagged.map((t) => ({
          youtube_video_id: t.youtube_video_id,
          muscle_groups: t.muscle_groups,
          body_focus: t.body_focus,
          category: t.category,
          equipment: t.equipment,
          difficulty: t.difficulty,
          search_keywords: t.search_keywords,
          tagged_at: t.tagged_at ?? nowIso,
        })),
        { onConflict: 'youtube_video_id' }
      );
      if (upsertErr) {
        console.warn('[tag-videos] video_tags upsert failed:', upsertErr.message);
      }
    }

    const combinedById = new Map<string, VideoTagRow>(cachedById);
    for (const t of newlyTagged) {
      combinedById.set(t.youtube_video_id, t);
    }

    const source: 'ai' | 'fallback' | 'cache' =
      aiTaggedMap.size > 0 ? 'ai' : newlyTagged.length > 0 ? 'fallback' : 'cache';

    return jsonResponse({
      tags: requestedIds
        .map((id) => combinedById.get(id))
        .filter((t): t is VideoTagRow => Boolean(t)),
      cachedCount: cachedById.size,
      newlyTaggedCount: newlyTagged.length,
      source,
    });
  } catch (err) {
    console.error('[tag-videos] Unhandled error:', err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal tag-videos error' },
      500
    );
  }
});
