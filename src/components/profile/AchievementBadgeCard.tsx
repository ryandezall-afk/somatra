import React from 'react';
import {
  Activity,
  Award,
  Calendar,
  Check,
  Clock,
  Compass,
  Crown,
  Droplets,
  Dumbbell,
  Flame,
  Footprints,
  Gem,
  Lock,
  Medal,
  Moon,
  Shield,
  Sparkles,
  Sun,
  TrendingUp,
  Users,
  Wind,
  Zap,
} from 'lucide-react';
import type {
  AchievementIconKey,
  AchievementItem,
  AchievementRarity,
} from '../../services/gamificationService';

const ICON_MAP: Record<AchievementIconKey, React.FC<{ className?: string }>> = {
  sparkles: Sparkles,
  flame: Flame,
  shield: Shield,
  sun: Sun,
  calendar: Calendar,
  award: Award,
  medal: Medal,
  crown: Crown,
  clock: Clock,
  compass: Compass,
  activity: Activity,
  dumbbell: Dumbbell,
  footprints: Footprints,
  wind: Wind,
  zap: Zap,
  moon: Moon,
  droplets: Droplets,
  users: Users,
  trending: TrendingUp,
  gem: Gem,
};

const RARITY_STYLES: Record<
  AchievementRarity,
  {
    border: string;
    glow: string;
    medallionBg: string;
    medallionRing: string;
    iconColor: string;
    xpPill: string;
    label: string;
  }
> = {
  common: {
    border: 'border-slate-300/25',
    glow: 'radial-gradient(circle at 50% 22%, rgba(226, 232, 240, 0.14), transparent 70%)',
    medallionBg: 'bg-gradient-to-br from-slate-200/20 via-slate-400/10 to-[#0A0C10]',
    medallionRing: 'ring-1 ring-slate-300/35',
    iconColor: 'text-white',
    xpPill: 'bg-white/10 text-white border border-white/15',
    label: 'Common',
  },
  rare: {
    border: 'border-amber-300/35',
    glow: 'radial-gradient(circle at 50% 22%, rgba(245, 158, 11, 0.18), transparent 70%)',
    medallionBg: 'bg-gradient-to-br from-amber-300/25 via-amber-500/10 to-[#0A0C10]',
    medallionRing: 'ring-1 ring-amber-300/45',
    iconColor: 'text-amber-300',
    xpPill: 'bg-amber-400/15 text-amber-200 border border-amber-300/30',
    label: 'Rare',
  },
  epic: {
    border: 'border-[#EF233C]/45',
    glow: 'radial-gradient(circle at 50% 22%, rgba(239, 35, 60, 0.24), transparent 70%)',
    medallionBg: 'bg-gradient-to-br from-[#EF233C]/30 via-[#EF233C]/12 to-[#0A0C10]',
    medallionRing: 'ring-1 ring-[#EF233C]/55',
    iconColor: 'text-[#EF233C]',
    xpPill: 'bg-[#EF233C]/18 text-[#FF6B7E] border border-[#EF233C]/35',
    label: 'Epic',
  },
  legendary: {
    border: 'border-white/35',
    glow: 'radial-gradient(circle at 50% 20%, rgba(239, 35, 60, 0.28), rgba(255, 255, 255, 0.08) 45%, transparent 74%)',
    medallionBg: 'bg-gradient-to-br from-[#EF233C]/35 via-white/15 to-[#0A0C10]',
    medallionRing: 'ring-1 ring-white/50 shadow-[0_0_20px_rgba(239,35,60,0.35)]',
    iconColor: 'text-white',
    xpPill: 'bg-gradient-to-r from-[#EF233C] to-[#B91C1C] text-white border border-white/25',
    label: 'Obsidian',
  },
};

