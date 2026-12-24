// ============================================================================
// Supabase Edge Function: youtube-proxy
// File: somatra/supabase/functions/youtube-proxy/index.ts
//
// Authenticated server-side proxy for YouTube Data API v3 in Somatra so
// YOUTUBE_API_KEY never ships in the frontend bundle or Android APK.
//
// Security:
// - Requires a valid Supabase user JWT (`Authorization: Bearer <token>`).
// - Uses `SUPABASE_SERVICE_ROLE_KEY` exclusively server-side to upsert into
//   `fitness_videos` and `youtube_creator_cache` (which are SELECT-only for
//   authenticated clients via RLS).
//
// Actions:
// - `search`: Live embeddable workout search + 1-unit `videos.list` hydration
// - `metadata`: Batch `videos.list` metadata lookup (up to 50 video IDs)
// - `creator_uploads`: Quota-efficient `playlistItems.list` (`UC` -> `UU`) with
//   `search.list` fallback, plus `youtube_creator_cache` & `fitness_videos` upsert
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type WorkoutCategory = 'HIIT' | 'Strength' | 'Yoga' | 'Mobility' | 'Cardio' | 'Meditation';
type WorkoutDifficulty = 'Beginner' | 'Intermediate' | 'Advanced';
type RecoveryFit = 'Push Hard' | 'Balanced' | 'Active Recovery';
type YouTubeVideoDurationParam = 'any' | 'short' | 'medium' | 'long';

interface FitnessVideo {
  id: string;
  youtubeVideoId: string;
  title: string;
  thumbnailUrl: string;
  durationSec: number;
  channelTitle: string;
  channelId: string;
  category: WorkoutCategory;
  difficulty: WorkoutDifficulty;
  equipment: string[];
  muscleFocus: string[];
  estimatedCalories: number;
  recoveryFit: RecoveryFit;
  tags: string[];
  description: string;
}

interface HydratedVideoMeta {
  youtubeVideoId: string;
  title: string;
  channelTitle: string;
  channelId: string;
  description: string;
  thumbnailUrl: string;
  durationSec: number;
}

type ProxyRequestBody =
  | {
      action: 'metadata';
      videoIds: string[];
      persistToCatalog?: boolean;
    }
  | {
      action: 'search';
      query: string;
      maxResults?: number;
      channelId?: string;
      pageToken?: string;
      category?: WorkoutCategory | 'All';
      videoDuration?: YouTubeVideoDurationParam;
      maxDurationMin?: number | null;
      persistToCatalog?: boolean;
    }
  | {
      action: 'creator_uploads';
      channelId: string;
      channelTitle?: string;
      pageToken?: string;
      maxResults?: number;
      existingVideos?: FitnessVideo[];
      persistCache?: boolean;
    };

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const YOUTUBE_NEGATIVE_SEARCH_TERMS =
  '-podcast -clips -interview -vlog -reaction -explained -shorts -#shorts';

const MIN_FULL_WORKOUT_DURATION_SEC = 210;

const TITLE_ADVANCED_PATTERN =
  /\b(advanced|hard|intense|brutal|extreme|killer|insane|tabata|emom|amrap|hypertrophy|heavy|burnout|shred)\b|no\s+rest|power\s+yoga/i;
const TITLE_EXPLICIT_ADVANCED_OVERRIDE = /\b(advanced|brutal|extreme|killer|insane)\b/i;
const STRICT_DESC_ADVANCED_PATTERN = /\b(tabata|emom|amrap|hypertrophy)\b/i;
const LONG_INTENSE_PATTERN =
  /\b(intense|sweat|burn|conditioning|circuit|challenge|interval|metabolic|overload|athletic|hiit|compound|explosive|plyo|endurance)\b/i;
const TITLE_BEGINNER_PATTERN =
  /\b(beginner|beginners|easy|gentle|recovery|stretch|stretching|basics|intro|restorative|liss)\b|low\s+impact|steady\s+state|all\s+levels|wind[\s-]?down|apartment\s+friendly|no\s+jumping/i;
