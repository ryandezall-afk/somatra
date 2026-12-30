import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AnimatePresence,
  animate,
  motion,
  useDragControls,
  useMotionValue,
  useTransform,
  type Transition,
} from 'motion/react';
import { Lock, Sparkles, X } from 'lucide-react';
import { useAppScrollLock } from '../../lib/scrollLock';

/**
 * Somatra flagship spring physics (Apple Fitness+ / Oura / Whoop feel)
 */
export const SOMATRA_SPRING: Transition = {
  type: 'spring',
  stiffness: 320,
  damping: 28,
};

export const SOMATRA_SOFT_SPRING: Transition = {
  type: 'spring',
  stiffness: 240,
  damping: 26,
};

export type SomatraDomain =
  | 'activity'
  | 'sleep'
  | 'vitals'
  | 'readiness'
  | 'crimson'
  | 'hydration';

export const DOMAIN_PALETTE: Record<
  SomatraDomain,
  { start: string; end: string; glow: string; badgeBg: string; text: string }
> = {
  activity: {
    start: '#00F5A0',
    end: '#00D9F5',
    glow: 'rgba(0, 245, 160, 0.36)',
    badgeBg: 'rgba(0, 245, 160, 0.12)',
    text: '#00F5A0',
  },
  sleep: {
    start: '#6366F1',
    end: '#A855F7',
    glow: 'rgba(168, 85, 247, 0.38)',
    badgeBg: 'rgba(99, 102, 241, 0.15)',
    text: '#A855F7',
  },
  vitals: {
    start: '#FB7185',
    end: '#F43F5E',
    glow: 'rgba(244, 63, 94, 0.36)',
    badgeBg: 'rgba(244, 63, 94, 0.14)',
    text: '#FB7185',
  },
  readiness: {
    start: '#F59E0B',
    end: '#FBBF24',
    glow: 'rgba(245, 158, 11, 0.36)',
    badgeBg: 'rgba(245, 158, 11, 0.14)',
    text: '#F59E0B',
  },
  crimson: {
    start: '#EF233C',
    end: '#FF4D64',
    glow: 'rgba(239, 35, 60, 0.4)',
    badgeBg: 'rgba(239, 35, 60, 0.14)',
    text: '#EF233C',
  },
  hydration: {
    start: '#38BDF8',
    end: '#0EA5E9',
    glow: 'rgba(56, 189, 248, 0.36)',
    badgeBg: 'rgba(56, 189, 248, 0.14)',
    text: '#38BDF8',
  },
};

/**
 * Directional slide + fade screen route container
 */
export const ScreenTransition: React.FC<{
  screenKey: string;
  direction: number;
  children: React.ReactNode;
}> = ({ screenKey, direction, children }) => {
  // Avoid transform animations on routes with viewport-fixed overlays/footers
  // (Active Player and Onboarding steps) so `fixed` bars stay viewport-relative from frame 0.
  const isOnboardingStep =
    screenKey === '02_goals' || screenKey === '03_pairing' || screenKey === '04_baseline';
  const disableTransform =
    screenKey === '09_player' || screenKey === '10_pause_overlay' || isOnboardingStep;

  const resetScrollToTop = () => {
    if (typeof window === 'undefined') return;
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      window.scrollTo(0, 0);
    }
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    const scrollRoot = document.querySelector<HTMLElement>('[data-somatra-scroll-root="true"]');
    if (scrollRoot) {
      scrollRoot.scrollTop = 0;
    }
  };

  useEffect(() => {
    resetScrollToTop();
  }, [screenKey]);

  return (
    <AnimatePresence
      mode="wait"
      initial={false}
      custom={direction}
      onExitComplete={resetScrollToTop}
    >
      <motion.div
        key={screenKey}
        custom={direction}
        variants={
          disableTransform
            ? {
                enter: { opacity: 0 },
                center: { opacity: 1 },
                exit: { opacity: 0 },
              }
            : {
                enter: (dir: number) => ({
                  x: dir >= 0 ? 28 : -28,
                  opacity: 0,
                  scale: 0.995,
                }),
                center: {
                  x: 0,
                  opacity: 1,
                  scale: 1,
                },
                exit: (dir: number) => ({
                  x: dir >= 0 ? -20 : 20,
                  opacity: 0,
                  scale: 0.995,
                }),
              }
        }
        initial="enter"
        animate="center"
        exit="exit"
        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        className={`w-full min-w-0 max-w-full ${isOnboardingStep ? 'bg-[#0A0C10]' : ''}`}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

/**
 * Tactile 0.96 scale pressable button / card wrapper
 */
export const TactileButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    children: React.ReactNode;
    layoutId?: string;
  }
