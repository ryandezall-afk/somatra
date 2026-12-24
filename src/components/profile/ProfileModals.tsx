import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Search,
  Share2,
  Shield,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  buildInviteShareUrl,
  LEAGUE_TIERS_CATALOG,
  searchAthletes,
  type AchievementCategory,
  type AchievementItem,
  type AthleteSearchResult,
  type FriendRequestItem,
  type LeagueTierId,
} from '../../services/gamificationService';
import { GlassBottomSheet, TactileButton } from '../motion/MotionPrimitives';
import { AchievementBadgeCard } from './AchievementBadgeCard';

// ============================================================================
// 1. VIEW ALL LEAGUES MODAL
// ============================================================================

export const ViewAllLeaguesModal: React.FC<{
  open: boolean;
  onClose: () => void;
  currentTier: LeagueTierId;
  obsidianCrowns: number;
}> = ({ open, onClose, currentTier, obsidianCrowns }) => {
  const currentOrder =
    LEAGUE_TIERS_CATALOG.find((t) => t.id === currentTier)?.sortOrder ?? 1;

  return (
    <GlassBottomSheet
      open={open}
      onClose={onClose}
      title="Somatra Leagues"
      subtitle="5 weekly divisions · Max 100 athletes per league · Resets Monday 00:00 UTC"
    >
      <div className="space-y-3 pb-2">
        {LEAGUE_TIERS_CATALOG.map((tier) => {
          const isCurrent = tier.id === currentTier;
          const isHigher = tier.sortOrder > currentOrder;
          const isObsidian = tier.id === 'Obsidian';

          return (
            <div
              key={tier.id}
              className={`relative overflow-hidden rounded-2xl border p-4 transition ${
                isCurrent
                  ? 'border-[#EF233C]/60 bg-[#11141B] shadow-[0_0_24px_rgba(239,35,60,0.16)]'
                  : isHigher
                    ? 'border-white/10 bg-[#0D1016]/90'
                    : 'border-white/8 bg-[#11141B]/75'
              }`}
            >
              <div
                className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full blur-2xl"
                style={{
                  backgroundColor: tier.accentHex,
                  opacity: isCurrent ? 0.22 : isHigher ? 0.1 : 0.12,
                }}
              />

              <div className="relative z-10 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border"
                    style={{
                      backgroundColor: `${tier.accentHex}1A`,
                      borderColor: `${tier.accentHex}55`,
                      color: tier.accentHex,
                    }}
                  >
                    {isObsidian ? (
                      <Crown className="h-5 w-5" />
                    ) : (
                      <Trophy className="h-5 w-5" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-extrabold text-white">
                        {tier.displayName} League
                      </h3>
                      {isCurrent && (
                        <span className="rounded-full bg-[#EF233C] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                          Current League
                        </span>
                      )}
                      {isHigher && (
                        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                          Milestone
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      {tier.description}
                    </p>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                      <span className="inline-flex items-center gap-1 rounded-lg border border-white/8 bg-[#0A0C10] px-2 py-1 text-slate-300">
                        <Users className="h-3 w-3 text-slate-400" />
                        {tier.maxCohortSize} athletes/league
                      </span>
                      {tier.promotePct > 0 ? (
                        <span className="rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2 py-1 text-emerald-300">
                          Top {tier.promotePct}% Promote
                        </span>
                      ) : (
                        <span className="rounded-lg border border-[#EF233C]/35 bg-[#EF233C]/15 px-2 py-1 text-[#FF6B7E]">
                          Top 10 Obsidian Crown{obsidianCrowns > 0 ? ` (${obsidianCrowns} earned)` : ''}
                        </span>
                      )}
                      {tier.demotePct > 0 ? (
                        <span className="rounded-lg border border-[#EF233C]/25 bg-[#EF233C]/10 px-2 py-1 text-rose-300">
                          Bottom {tier.demotePct}% Demote
                        </span>
                      ) : (
                        <span className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-slate-300">
                          No Demotion
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <span className="shrink-0 font-mono-telemetry text-xs font-extrabold text-slate-500">
                  0{tier.sortOrder}
                </span>
              </div>
            </div>
          );
        })}

        <div className="rounded-2xl border border-white/8 bg-[#0A0C10] p-3.5 text-[11px] text-slate-400">
          <div className="flex items-center gap-2 font-bold text-white">
            <Shield className="h-3.5 w-3.5 text-[#EF233C]" />
            Fair Play Guardrails
          </div>
          <p className="mt-1 leading-relaxed">
            Workouts earn 5 XP/min (capped at 450 XP/workout) plus completion, HR zone, and streak
            bonuses, capped at 1,000 workout XP/day. Achievement unlocks always award full bonus XP.
          </p>
        </div>
      </div>
    </GlassBottomSheet>
  );
};

// ============================================================================
// 2. INVITE FRIENDS MODAL
// ============================================================================

export const InviteFriendsModal: React.FC<{
  open: boolean;
  onClose: () => void;
  friendCode: string;
  username: string;
  friendRequests: FriendRequestItem[];
  onSendInvite: (target: AthleteSearchResult) => Promise<{ ok: boolean; message: string }>;
  onRespondRequest: (request: FriendRequestItem, action: 'accept' | 'decline') => Promise<boolean>;
}> = ({
  open,
  onClose,
  friendCode,
  username,
  friendRequests,
  onSendInvite,
  onRespondRequest,
}) => {
  const [copiedTarget, setCopiedTarget] = useState<'code' | 'link' | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<AthleteSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({});

  const inviteUrl = buildInviteShareUrl(friendCode);
  const incomingRequests = friendRequests.filter((r) => r.direction === 'incoming');
  const outgoingRequests = friendRequests.filter((r) => r.direction === 'outgoing');

  const copyText = async (text: string, which: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for restricted clipboard contexts
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopiedTarget(which);
    window.setTimeout(() => setCopiedTarget(null), 2200);
  };

  const handleNativeShare = async () => {
    const shareData = {
      title: 'Train with me on Somatra',
      text: `Add me (@${username}) on Somatra using friend code ${friendCode}!`,
      url: inviteUrl,
    };
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // User cancelled or share failed -> fallback to copy
      }
    }
    await copyText(inviteUrl, 'link');
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) return;
    setIsSearching(true);
    setFeedbackMsg(null);
    try {
      const results = await searchAthletes(trimmed);
      setSearchResults(results);
      setHasSearched(true);
    } finally {
      setIsSearching(false);
    }
  };

  const handleSend = async (athlete: AthleteSearchResult) => {
    const res = await onSendInvite(athlete);
    setFeedbackMsg(res.message);
    if (res.ok) {
      setSentIds((prev) => ({ ...prev, [athlete.userId]: true }));
    }
  };

  return (
    <GlassBottomSheet
      open={open}
      onClose={onClose}
      title="Invite Friends"
      subtitle="Compete weekly on the Friends leaderboard & unlock Social Butterfly (+100 XP)"
    >
      <div className="space-y-5 pb-2">
        {/* Shareable Friend Code & Invite Link Card */}
        <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#EF233C]">
                Your Friend Code
              </span>
              <p className="mt-0.5 font-mono-telemetry text-xl font-extrabold tracking-wider text-white">
                {friendCode}
              </p>
            </div>
            <TactileButton
              type="button"
              onClick={() => void copyText(friendCode, 'code')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/12 bg-[#0A0C10] px-3.5 py-2 text-xs font-bold text-white hover:border-white/25"
            >
              {copiedTarget === 'code' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-slate-300" />
                  <span>Copy Code</span>
                </>
              )}
            </TactileButton>
          </div>

          <div className="mt-3 flex items-center gap-2 rounded-xl border border-white/8 bg-[#0A0C10] px-3 py-2">
            <span className="min-w-0 flex-1 truncate font-mono-telemetry text-[11px] text-slate-300">
              {inviteUrl}
            </span>
            <button
              type="button"
              onClick={() => void copyText(inviteUrl, 'link')}
              className="shrink-0 text-[11px] font-bold text-[#EF233C] hover:underline"
            >
              {copiedTarget === 'link' ? 'Copied!' : 'Copy Link'}
            </button>
          </div>

          <TactileButton
            type="button"
            onClick={() => void handleNativeShare()}
            className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#EF233C] px-4 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-[#EF233C]/20"
          >
            <Share2 className="h-4 w-4" />
            <span>Share Invite Link</span>
          </TactileButton>
        </div>

        {/* Add by Username or Friend Code */}
        <div className="space-y-2.5">
          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-300">
            Add by @username or Friend Code
          </label>
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="e.g. @priya_nair or SMT-7319"
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0A0C10] py-2.5 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-[#EF233C] focus:outline-none"
              />
            </div>
            <TactileButton
              type="submit"
              disabled={searchQuery.trim().length < 2 || isSearching}
              className="min-h-[44px] shrink-0 rounded-xl border border-white/12 bg-white/8 px-4 text-xs font-extrabold text-white hover:bg-white/14 disabled:opacity-40"
            >
              {isSearching ? 'Searching...' : 'Find'}
            </TactileButton>
          </form>

          {feedbackMsg && (
            <p className="rounded-xl border border-white/10 bg-[#11141B] px-3 py-2 text-xs font-semibold text-white">
              {feedbackMsg}
            </p>
          )}

          {hasSearched && searchResults.length === 0 && (
            <p className="rounded-xl border border-white/8 bg-[#0A0C10] px-3.5 py-3 text-xs text-slate-400">
              No athletes found for &ldquo;{searchQuery.trim()}&rdquo;. Double-check the username or
              friend code.
            </p>
          )}

          {searchResults.length > 0 && (
            <div className="space-y-2">
              {searchResults.map((athlete) => {
                const alreadySent = Boolean(sentIds[athlete.userId]);
                return (
                  <div
                    key={athlete.userId}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#11141B] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-extrabold text-white">
                        @{athlete.username}
                      </p>
                      <p className="font-mono-telemetry text-[10px] text-slate-400">
                        {athlete.friendCode} · {athlete.currentTier} League
                      </p>
                    </div>
                    <TactileButton
                      type="button"
                      disabled={alreadySent}
                      onClick={() => void handleSend(athlete)}
                      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl px-3 text-xs font-extrabold ${
                        alreadySent
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-[#EF233C] text-white'
                      }`}
                    >
                      {alreadySent ? (
                        <>
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>Sent</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="h-3.5 w-3.5" />
                          <span>Add</span>
                        </>
                      )}
                    </TactileButton>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Pending Requests */}
        {(incomingRequests.length > 0 || outgoingRequests.length > 0) && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
              Pending Requests ({incomingRequests.length + outgoingRequests.length})
            </h3>

            <div className="space-y-2">
              {incomingRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#EF233C]/30 bg-[#11141B] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-extrabold text-white">@{req.username}</p>
                    <p className="text-[10px] text-slate-400">
                      Incoming · {req.tier} League
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <TactileButton
                      type="button"
                      onClick={() => void onRespondRequest(req, 'accept')}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#EF233C] px-2.5 text-[11px] font-extrabold text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Accept
                    </TactileButton>
                    <TactileButton
                      type="button"
                      onClick={() => void onRespondRequest(req, 'decline')}
                      className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-white/10 bg-white/5 px-2 text-slate-300 hover:bg-white/10"
                      aria-label="Decline request"
                    >
                      <X className="h-3.5 w-3.5" />
                    </TactileButton>
                  </div>
                </div>
              ))}

              {outgoingRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#0A0C10] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-200">@{req.username}</p>
                    <p className="text-[10px] text-slate-500">Request pending</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onRespondRequest(req, 'decline')}
                    className="text-[11px] font-semibold text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </GlassBottomSheet>
  );
};

// ============================================================================
// 3. ALL ACHIEVEMENTS MODAL
// ============================================================================

type AchievementFilter = 'all' | 'unlocked' | 'in_progress' | 'locked';

const CATEGORY_ORDER: AchievementCategory[] = [
  'Consistency',
  'Volume & Training',
  'Freestyle Track',
  'Intensity & Recovery',
  'Leagues & Social',
];

export const AllAchievementsModal: React.FC<{
  open: boolean;
  onClose: () => void;
  achievements: AchievementItem[];
}> = ({ open, onClose, achievements }) => {
  const [filter, setFilter] = useState<AchievementFilter>('all');

  const counts = useMemo(() => {
    const unlocked = achievements.filter((a) => a.unlocked).length;
    const inProgress = achievements.filter((a) => !a.unlocked && a.progressValue > 0).length;
    const locked = achievements.filter((a) => !a.unlocked && a.progressValue === 0).length;
    return { all: achievements.length, unlocked, inProgress, locked };
  }, [achievements]);

  const filtered = useMemo(() => {
    return achievements.filter((a) => {
      if (filter === 'unlocked') return a.unlocked;
      if (filter === 'in_progress') return !a.unlocked && a.progressValue > 0;
      if (filter === 'locked') return !a.unlocked && a.progressValue === 0;
      return true;
    });
  }, [achievements, filter]);

  const grouped = useMemo(() => {
    return CATEGORY_ORDER.map((category) => ({
      category,
      items: filtered.filter((a) => a.category === category),
    })).filter((g) => g.items.length > 0);
  }, [filtered]);

  const filterPills: Array<{ id: AchievementFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'unlocked', label: 'Unlocked', count: counts.unlocked },
    { id: 'in_progress', label: 'In Progress', count: counts.inProgress },
    { id: 'locked', label: 'Locked', count: counts.locked },
  ];

  return (
    <GlassBottomSheet
      open={open}
      onClose={onClose}
      title="All Achievements"
      subtitle={`${counts.unlocked} of ${counts.all} unlocked · Unlocking awards bonus XP to your League`}
    >
      <div className="space-y-5 pb-2">
        {/* Filter Pills */}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {filterPills.map((pill) => {
            const active = filter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilter(pill.id)}
                className={`min-h-[36px] shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                  active
                    ? 'bg-[#EF233C] text-white'
                    : 'border border-white/10 bg-[#0A0C10] text-slate-400 hover:text-white'
                }`}
              >
                {pill.label}{' '}
                <span className={active ? 'text-white/80' : 'text-slate-500'}>
                  ({pill.count})
                </span>
              </button>
            );
          })}
        </div>

        {/* Category Sections */}
        {grouped.length === 0 ? (
          <div className="rounded-2xl border border-white/8 bg-[#11141B] p-6 text-center">
            <p className="text-sm font-bold text-white">No achievements in this filter yet.</p>
            <p className="mt-1 text-xs text-slate-400">
              Complete workouts, sync recovery metrics, or invite friends to unlock more badges.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {grouped.map((group) => (
              <div key={group.category} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-extrabold uppercase tracking-widest text-slate-300">
                    {group.category}
                  </h3>
                  <span className="font-mono-telemetry text-[11px] text-slate-500">
                    {group.items.filter((i) => i.unlocked).length}/{group.items.length}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {group.items.map((item) => (
                    <AchievementBadgeCard key={item.id} achievement={item} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </GlassBottomSheet>
  );
};