const MEDITATION_INTERMEDIATE_TITLE_PATTERN =
  /\b(advanced|intense|wim\s+hof|holotropic|power\s+breath|breath\s+hold)\b/i;
const YOGA_MOBILITY_INTENSE_PATTERN =
  /\b(power|intense|advanced|hard|athletic|strength|sculpt|burn|fiery|strong)\b/i;

const NON_WORKOUT_BLOCKLIST_PATTERN =
  /\b(?:podcasts?|clips|interviews?|vlogs?|q&a|reactions?|tier\s+lists?|mistakes?|stop\s+doing|science\s+of|explained|what\s+i\s+eat|diets?|reviews?|unboxing|transformations?|documentary|episodes?)\b|(?:^|[^a-z0-9])ep\./i;

const WORKOUT_SESSION_SIGNAL_PATTERN =
  /\b(?:follow\s+along|workout|routine|flow|stretch(?:ing)?|mobility|hiit|tabata|pilates|cardio|full[\s-]body|upper[\s-]body|lower[\s-]body|core|abs|warm[\s-]?up|cool[\s-]?down|minutes?|meditation|guided\s+meditation|mindfulness|breathwork|breathing\s+exercise|yoga\s+nidra|body\s+scan|relaxation)\b|(?:\b\d+[\s-]?min\b|\bmin\s)/i;

const KCAL_PER_MIN: Record<WorkoutCategory, number> = {
  HIIT: 11.4,
  Cardio: 10.6,
  Strength: 9.2,
  Yoga: 5.2,
  Mobility: 4.5,
  Meditation: 1.2,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

function parseIso8601DurationToSec(iso: string): number {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso.trim());
  if (!match) return 1200;
  const hours = Number(match[1] ?? 0);
  const mins = Number(match[2] ?? 0);
  const secs = Number(match[3] ?? 0);
  return Math.max(60, hours * 3600 + mins * 60 + secs);
}

function computeEstimatedCalories(durationSec: number, category: WorkoutCategory): number {
  const rate = KCAL_PER_MIN[category] ?? 8.5;
  return Math.max(1, Math.round((durationSec / 60) * rate));
}

function inferWorkoutDifficulty(
  title: string,
  description: string,
  durationSec: number,
  category: WorkoutCategory
): WorkoutDifficulty {
  const cleanTitle = title.trim();
  const cleanDesc = description.trim();

  if (category === 'Meditation') {
    if (
      MEDITATION_INTERMEDIATE_TITLE_PATTERN.test(cleanTitle) ||
      (durationSec >= 25 * 60 && /\b(breathwork|pranayama)\b/i.test(cleanTitle))
    ) {
      return 'Intermediate';
    }
    return 'Beginner';
  }

  if (
    TITLE_BEGINNER_PATTERN.test(cleanTitle) &&
    !TITLE_EXPLICIT_ADVANCED_OVERRIDE.test(cleanTitle)
  ) {
    return 'Beginner';
  }

  if (
    TITLE_ADVANCED_PATTERN.test(cleanTitle) ||
    STRICT_DESC_ADVANCED_PATTERN.test(cleanDesc)
  ) {
    return 'Advanced';
  }

  if (
    category === 'Strength' &&
    (/\b(challenge|supersets?|overload)\b/i.test(cleanTitle) ||
      (durationSec >= 30 * 60 &&
        /\b(dumbbells?|barbells?|kettlebells?|weights?)\b/i.test(cleanTitle)))
  ) {
    return 'Advanced';
  }

  if (
    (category === 'HIIT' || category === 'Strength') &&
    durationSec >= 35 * 60 &&
    LONG_INTENSE_PATTERN.test(cleanTitle)
  ) {
    return 'Advanced';
  }

  if (
    (category === 'Mobility' || category === 'Yoga') &&
    !YOGA_MOBILITY_INTENSE_PATTERN.test(cleanTitle)
  ) {
    return 'Beginner';
  }

  return 'Intermediate';
}