> = ({ children, className = '', disabled, layoutId, ...rest }) => {
  return (
    <motion.button
      layoutId={layoutId}
      whileTap={disabled ? undefined : { scale: 0.96 }}
      transition={SOMATRA_SPRING}
      disabled={disabled}
      className={className}
      {...(rest as Record<string, unknown>)}
    >
      {children}
    </motion.button>
  );
};

/**
 * Staggered card entrance container & item
 */
export const StaggerList: React.FC<{
  children: React.ReactNode;
  className?: string;
  delayStep?: number;
}> = ({ children, className = '', delayStep = 0.045 }) => {
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: delayStep,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const StaggerItem: React.FC<{
  children: React.ReactNode;
  className?: string;
  layoutId?: string;
}> = ({ children, className = '', layoutId }) => {
  return (
    <motion.div
      layoutId={layoutId}
      variants={{
        hidden: { opacity: 0, y: 14, scale: 0.985 },
        visible: { opacity: 1, y: 0, scale: 1, transition: SOMATRA_SPRING },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

/**
 * Smooth animated number counter (calories, BPM, steps, Sleep Score)
 */
export const AnimatedNumber: React.FC<{
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  formatLocale?: boolean;
}> = ({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  className = '',
  formatLocale = true,
}) => {
  const motionVal = useMotionValue(0);
  const [display, setDisplay] = useState<string>(() => {
    const fixed = value.toFixed(decimals);
    return formatLocale && decimals === 0 ? Math.round(value).toLocaleString() : fixed;
  });

  useEffect(() => {
    const controls = animate(motionVal, value, {
      duration: 0.75,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => {
        if (decimals > 0) {
          setDisplay(latest.toFixed(decimals));
        } else {
          const rounded = Math.round(latest);
          setDisplay(formatLocale ? rounded.toLocaleString() : String(rounded));
        }
      },
    });
    return () => controls.stop();
  }, [value, decimals, formatLocale, motionVal]);

  return (
    <span className={`font-mono-telemetry ${className}`}>
      {prefix}
      {display}
      {suffix}
    </span>
  );
};

/**
 * Glowing SVG Progress Ring (Apple Fitness+ / Oura style)
 */
export const GlowingRing: React.FC<{
  value: number; // 0 to 100
  size?: number;
  strokeWidth?: number;
  domain?: SomatraDomain;
  label?: string;
  sublabel?: string;
  centerContent?: React.ReactNode;
}> = ({
  value,
  size = 148,
  strokeWidth = 12,
  domain = 'activity',
  label,
  sublabel,
  centerContent,
}) => {
  const gradId = useId();
  const glowId = useId();
  const palette = DOMAIN_PALETTE[domain];
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);
  const glowStdDev = size <= 96 ? 2 : 3.5;
  const valueSizeClass =
    size <= 84
      ? 'text-lg font-extrabold leading-none tracking-tight text-white'
      : size <= 116
        ? 'text-xl font-extrabold leading-none tracking-tight text-white sm:text-2xl'
        : 'text-2xl font-extrabold leading-none tracking-tight text-white sm:text-3xl';

  return (
    <div
      className="relative inline-flex aspect-square w-full items-center justify-center select-none"
      style={{ maxWidth: size }}
    >
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="h-full w-full -rotate-90 overflow-visible"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={palette.start} />
            <stop offset="100%" stopColor={palette.end} />
          </linearGradient>
          <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation={glowStdDev} result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Track */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.07)"
          strokeWidth={strokeWidth}
        />

        {/* Animated glowing progress arc */}
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: dashOffset }}
          transition={{ duration: 1.05, ease: [0.16, 1, 0.3, 1] }}
          filter={`url(#${glowId})`}
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center px-1.5 text-center">
        {centerContent ?? (
          <>
            <AnimatedNumber
              value={clamped}
              className={valueSizeClass}
            />
            {label && (
              <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 sm:text-[11px]">
                {label}
              </span>
            )}
            {sublabel && <span className="text-[10px] text-slate-500">{sublabel}</span>}
          </>
        )}
      </div>
    </div>
  );
};

/**
 * Animated SVG Path Drawing for Heart Rate & Sleep Stage curves
 */
export const AnimatedTelemetryChart: React.FC<{
  points: number[];
  domain?: SomatraDomain;
  height?: number;
  min?: number;
  max?: number;
  showArea?: boolean;
}> = ({ points, domain = 'vitals', height = 96, min, max, showArea = true }) => {
  const gradId = useId();
  const areaId = useId();
  const palette = DOMAIN_PALETTE[domain];
  const width = 320;

  if (points.length < 2) return null;
  const lo = min ?? Math.min(...points) - 4;
  const hi = max ?? Math.max(...points) + 4;
  const span = Math.max(1, hi - lo);

  const coords = points.map((pt, idx) => {
    const x = (idx / (points.length - 1)) * width;
    const y = height - 10 - ((pt - lo) / span) * (height - 20);
    return { x, y };
  });

  const pathD = coords
    .map((c, idx) => (idx === 0 ? `M ${c.x.toFixed(1)} ${c.y.toFixed(1)}` : `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`))
    .join(' ');

  const areaD = `${pathD} L ${width} ${height} L 0 ${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full overflow-visible"
      style={{ height }}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={palette.start} />
          <stop offset="100%" stopColor={palette.end} />
        </linearGradient>
        <linearGradient id={areaId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={palette.start} stopOpacity="0.28" />
          <stop offset="100%" stopColor={palette.end} stopOpacity="0.0" />
        </linearGradient>
      </defs>

      {showArea && (
        <motion.path
          d={areaD}
          fill={`url(#${areaId})`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.8 }}
        />
      )}

      <motion.path
        d={pathD}
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth="2.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 1.15, ease: [0.16, 1, 0.3, 1] }}
      />
    </svg>
  );
};

