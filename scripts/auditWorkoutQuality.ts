import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FitnessVideo, WorkoutCategory, WorkoutDifficulty } from '../src/types/somatra';
import {
  buildTightenedYouTubeSearchQuery,
  capChannelConcentration,
  deduplicateVideosByYoutubeId,
  filterCuratedPoolVideos,
  filterValidWorkoutVideos,
  getDailyCategoryQuery,
  getLocalDateKey,
  hasConflictingCategoryTitle,
  hasWorkoutSessionSignal,
  inferWorkoutDifficulty,
  isNonWorkoutTalkingHead,
  isYouTubeShort,
  parseIso8601DurationToSec,
  resolveYouTubeVideoDuration,
  STARTER_YOUTUBE_CATALOG,
} from '../src/services/youtubeCatalog';
import {
  EXERCISE_CATEGORIES,
  generateDailyCuratedSessions,
} from '../src/services/curatedSessions';
import { computeEstimatedCalories } from '../src/services/workoutMetrics';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function loadYouTubeApiKey(): string {
  if (process.env.VITE_YOUTUBE_API_KEY?.trim()) {
    return process.env.VITE_YOUTUBE_API_KEY.trim();
  }
  const envFiles = ['.env.local', '.env'];
  for (const filename of envFiles) {
    const fullPath = path.join(projectRoot, filename);
    if (!fs.existsSync(fullPath)) continue;
    const raw = fs.readFileSync(fullPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const match = /^VITE_YOUTUBE_API_KEY\s*=\s*(.*)$/.exec(trimmed);
      if (match) {
        const val = match[1].trim().replace(/^['"]|['"]$/g, '');
        if (val) return val;
      }
    }
  }
  return '';
}

function formatDurationMMSS(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function truncate(str: string, maxLen: number): string {
  const clean = str.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function pad(str: string, width: number): string {
  if (str.length >= width) return str.slice(0, width);
  return str + ' '.repeat(width - str.length);
}

interface RawHydratedItem {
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
}

function toFitnessVideo(item: RawHydratedItem, forcedCategory: WorkoutCategory): FitnessVideo {
  const durationSec = parseIso8601DurationToSec(item.contentDetails?.duration ?? 'PT20M');
  const title = item.snippet?.title ?? 'Workout Video';
  const description = item.snippet?.description ?? '';
  const lower = title.toLowerCase();
  const videoId = item.id;

  const equipment: string[] = [];
  if (lower.includes('dumbbell')) equipment.push('Dumbbells');
  if (lower.includes('kettlebell')) equipment.push('Kettlebell');
  if (lower.includes('mat') || forcedCategory === 'Yoga') equipment.push('Mat');

  const difficulty: WorkoutDifficulty = inferWorkoutDifficulty(
    title,
    description,
    durationSec,
    forcedCategory
  );

  return {
    id: `yt-live-${videoId}`,
    youtubeVideoId: videoId,
    title,
    thumbnailUrl:
      item.snippet?.thumbnails?.high?.url ??
      item.snippet?.thumbnails?.medium?.url ??
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    durationSec,
    channelTitle: item.snippet?.channelTitle ?? 'YouTube Creator',
    channelId: item.snippet?.channelId ?? '',
    category: forcedCategory,
    difficulty,
    equipment,
    muscleFocus: forcedCategory === 'Meditation' ? ['Nervous System', 'Breath'] : ['Full Body'],
    estimatedCalories: computeEstimatedCalories(durationSec, forcedCategory),
    recoveryFit:
      forcedCategory === 'Yoga' || forcedCategory === 'Mobility' || forcedCategory === 'Meditation'
        ? 'Active Recovery'
        : forcedCategory === 'HIIT'
          ? 'Push Hard'
          : 'Balanced',
    tags: ['YouTube Live', forcedCategory],
    description,
  };
}

interface CategoryAuditResult {
  category: WorkoutCategory;
  rawQuery: string;
  finalQuery: string;
  videoDurationParam: string;
  rawSearchReturned: number;
  uniqueIdsFromSearch: number;
  hydratedReturned: number;
  droppedNonEmbeddable: number;
  droppedOffCategory: number;
  // Sequential waterfall drops (exclusive)
  droppedShortSeq: number;
  droppedBlocklistSeq: number;
  droppedMissingSignalSeq: number;
  // Independent rule hits across all embeddable videos
  hitsShort: number;
  hitsBlocklist: number;
  hitsMissingSignal: number;
  keptLiveSearch: FitnessVideo[];
  keptCuratedPool: FitnessVideo[];
  quickWorkoutCount: number; // <= 15 min
  maxChannelInTop15: number;
  offCategoryDroppedSamples: Array<{ title: string; channel: string }>;
  blocklistDroppedSamples: Array<{ title: string; channel: string }>;
  missingSignalDroppedSamples: Array<{ title: string; channel: string; durationSec: number }>;
  difficultyCounts: Record<WorkoutDifficulty, number>;
}

async function auditCategory(
  category: WorkoutCategory,
  dateKey: string,
  apiKey: string
): Promise<CategoryAuditResult> {
  const rawQuery = getDailyCategoryQuery(category, dateKey);
  const finalQuery = buildTightenedYouTubeSearchQuery(rawQuery, category);
  const durationParam = resolveYouTubeVideoDuration(rawQuery, category);

  const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  searchUrl.searchParams.set('part', 'snippet');
  searchUrl.searchParams.set('type', 'video');
  searchUrl.searchParams.set('videoEmbeddable', 'true');
  searchUrl.searchParams.set('maxResults', '50');
  searchUrl.searchParams.set('q', finalQuery);
  if (durationParam && durationParam !== 'any') {
    searchUrl.searchParams.set('videoDuration', durationParam);
  }
  searchUrl.searchParams.set('key', apiKey);

  const searchRes = await fetch(searchUrl.toString());
  if (!searchRes.ok) {
    const errText = await searchRes.text();
    throw new Error(`YouTube search.list failed (${searchRes.status}) for ${category}: ${errText}`);
  }

  const searchData = (await searchRes.json()) as {
    items?: Array<{ id?: { videoId?: string } }>;
  };

  const rawIds = (searchData.items ?? [])
    .map((item) => item.id?.videoId)
    .filter((id): id is string => Boolean(id));
  const uniqueIds = Array.from(new Set(rawIds)).slice(0, 50);

  if (uniqueIds.length === 0) {
    return {
      category,
      rawQuery,
      finalQuery,
      videoDurationParam: durationParam ?? 'any',
      rawSearchReturned: rawIds.length,
      uniqueIdsFromSearch: 0,
      hydratedReturned: 0,
      droppedNonEmbeddable: 0,
      droppedOffCategory: 0,
      droppedShortSeq: 0,
      droppedBlocklistSeq: 0,
      droppedMissingSignalSeq: 0,
      hitsShort: 0,
      hitsBlocklist: 0,
      hitsMissingSignal: 0,
      keptLiveSearch: [],
      keptCuratedPool: [],
      quickWorkoutCount: 0,
      maxChannelInTop15: 0,
      offCategoryDroppedSamples: [],
      blocklistDroppedSamples: [],
      missingSignalDroppedSamples: [],
      difficultyCounts: { Beginner: 0, Intermediate: 0, Advanced: 0 },
    };
  }

  const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
  videosUrl.searchParams.set('part', 'snippet,contentDetails,status');
  videosUrl.searchParams.set('id', uniqueIds.join(','));
  videosUrl.searchParams.set('key', apiKey);

  const videosRes = await fetch(videosUrl.toString());
  if (!videosRes.ok) {
    const errText = await videosRes.text();
    throw new Error(`YouTube videos.list failed (${videosRes.status}) for ${category}: ${errText}`);
  }

  const videosData = (await videosRes.json()) as { items?: RawHydratedItem[] };
  const hydratedItems = videosData.items ?? [];

  const nonEmbeddable = hydratedItems.filter((item) => item.status?.embeddable === false);
  const embeddableItems = hydratedItems.filter((item) => item.status?.embeddable !== false);

  const offCategoryDroppedSamples: Array<{ title: string; channel: string }> = [];
  const onCategoryItems: RawHydratedItem[] = [];
  for (const item of embeddableItems) {
    const title = item.snippet?.title ?? '';
    if (hasConflictingCategoryTitle(title, category)) {
      offCategoryDroppedSamples.push({
        title,
        channel: item.snippet?.channelTitle ?? 'YouTube Creator',
      });
    } else {
      onCategoryItems.push(item);
    }
  }

  const normalized = deduplicateVideosByYoutubeId(
    onCategoryItems.map((item) => toFitnessVideo(item, category))
  );

  let hitsShort = 0;
  let hitsBlocklist = 0;
  let hitsMissingSignal = 0;

  let droppedShortSeq = 0;
  let droppedBlocklistSeq = 0;
  let droppedMissingSignalSeq = 0;

  const blocklistDroppedSamples: Array<{ title: string; channel: string }> = [];
  const missingSignalDroppedSamples: Array<{ title: string; channel: string; durationSec: number }> =
    [];

  for (const v of normalized) {
    const short = isYouTubeShort(v);
    const talkingHead = isNonWorkoutTalkingHead(v);
    const hasSignal = hasWorkoutSessionSignal(v);

    if (short) hitsShort += 1;
    if (talkingHead) hitsBlocklist += 1;
    if (!hasSignal) hitsMissingSignal += 1;

    if (short) {
      droppedShortSeq += 1;
    } else if (talkingHead) {
      droppedBlocklistSeq += 1;
      blocklistDroppedSamples.push({ title: v.title, channel: v.channelTitle });
    } else if (!hasSignal) {
      droppedMissingSignalSeq += 1;
      missingSignalDroppedSamples.push({
        title: v.title,
        channel: v.channelTitle,
        durationSec: v.durationSec,
      });
    }
  }

  const keptLiveSearch = capChannelConcentration(filterValidWorkoutVideos(normalized), 3, 15);
  const keptCuratedPool = capChannelConcentration(filterCuratedPoolVideos(normalized), 3, 15);

  const quickWorkoutCount = keptCuratedPool.filter((v) => v.durationSec <= 15 * 60).length;
  const top15ChannelCounts = new Map<string, number>();
  for (const v of keptCuratedPool.slice(0, 15)) {
    const key = (v.channelId?.trim() || v.channelTitle.trim()).toLowerCase();
    top15ChannelCounts.set(key, (top15ChannelCounts.get(key) ?? 0) + 1);
  }
  const maxChannelInTop15 = Math.max(0, ...Array.from(top15ChannelCounts.values()));

  const difficultyCounts: Record<WorkoutDifficulty, number> = {
    Beginner: 0,
    Intermediate: 0,
    Advanced: 0,
  };
  for (const v of keptCuratedPool) {
    difficultyCounts[v.difficulty] += 1;
  }

  return {
    category,
    rawQuery,
    finalQuery,
    videoDurationParam: durationParam ?? 'any',
    rawSearchReturned: rawIds.length,
    uniqueIdsFromSearch: uniqueIds.length,
    hydratedReturned: hydratedItems.length,
    droppedNonEmbeddable: nonEmbeddable.length,
    droppedOffCategory: offCategoryDroppedSamples.length,
    droppedShortSeq,
    droppedBlocklistSeq,
    droppedMissingSignalSeq,
    hitsShort,
    hitsBlocklist,
    hitsMissingSignal,
    keptLiveSearch,
    keptCuratedPool,
    quickWorkoutCount,
    maxChannelInTop15,
    offCategoryDroppedSamples,
    blocklistDroppedSamples,
    missingSignalDroppedSamples,
    difficultyCounts,
  };
}

async function main() {
  const apiKey = loadYouTubeApiKey();
  if (!apiKey) {
    console.error('ERROR: VITE_YOUTUBE_API_KEY not found in environment or .env/.env.local.');
    process.exit(1);
  }

  const dateKey = getLocalDateKey();
  console.log('================================================================================');
  console.log(`YOUTUBE WORKOUT QUALITY AUDIT REPORT — Date: ${dateKey}`);
  console.log(`Categories: ${EXERCISE_CATEGORIES.join(', ')} (1 search.list + 1 videos.list each)`);
  console.log('================================================================================\n');

  const results: CategoryAuditResult[] = [];
  for (const category of EXERCISE_CATEGORIES) {
    const res = await auditCategory(category, dateKey, apiKey);
    results.push(res);
  }

  // 1. Summary Filter Breakdown Table
  console.log('## 1. FILTER BREAKDOWN (Per Category)\n');
  console.log(
    [
      pad('Category', 12),
      pad('DurParam', 8),
      pad('Raw', 4),
      pad('NonEmb', 6),
      pad('OffCat', 6),
      pad('Shorts', 6),
      pad('Block', 5),
      pad('NoSig', 5),
      pad('Kept', 5),
      pad('Keep%', 6),
      pad('<=15m', 6),
      pad('MaxCh/15', 8),
    ].join(' | ')
  );
  console.log('-'.repeat(110));

  for (const r of results) {
    const keepPct =
      r.rawSearchReturned > 0
        ? `${Math.round((r.keptCuratedPool.length / r.rawSearchReturned) * 100)}%`
        : '0%';
    console.log(
      [
        pad(r.category, 12),
        pad(r.videoDurationParam, 8),
        pad(String(r.rawSearchReturned), 4),
        pad(String(r.droppedNonEmbeddable), 6),
        pad(String(r.droppedOffCategory), 6),
        pad(String(r.droppedShortSeq), 6),
        pad(String(r.droppedBlocklistSeq), 5),
        pad(String(r.droppedMissingSignalSeq), 5),
        pad(String(r.keptCuratedPool.length), 5),
        pad(keepPct, 6),
        pad(String(r.quickWorkoutCount), 6),
        pad(String(r.maxChannelInTop15), 8),
      ].join(' | ')
    );
  }

  console.log('\nQueries used today:');
  for (const r of results) {
    console.log(`  - ${pad(r.category, 11)} [${pad(r.videoDurationParam, 6)}]: "${r.finalQuery}"`);
    if (r.offCategoryDroppedSamples.length > 0) {
      console.log(
        `    [Dropped Off-Category (${r.offCategoryDroppedSamples.length})]: ` +
          r.offCategoryDroppedSamples
            .slice(0, 3)
            .map((s) => `"${truncate(s.title, 44)}"`)
            .join('; ')
      );
    }
  }

  // 2. Difficulty Distribution
  console.log('\n## 2. DIFFICULTY DISTRIBUTION (Curated Kept Videos)\n');
  console.log(
    [
      pad('Category', 12),
      pad('Total', 6),
      pad('Beginner', 9),
      pad('Intermediate', 13),
      pad('Advanced', 9),
      'Flags',
    ].join(' | ')
  );
  console.log('-'.repeat(80));

  for (const r of results) {
    const flags: string[] = [];
    if ((r.category === 'HIIT' || r.category === 'Strength') && r.difficultyCounts.Advanced === 0) {
      flags.push('FLAG: 0 Advanced videos!');
    }
    if (r.keptCuratedPool.length < 10) {
      flags.push(`LOW_COUNT (${r.keptCuratedPool.length})`);
    }
    console.log(
      [
        pad(r.category, 12),
        pad(String(r.keptCuratedPool.length), 6),
        pad(String(r.difficultyCounts.Beginner), 9),
        pad(String(r.difficultyCounts.Intermediate), 13),
        pad(String(r.difficultyCounts.Advanced), 9),
        flags.join('; ') || 'OK',
      ].join(' | ')
    );
  }

  // 3. Spot-Check Sample (Top 10 Kept Videos per Category)
  console.log('\n## 3. SPOT-CHECK SAMPLE (Top 10 Curated Kept Videos per Category)\n');
  for (const r of results) {
    console.log(`### ${r.category} (${r.keptCuratedPool.length} kept, showing top ${Math.min(10, r.keptCuratedPool.length)})`);
    console.log(
      [pad('#', 3), pad('Title', 58), pad('Channel', 22), pad('Dur', 6), pad('Difficulty', 12)].join(
        ' | '
      )
    );
    console.log('-'.repeat(113));
    r.keptCuratedPool.slice(0, 10).forEach((v, idx) => {
      console.log(
        [
          pad(String(idx + 1), 3),
          pad(truncate(v.title, 58), 58),
          pad(truncate(v.channelTitle, 22), 22),
          pad(formatDurationMMSS(v.durationSec), 6),
          pad(v.difficulty, 12),
        ].join(' | ')
      );
    });

    if (r.blocklistDroppedSamples.length > 0) {
      console.log(
        `  [Dropped by Blocklist (${r.blocklistDroppedSamples.length})]: ` +
          r.blocklistDroppedSamples
            .slice(0, 4)
            .map((s) => `"${truncate(s.title, 42)}" (${s.channel})`)
            .join('; ')
      );
    }
    if (r.missingSignalDroppedSamples.length > 0) {
      console.log(
        `  [Dropped by Missing Signal (${r.missingSignalDroppedSamples.length})]: ` +
          r.missingSignalDroppedSamples
            .slice(0, 4)
            .map((s) => `"${truncate(s.title, 42)}" (${formatDurationMMSS(s.durationSec)})`)
            .join('; ')
      );
    }
    console.log('');
  }

  // 4. Daily Curated Session Audit
  console.log('## 4. DAILY CURATED SESSION AUDIT\n');
  const combinedLivePool = deduplicateVideosByYoutubeId(
    results.flatMap((r) => r.keptLiveSearch)
  );
  const liveIdSet = new Set(combinedLivePool.map((v) => v.youtubeVideoId));
  const starterIdSet = new Set(STARTER_YOUTUBE_CATALOG.map((v) => v.youtubeVideoId));

  const sessions = generateDailyCuratedSessions(dateKey, combinedLivePool);

  const allSessionVideoIds: string[] = [];
  let minVideosPerSession = Infinity;
  let intraSessionDuplicates = 0;

  for (const s of sessions) {
    const totalMin = Math.round(s.totalDurationSec / 60);
    const localIds = new Set(s.videos.map((v) => v.youtubeVideoId));
    if (localIds.size < s.videos.length) {
      intraSessionDuplicates += s.videos.length - localIds.size;
    }
    if (s.videos.length < minVideosPerSession) {
      minVideosPerSession = s.videos.length;
    }

    console.log(
      `[${s.category}] ${s.title} | ${s.difficulty} | ${s.videos.length} videos | Total: ${totalMin} min (${s.totalEstimatedCalories} kcal)`
    );
    s.videos.forEach((v, idx) => {
      allSessionVideoIds.push(v.youtubeVideoId);
      const sourceTag = liveIdSet.has(v.youtubeVideoId)
        ? 'LIVE'
        : starterIdSet.has(v.youtubeVideoId)
          ? 'STARTER-FALLBACK'
          : 'OTHER';
      console.log(
        `   ${idx + 1}. [${v.category}] "${truncate(v.title, 56)}" | ${truncate(v.channelTitle, 20)} | ${formatDurationMMSS(v.durationSec)} | ${v.difficulty} | ${v.youtubeVideoId} (${sourceTag})`
      );
    });
    console.log('');
  }

  const uniqueAcrossDay = new Set(allSessionVideoIds);
  const crossDayDuplicates = allSessionVideoIds.length - uniqueAcrossDay.size;

  console.log('### Curated Session Verification Checks:');
  console.log(
    `  - Sessions generated: ${sessions.length} / ${EXERCISE_CATEGORIES.length} expected`
  );
  console.log(
    `  - Every session has 2+ distinct videos: ${minVideosPerSession >= 2 && intraSessionDuplicates === 0 ? 'PASS' : 'FAIL'} (min=${minVideosPerSession}, intraDuplicates=${intraSessionDuplicates})`
  );
  console.log(
    `  - Zero duplicate youtubeVideoIds across the day: ${crossDayDuplicates === 0 ? 'PASS' : 'FAIL'} (totalSlots=${allSessionVideoIds.length}, unique=${uniqueAcrossDay.size}, duplicates=${crossDayDuplicates})`
  );
  console.log(`  - Live pool size fed to generator: ${combinedLivePool.length} videos`);
}

main().catch((err) => {
  console.error('Audit script failed:', err);
  process.exit(1);
});
