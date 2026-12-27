import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  Bluetooth,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cloud,
  Crown,
  Download,
  Flame,
  ListPlus,
  Loader2,
  LogOut,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
  Watch,
  Youtube,
} from 'lucide-react';
import {
  createQrSignInSession,
  isSelfHostedCustomServerActive,
  type QrSignInSessionResult,
} from '../lib/ecosystem';
import { useSomatra } from '../state/SomatraContext';
import {
  isNativePurchasesPlatform,
  openManageSubscriptions,
  resolveLegalUrls,
  setLocalProSubscriptionFlag,
  useEntitlementDetails,
} from '../services/entitlement';
import {
  getNativeHealthPlatformCopy,
  isNativeCapacitorApp,
  openExternalUrl,
} from '../lib/platform';
import {
  formatRelativeSyncTime,
} from '../services/userStatePersistence';
import { getWearableProviderMeta } from '../services/wearableAdapter';
import { formatDurationLabel } from '../services/youtubeCatalog';
import type {
  FitnessGoalId,
  FitnessVideo,
  ScreenId,
} from '../types/somatra';
import { WorkoutCatalogCard } from './Flow2Discovery';
import { SomatraLogo } from '../components/SomatraLogo';
import { triggerSomatraSplashReplay } from '../components/SomatraSplash';
import { WearablePicker } from '../components/WearablePicker';
import {
  GlassBottomSheet,
  SOMATRA_SPRING,
  StaggerItem,
  StaggerList,
  TactileButton,
} from '../components/motion/MotionPrimitives';
import {
  computeZoneCutoffs,
  getInitials,
  LEAGUE_TIERS_CATALOG,
} from '../services/gamificationService';
import { AchievementBadgeCard } from '../components/profile/AchievementBadgeCard';
import {
  AllAchievementsModal,
  InviteFriendsModal,
  ViewAllLeaguesModal,
} from '../components/profile/ProfileModals';

const FLOW5_TABS: Array<{ id: ScreenId; label: string }> = [
  { id: '19_profile_wearables', label: 'Profile & Wearables' },
  { id: '18_challenges', label: 'Challenges' },
  { id: '20_settings_pro', label: import.meta.env.DEV ? 'Server & Pro' : 'Settings & Pro' },
];

const Flow5SubNav: React.FC = () => {
  const { currentScreen, navigateTo } = useSomatra();
  return (
    <div className="flex gap-1.5 overflow-x-auto rounded-2xl somatra-card p-1.5 no-scrollbar">
      {FLOW5_TABS.map((tab) => {
        const active = currentScreen === tab.id;
        return (
          <TactileButton
            key={tab.id}
            type="button"
            onClick={() => navigateTo(tab.id)}
            className={`relative min-h-[44px] shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              active ? 'text-[#07090E]' : 'text-slate-400 hover:text-white'
            }`}
          >
            {active && (
              <motion.div
                layoutId="flow5-subnav-pill"
                transition={SOMATRA_SPRING}
                className="absolute inset-0 rounded-xl grad-activity"
              />
            )}
            <span className="relative z-10">{tab.label}</span>
          </TactileButton>
        );
      })}
    </div>
  );
};

/**
 * SCREEN 17: Saved Workouts & Sessions (Connected to Workouts Flow with Back Button)
 * - Side-by-side "+ Create New Session" button and Search Bar directly above the session & workout cards
 * - Proper card layout for both Custom Sessions and Saved Workouts
 * - Tapping any session card opens its Session Detail Page (with nested Edit)
 */