function hasConflictingCategoryTitle(title: string, forcedCategory: WorkoutCategory): boolean {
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

function isYouTubeShort(video: Pick<FitnessVideo, 'durationSec' | 'title' | 'description'>): boolean {
  if (video.durationSec < MIN_FULL_WORKOUT_DURATION_SEC) return true;
  const titleLower = (video.title ?? '').toLowerCase();
  const descLower = (video.description ?? '').toLowerCase();
  return titleLower.includes('#shorts') || descLower.includes('#shorts');
}

function isNonWorkoutTalkingHead(video: Pick<FitnessVideo, 'title' | 'channelTitle'>): boolean {
  return (
    NON_WORKOUT_BLOCKLIST_PATTERN.test(video.title ?? '') ||
    NON_WORKOUT_BLOCKLIST_PATTERN.test(video.channelTitle ?? '')
  );
}

function hasWorkoutSessionSignal(video: Pick<FitnessVideo, 'title' | 'description'>): boolean {
  return WORKOUT_SESSION_SIGNAL_PATTERN.test(`${video.title ?? ''} ${video.description ?? ''}`);
}

function filterValidWorkoutVideos(videos: FitnessVideo[]): FitnessVideo[] {
  return videos.filter((v) => !isYouTubeShort(v) && !isNonWorkoutTalkingHead(v));
}

function filterCuratedPoolVideos(videos: FitnessVideo[]): FitnessVideo[] {
  return videos.filter(
    (v) => !isYouTubeShort(v) && !isNonWorkoutTalkingHead(v) && hasWorkoutSessionSignal(v)
  );
}

function deduplicateVideosByYoutubeId(videos: FitnessVideo[]): FitnessVideo[] {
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

function capChannelConcentration(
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

function deriveUploadsPlaylistId(channelId: string): string | null {
  const trimmed = channelId.trim();
  if (trimmed.startsWith('UC') && trimmed.length >= 10) {
    return `UU${trimmed.slice(2)}`;
  }
  return null;
}

function resolveYouTubeVideoDuration(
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

function buildTightenedYouTubeSearchQuery(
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

  return base.includes('-podcast') ? base : `${base} ${YOUTUBE_NEGATIVE_SEARCH_TERMS}`;
}

function normalizeHydratedVideos(
  hydrated: HydratedVideoMeta[],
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

    const difficulty = inferWorkoutDifficulty(title, meta.description ?? '', durationSec, category);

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

async function fetchYouTubeVideosMetadata(
  videoIds: string[],
  youtubeApiKey: string
): Promise<HydratedVideoMeta[]> {
  const cleanIds = Array.from(
    new Set(
      videoIds
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => /^[a-zA-Z0-9_-]{6,20}$/.test(id))
    )
  ).slice(0, 50);

  if (cleanIds.length === 0) return [];

  const url = new URL('https://www.googleapis.com/youtube/v3/videos');
  url.searchParams.set('part', 'snippet,contentDetails,status');
  url.searchParams.set('id', cleanIds.join(','));
  url.searchParams.set('key', youtubeApiKey);

  const response = await fetch(url.toString());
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

async function upsertFitnessVideos(
  adminClient: ReturnType<typeof createClient>,
  videos: FitnessVideo[]
): Promise<void> {
  const unique = filterCuratedPoolVideos(deduplicateVideosByYoutubeId(videos)).filter((v) =>
    /^[a-zA-Z0-9_-]{6,20}$/.test(v.youtubeVideoId)
  );
  if (unique.length === 0) return;

  const { error } = await adminClient.from('fitness_videos').upsert(
    unique.map((v) => ({
      youtube_video_id: v.youtubeVideoId,
      title: v.title,
      thumbnail_url: v.thumbnailUrl,
      duration_sec: Math.max(60, Math.round(v.durationSec || 1200)),
      channel_title: v.channelTitle,
      channel_id: v.channelId || null,
      category: v.category,
      difficulty: v.difficulty,
      equipment: v.equipment,
      muscle_focus: v.muscleFocus,
      estimated_calories: Math.max(0, Math.round(v.estimatedCalories || 200)),
      tags: v.tags,
      metadata: {
        description: v.description?.slice(0, 500) ?? '',
      },
    })),
    { onConflict: 'youtube_video_id' }
  );

  if (error) {
    console.warn('[youtube-proxy] fitness_videos upsert failed:', error.message);
  }
}

async function runYouTubeSearch(
  params: {
    query: string;
    maxResults?: number;
    channelId?: string;
    pageToken?: string;
    category?: WorkoutCategory | 'All';
    videoDuration?: YouTubeVideoDurationParam;
    maxDurationMin?: number | null;
  },
  youtubeApiKey: string
): Promise<{ videos: FitnessVideo[]; nextPageToken: string | null }> {
  const trimmed = (params.query ?? '').trim();
  if (!trimmed && !params.channelId) {
    return { videos: [], nextPageToken: null };
  }

  const maxResults = Math.min(50, Math.max(1, params.maxResults ?? 50));
  const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  searchUrl.searchParams.set('part', 'snippet');
  searchUrl.searchParams.set('type', 'video');
  searchUrl.searchParams.set('videoEmbeddable', 'true');
  searchUrl.searchParams.set('maxResults', String(maxResults));

  if (trimmed) {
    searchUrl.searchParams.set(
      'q',
      buildTightenedYouTubeSearchQuery(trimmed, params.category)
    );
  }
  if (params.channelId) {
    searchUrl.searchParams.set('channelId', params.channelId);
    searchUrl.searchParams.set('order', 'date');
  } else {
    const durationParam =
      params.videoDuration ??
      resolveYouTubeVideoDuration(trimmed, params.category, params.maxDurationMin);
    if (durationParam && durationParam !== 'any') {
      searchUrl.searchParams.set('videoDuration', durationParam);
    }
  }
  if (params.pageToken) {
    searchUrl.searchParams.set('pageToken', params.pageToken);
  }
  searchUrl.searchParams.set('key', youtubeApiKey);

  const res = await fetch(searchUrl.toString());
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

  const hydrated = await fetchYouTubeVideosMetadata(videoIds, youtubeApiKey);
  const filtered = filterValidWorkoutVideos(
    deduplicateVideosByYoutubeId(
      normalizeHydratedVideos(hydrated, videoIds, params.category, 'yt-live', 'YouTube Live')
    )
  );
  const videos = params.channelId ? filtered : capChannelConcentration(filtered, 3, 15);

  return {
    videos,
    nextPageToken: data.nextPageToken ?? null,
  };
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
    const youtubeApiKey = Deno.env.get('YOUTUBE_API_KEY');

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: 'Server configuration error: missing Supabase credentials' }, 500);
    }
    if (!youtubeApiKey) {
      return jsonResponse({ error: 'YouTube proxy not configured: missing YOUTUBE_API_KEY secret' }, 503);
    }

    // Require valid authenticated Supabase user JWT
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

    const body = (await req.json()) as Partial<ProxyRequestBody>;

    if (body.action === 'metadata') {
      const videoIds = Array.isArray(body.videoIds) ? body.videoIds : [];
      const items = await fetchYouTubeVideosMetadata(videoIds, youtubeApiKey);

      if (body.persistToCatalog && items.length > 0) {
        const normalized = normalizeHydratedVideos(items, videoIds, 'All', 'yt-meta', 'YouTube Live');
        await upsertFitnessVideos(adminClient, normalized);
      }

      return jsonResponse({ items });
    }

    if (body.action === 'search') {
      const result = await runYouTubeSearch(
        {
          query: typeof body.query === 'string' ? body.query : '',
          maxResults: typeof body.maxResults === 'number' ? body.maxResults : 50,
          channelId: typeof body.channelId === 'string' ? body.channelId : undefined,
          pageToken: typeof body.pageToken === 'string' ? body.pageToken : undefined,
          category: body.category,
          videoDuration: body.videoDuration,
          maxDurationMin: body.maxDurationMin,
        },
        youtubeApiKey
      );

      if (body.persistToCatalog && result.videos.length > 0) {
        await upsertFitnessVideos(adminClient, result.videos);
      }

      return jsonResponse(result);
    }

    if (body.action === 'creator_uploads') {
      const channelId = typeof body.channelId === 'string' ? body.channelId.trim() : '';
      if (!channelId) {
        return jsonResponse({ error: 'channelId is required' }, 400);
      }

      const maxResults = Math.min(50, Math.max(1, body.maxResults ?? 50));
      const uploadsPlaylistId = deriveUploadsPlaylistId(channelId);
      let videos: FitnessVideo[] = [];
      let nextPageToken: string | null = null;

      if (uploadsPlaylistId) {
        try {
          const plUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
          plUrl.searchParams.set('part', 'contentDetails');
          plUrl.searchParams.set('playlistId', uploadsPlaylistId);
          plUrl.searchParams.set('maxResults', String(maxResults));
          if (body.pageToken) {
            plUrl.searchParams.set('pageToken', body.pageToken);
          }
          plUrl.searchParams.set('key', youtubeApiKey);

          const plRes = await fetch(plUrl.toString());
          if (plRes.ok) {
            const plData = (await plRes.json()) as {
              nextPageToken?: string;
              items?: Array<{ contentDetails?: { videoId?: string } }>;
            };
            const videoIds = (plData.items ?? [])
              .map((item) => item.contentDetails?.videoId)
              .filter((id): id is string => Boolean(id));

            if (videoIds.length > 0) {
              const hydrated = await fetchYouTubeVideosMetadata(videoIds, youtubeApiKey);
              videos = filterValidWorkoutVideos(
                deduplicateVideosByYoutubeId(
                  normalizeHydratedVideos(hydrated, videoIds, 'All', 'yt-creator', 'Creator Upload')
                )
              );
              nextPageToken = plData.nextPageToken ?? null;
            }
          }
        } catch {
          // Fall through to search fallback below
        }
      }

      if (videos.length === 0) {
        const fallback = await runYouTubeSearch(
          {
            query: body.channelTitle ?? 'workout',
            channelId: channelId.startsWith('UC') ? channelId : undefined,
            pageToken: body.pageToken,
            maxResults,
          },
          youtubeApiKey
        );
        videos = fallback.videos;
        nextPageToken = fallback.nextPageToken;
      }

      const syncedAt = new Date().toISOString();

      if (body.persistCache !== false && videos.length > 0) {
        const existingVideos = Array.isArray(body.existingVideos) ? body.existingVideos : [];
        const mergedVideos = body.pageToken
          ? deduplicateVideosByYoutubeId([...existingVideos, ...videos])
          : videos;

        const { error: cacheErr } = await adminClient.from('youtube_creator_cache').upsert(
          {
            channel_id: channelId,
            channel_title: videos[0]?.channelTitle || body.channelTitle || 'YouTube Creator',
            uploads_playlist_id: uploadsPlaylistId,
            thumbnail_url: videos[0]?.thumbnailUrl ?? null,
            video_ids: mergedVideos.map((v) => v.youtubeVideoId),
            videos_json: mergedVideos,
            next_page_token: nextPageToken,
            synced_at: syncedAt,
          },
          { onConflict: 'channel_id' }
        );
        if (cacheErr) {
          console.warn('[youtube-proxy] youtube_creator_cache upsert failed:', cacheErr.message);
        }

        await upsertFitnessVideos(adminClient, videos);
      }

      return jsonResponse({
        videos,
        nextPageToken,
        uploadsPlaylistId,
        syncedAt,
      });
    }

    return jsonResponse({ error: 'Invalid action. Expected metadata, search, or creator_uploads.' }, 400);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Unexpected youtube-proxy error' },
      500
    );
  }
});