export const AchievementBadgeCard: React.FC<{
  achievement: AchievementItem;
  compact?: boolean;
}> = ({ achievement, compact = false }) => {
  const Icon = ICON_MAP[achievement.iconKey] ?? Award;
  const rarityStyle = RARITY_STYLES[achievement.rarity];
  const isUnlocked = achievement.unlocked;
  const isInProgress = !isUnlocked && achievement.progressValue > 0;

  if (isUnlocked) {
    return (
      <div
        className={`relative flex flex-col items-center justify-between overflow-hidden rounded-2xl border bg-[#11141B] text-center transition ${rarityStyle.border} ${
          compact ? 'p-3' : 'p-3.5'
        }`}
        style={{ backgroundImage: rarityStyle.glow }}
      >
        {/* Top Row: Unlock Checkmark + XP Pill */}
        <div className="flex w-full items-center justify-between gap-1">
          <span
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/35"
            title="Unlocked"
          >
            <Check className="h-3 w-3 stroke-[2.75]" />
          </span>
          <span
            className={`rounded-full px-1.5 py-0.5 font-mono-telemetry text-[9px] font-extrabold ${rarityStyle.xpPill}`}
          >
            +{achievement.xpReward} XP
          </span>
        </div>

        {/* Metallic / Crimson Medallion */}
        <div
          className={`mt-2 flex h-11 w-11 items-center justify-center rounded-2xl ${rarityStyle.medallionBg} ${rarityStyle.medallionRing}`}
        >
          <Icon className={`h-5 w-5 ${rarityStyle.iconColor}`} />
        </div>

        <p className="mt-2.5 line-clamp-2 text-[11px] font-extrabold leading-tight text-white sm:text-xs">
          {achievement.title}
        </p>

        {!compact && (
          <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-slate-400">
            {achievement.description}
          </p>
        )}

        <span className="mt-2 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
          Unlocked
        </span>
      </div>
    );
  }

  if (isInProgress) {
    return (
      <div
        className={`relative flex flex-col items-center justify-between overflow-hidden rounded-2xl border border-white/12 bg-[#11141B] text-center transition ${
          compact ? 'p-3' : 'p-3.5'
        }`}
      >
        <div className="flex w-full items-center justify-between gap-1">
          <span className="h-2 w-2 rounded-full bg-[#EF233C]" title="In Progress" />
          <span className="rounded-full border border-white/10 bg-[#0A0C10] px-1.5 py-0.5 font-mono-telemetry text-[9px] font-bold text-slate-300">
            +{achievement.xpReward} XP
          </span>
        </div>

        <div className="mt-2 flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-slate-300">
          <Icon className="h-5 w-5" />
        </div>

        <p className="mt-2.5 line-clamp-2 text-[11px] font-extrabold leading-tight text-white sm:text-xs">
          {achievement.title}
        </p>

        {!compact && (
          <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-slate-400">
            {achievement.description}
          </p>
        )}

        <div className="mt-2 w-full space-y-1">
          <p className="font-mono-telemetry text-[10px] font-bold text-slate-300">
            {achievement.progressValue} / {achievement.targetValue} {achievement.unitLabel}
          </p>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[#EF233C] transition-all duration-500"
              style={{ width: `${Math.max(8, achievement.progressPct)}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  // Locked (View All modal only)
  return (
    <div
      className={`relative flex flex-col items-center justify-between overflow-hidden rounded-2xl border border-white/6 bg-[#0D1016] text-center opacity-75 ${
        compact ? 'p-3' : 'p-3.5'
      }`}
    >
      <div className="flex w-full items-center justify-between gap-1">
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/6 text-slate-500">
          <Lock className="h-2.5 w-2.5" />
        </span>
        <span className="rounded-full border border-white/8 bg-[#0A0C10] px-1.5 py-0.5 font-mono-telemetry text-[9px] font-bold text-slate-400">
          +{achievement.xpReward} XP
        </span>
      </div>

      <div className="mt-2 flex h-11 w-11 items-center justify-center rounded-2xl border border-white/6 bg-white/[0.02] text-slate-500">
        <Icon className="h-5 w-5" />
      </div>

      <p className="mt-2.5 line-clamp-2 text-[11px] font-extrabold leading-tight text-slate-300 sm:text-xs">
        {achievement.title}
      </p>

      <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-slate-500">
        {achievement.description}
      </p>

      <span className="mt-2 font-mono-telemetry text-[10px] font-semibold text-slate-500">
        0 / {achievement.targetValue} {achievement.unitLabel}
      </span>
    </div>
  );
};