export const Screen17Playlists: React.FC = () => {
  const {
    playlists,
    videos,
    favoriteVideoIds,
    toggleFavoriteVideo,
    createPlaylist,
    startWorkout,
    startSessionQueue,
    openWorkoutDetail,
    openUserSessionDetail,
    openAddToSessionSheet,
    followedCreators,
    openCreatorProfile,
    isFollowingCreator,
    toggleFollowCreator,
    navigateTo,
  } = useSomatra();

  const [libraryTab, setLibraryTab] = useState<'library' | 'following'>('library');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newSelectedIds, setNewSelectedIds] = useState<string[]>([]);

  const customSessions = useMemo(
    () => playlists.filter((p) => !p.isFavorites),
    [playlists]
  );

  const savedFavoriteVideos = useMemo(
    () =>
      favoriteVideoIds
        .map((ytId) => videos.find((v) => v.youtubeVideoId === ytId))
        .filter((v): v is FitnessVideo => Boolean(v)),
    [favoriteVideoIds, videos]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSessions = useMemo(() => {
    if (!normalizedQuery) return customSessions;
    return customSessions.filter((pl) => {
      const plVideos = pl.youtubeVideoIds
        .map((ytId) => videos.find((v) => v.youtubeVideoId === ytId))
        .filter((v): v is FitnessVideo => Boolean(v));
      const haystack = [
        pl.name,
        pl.description,
        ...plVideos.map((v) => `${v.title} ${v.channelTitle} ${v.category}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [customSessions, videos, normalizedQuery]);

  const filteredSavedVideos = useMemo(() => {
    if (!normalizedQuery) return savedFavoriteVideos;
    return savedFavoriteVideos.filter((v) => {
      const haystack = `${v.title} ${v.channelTitle} ${v.category} ${v.difficulty} ${v.tags.join(' ')}`.toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [savedFavoriteVideos, normalizedQuery]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const created = createPlaylist(newName, newDesc, newSelectedIds);
    setNewName('');
    setNewDesc('');
    setNewSelectedIds([]);
    setShowCreateSheet(false);
    if (created) {
      openUserSessionDetail(created.id, { startInEditMode: false, returnTo: '17_playlists' });
    }
  };

  const toggleNewVideoId = (ytId: string) => {
    setNewSelectedIds((prev) =>
      prev.includes(ytId) ? prev.filter((id) => id !== ytId) : [...prev, ytId]
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Bar with Back to Workouts + Tab Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <TactileButton
            type="button"
            onClick={() => navigateTo('06_explore')}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl somatra-card px-3 py-2 text-xs font-bold text-slate-300 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>Back</span>
          </TactileButton>
          <div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#00F5A0]">
              Workouts Library
            </span>
            <h1 className="text-xl font-extrabold text-white sm:text-2xl">
              Saved Workouts &amp; Sessions
            </h1>
          </div>
        </div>

        <div className="flex w-full rounded-2xl bg-white/[0.05] p-1 text-xs font-bold sm:w-auto">
          <button
            type="button"
            onClick={() => setLibraryTab('library')}
            className={`min-h-[44px] flex-1 rounded-xl px-3.5 py-2 transition sm:flex-initial ${
              libraryTab === 'library'
                ? 'grad-activity text-[#07090E]'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Saved &amp; Sessions ({customSessions.length + savedFavoriteVideos.length})
          </button>
          <button
            type="button"
            onClick={() => setLibraryTab('following')}
            className={`min-h-[44px] flex-1 rounded-xl px-3.5 py-2 transition sm:flex-initial ${
              libraryTab === 'following'
                ? 'grad-activity text-[#07090E]'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Following ({followedCreators.length})
          </button>
        </div>
      </div>

      {libraryTab === 'following' ? (
        <div className="space-y-4">
          {followedCreators.length === 0 ? (
            <div className="rounded-3xl somatra-card p-10 text-center">
              <Youtube className="mx-auto h-8 w-8 text-rose-400" />
              <h3 className="mt-3 text-base font-bold text-white">No followed creators yet</h3>
              <p className="mt-1 text-xs text-slate-400">
                Tap Follow on any YouTube fitness creator from Workouts or the video player to see
                their uploads here with 0-quota 20-day caching.
              </p>
            </div>
          ) : (
            <StaggerList className="grid grid-cols-1 items-stretch gap-3.5 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
              {followedCreators.map((creator) => (
                <StaggerItem key={creator.channelId} className="h-full min-w-0">
                  <div className="flex h-full min-w-0 items-center justify-between gap-3 rounded-2xl somatra-card p-4">
                    <button
                      type="button"
                      onClick={() => openCreatorProfile(creator.channelId, creator.channelTitle)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
                        <Youtube className="h-5 w-5 shrink-0" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-white hover:text-[#00F5A0]">
                          {creator.channelTitle}
                        </p>
                        <p className="truncate text-[11px] text-[#00D9F5]">View Creator Profile →</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        toggleFollowCreator({
                          channelId: creator.channelId,
                          channelTitle: creator.channelTitle,
                        })
                      }
                      title="Unfollow creator"
                      className="shrink-0 rounded-xl bg-white/8 p-2 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                    >
                      <UserMinus className="h-4 w-4 shrink-0" />
                    </button>
                  </div>
                </StaggerItem>
              ))}
            </StaggerList>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Responsive "+ Create New Session" Button & Search Bar */}
          <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
            <TactileButton
              type="button"
              onClick={() => setShowCreateSheet(true)}
              className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-2xl grad-activity px-4 py-3 text-xs font-extrabold text-[#07090E] shadow-lg shadow-[#00F5A0]/15 sm:px-5"
            >
              <Plus className="h-4 w-4" />
              <span>Create New Session</span>
            </TactileButton>

            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search your sessions and saved workouts..."
                className="min-h-[48px] w-full rounded-2xl border border-white/10 bg-[#111622] py-3 pl-10 pr-4 text-xs text-white placeholder:text-slate-500 focus:border-[#00F5A0] focus:outline-none sm:text-sm"
              />
            </div>
          </div>

          {/* Custom Sessions Cards Grid */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ListPlus className="h-4 w-4 text-[#00F5A0]" />
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-white">
                  Custom Sessions
                </h2>
              </div>
              <span className="font-mono-telemetry text-xs text-slate-400">
                {filteredSessions.length}{' '}
                {filteredSessions.length === 1 ? 'session' : 'sessions'}
              </span>
            </div>

            {filteredSessions.length === 0 ? (
              <div className="rounded-2xl somatra-card p-8 text-center">
                <p className="text-sm font-bold text-white">
                  {normalizedQuery
                    ? 'No custom sessions match your search.'
                    : 'No custom sessions yet.'}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Tap &ldquo;+ Create New Session&rdquo; above or duplicate any Daily Curated
                  Session to customize your own stack.
                </p>
              </div>
            ) : (
              <StaggerList className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-3">
                {filteredSessions.map((pl) => {
                  const plVideos = pl.youtubeVideoIds
                    .map((ytId) => videos.find((v) => v.youtubeVideoId === ytId))
                    .filter((v): v is FitnessVideo => Boolean(v));
                  const lead = plVideos[0];
                  const totalSec = plVideos.reduce((acc, v) => acc + v.durationSec, 0);
                  const totalKcal = plVideos.reduce((acc, v) => acc + v.estimatedCalories, 0);

                  return (
                    <StaggerItem key={pl.id} className="h-full min-w-0">
                      <div
                        onClick={() =>
                          openUserSessionDetail(pl.id, { returnTo: '17_playlists' })
                        }
                        className="group flex h-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-2xl somatra-card-interactive"
                      >
                        <div className="relative aspect-video w-full shrink-0 overflow-hidden bg-slate-900">
                          {lead ? (
                            <img
                              src={lead.thumbnailUrl}
                              alt={pl.name}
                              loading="lazy"
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-[#111622] text-slate-500">
                              <ListPlus className="h-8 w-8 shrink-0" />
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-[#07090E] via-[#07090E]/30 to-black/20" />

                          <div className="absolute left-3 top-3">
                            <span className="inline-block shrink-0 rounded-full bg-[#07090E]/85 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#00F5A0] backdrop-blur-md ring-1 ring-[#00F5A0]/30">
                              {plVideos.length}{' '}
                              {plVideos.length === 1 ? 'Video' : 'Videos'} · Custom
                            </span>
                          </div>

                          <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-[11px] font-semibold text-white">
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-black/70 px-2 py-0.5 font-mono-telemetry">
                              <Clock className="h-3 w-3 shrink-0 text-[#00D9F5]" />
                              {totalSec > 0 ? formatDurationLabel(totalSec) : '0 min'}
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-black/70 px-2 py-0.5 font-mono-telemetry">
                              <Flame className="h-3 w-3 shrink-0 text-amber-400" />
                              ~{totalKcal} kcal
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-1 min-w-0 flex-col space-y-1.5 p-4">
                          <h3 className="line-clamp-2 min-h-[2.5rem] text-sm font-extrabold leading-snug text-white group-hover:text-[#00F5A0]">
                            {pl.name}
                          </h3>
                          <p className="line-clamp-2 min-h-[2.25rem] text-xs leading-relaxed text-slate-400">
                            {pl.description || 'Custom multi-video Somatra workout session'}
                          </p>
                        </div>

                        <div className="mt-auto flex items-center justify-between gap-2 border-t border-white/6 p-3.5">
                          <span className="min-w-0 truncate text-[11px] font-semibold text-slate-400 group-hover:text-[#00D9F5]">
                            Open &amp; Edit →
                          </span>
                          {plVideos.length > 0 && (
                            <TactileButton
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                startSessionQueue(plVideos, pl.name, 0);
                              }}
                              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl grad-activity px-4 py-2 text-xs font-extrabold text-[#07090E]"
                            >
                              <Play className="h-3 w-3 shrink-0 fill-current" />
                              Play
                            </TactileButton>
                          )}
                        </div>
                      </div>
                    </StaggerItem>
                  );
                })}
              </StaggerList>
            )}
          </div>

          {/* Saved Workouts Cards Grid */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bookmark className="h-4 w-4 text-[#00D9F5]" />
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-white">
                  Saved Workouts
                </h2>
              </div>
              <span className="font-mono-telemetry text-xs text-slate-400">
                {filteredSavedVideos.length}{' '}
                {filteredSavedVideos.length === 1 ? 'workout' : 'workouts'}
              </span>
            </div>

            {filteredSavedVideos.length === 0 ? (
              <div className="rounded-2xl somatra-card p-8 text-center">
                <p className="text-sm font-bold text-white">
                  {normalizedQuery
                    ? 'No saved workouts match your search.'
                    : 'No saved workouts yet.'}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Tap the bookmark icon on any workout card to save it here.
                </p>
              </div>
            ) : (
              <StaggerList className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-3">
                {filteredSavedVideos.map((video) => (
                  <StaggerItem key={video.id} className="h-full min-w-0">
                    <WorkoutCatalogCard
                      video={video}
                      onSelect={openWorkoutDetail}
                      onQuickPlay={startWorkout}
                      isSaved={favoriteVideoIds.includes(video.youtubeVideoId)}
                      onToggleSave={toggleFavoriteVideo}
                      onAddToSession={openAddToSessionSheet}
                      onOpenCreator={openCreatorProfile}
                      isFollowing={isFollowingCreator(video.channelId)}
                      onToggleFollow={toggleFollowCreator}
                    />
                  </StaggerItem>
                ))}
              </StaggerList>
            )}
          </div>
        </div>
      )}

      {/* Create New Session Modal Sheet */}
      <GlassBottomSheet
        open={showCreateSheet}
        onClose={() => setShowCreateSheet(false)}
        title="Create New Session"
        subtitle="Combine Warm-Up + Main Workout + Cool-Down into a custom multi-video flow"
      >
        <form onSubmit={handleCreate} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">
              Session Name
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Full Morning HIIT + Mobility Stack"
              required
              className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#00F5A0] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">
              Description (optional)
            </label>
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Notes or goal for this session..."
              className="w-full rounded-xl border border-white/10 bg-[#07090E] px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#00F5A0] focus:outline-none"
            />
          </div>
          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-300">
              Pick videos ({newSelectedIds.length} selected):
            </p>
            <div
              style={{ touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' }}
              className="max-h-52 space-y-1.5 overflow-y-auto overscroll-contain touch-pan-y pr-1"
            >
              {videos.slice(0, 24).map((v) => {
                const picked = newSelectedIds.includes(v.youtubeVideoId);
                return (
                  <button
                    key={v.youtubeVideoId}
                    type="button"
                    onClick={() => toggleNewVideoId(v.youtubeVideoId)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                      picked
                        ? 'border-[#00F5A0]/50 bg-[#00F5A0]/12 text-white'
                        : 'border-white/8 bg-white/[0.02] text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <span className="truncate font-semibold">{v.title}</span>
                    <span className="shrink-0 font-mono-telemetry text-[11px] text-slate-400">
                      {picked ? (
                        <Check className="h-3.5 w-3.5 text-[#00F5A0]" />
                      ) : (
                        formatDurationLabel(v.durationSec)
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <TactileButton
              type="button"
              onClick={() => setShowCreateSheet(false)}
              className="rounded-xl bg-white/8 px-4 py-2.5 text-xs font-bold text-slate-300"
            >
              Cancel
            </TactileButton>
            <TactileButton
              type="submit"
              disabled={!newName.trim()}
              className="rounded-xl grad-activity px-5 py-2.5 text-xs font-extrabold text-[#07090E] disabled:opacity-40"
            >
              Create Session
            </TactileButton>
          </div>
        </form>
      </GlassBottomSheet>
    </div>
  );
};

/**
 * SCREEN 18: Challenges & Community Streaks
 */
export const Screen18Challenges: React.FC = () => {
  const { streakDays } = useSomatra();
  const [joined, setJoined] = useState<Record<string, boolean>>({
    'ch-zone2': true,
    'ch-mobility': true,
    'ch-sleep': false,
  });

  const challenges = [
    {
      id: 'ch-zone2',
      title: '150-Min Aerobic Base Week',
      participants: '1,420 Ecosystem Members',
      progressPct: 88,
      progressLabel: '132 / 150 active min',
      accent: '#00F5A0',
    },
    {
      id: 'ch-mobility',
      title: '7-Day Thoracic & Hip Decompression',
      participants: '890 Ecosystem Members',
      progressPct: 71,
      progressLabel: '5 / 7 days completed',
      accent: '#00D9F5',
    },
    {
      id: 'ch-sleep',
      title: '85+ Sleep Score Recovery Sprint',
      participants: '2,115 Ecosystem Members',
      progressPct: 60,
      progressLabel: '3 / 5 nights achieved',
      accent: '#A855F7',
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <span className="text-xs font-bold uppercase tracking-widest text-[#00D9F5]">
          Flow 5 · Opt-In Accountability
        </span>
        <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
          Challenges &amp; Community Streaks
        </h1>
      </div>

      <Flow5SubNav />

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-amber-400/25 bg-[#111622] p-5">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
            <Flame className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-white">
              Your Active Streak: {streakDays} Days
            </h3>
            <p className="text-xs text-slate-400">
              Privacy-first leaderboard: only first names &amp; opt-in completion percentages are
              shared.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-3.5 py-1.5 text-xs font-bold text-slate-200">
          <Users className="h-3.5 w-3.5 text-[#00F5A0]" />
          Top 8% This Week
        </span>
      </div>

      <StaggerList className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {challenges.map((ch) => {
          const isJoined = Boolean(joined[ch.id]);
          return (
            <StaggerItem key={ch.id}>
              <div className="flex h-full flex-col justify-between rounded-2xl somatra-card p-5">
                <div>
                  <span className="text-[11px] font-semibold text-slate-400">
                    {ch.participants}
                  </span>
                  <h3 className="mt-1 text-base font-bold text-white">{ch.title}</h3>
                  <div className="mt-4 flex justify-between text-xs">
                    <span className="text-slate-400">{ch.progressLabel}</span>
                    <span className="font-mono-telemetry font-bold text-white">
                      {ch.progressPct}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/8">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${ch.progressPct}%` }}
                      transition={{ duration: 0.9 }}
                      className="h-full rounded-full"
                      style={{ backgroundColor: ch.accent }}
                    />
                  </div>
                </div>

                <TactileButton
                  type="button"
                  onClick={() =>
                    setJoined((prev) => ({ ...prev, [ch.id]: !isJoined }))
                  }
                  className={`mt-5 w-full rounded-xl py-2.5 text-xs font-extrabold ${
                    isJoined
                      ? 'bg-[#00F5A0]/15 text-[#00F5A0] ring-1 ring-[#00F5A0]/35'
                      : 'grad-activity text-[#07090E]'
                  }`}
                >
                  {isJoined ? 'Joined · Active' : 'Join Challenge'}
                </TactileButton>
              </div>
            </StaggerItem>
          );
        })}
      </StaggerList>
    </div>
  );
};

/**
 * SCREEN 19: Profile Athlete Hub (Supabase Leagues, Weekly Leaderboard, Friends & Achievements)
 */
export const Screen19ProfileWearables: React.FC = () => {
  const {
    accountEmail,
    streakDays,
    gamificationProfile,
    leagueCohort,
    friendsLeaderboard,
    achievements,
    friendRequests,
    sendFriendInvite,
    respondToFriendInvite,
    navigateTo,
  } = useSomatra();

  const [leaderboardScope, setLeaderboardScope] = useState<'league' | 'friends'>('league');
  const [showAllLeagues, setShowAllLeagues] = useState(false);
  const [showInviteFriends, setShowInviteFriends] = useState(false);
  const [showAllAchievements, setShowAllAchievements] = useState(false);

  const displayName = gamificationProfile.username || 'Demo Athlete';
  const initials = getInitials(displayName);
  const incomingRequestCount = useMemo(
    () => friendRequests.filter((r) => r.direction === 'incoming').length,
    [friendRequests]
  );

  const currentTierMeta = useMemo(
    () =>
      LEAGUE_TIERS_CATALOG.find((t) => t.id === gamificationProfile.currentTier) ??
      LEAGUE_TIERS_CATALOG[0],
    [gamificationProfile.currentTier]
  );

  const activeMembers =
    leaderboardScope === 'league' ? leagueCohort.members : friendsLeaderboard;

  const myLeagueRow = leagueCohort.members.find((m) => m.isCurrentUser);
  const myRank = myLeagueRow?.rank ?? 1;

  const zoneCutoffs = useMemo(
    () => computeZoneCutoffs(leagueCohort.members.length, leagueCohort.tier),
    [leagueCohort.members.length, leagueCohort.tier]
  );

  const myZoneLabel = useMemo(() => {
    if (leagueCohort.tier === 'Obsidian' && myRank <= zoneCutoffs.obsidianCrownCutoffRank) {
      return { text: 'Obsidian Crown Zone', tone: 'text-[#EF233C]' };
    }
    if (zoneCutoffs.promoteCutoffRank > 0 && myRank <= zoneCutoffs.promoteCutoffRank) {
      return { text: 'Promotion Zone', tone: 'text-emerald-300' };
    }
    if (myRank >= zoneCutoffs.demoteStartRank) {
      return { text: 'Demotion Zone', tone: 'text-[#EF233C]' };
    }
    return { text: 'Safe Zone', tone: 'text-slate-300' };
  }, [leagueCohort.tier, myRank, zoneCutoffs]);

  // Main Profile ONLY shows unlocked OR actively in-progress (progressValue > 0), sorted cleanly
  const profileAchievements = useMemo(() => {
    const visible = achievements.filter((a) => a.unlocked || a.progressValue > 0);
    return visible
      .sort((a, b) => {
        if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
        if (a.unlocked && b.unlocked) {
          const tA = a.unlockedAt ? Date.parse(a.unlockedAt) : 0;
          const tB = b.unlockedAt ? Date.parse(b.unlockedAt) : 0;
          if (tB !== tA) return tB - tA;
          return b.xpReward - a.xpReward;
        }
        return b.progressPct - a.progressPct || a.sortOrder - b.sortOrder;
      })
      .slice(0, 9);
  }, [achievements]);

  const unlockedCount = useMemo(
    () => achievements.filter((a) => a.unlocked).length,
    [achievements]
  );

  const dailyCapPct = Math.min(
    100,
    Math.round(
      (gamificationProfile.dailyWorkoutXpEarned / Math.max(1, gamificationProfile.dailyWorkoutXpCap)) *
        100
    )
  );

  return (
    <div className="space-y-5">
      {/* Compact Header Row with Top-Right Settings Pill */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {accountEmail ? (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#EF233C] text-sm font-extrabold text-white shadow-lg shadow-[#EF233C]/25">
              {initials}
            </div>
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-[#11141B]">
              <SomatraLogo variant="icon" size={28} />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-lg font-extrabold text-white sm:text-xl">
              {displayName}
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1 font-bold text-[#EF233C]">
                <Flame className="h-3.5 w-3.5" />
                {streakDays}d streak
              </span>
              <span>·</span>
              <span className="font-mono-telemetry font-semibold text-white/90">
                Lv.{gamificationProfile.level}
              </span>
              <span>·</span>
              <span className="font-mono-telemetry text-[11px] text-slate-400">
                {gamificationProfile.totalXp.toLocaleString()} total XP
              </span>
            </div>
          </div>
        </div>

        <TactileButton
          type="button"
          onClick={() => navigateTo('20_settings_pro')}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-white/10"
        >
          <Settings className="h-4 w-4 text-slate-300" />
          <span>Settings</span>
        </TactileButton>
      </div>

      {/* League Banner Card */}
      <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#11141B] p-5">
        <div
          className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full blur-3xl"
          style={{ backgroundColor: currentTierMeta.accentHex, opacity: 0.16 }}
        />

        <div className="relative z-10 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border"
                style={{
                  backgroundColor: `${currentTierMeta.accentHex}1F`,
                  borderColor: `${currentTierMeta.accentHex}55`,
                  color: currentTierMeta.accentHex,
                }}
              >
                {currentTierMeta.id === 'Obsidian' ? (
                  <Crown className="h-6 w-6" />
                ) : (
                  <Trophy className="h-6 w-6" />
                )}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#EF233C]">
                    Weekly League
                  </span>
                  <span className="rounded-full border border-white/10 bg-[#0A0C10] px-2 py-0.5 font-mono-telemetry text-[10px] font-semibold text-slate-300">
                    Cohort #{leagueCohort.cohortNumber} · {leagueCohort.memberCount}/
                    {leagueCohort.maxMembers}
                  </span>
                </div>
                <h2 className="mt-0.5 text-xl font-extrabold text-white">
                  {currentTierMeta.displayName} League
                </h2>
                <p className="text-xs text-slate-400">
                  Rank <strong className="text-white">#{myRank}</strong> ·{' '}
                  <span className={`font-semibold ${myZoneLabel.tone}`}>{myZoneLabel.text}</span>
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0A0C10] px-3.5 py-2 text-right">
              <p className="font-mono-telemetry text-lg font-extrabold text-white">
                {gamificationProfile.weeklyXp.toLocaleString()}{' '}
                <span className="text-xs text-[#EF233C]">XP</span>
              </p>
              <p className="text-[10px] text-slate-400">Weekly League XP</p>
            </div>
          </div>

          {/* Daily Anti-Cheese Workout Cap Progress + View All Leagues Button */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-3.5">
            <div className="min-w-[160px] flex-1 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Daily Workout XP Cap</span>
                <span className="font-mono-telemetry font-bold text-white">
                  {gamificationProfile.dailyWorkoutXpEarned.toLocaleString()} /{' '}
                  {gamificationProfile.dailyWorkoutXpCap.toLocaleString()} XP
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.max(4, dailyCapPct)}%` }}
                  transition={SOMATRA_SPRING}
                  className="h-full rounded-full bg-[#EF233C]"
                />
              </div>
            </div>

            <TactileButton
              type="button"
              onClick={() => setShowAllLeagues(true)}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl border border-white/12 bg-[#0A0C10] px-3 py-1.5 text-xs font-bold text-white transition hover:border-[#EF233C]/50 hover:bg-white/5"
            >
              <span>View All Leagues</span>
              <ChevronRight className="h-3.5 w-3.5 text-[#EF233C]" />
            </TactileButton>
          </div>
        </div>
      </div>

      {/* Weekly Leaderboard (League vs Friends + Invite Button) */}
      <div className="rounded-3xl border border-white/10 bg-[#11141B] p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-white">Weekly Leaderboard</h2>
            <p className="text-[11px] text-slate-400">
              Resets Monday 00:00 UTC · Max 100 athletes/league
            </p>
          </div>

          <div className="flex items-center gap-2">
            <TactileButton
              type="button"
              onClick={() => setShowInviteFriends(true)}
              className="relative inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-white/12 bg-[#0A0C10] px-2.5 py-1 text-xs font-bold text-white transition hover:border-[#EF233C]/50"
            >
              <UserPlus className="h-3.5 w-3.5 text-[#EF233C]" />
              <span>+ Invite</span>
              {incomingRequestCount > 0 && (
                <span className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#EF233C] px-1 font-mono-telemetry text-[9px] font-extrabold text-white">
                  {incomingRequestCount}
                </span>
              )}
            </TactileButton>

            <div className="flex rounded-xl border border-white/10 bg-[#0A0C10] p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setLeaderboardScope('league')}
                className={`min-h-[34px] rounded-lg px-3 py-1 transition ${
                  leaderboardScope === 'league'
                    ? 'bg-[#EF233C] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                League
              </button>
              <button
                type="button"
                onClick={() => setLeaderboardScope('friends')}
                className={`min-h-[34px] rounded-lg px-3 py-1 transition ${
                  leaderboardScope === 'friends'
                    ? 'bg-[#EF233C] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Friends
              </button>
            </div>
          </div>
        </div>

        {leaderboardScope === 'friends' && activeMembers.length === 0 ? (
          <div className="rounded-2xl border border-white/8 bg-[#0A0C10] p-6 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EF233C]/15 text-[#EF233C]">
              <Users className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-sm font-extrabold text-white">Train with Friends</h3>
            <p className="mt-1 text-xs text-slate-400">
              Share your friend code <strong className="font-mono-telemetry text-white">{gamificationProfile.friendCode}</strong> or search by @username to compare weekly XP.
            </p>
            <TactileButton
              type="button"
              onClick={() => setShowInviteFriends(true)}
              className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#EF233C] px-4 py-2 text-xs font-extrabold text-white"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Invite Friends</span>
            </TactileButton>
          </div>
        ) : (
          <div className="space-y-2">
            {activeMembers.map((row) => {
              const showPromotionDivider =
                leaderboardScope === 'league' &&
                zoneCutoffs.promoteCutoffRank > 0 &&
                row.rank === zoneCutoffs.promoteCutoffRank;

              const showDemotionDivider =
                leaderboardScope === 'league' &&
                zoneCutoffs.demoteStartRank <= activeMembers.length &&
                row.rank === zoneCutoffs.demoteStartRank - 1;

              const isPromotedSlot =
                leaderboardScope === 'league' &&
                zoneCutoffs.promoteCutoffRank > 0 &&
                row.rank <= zoneCutoffs.promoteCutoffRank;

              const isDemotedSlot =
                leaderboardScope === 'league' && row.rank >= zoneCutoffs.demoteStartRank;

              return (
                <React.Fragment key={row.userId}>
                  <div
                    className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 transition ${
                      row.isCurrentUser
                        ? 'border-[#EF233C]/55 bg-[#EF233C]/12'
                        : 'border-white/6 bg-[#0A0C10]/70'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`w-6 text-center font-mono-telemetry text-xs font-extrabold ${
                          row.rank === 1
                            ? 'text-white'
                            : row.isCurrentUser
                              ? 'text-[#EF233C]'
                              : isPromotedSlot
                                ? 'text-emerald-300'
                                : isDemotedSlot
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                        }`}
                      >
                        #{row.rank}
                      </span>
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold ${
                          row.isCurrentUser
                            ? 'bg-[#EF233C] text-white'
                            : 'bg-white/8 text-slate-200'
                        }`}
                      >
                        {row.initials}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-xs font-bold text-white sm:text-sm">
                            {row.isCurrentUser ? `${row.username} (You)` : row.username}
                          </p>
                          {row.obsidianCrowns > 0 && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded-full bg-[#EF233C]/20 px-1.5 py-0.5 font-mono-telemetry text-[9px] font-extrabold text-[#FF6B7E]"
                              title={`${row.obsidianCrowns} Obsidian Crowns`}
                            >
                              <Crown className="h-2.5 w-2.5" />
                              {row.obsidianCrowns}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400">
                          {row.activeMinutes} active min
                          {leaderboardScope === 'friends' ? ` · ${row.tier}` : ''}
                        </p>
                      </div>
                    </div>

                    <span className="shrink-0 font-mono-telemetry text-xs font-extrabold text-white">
                      {row.weeklyXp.toLocaleString()}{' '}
                      <span className="text-[10px] text-slate-400">XP</span>
                    </span>
                  </div>

                  {/* Promotion Zone Hairline Divider */}
                  {showPromotionDivider && (
                    <div className="flex items-center gap-2 py-1">
                      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-emerald-400/50 to-transparent" />
                      <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-emerald-300">
                        ▲ Promotion Zone (Top {leagueCohort.promotePct}%)
                      </span>
                      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-emerald-400/50 to-transparent" />
                    </div>
                  )}

                  {/* Demotion Zone Hairline Divider */}
                  {showDemotionDivider && (
                    <div className="flex items-center gap-2 py-1">
                      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[#EF233C]/55 to-transparent" />
                      <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#EF233C]">
                        ▼ Demotion Zone (Bottom {leagueCohort.demotePct}%)
                      </span>
                      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[#EF233C]/55 to-transparent" />
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>

      {/* Achievements & Badges Grid (Only Unlocked + Actively In-Progress on Profile) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-white">Achievements &amp; Badges</h2>
            <p className="font-mono-telemetry text-[11px] text-slate-400">
              {unlockedCount} / {achievements.length} Unlocked · Active &amp; Earned
            </p>
          </div>
          <TactileButton
            type="button"
            onClick={() => setShowAllAchievements(true)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-white/12 bg-[#11141B] px-3 py-1 text-xs font-bold text-white transition hover:border-[#EF233C]/50"
          >
            <span>View All</span>
            <ChevronRight className="h-3.5 w-3.5 text-[#EF233C]" />
          </TactileButton>
        </div>

        {profileAchievements.length === 0 ? (
          <div className="rounded-2xl border border-white/8 bg-[#11141B] p-6 text-center">
            <p className="text-sm font-bold text-white">No badges earned yet</p>
            <p className="mt-1 text-xs text-slate-400">
              Complete your first workout to unlock First Spark (+50 XP) and start tracking badges.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            {profileAchievements.map((badge) => (
              <AchievementBadgeCard key={badge.id} achievement={badge} compact />
            ))}
          </div>
        )}
      </div>

      {/* Modals */}
      <ViewAllLeaguesModal
        open={showAllLeagues}
        onClose={() => setShowAllLeagues(false)}
        currentTier={gamificationProfile.currentTier}
        obsidianCrowns={gamificationProfile.obsidianCrowns}
      />

      <InviteFriendsModal
        open={showInviteFriends}
        onClose={() => setShowInviteFriends(false)}
        friendCode={gamificationProfile.friendCode}
        username={displayName}
        friendRequests={friendRequests}
        onSendInvite={sendFriendInvite}
        onRespondRequest={respondToFriendInvite}
      />

      <AllAchievementsModal
        open={showAllAchievements}
        onClose={() => setShowAllAchievements(false)}
        achievements={achievements}
      />
    </div>
  );
};

/**
 * SCREEN 20: Full Settings View (Wearables, Fitness Goals, Privacy/Account, Custom Server & Pro)
 */
const GOAL_OPTIONS: Array<{ id: FitnessGoalId; label: string }> = [
  { id: 'strength', label: 'Strength & Hypertrophy' },
  { id: 'hiit', label: 'HIIT & Conditioning' },
  { id: 'mobility', label: 'Yoga & Mobility' },
  { id: 'better_sleep', label: 'Better Sleep' },
  { id: 'heart_health', label: 'Heart & HRV Health' },
];

export const Screen20SettingsPro: React.FC = () => {
  const {
    accountEmail,
    session,
    isDemoMode,
    isWearableConnected,
    hasTelemetry,
    activeWearableId,
    disconnectWearable,
    healthConnectAvailable,
    healthConnectSyncing,
    healthConnectLastSyncedAt,
    healthConnectStatusMessage,
    syncHealthConnect,
    bleHrState,
    isBleSavedConnected,
    bleSavedDeviceName,
    connectBleHrSensor,
    disconnectBleHrSensor,
    selectedGoals,
    toggleGoal,
    morningBriefPreferences,
    updateMorningBriefPreferences,
    workoutLogs,
    sleepTelemetry,
    vitalsTelemetry,
    dailyWellness,
    customServerConfig,
    setCustomServerSheetOpen,
    isDevMode,
    setDevMode,
    isPro,
    openProPaywall,
    navigateTo,
    signOutAccount,
    deleteAccount,
  } = useSomatra();

  const entitlement = useEntitlementDetails('pro');
  const isSelfHosted = isSelfHostedCustomServerActive();
  const healthCopy = getNativeHealthPlatformCopy();
  const legalUrls = resolveLegalUrls();

  const [qrResult, setQrResult] = useState<QrSignInSessionResult | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [exportedMsg, setExportedMsg] = useState<string | null>(null);
  const [wearableSetupOpen, setWearableSetupOpen] = useState(false);
  const [wearableConnectedNotice, setWearableConnectedNotice] = useState<string | null>(null);
  const [manualSyncFeedback, setManualSyncFeedback] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [privacySheetOpen, setPrivacySheetOpen] = useState(false);

  const handleConfirmDeleteAccount = async () => {
    if (deletingAccount) return;
    setDeletingAccount(true);
    setDeleteError(null);
    try {
      const res = await deleteAccount();
      if (res.ok) {
        setDeleteConfirmOpen(false);
      } else {
        setDeleteError(res.error ?? 'Unable to delete your account right now.');
      }
    } finally {
      setDeletingAccount(false);
    }
  };

  const isBleLiveConnected = bleHrState.status === 'connected';
  const isBleLinked = isBleLiveConnected || isBleSavedConnected;
  const isHealthConnectLinked = isDemoMode ? hasTelemetry : isWearableConnected;
  const hasAnyConnectedWearable = isHealthConnectLinked || isBleLinked;

  const handleSyncConnectedWearable = async () => {
    if (healthConnectAvailable) {
      await syncHealthConnect({
        wearableProvider: 'health_connect',
        requestPermissionsIfNeeded: true,
      });
      return;
    }
    setManualSyncFeedback(true);
    globalThis.setTimeout(() => setManualSyncFeedback(false), 1800);
  };

  const formattedLastSynced = useMemo(() => {
    const relative = formatRelativeSyncTime(healthConnectLastSyncedAt);
    if (relative) return `Synced ${relative}`;
    return isDemoMode ? 'Synced just now' : 'Ready to sync';
  }, [healthConnectLastSyncedAt, isDemoMode]);

  const handleExportJson = async () => {
    const fileName = `somatra-health-export-${new Date().toISOString().slice(0, 10)}.json`;
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'Somatra',
      activeWearable: getWearableProviderMeta(activeWearableId),
      workoutLogs,
      sleepTelemetry,
      vitalsTelemetry,
      dailyWellness,
    };
    const jsonText = JSON.stringify(payload, null, 2);

    if (isNativeCapacitorApp()) {
      try {
        const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
          import('@capacitor/filesystem'),
          import('@capacitor/share'),
        ]);
        const written = await Filesystem.writeFile({
          path: fileName,
          data: jsonText,
          directory: Directory.Cache,
          encoding: Encoding.UTF8,
        });
        await Share.share({
          title: 'Somatra Health Export',
          text: 'Your exported Somatra health & workout archive.',
          url: written.uri,
          dialogTitle: 'Export Somatra Health Data',
        });
        setExportedMsg('Prepared health & workout JSON archive for sharing.');
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/cancel/i.test(msg)) {
          return;
        }
        setExportedMsg('Unable to export archive on this device. Please try again.');
        return;
      }
    }

    const blob = new Blob([jsonText], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
    setExportedMsg('Downloaded complete health & workout JSON archive.');
  };

  const handleGenerateQr = async () => {
    setQrError(null);
    try {
      const qr = await createQrSignInSession({ ttlSeconds: 300 });
      setQrResult(qr);
    } catch (err) {
      setQrError(
        err instanceof Error
          ? err.message
          : 'Sign in to an active Supabase session first to generate a Quick Phone QR.'
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Bar with Back to Profile */}
      <div className="flex items-center gap-3">
        <TactileButton
          type="button"
          onClick={() => navigateTo('19_profile_wearables')}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl somatra-card px-3 py-2 text-xs font-bold text-slate-300 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" />
          <span>Back</span>
        </TactileButton>
        <div>
          <h1 className="text-xl font-extrabold text-white sm:text-2xl">Settings</h1>
          <p className="text-xs text-slate-400">
            {import.meta.env.DEV
              ? 'Wearables, goals, privacy & server preferences'
              : 'Wearables, goals & privacy preferences'}
          </p>
        </div>
      </div>

      {/* Connected Wearables (Only Connected Devices + '+' Setup Trigger) */}
      <div className="space-y-3 rounded-3xl border border-white/10 bg-[#11141B] p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-white">Connected Wearables</h2>
            <p className="text-xs text-slate-400">
              {isDemoMode
                ? 'Demo Mode · active preview device'
                : hasAnyConnectedWearable
                  ? 'Active devices syncing health & workout biometrics'
                  : 'Link a watch, ring, or heart-rate sensor'}
            </p>
          </div>
          <TactileButton
            type="button"
            onClick={() => setWearableSetupOpen(true)}
            aria-label="Connect wearable"
            title="Connect wearable"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/8 text-white transition hover:border-white/25 hover:bg-white/14"
          >
            <Plus className="h-4.5 w-4.5 text-[#00F5A0]" />
          </TactileButton>
        </div>

        {hasAnyConnectedWearable ? (
          <div className="space-y-2.5">
            {isHealthConnectLinked && (
              <div className="rounded-2xl border border-[#EF233C]/40 bg-[#EF233C]/[0.07] p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EF233C]/15 text-[#EF233C] ring-1 ring-[#EF233C]/30">
                      <Activity className="h-4.5 w-4.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate text-sm font-bold text-white">
                          {healthCopy.fullName}
                        </h3>
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#00F5A0]/15 px-2 py-0.5 text-[10px] font-bold text-[#00F5A0] ring-1 ring-[#00F5A0]/30">
                          <span className="h-1.5 w-1.5 rounded-full bg-[#00F5A0]" />
                          {isDemoMode ? 'Demo Active' : 'Connected'}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-slate-400">
                        Daily Health &amp; Sleep · {formattedLastSynced}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-2.5">
                  <span className="text-[11px] font-medium text-slate-400">
                    Sleep, HRV, SpO2, steps &amp; workouts
                  </span>

                  <div className="flex items-center gap-2">
                    <TactileButton
                      type="button"
                      disabled={healthConnectSyncing}
                      onClick={() => void handleSyncConnectedWearable()}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-white/8 px-3 py-1.5 text-[11px] font-bold text-slate-200 ring-1 ring-white/10 transition hover:bg-white/14 hover:text-white disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${healthConnectSyncing ? 'animate-spin' : ''}`}
                      />
                      {healthConnectSyncing
                        ? 'Syncing…'
                        : manualSyncFeedback
                          ? 'Synced'
                          : 'Sync'}
                    </TactileButton>

                    {!isDemoMode && isWearableConnected && (
                      <TactileButton
                        type="button"
                        onClick={disconnectWearable}
                        className="inline-flex min-h-[34px] items-center rounded-xl bg-[#EF233C]/15 px-3 py-1.5 text-[11px] font-bold text-[#EF233C] ring-1 ring-[#EF233C]/35 transition hover:bg-[#EF233C]/25"
                      >
                        Disconnect
                      </TactileButton>
                    )}
                  </div>
                </div>

                {healthConnectStatusMessage && (
                  <p className="mt-2 text-[11px] text-slate-400">{healthConnectStatusMessage}</p>
                )}
              </div>
            )}

            {isBleLinked && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0A0C10]/70 p-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#00F5A0]/12 text-[#00F5A0] ring-1 ring-[#00F5A0]/25">
                    <Bluetooth className="h-4.5 w-4.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-sm font-bold text-white">
                        {bleHrState.deviceName ??
                          bleSavedDeviceName ??
                          'Bluetooth HR Monitor (BLE)'}
                      </h3>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isBleLiveConnected
                            ? 'bg-[#00F5A0]/15 text-[#00F5A0]'
                            : 'bg-white/10 text-slate-300'
                        }`}
                      >
                        {isBleLiveConnected ? 'Live BLE' : 'Paired BLE'}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono-telemetry text-[11px] text-slate-400">
                      {isBleLiveConnected && bleHrState.liveBpm !== null
                        ? `${bleHrState.liveBpm} bpm · Live HR zones`
                        : 'BLE Heart Rate Monitor (0x180D)'}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {!isBleLiveConnected && (
                    <TactileButton
                      type="button"
                      onClick={() => void connectBleHrSensor()}
                      className="inline-flex min-h-[34px] items-center rounded-xl bg-white/8 px-3 py-1.5 text-[11px] font-bold text-slate-200 ring-1 ring-white/10 hover:bg-white/14"
                    >
                      Reconnect
                    </TactileButton>
                  )}
                  <TactileButton
                    type="button"
                    onClick={() => void disconnectBleHrSensor()}
                    className="inline-flex min-h-[34px] shrink-0 items-center rounded-xl bg-[#EF233C]/15 px-3 py-1.5 text-[11px] font-bold text-[#EF233C] ring-1 ring-[#EF233C]/35"
                  >
                    Disconnect
                  </TactileButton>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-2xl border border-dashed border-white/12 bg-[#0A0C10]/60 px-4 py-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-slate-400">
              <Watch className="h-4 w-4" />
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              No integration linked — tap <strong className="text-white">+</strong> to connect{' '}
              {healthCopy.fullName} or a Bluetooth HR monitor.
            </p>
          </div>
        )}
        {wearableConnectedNotice && (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-500/12 px-3 py-2 text-xs font-semibold text-emerald-200 ring-1 ring-emerald-500/30">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#00F5A0]" />
            <span>{wearableConnectedNotice}</span>
          </div>
        )}
      </div>

      {/* Wearable & Sensor Integrations Modal Sheet */}
      <GlassBottomSheet
        open={wearableSetupOpen}
        onClose={() => setWearableSetupOpen(false)}
        title="Connect Health & Sensors"
        subtitle={`Link ${healthCopy.fullName}, a Bluetooth HR monitor, or both at the same time`}
        maxWidthClass="max-w-xl"
        bodyScrollMode="custom"
      >
        <WearablePicker
          scrollableList
          onConnected={(_integration, label) => {
            setWearableSetupOpen(false);
            setWearableConnectedNotice(`Connected ${label}.`);
            globalThis.setTimeout(() => setWearableConnectedNotice(null), 3500);
          }}
        />
      </GlassBottomSheet>

      {/* Fitness Goals */}
      <div className="space-y-3 rounded-3xl border border-white/10 bg-[#11141B] p-5">
        <div>
          <h2 className="text-sm font-extrabold text-white">Fitness Goals</h2>
          <p className="text-xs text-slate-400">
            Personalizes your Daily Curated Session and recovery recommendations.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {GOAL_OPTIONS.map((goal) => {
            const active = selectedGoals.includes(goal.id);
            return (
              <TactileButton
                key={goal.id}
                type="button"
                onClick={() => toggleGoal(goal.id)}
                className={`min-h-[40px] rounded-full border px-3.5 py-2 text-xs font-bold transition ${
                  active
                    ? 'border-[#EF233C] bg-[#EF233C]/15 text-white'
                    : 'border-white/10 bg-[#0A0C10] text-slate-400 hover:text-white'
                }`}
              >
                {goal.label}
              </TactileButton>
            );
          })}
        </div>
      </div>

      {/* Morning Readiness Brief Preferences */}
      <div className="space-y-3 rounded-3xl border border-white/10 bg-[#11141B] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#00F5A0]/12 text-[#00F5A0] ring-1 ring-[#00F5A0]/25">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-extrabold text-white">Morning Readiness Brief</h2>
                {!isPro && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EF233C]/15 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#EF233C] ring-1 ring-[#EF233C]/35">
                    <Crown className="h-2.5 w-2.5 shrink-0" />
                    PRO
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-400">
                Control automatic once-a-day brief generation when your sleep syncs or is logged.
              </p>
            </div>
          </div>

          {!isPro && (
            <TactileButton
              type="button"
              onClick={() => openProPaywall('AI Morning Readiness Brief')}
              className="rounded-full bg-[#EF233C]/15 px-3 py-1.5 text-[11px] font-extrabold text-[#EF233C] ring-1 ring-[#EF233C]/35 transition hover:bg-[#EF233C]/25"
            >
              Unlock with Pro
            </TactileButton>
          )}
        </div>

        {isPro && (
          <div className="space-y-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={morningBriefPreferences.enabled}
              onClick={() =>
                updateMorningBriefPreferences({ enabled: !morningBriefPreferences.enabled })
              }
              className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0A0C10]/75 px-4 py-3 text-left transition hover:border-white/15"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-white sm:text-sm">Auto-generate on sleep sync</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                  Automatically create today&apos;s brief as soon as wearable or manual sleep is saved.
                </p>
              </div>
              <span
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 ${
                  morningBriefPreferences.enabled ? 'bg-[#EF233C]' : 'bg-[#1E2430]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                    morningBriefPreferences.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            {!healthCopy.isIos && (
              <button
                type="button"
                role="switch"
                aria-checked={morningBriefPreferences.notifyWhenReady}
                onClick={() =>
                  updateMorningBriefPreferences({
                    notifyWhenReady: !morningBriefPreferences.notifyWhenReady,
                  })
                }
                className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0A0C10]/75 px-4 py-3 text-left transition hover:border-white/15"
              >
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1.5 text-xs font-bold text-white sm:text-sm">
                    <Bell className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                    Notify when brief is ready
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                    Opt in to receive a notification once your morning brief finishes generating.
                  </p>
                </div>
                <span
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 ${
                    morningBriefPreferences.notifyWhenReady ? 'bg-[#EF233C]' : 'bg-[#1E2430]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                      morningBriefPreferences.notifyWhenReady ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Account, Baseline & Privacy */}
      <div className="space-y-3 rounded-3xl border border-white/10 bg-[#11141B] p-5">
        <div>
          <h2 className="text-sm font-extrabold text-white">Account &amp; Privacy</h2>
          <p className="text-xs text-slate-400">
            {accountEmail ?? 'Local Demo Mode'} ·{' '}
            {session ? 'RLS Cloud Sync Active' : 'Connect account anytime'}
          </p>
        </div>

        <div className={session ? 'grid grid-cols-3 gap-2' : 'grid grid-cols-2 gap-2'}>
          <TactileButton
            type="button"
            onClick={() => void handleExportJson()}
            className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-white/8 px-2 py-2.5 text-xs font-bold text-white transition hover:bg-white/14"
          >
            <Download className="h-3.5 w-3.5 shrink-0 text-slate-300" />
            <span>Export JSON</span>
          </TactileButton>

          {session ? (
            <>
              <TactileButton
                type="button"
                onClick={handleGenerateQr}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-white/8 px-2 py-2.5 text-xs font-bold text-white transition hover:bg-white/14"
              >
                <QrCode className="h-3.5 w-3.5 shrink-0" />
                <span>Phone QR</span>
              </TactileButton>
              <TactileButton
                type="button"
                onClick={() => void signOutAccount()}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#EF233C]/15 px-2 py-2.5 text-xs font-bold text-[#EF233C] transition hover:bg-[#EF233C]/25"
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                <span>Sign Out</span>
              </TactileButton>
            </>
          ) : (
            <TactileButton
              type="button"
              onClick={() => navigateTo('01_welcome')}
              className="inline-flex min-h-[40px] w-full items-center justify-center whitespace-nowrap rounded-xl bg-white px-2 py-2.5 text-xs font-extrabold text-[#0A0C10]"
            >
              Sign In
            </TactileButton>
          )}
        </div>

        {exportedMsg && (
          <div className="rounded-xl bg-white/8 px-3.5 py-2.5 text-xs text-white">
            {exportedMsg}
          </div>
        )}
        {qrError && (
          <div className="rounded-xl bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-200">
            {qrError}
          </div>
        )}
        {qrResult && (
          <div className="flex flex-col items-center rounded-2xl bg-[#0A0C10] p-4 text-center">
            <div className="rounded-2xl bg-white p-3">
              <QRCodeSVG value={qrResult.qrPayload} size={148} />
            </div>
            <p className="mt-2 text-xs font-bold text-white">Encrypted Ecosystem QR</p>
            <p className="text-[11px] text-slate-400">Expires at {qrResult.expiresAt}</p>
          </div>
        )}

        {session && (
          <div className="border-t border-white/8 pt-3">
            <TactileButton
              type="button"
              onClick={() => {
                setDeleteError(null);
                setDeleteConfirmOpen(true);
              }}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#EF233C]/35 bg-[#EF233C]/10 px-4 py-2.5 text-xs font-bold text-[#FF6B7B] transition hover:border-[#EF233C]/60 hover:bg-[#EF233C]/18 hover:text-white"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span>Delete Account</span>
            </TactileButton>
          </div>
        )}
      </div>

      {/* Permanent Account Deletion Confirmation Sheet (App Store Guideline 5.1.1(v)) */}
      <GlassBottomSheet
        open={deleteConfirmOpen}
        onClose={() => {
          if (!deletingAccount) {
            setDeleteConfirmOpen(false);
            setDeleteError(null);
          }
        }}
        title="Delete Account Permanently?"
        subtitle="This action cannot be undone"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border border-[#EF233C]/35 bg-[#EF233C]/10 p-4">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#EF233C]" />
            <div className="space-y-1.5 text-xs leading-relaxed text-slate-200">
              <p className="font-bold text-white">
                Deleting your account permanently erases all of your Somatra data:
              </p>
              <ul className="list-disc space-y-1 pl-4 text-slate-300">
                <li>Your account profile ({accountEmail ?? 'signed-in account'}) and login credentials</li>
                <li>Synced workouts, sleep sessions, HRV &amp; vitals history, and daily briefs</li>
                <li>Saved playlists, custom sessions, connected wearables, and league progress</li>
              </ul>
              <p className="pt-1 text-[11px] text-slate-400">
                If you have an active Somatra Pro subscription, please cancel it separately in{' '}
                {healthCopy.isIos
                  ? 'your Apple Account subscription settings'
                  : 'your Google Play subscription settings'}{' '}
                to prevent future renewals.
              </p>
            </div>
          </div>

          {deleteError && (
            <div
              role="alert"
              className="rounded-xl border border-[#EF233C]/40 bg-[#EF233C]/15 px-3.5 py-2.5 text-xs font-medium text-rose-100"
            >
              {deleteError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <TactileButton
              type="button"
              disabled={deletingAccount}
              onClick={() => {
                setDeleteConfirmOpen(false);
                setDeleteError(null);
              }}
              className="min-h-[46px] rounded-xl border border-white/12 bg-white/8 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-white/14 disabled:opacity-50"
            >
              Cancel
            </TactileButton>
            <TactileButton
              type="button"
              disabled={deletingAccount}
              onClick={() => void handleConfirmDeleteAccount()}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#EF233C] px-4 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-[#EF233C]/30 transition hover:bg-[#DC1D34] disabled:opacity-60"
            >
              {deletingAccount ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Deleting…</span>
                </>
              ) : (
                <>
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Permanently</span>
                </>
              )}
            </TactileButton>
          </div>
        </div>
      </GlassBottomSheet>

      {/* Custom Server / Self-Hosted Mode (DEV only for v1 Play Store launch) */}
      {import.meta.env.DEV && (
        <div className="rounded-3xl border border-white/10 bg-[#11141B] p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/8 text-white">
                {isSelfHosted ? <Server className="h-5 w-5" /> : <Cloud className="h-5 w-5" />}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-extrabold text-white">
                    {isSelfHosted ? 'Self-Hosted Server Active' : 'Official Power of Simple Cloud'}
                  </h3>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-300">
                    {isSelfHosted ? 'Self-Hosted' : 'Cloud'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  {isSelfHosted
                    ? `Connected to ${customServerConfig.customSupabaseUrl}`
                    : 'Point Somatra to your own Supabase instance anytime.'}
                </p>
              </div>
            </div>

            <TactileButton
              type="button"
              onClick={() => setCustomServerSheetOpen(true)}
              className="min-h-[42px] rounded-xl bg-white px-4 py-2 text-xs font-extrabold text-[#0A0C10]"
            >
              Configure Server
            </TactileButton>
          </div>
        </div>
      )}

      {/* Somatra Pro Card */}
      <div className="rounded-3xl border border-white/10 bg-[#11141B] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#EF233C]/15 px-3 py-1 text-[11px] font-extrabold text-[#EF233C]">
              <Crown className="h-3.5 w-3.5" />
              {isPro ? 'Somatra Pro Active' : 'Somatra Pro'}
            </div>
            <h2 className="text-base font-extrabold text-white">
              {import.meta.env.DEV && entitlement.reason === 'self_hosted_bypass'
                ? 'Unlocked via Self-Hosted Server'
                : isPro
                  ? 'Full Biometrics & Live Telemetry Unlocked'
                  : 'Unlock Full Biometrics & Live Telemetry'}
            </h2>
            <p className="max-w-xl text-xs leading-relaxed text-slate-400">
              Guided YouTube workouts, freestyle GPS tracking, manual sleep logs, leagues &amp;
              achievements are always free. Pro unlocks sleep stages, {healthCopy.shortName} sync,
              and live BLE heart rate zones.
            </p>
          </div>

          {import.meta.env.DEV && entitlement.reason === 'self_hosted_bypass' ? (
            <div className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-bold text-white">
              <ShieldCheck className="h-4 w-4 text-[#EF233C]" />
              Self-Host Bypass Active
            </div>
          ) : isPro ? (
            <div className="flex flex-wrap items-center gap-2">
              <TactileButton
                type="button"
                onClick={() => void openManageSubscriptions()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/8 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/14"
              >
                Manage Subscription
              </TactileButton>
              {import.meta.env.DEV && !isNativePurchasesPlatform() && (
                <TactileButton
                  type="button"
                  onClick={() => setLocalProSubscriptionFlag(false)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#0A0C10] px-3.5 py-2 text-xs font-bold text-slate-300 hover:text-white"
                >
                  Reset Free Tier
                </TactileButton>
              )}
            </div>
          ) : (
            <TactileButton
              type="button"
              onClick={() => openProPaywall()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#EF233C] px-4 py-2 text-xs font-extrabold text-white shadow-md shadow-[#EF233C]/30"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Upgrade to Pro
            </TactileButton>
          )}
        </div>
      </div>

      {/* Wellness Disclaimer & Legal (App Store Guideline 1.4.1 & 3.1.2) */}
      <div className="space-y-3 rounded-3xl border border-white/10 bg-[#11141B] p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-slate-300 ring-1 ring-white/10">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-extrabold text-white">Wellness Disclaimer &amp; Legal</h2>
            <p className="text-xs leading-relaxed text-slate-400">
              Somatra is designed strictly for general fitness, sleep, and wellness tracking.
              Readiness scores, heart-rate zones, and recovery briefs are not medical advice and
              must not be used to diagnose, treat, cure, or prevent any medical condition. Always
              consult a qualified healthcare professional before making medical or training
              decisions.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-white/8 pt-3 text-xs text-slate-300">
          <button
            type="button"
            onClick={() => void openExternalUrl(legalUrls.termsUrl)}
            className="font-semibold underline-offset-2 transition hover:text-white hover:underline"
          >
            Terms of Use (EULA)
          </button>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <button
            type="button"
            onClick={() => {
              if (legalUrls.privacyPolicyUrl) {
                void openExternalUrl(legalUrls.privacyPolicyUrl);
              } else if (!isNativeCapacitorApp()) {
                void openExternalUrl('/privacypolicy.html');
              } else {
                setPrivacySheetOpen(true);
              }
            }}
            className="font-semibold underline-offset-2 transition hover:text-white hover:underline"
          >
            Privacy Policy
          </button>
        </div>
      </div>

      <GlassBottomSheet
        open={privacySheetOpen}
        onClose={() => setPrivacySheetOpen(false)}
        title="Health Data & Privacy Policy"
        subtitle={`How Somatra protects your ${healthCopy.fullName} & account data`}
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-3 text-xs leading-relaxed text-slate-300">
          <p>
            Somatra reads only the {healthCopy.fullName} metrics you explicitly authorize (sleep
            stages, heart rate, resting heart rate, HRV, SpO2, respiratory rate, VO2 Max, steps,
            calories, and workouts) to power recovery and training insights.
          </p>
          <p>
            Synced data is stored strictly in your authenticated account protected by Row Level
            Security. Somatra never sells health data or uses it for advertising.
          </p>
          <p className="text-slate-400">
            Manage permissions anytime in{' '}
            {healthCopy.isIos
              ? 'iOS Settings → Health → Data Access & Devices → Somatra'
              : 'Android Settings → Health Connect → App permissions → Somatra'}
            , or permanently erase your account via Settings → Account &amp; Privacy → Delete
            Account.
          </p>
        </div>
      </GlassBottomSheet>

      {/* Launch Intro & Developer Mode (DEV only) */}
      {import.meta.env.DEV && (
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#11141B] p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0A0C10] ring-1 ring-white/10">
                <SomatraLogo variant="icon" size={24} />
              </div>
              <div>
                <h3 className="text-xs font-bold text-white">Launch Intro</h3>
                <p className="text-[11px] text-slate-400">Replay Somatra splash</p>
              </div>
            </div>
            <TactileButton
              type="button"
              onClick={triggerSomatraSplashReplay}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white/8 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/14"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#EF233C]" />
              Replay
            </TactileButton>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#11141B] p-4">
            <div>
              <h3 className="text-xs font-bold text-white">Developer Mode</h3>
              <p className="text-[11px] text-slate-400">Show flow switcher in header</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isDevMode}
              onClick={() => setDevMode(!isDevMode)}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition ${
                isDevMode
                  ? 'border-[#EF233C]/60 bg-[#EF233C]'
                  : 'border-white/15 bg-[#0A0C10]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                  isDevMode ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
