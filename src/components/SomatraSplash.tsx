import React, { useEffect, useId, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  SOMATRA_BRAND_COLORS,
  SOMATRA_HEART_PATH,
  SOMATRA_HEART_PERIMETER,
  SOMATRA_SLASH_1_LENGTH,
  SOMATRA_SLASH_1_PATH,
  SOMATRA_SLASH_2_LENGTH,
  SOMATRA_SLASH_2_PATH,
  SomatraLogo,
} from './SomatraLogo';

const SPLASH_SESSION_KEY = 'somatra_splash_seen_v1';
const REPLAY_EVENT_NAME = 'somatra:replay-splash';

/**
 * Trigger a full replay of the Somatra launch splash screen from anywhere in the app
 * (e.g., Settings -> Replay Intro or clicking the brand lockup).
 */
export function triggerSomatraSplashReplay(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(REPLAY_EVENT_NAME));
  }
}

function hasSeenSplashThisSession(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.sessionStorage.getItem(SPLASH_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function markSplashSeenThisSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SPLASH_SESSION_KEY, '1');
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Minimal kinetic dust motes aligned along the 45° lower-left entry vector. */
const KINETIC_DUST_PARTICLES: Array<{
  id: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  r: number;
  delay: number;
}> = [
  { id: 'd1', startX: -14, startY: 96, endX: 16, endY: 66, r: 1.4, delay: 0.02 },
  { id: 'd2', startX: -4, startY: 102, endX: 24, endY: 74, r: 1.1, delay: 0.05 },
  { id: 'd3', startX: -18, startY: 84, endX: 8, endY: 58, r: 1.0, delay: 0.08 },
  { id: 'd4', startX: 4, startY: 108, endX: 30, endY: 82, r: 1.3, delay: 0.04 },
  { id: 'd5', startX: -8, startY: 90, endX: 20, endY: 62, r: 0.9, delay: 0.1 },
  { id: 'd6', startX: 10, startY: 98, endX: 34, endY: 74, r: 1.0, delay: 0.07 },
];

export interface SomatraSplashProps {
  /** Optional callback fired once the splash exit fade completes. */
  onComplete?: () => void;
}

export const SomatraSplash: React.FC<SomatraSplashProps> = ({ onComplete }) => {
  const uid = useId().replace(/:/g, '');
  const maskId = `somatra-splash-mask-${uid}`;

  const [visible, setVisible] = useState<boolean>(() => !hasSeenSplashThisSession());
  const [exiting, setExiting] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => prefersReducedMotion());
  const [playCount, setPlayCount] = useState(0);

  // Listen for on-demand "Replay Intro" events from Settings
  useEffect(() => {
    const handleReplay = () => {
      setReducedMotion(prefersReducedMotion());
      setExiting(false);
      setVisible(true);
      setPlayCount((c) => c + 1);
    };
    window.addEventListener(REPLAY_EVENT_NAME, handleReplay);
    return () => window.removeEventListener(REPLAY_EVENT_NAME, handleReplay);
  }, []);

  // Orchestrate Phase 4 Exit & sessionStorage persistence
  useEffect(() => {
    if (!visible) return;

    markSplashSeenThisSession();

    const exitStartMs = reducedMotion ? 550 : 2250;
    const unmountMs = reducedMotion ? 850 : 2600;

    const exitTimer = window.setTimeout(() => {
      setExiting(true);
    }, exitStartMs);

    const doneTimer = window.setTimeout(() => {
      setVisible(false);
      setExiting(false);
      onComplete?.();
    }, unmountMs);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [visible, reducedMotion, playCount, onComplete]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key={`somatra-splash-${playCount}`}
          role="status"
          aria-label="Launching Somatra"
          initial={{ opacity: 1 }}
          animate={{ opacity: exiting ? 0 : 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden select-none"
          style={{ backgroundColor: SOMATRA_BRAND_COLORS.obsidian }}
        >
          {reducedMotion ? (
            /* Reduced-motion path: brief static lockup fade */
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.2 }}
            >
              <SomatraLogo variant="lockup" size={120} />
            </motion.div>
          ) : (
            /* Full 4-phase ~2.6s kinetic + biometric launch sequence */
            <div className="relative flex flex-col items-center justify-center">
              {/* Phase 3: Expanding crimson pulse ring halos synced to the two lub-dub beats */}
              <div className="relative flex items-center justify-center">
                <motion.div
                  aria-hidden="true"
                  className="pointer-events-none absolute h-32 w-32 rounded-full border"
                  style={{ borderColor: SOMATRA_BRAND_COLORS.crimson }}
                  initial={{ scale: 0.78, opacity: 0 }}
                  animate={{ scale: [0.78, 1.75], opacity: [0, 0.38, 0] }}
                  transition={{
                    delay: 0.98,
                    duration: 0.62,
                    times: [0, 0.25, 1],
                    ease: [0.16, 1, 0.3, 1],
                  }}
                />
                <motion.div
                  aria-hidden="true"
                  className="pointer-events-none absolute h-32 w-32 rounded-full border"
                  style={{ borderColor: SOMATRA_BRAND_COLORS.crimson }}
                  initial={{ scale: 0.78, opacity: 0 }}
                  animate={{ scale: [0.78, 1.85], opacity: [0, 0.32, 0] }}
                  transition={{
                    delay: 1.62,
                    duration: 0.62,
                    times: [0, 0.25, 1],
                    ease: [0.16, 1, 0.3, 1],
                  }}
                />

                {/* Subtle radial crimson biometric glow behind heart during heartbeat */}
                <motion.div
                  aria-hidden="true"
                  className="pointer-events-none absolute h-36 w-36 rounded-full blur-2xl"
                  style={{ backgroundColor: SOMATRA_BRAND_COLORS.crimson }}
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{
                    opacity: [0, 0.16, 0.05, 0.12, 0.04, 0.04, 0.16, 0.05, 0.12, 0.06],
                    scale: [0.7, 1.08, 0.95, 1.03, 0.96, 0.96, 1.08, 0.95, 1.03, 0.98],
                  }}
                  transition={{
                    delay: 0.95,
                    duration: 1.25,
                    times: [0, 0.12, 0.24, 0.36, 0.48, 0.56, 0.68, 0.8, 0.92, 1],
                    ease: 'easeInOut',
                  }}
                />

                {/* Animated Mark Container (Phase 3 lub-dub heartbeat pulses) */}
                <motion.div
                  initial={{ scale: 1 }}
                  animate={{
                    scale: [1, 1.09, 1, 1.05, 1, 1, 1.09, 1, 1.05, 1],
                  }}
                  transition={{
                    delay: 0.95,
                    duration: 1.25,
                    times: [0, 0.12, 0.24, 0.36, 0.48, 0.56, 0.68, 0.8, 0.92, 1],
                    ease: 'easeInOut',
                  }}
                  className="relative z-10"
                >
                  <svg
                    width={120}
                    height={120}
                    viewBox="0 0 100 100"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="overflow-visible"
                    aria-hidden="true"
                  >
                    <defs>
                      <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
                        <rect x="0" y="0" width="100" height="100" fill="#FFFFFF" />
                        <path
                          d={SOMATRA_SLASH_1_PATH}
                          stroke="#000000"
                          strokeWidth="12.5"
                          strokeLinecap="square"
                        />
                        <path
                          d={SOMATRA_SLASH_2_PATH}
                          stroke="#000000"
                          strokeWidth="12.5"
                          strokeLinecap="square"
                        />
                      </mask>
                    </defs>

                    {/* Phase 1: Fast white kinetic motion streak sweeping in along 45° */}
                    <motion.path
                      d="M -22 106 L 44 40"
                      stroke={SOMATRA_BRAND_COLORS.white}
                      strokeWidth="2.2"
                      strokeLinecap="butt"
                      initial={{ pathLength: 0, pathOffset: 0, opacity: 0 }}
                      animate={{
                        pathLength: [0, 0.45, 0],
                        pathOffset: [0, 0.35, 1],
                        opacity: [0, 0.7, 0],
                      }}
                      transition={{
                        duration: 0.42,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                    />

                    {/* Phase 1: Minimal kinetic dust particles trailing along 45° */}
                    {KINETIC_DUST_PARTICLES.map((p) => (
                      <motion.circle
                        key={p.id}
                        r={p.r}
                        fill={SOMATRA_BRAND_COLORS.white}
                        initial={{ cx: p.startX, cy: p.startY, opacity: 0 }}
                        animate={{
                          cx: [p.startX, p.endX],
                          cy: [p.startY, p.endY],
                          opacity: [0, 0.75, 0],
                        }}
                        transition={{
                          delay: p.delay,
                          duration: 0.36,
                          times: [0, 0.4, 1],
                          ease: [0.16, 1, 0.3, 1],
                        }}
                      />
                    ))}

                    {/* Phase 2 (0.35s – 0.95s): Crimson architectural heart traces behind slashes */}
                    <motion.path
                      d={SOMATRA_HEART_PATH}
                      stroke={SOMATRA_BRAND_COLORS.crimson}
                      strokeWidth="7.5"
                      strokeLinejoin="miter"
                      strokeMiterlimit="3"
                      strokeDasharray={SOMATRA_HEART_PERIMETER}
                      mask={`url(#${maskId})`}
                      initial={{ strokeDashoffset: SOMATRA_HEART_PERIMETER, opacity: 0.9 }}
                      animate={{ strokeDashoffset: 0, opacity: 1 }}
                      transition={{
                        delay: 0.35,
                        duration: 0.6,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                    />

                    {/* Phase 1 (0.0s – 0.45s): Twin 45° white slashes sweep in and lock */}
                    <motion.path
                      d={SOMATRA_SLASH_1_PATH}
                      stroke={SOMATRA_BRAND_COLORS.white}
                      strokeWidth="6"
                      strokeLinecap="butt"
                      strokeDasharray={SOMATRA_SLASH_1_LENGTH}
                      initial={{
                        strokeDashoffset: SOMATRA_SLASH_1_LENGTH,
                        x: -28,
                        y: 28,
                        opacity: 0,
                      }}
                      animate={{
                        strokeDashoffset: 0,
                        x: 0,
                        y: 0,
                        opacity: 1,
                      }}
                      transition={{
                        delay: 0.04,
                        duration: 0.38,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                    />
                    <motion.path
                      d={SOMATRA_SLASH_2_PATH}
                      stroke={SOMATRA_BRAND_COLORS.white}
                      strokeWidth="6"
                      strokeLinecap="butt"
                      strokeDasharray={SOMATRA_SLASH_2_LENGTH}
                      initial={{
                        strokeDashoffset: SOMATRA_SLASH_2_LENGTH,
                        x: -32,
                        y: 32,
                        opacity: 0,
                      }}
                      animate={{
                        strokeDashoffset: 0,
                        x: 0,
                        y: 0,
                        opacity: 1,
                      }}
                      transition={{
                        delay: 0.1,
                        duration: 0.35,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                    />
                  </svg>
                </motion.div>
              </div>

              {/* Phase 3: SOMATRA wordmark fades and settles underneath */}
              <motion.span
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  delay: 1.05,
                  duration: 0.55,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="mt-5 font-extrabold uppercase leading-none text-white"
                style={{
                  fontSize: '23px',
                  letterSpacing: '0.24em',
                  paddingLeft: '0.24em',
                  color: SOMATRA_BRAND_COLORS.white,
                }}
              >
                SOMATRA
              </motion.span>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default SomatraSplash;