/**
 * Draggable Glassmorphic Bottom Sheet (filters, wearable switcher, quick-log, rest overlay)
 */
export const GlassBottomSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
  /**
   * - `'auto'` (default): the sheet body scrolls vertically while the header stays pinned.
   * - `'custom'`: the sheet body is a non-scrolling flex column so children can pin their
   *   own controls (e.g., a search bar) above an internal `flex-1 overflow-y-auto` scroll region.
   */
  bodyScrollMode?: 'auto' | 'custom';
}> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'max-w-xl',
  bodyScrollMode = 'auto',
}) => {
  const dragY = useMotionValue(0);
  const dragControls = useDragControls();
  const backdropOpacity = useTransform(dragY, [0, 260], [1, 0.2]);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Disable Motion's container-level drag="y" on touch / iOS WKWebView devices so it
  // never injects `touch-action: pan-x` or intercepts native vertical scrolling.
  const isTouchDevice =
    typeof window !== 'undefined' &&
    (Boolean(window.matchMedia?.('(pointer: coarse)').matches) || 'ontouchstart' in window);

  useAppScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const el = scrollContainerRef.current;
    if (el) {
      try {
        el.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
      } catch {
        el.scrollTop = 0;
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="fixed inset-0 z-[100] flex items-end justify-center pt-safe sm:items-center sm:p-4"
        >
          <motion.div
            style={{ opacity: backdropOpacity, touchAction: 'none' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            onTouchMove={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className="fixed inset-0 touch-none bg-black/70 backdrop-blur-sm"
          />

          <motion.div
            drag={isTouchDevice ? undefined : 'y'}
            dragControls={isTouchDevice ? undefined : dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 320 }}
            dragElastic={{ top: 0.05, bottom: 0.45 }}
            style={{ y: dragY, touchAction: 'auto' }}
            onDragEnd={
              isTouchDevice
                ? undefined
                : (_e, info) => {
                    if (info.offset.y > 110 || info.velocity.y > 550) {
                      onClose();
                    }
                  }
            }
            initial={{ y: '100%', opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={SOMATRA_SPRING}
            className={`pointer-events-auto relative z-10 flex w-full ${maxWidthClass} max-h-[calc(100dvh-24px)] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl somatra-glass-strong px-5 pt-5 pb-0 shadow-2xl`}
          >
            {/* Fixed Sheet Header (touch-none strictly on the small top drag-handle pill) */}
            <div className="shrink-0">
              <div
                onPointerDown={isTouchDevice ? undefined : (e) => dragControls.start(e)}
                style={{ touchAction: 'none' }}
                className="mx-auto mb-3.5 flex h-5 w-16 touch-none items-center justify-center"
              >
                <div className="h-1.5 w-11 cursor-grab rounded-full bg-white/20 active:cursor-grabbing" />
              </div>

              <div className="mb-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-lg font-bold tracking-tight text-white">{title}</h3>
                  {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
                </div>
                <TactileButton
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={onClose}
                  aria-label="Close sheet"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/8 text-slate-300 hover:bg-white/15 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </TactileButton>
              </div>
            </div>

            {bodyScrollMode === 'custom' ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden pb-[max(24px,env(safe-area-inset-bottom,0px))]">
                {children}
              </div>
            ) : (
              <div
                ref={scrollContainerRef}
                style={{ touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' }}
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y pb-[max(24px,env(safe-area-inset-bottom,0px))]"
              >
                {children}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

/**
 * Dynamic Lock/Unlock Sensor Card:
 * Smoothly animates between live unlocked wearable telemetry and frosted "Requires [Sensor]" state
 * whenever the user switches wearables in the Active Wearable Capability Switcher.
 */
export const SensorCapabilityCard: React.FC<{
  unlocked: boolean;
  requiredSensorLabel: string;
  compatibleDevicesHint?: string;
  proLocked?: boolean;
  onUnlockPro?: () => void;
  onClick?: () => void;
  className?: string;
  children: React.ReactNode;
}> = ({
  unlocked,
  requiredSensorLabel,
  compatibleDevicesHint = 'Apple Watch, Oura Ring, or Fitbit Sense',
  proLocked = false,
  onUnlockPro,
  onClick,
  className = '',
  children,
}) => {
  const isLocked = !unlocked || proLocked;
  const isInteractive = !isLocked && typeof onClick === 'function';

  return (
    <motion.div
      layout
      transition={SOMATRA_SPRING}
      role={isInteractive ? 'button' : undefined}
      tabIndex={isInteractive ? 0 : undefined}
      onClick={isInteractive ? onClick : undefined}
      onKeyDown={
        isInteractive
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      className={`relative overflow-hidden rounded-2xl somatra-card ${
        isInteractive
          ? 'cursor-pointer transition hover:border-white/20 active:scale-[0.99]'
          : ''
      } ${className}`}
    >
      <div
        className={`transition-all duration-300 ${
          isLocked ? 'pointer-events-none select-none blur-[6px] opacity-35 saturate-50' : 'opacity-100'
        }`}
      >
        {children}
      </div>

      <AnimatePresence>
        {isLocked && (
          <motion.div
            key={proLocked ? 'pro-lock' : 'sensor-lock'}
            initial={{ opacity: 0, backdropFilter: 'blur(0px)', scale: 0.97 }}
            animate={{ opacity: 1, backdropFilter: 'blur(10px)', scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={SOMATRA_SPRING}
            className="absolute inset-0 flex flex-col items-center justify-center bg-[#07090E]/68 p-4 text-center"
          >
            {proLocked ? (
              <>
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-amber-500/15 text-amber-400 ring-1 ring-amber-400/30">
                  <Sparkles className="h-4 w-4" />
                </div>
                <p className="text-xs font-bold text-white">Somatra Pro Intelligence</p>
                <p className="mt-0.5 max-w-[210px] text-[11px] text-slate-400">
                  {import.meta.env.DEV
                    ? 'Unlock deep diagnostics or switch to Self-Hosted Custom Server'
                    : 'Upgrade to Somatra Pro to unlock deep diagnostics'}
                </p>
                {onUnlockPro && (
                  <TactileButton
                    type="button"
                    onClick={onUnlockPro}
                    className="mt-2.5 rounded-full bg-amber-500/20 px-3 py-1 text-[11px] font-semibold text-amber-300 ring-1 ring-amber-400/40 hover:bg-amber-500/30"
                  >
                    {import.meta.env.DEV ? 'View Pro / Self-Host' : 'Upgrade to Pro'}
                  </TactileButton>
                )}
              </>
            ) : (
              <>
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-white/8 text-slate-300 ring-1 ring-white/15">
                  <Lock className="h-4 w-4" />
                </div>
                <p className="text-xs font-bold text-white">Requires {requiredSensorLabel}</p>
                <p className="mt-0.5 max-w-[220px] text-[11px] text-slate-400">
                  Available on {compatibleDevicesHint}
                </p>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

/**
 * Shimmer Loading Skeleton
 */
export const ShimmerSkeleton: React.FC<{ className?: string }> = ({
  className = 'h-24 w-full rounded-2xl',
}) => {
  return <div className={`somatra-shimmer border border-white/5 ${className}`} />;
};
