import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  ArrowRight,
  Bell,
  Check,
  Crown,
  Dumbbell,
  Eye,
  EyeOff,
  Flame,
  HeartPulse,
  Lock,
  Moon,
  QrCode,
  Server,
  ShieldCheck,
  Sparkles,
  Watch,
  Wind,
} from 'lucide-react';
import { SomatraLogo } from '../components/SomatraLogo';
import {
  claimQrSignInSession,
  formatAuthError,
  isEcosystemConfigured,
  isSelfHostedCustomServerActive,
  normalizeAuthEmail,
  requestPasswordReset,
  resolveActiveSupabaseCredentials,
  signIn,
  signUp,
  type FormattedAuthError,
} from '../lib/ecosystem';
import { useSomatra } from '../state/SomatraContext';
import { getNativeHealthPlatformCopy } from '../lib/platform';
import { resolveOnboardingWearableSkipState } from '../services/userStatePersistence';
import type { FitnessGoalId } from '../types/somatra';
import { WearablePicker } from '../components/WearablePicker';
import {
  GlowingRing,
  SOMATRA_SPRING,
  StaggerItem,
  StaggerList,
  TactileButton,
} from '../components/motion/MotionPrimitives';

/**
 * SCREEN 01: Welcome & Value Prop + Unified Power of Simple Login
 */
export const Screen01Welcome: React.FC = () => {
  const {
    navigateTo,
    enterDemoMode,
    completeAuthenticatedSignIn,
    hasCompletedOnboarding,
    setCustomServerSheetOpen,
    customServerConfig,
    session,
  } = useSomatra();

  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'qr'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [qrCodeInput, setQrCodeInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FormattedAuthError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState<FormattedAuthError | null>(null);
  const [resetSent, setResetSent] = useState(false);

  const isSelfHosted = isSelfHostedCustomServerActive();
  const configured = isEcosystemConfigured();

  const handlePasswordReset = async () => {
    setResetError(null);
    setResetSent(false);

    if (!configured) {
      setResetError({
        message: import.meta.env.DEV
          ? 'Supabase is not configured in .env.local yet. Configure a server before requesting a password reset.'
          : 'Cloud sync is temporarily unavailable. Please try again shortly.',
      });
      return;
    }

    const normalizedEmail = normalizeAuthEmail(resetEmail);
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      setResetError({ message: 'Enter a valid email address.' });
      return;
    }
    if (normalizedEmail !== resetEmail) {
      setResetEmail(normalizedEmail);
    }

    setResetBusy(true);
    try {
      await requestPasswordReset(normalizedEmail);
      setResetSent(true);
    } catch (err) {
      const { supabaseUrl } = resolveActiveSupabaseCredentials();
      setResetError(formatAuthError(err, { supabaseUrl, mode: 'reset' }));
    } finally {
      setResetBusy(false);
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!configured) {
      setError({
        message: import.meta.env.DEV
          ? 'Supabase is not configured in .env.local yet. Tap "Use Custom Server" below or launch Interactive Demo Mode to explore all 24 screens now.'
          : 'Cloud sync is temporarily unavailable. Launch Interactive Demo Mode to explore Somatra now.',
      });
      return;
    }

    setBusy(true);
    try {
      if (authMode === 'qr') {
        if (!qrCodeInput.trim()) {
          setError({
            message: 'Paste a Power of Simple QR sign-in URI (pos://ecosystem-signin?...).',
          });
          return;
        }
        const qrRes = await claimQrSignInSession(qrCodeInput.trim());
        if (qrRes.session) {
          await completeAuthenticatedSignIn(qrRes.session);
        } else {
          navigateTo('02_goals');
        }
      } else {
        const normalizedEmail = normalizeAuthEmail(email);
        if (!normalizedEmail) {
          setError({ message: 'Enter your email address.' });
          return;
        }
        if (normalizedEmail !== email) {
          setEmail(normalizedEmail);
        }

        if (authMode === 'signup') {
          if (password.length < 8) {
            setError({ message: 'Password must be at least 8 characters.' });
            return;
          }
          const res = await signUp(normalizedEmail, password);
          if (res.session) {
            await completeAuthenticatedSignIn(res.session);
          } else if (res.isExistingAccount) {
            setNotice(
              'An account with this email already exists. Sign in below, or tap "Forgot password?" to reset it.'
            );
            setAuthMode('signin');
          } else {
            setNotice(
              'Account created, but no active session was returned yet. Check your inbox if email confirmation is enabled, or sign in below.'
            );
            setAuthMode('signin');
          }
        } else {
          const res = await signIn(normalizedEmail, password);
          if (res.session) {
            await completeAuthenticatedSignIn(res.session);
          } else {
            setError({
              message: 'Sign-in did not return an active session.',
              hint: 'Please try signing in again, or tap "Forgot password?" to reset your password.',
            });
          }
        }
      }
    } catch (err) {
      const { supabaseUrl } = resolveActiveSupabaseCredentials();
      setError(formatAuthError(err, { supabaseUrl, mode: authMode }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[420px] space-y-5 py-2 sm:py-4">
      {/* Centered Brand Lockup + Tight Headline */}
      <div className="flex flex-col items-center text-center">
        <SomatraLogo variant="lockup" size={56} />

        <h1 className="mt-4 text-[1.7rem] font-extrabold leading-[1.15] tracking-tight text-white sm:text-[2rem]">
          Train to your <span className="text-[#EF233C]">recovery.</span>
          <br />
          Own your telemetry.
        </h1>

        <p className="mt-2 max-w-xs text-xs leading-relaxed text-slate-400 sm:max-w-sm sm:text-[13px]">
          YouTube workouts paired with device-agnostic sleep, HRV, and vitals.
        </p>
      </div>

      {/* Compact 3-Ring Telemetry Preview Row */}
      <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
        <div className="flex min-w-0 flex-col items-center rounded-2xl border border-[#1E2430] bg-[#10141D] px-2.5 py-3.5">
          <GlowingRing value={86} size={74} strokeWidth={5} domain="activity" />
          <span className="mt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            STRAIN
          </span>
        </div>
        <div className="flex min-w-0 flex-col items-center rounded-2xl border border-[#1E2430] bg-[#10141D] px-2.5 py-3.5">
          <GlowingRing value={88} size={74} strokeWidth={5} domain="sleep" />
          <span className="mt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            SLEEP
          </span>
        </div>
        <div className="flex min-w-0 flex-col items-center rounded-2xl border border-[#1E2430] bg-[#10141D] px-2.5 py-3.5">
          <GlowingRing value={92} size={74} strokeWidth={5} domain="vitals" />
          <span className="mt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            VITALS
          </span>
        </div>
      </div>

      {/* Single Clean Login / Continue Card */}
      <div className="rounded-3xl border border-[#1E2430] bg-[#10141D]/95 p-5 shadow-2xl shadow-black/40">
        {session ? (
          <div className="space-y-3.5 text-center">
            <p className="text-xs text-slate-400">
              Signed in as <span className="font-semibold text-white">{session.user.email}</span>
            </p>
            <TactileButton
              type="button"
              onClick={() => navigateTo(hasCompletedOnboarding ? '05_home' : '02_goals')}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-white py-3 text-sm font-bold text-[#0A0C10] transition hover:bg-slate-200"
            >
              Continue to Somatra
              <ArrowRight className="h-4 w-4" />
            </TactileButton>
          </div>
        ) : (
          <>
            <div className="mb-3.5 grid grid-cols-3 gap-1 rounded-xl border border-[#1E2430] bg-[#0A0C10] p-1">
              {(
                [
                  { id: 'signin', label: 'Sign In' },
                  { id: 'signup', label: 'Create' },
                  { id: 'qr', label: 'QR Claim' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setAuthMode(tab.id);
                    setError(null);
                    setNotice(null);
                    setResetOpen(false);
                    setResetError(null);
                    setResetSent(false);
                  }}
                  className={`min-h-[38px] rounded-lg py-1.5 text-xs font-bold transition ${
                    authMode === tab.id
                      ? 'bg-white/12 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleAuth} className="space-y-3">
              {authMode === 'qr' ? (
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                    <QrCode className="h-3.5 w-3.5 text-slate-400" />
                    Quick Phone Sign-In Payload
                  </label>
                  <input
                    type="text"
                    value={qrCodeInput}
                    onChange={(e) => setQrCodeInput(e.target.value)}
                    placeholder="pos://ecosystem-signin?code=...&k=..."
                    className="w-full rounded-xl border border-[#1E2430] bg-[#0A0C10] px-3.5 py-2.5 font-mono-telemetry text-xs text-white placeholder:text-slate-500 focus:border-white/40 focus:outline-none"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label
                      htmlFor="somatra-auth-email"
                      className="mb-1 block text-[11px] font-semibold text-slate-300"
                    >
                      Email
                    </label>
                    <input
                      id="somatra-auth-email"
                      type="email"
                      name="email"
                      inputMode="email"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@powerofsimple.com"
                      required
                      className="w-full rounded-xl border border-[#1E2430] bg-[#0A0C10] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-white/40 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="somatra-auth-password"
                      className="mb-1 block text-[11px] font-semibold text-slate-300"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="somatra-auth-password"
                        type={showPassword ? 'text' : 'password'}
                        name="password"
                        autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        required
                        className="w-full rounded-xl border border-[#1E2430] bg-[#0A0C10] px-3.5 py-2.5 pr-10 text-sm text-white placeholder:text-slate-500 focus:border-white/40 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute inset-y-0 right-3 flex items-center text-slate-400 hover:text-white"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    {authMode === 'signin' && (
                      <div className="mt-1.5 flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setResetOpen((open) => {
                              const next = !open;
                              if (next) {
                                setResetEmail(email);
                                setResetError(null);
                                setResetSent(false);
                              }
                              return next;
                            });
                          }}
                          className="text-[11px] font-medium text-slate-400 transition hover:text-white"
                        >
                          {resetOpen ? 'Close reset' : 'Forgot password?'}
                        </button>
                      </div>
                    )}
                    {authMode === 'signin' && resetOpen && (
                      <div className="mt-2.5 space-y-2.5 rounded-2xl border border-[#1E2430] bg-[#0A0C10]/90 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white">Reset Password</span>
                          <button
                            type="button"
                            onClick={() => {
                              setResetOpen(false);
                              setResetError(null);
                              setResetSent(false);
                            }}
                            className="text-[11px] font-medium text-slate-400 transition hover:text-white"
                          >
                            Cancel
                          </button>
                        </div>
                        <p className="text-[11px] leading-relaxed text-slate-400">
                          Enter your account email and we&apos;ll send a link to set a new password.
                        </p>
                        <input
                          id="somatra-reset-email"
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          value={resetEmail}
                          onChange={(e) => setResetEmail(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handlePasswordReset();
                            }
                          }}
                          placeholder="you@powerofsimple.com"
                          className="w-full rounded-xl border border-[#1E2430] bg-[#10141D] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-white/40 focus:outline-none"
                        />
                        {resetError && (
                          <div
                            role="alert"
                            className="rounded-xl bg-[#EF233C]/12 p-2.5 text-xs text-rose-100 ring-1 ring-[#EF233C]/35"
                          >
                            <p className="font-semibold text-rose-100">{resetError.message}</p>
                            {resetError.code && (
                              <p className="mt-0.5 font-mono-telemetry text-[10px] text-rose-200/75">
                                Code: {resetError.code}
                              </p>
                            )}
                            {resetError.hint && (
                              <p className="mt-1 text-[11px] leading-relaxed text-rose-200/80">
                                {resetError.hint}
                              </p>
                            )}
                          </div>
                        )}
                        {resetSent && (
                          <div
                            role="status"
                            className="rounded-xl bg-emerald-500/15 p-2.5 text-xs text-emerald-200 ring-1 ring-emerald-500/30"
                          >
                            Check your email for a password reset link
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={resetBusy}
                          onClick={() => void handlePasswordReset()}
                          className="min-h-[38px] w-full rounded-xl bg-[#EF233C] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#DC1D34] disabled:opacity-50"
                        >
                          {resetBusy
                            ? 'Sending reset link...'
                            : resetSent
                              ? 'Resend Reset Link'
                              : 'Send Reset Link'}
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#EF233C]/12 p-3 text-xs text-rose-100 ring-1 ring-[#EF233C]/35"
                >
                  <p className="font-semibold text-rose-100">{error.message}</p>
                  {error.code && (
                    <p className="mt-0.5 font-mono-telemetry text-[10px] text-rose-200/75">
                      Code: {error.code}
                    </p>
                  )}
                  {error.hint && (
                    <p className="mt-1 text-[11px] leading-relaxed text-rose-200/80">
                      {error.hint}
                    </p>
                  )}
                </div>
              )}

              {notice && (
                <div className="rounded-xl bg-emerald-500/15 p-2.5 text-xs text-emerald-200 ring-1 ring-emerald-500/30">
                  {notice}
                </div>
              )}

              <TactileButton
                type="submit"
                disabled={busy}
                className="min-h-[46px] w-full rounded-2xl bg-white py-3 text-sm font-bold text-[#0A0C10] transition hover:bg-slate-200 disabled:opacity-50"
              >
                {busy
                  ? 'Connecting...'
                  : authMode === 'qr'
                    ? 'Claim QR Session'
                    : authMode === 'signup'
                      ? 'Create Account'
                      : 'Sign In'}
              </TactileButton>
            </form>
          </>
        )}

        {/* Subtle Secondary Text Links */}
        <div
          className={`mt-4 flex items-center border-t border-[#1E2430] pt-3.5 text-xs ${
            import.meta.env.DEV ? 'justify-between' : 'justify-center'
          }`}
        >
          {import.meta.env.DEV && (
            <button
              type="button"
              onClick={() => setCustomServerSheetOpen(true)}
              className="inline-flex items-center gap-1.5 text-slate-400 transition hover:text-white"
            >
              <Server className="h-3.5 w-3.5" />
              <span>{isSelfHosted ? 'Custom Server Active' : 'Use Custom Server'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => enterDemoMode(false)}
            className="font-medium text-slate-400 transition hover:text-white"
          >
            Try Demo Mode
          </button>
        </div>

        {import.meta.env.DEV && isSelfHosted && (
          <p className="mt-2 truncate text-center font-mono-telemetry text-[10px] text-slate-500">
            {customServerConfig.customSupabaseUrl}
          </p>
        )}
      </div>
    </div>
  );
};

/**
 * Shared Onboarding Step Progress Header (Screens 02–04)
 */
const OnboardingStepHeader: React.FC<{
  step: 2 | 3 | 4;
  rightAction?: React.ReactNode;
}> = ({ step, rightAction }) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs font-semibold tracking-wide text-slate-400">
        Step {step} of 4
      </span>
      {rightAction}
    </div>
    <div
      className="grid grid-cols-4 gap-2"
      role="progressbar"
      aria-label={`Onboarding progress: step ${step} of 4`}
      aria-valuenow={step}
      aria-valuemin={1}
      aria-valuemax={4}
    >
      {[1, 2, 3, 4].map((segment) => (
        <div
          key={segment}
          className={`h-1.5 rounded-full transition-colors duration-300 ${
            segment <= step ? 'bg-[#EF233C]' : 'bg-[#1E2430]'
          }`}
        />
      ))}
    </div>
  </div>
);

/**
 * Shared Sticky Bottom Action Bar (Screens 02–04)
 */
const OnboardingStickyFooter: React.FC<{
  maxWidthClass?: string;
  onBack: () => void;
  primaryLabel: string;
  onPrimary: () => void;
  primaryVariant?: 'white' | 'crimson';
  primaryDisabled?: boolean;
  showPrimaryArrow?: boolean;
}> = ({
  maxWidthClass = 'max-w-2xl',
  onBack,
  primaryLabel,
  onPrimary,
  primaryVariant = 'white',
  primaryDisabled = false,
  showPrimaryArrow = true,
}) => (
  <div
    className="fixed bottom-0 left-0 right-0 z-30 border-t border-white/10 bg-[#0A0C10]/90 backdrop-blur-xl"
    style={{ paddingBottom: 'max(0.875rem, env(safe-area-inset-bottom, 0px))' }}
  >
    <div
      className={`mx-auto flex ${maxWidthClass} items-center justify-between gap-3 px-4 pt-3.5 sm:px-6`}
    >
      <TactileButton
        type="button"
        onClick={onBack}
        className="min-h-[46px] shrink-0 rounded-2xl border border-white/10 bg-white/[0.06] px-5 py-3 text-sm font-semibold text-slate-200 transition hover:bg-white/[0.12] hover:text-white"
      >
        Back
      </TactileButton>
      <TactileButton
        type="button"
        onClick={onPrimary}
        disabled={primaryDisabled}
        className={`inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-6 py-3 text-sm font-bold transition sm:flex-initial ${
          primaryDisabled
            ? 'cursor-not-allowed border border-white/10 bg-white/[0.08] text-slate-400 opacity-60'
            : primaryVariant === 'crimson'
              ? 'bg-[#EF233C] text-white shadow-lg shadow-[#EF233C]/25 hover:bg-[#DC1D34]'
              : 'bg-white text-[#0A0C10] hover:bg-slate-200'
        }`}
      >
        <span>{primaryLabel}</span>
        {showPrimaryArrow && <ArrowRight className="h-4 w-4 shrink-0" />}
      </TactileButton>
    </div>
  </div>
);

/**
 * SCREEN 02: Fitness & Health Goals (Interactive multi-select with spring checkmarks)
 */
const GOALS_LIST: Array<{
  id: FitnessGoalId;
  title: string;
  subtitle: string;
  accent: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'strength',
    title: 'Progressive Strength & Hypertrophy',
    subtitle: 'Compound dumbbell, kettlebell & bodyweight overload tracking',
    accent: '#F59E0B',
    icon: Dumbbell,
  },
  {
    id: 'hiit',
    title: 'HIIT & VO2 Max Conditioning',
    subtitle: 'Zone 4–5 metabolic intervals calibrated to daily recovery',
    accent: '#F97316',
    icon: Flame,
  },
  {
    id: 'mobility',
    title: 'Mobility & Joint Longevity',
    subtitle: 'Decompression & active recovery sequences for stiff training days',
    accent: '#60A5FA',
    icon: Wind,
  },
  {
    id: 'better_sleep',
    title: 'Deep Sleep & Architecture',
    subtitle: 'Overnight hypnogram, SpO2 stability, and heart-rate dip timing',
    accent: '#A78BFA',
    icon: Moon,
  },
  {
    id: 'heart_health',
    title: 'Heart Health, HRV & Vitals',
    subtitle: 'Autonomic readiness, resting BPM trends, and strain balance',
    accent: '#FB7185',
    icon: HeartPulse,
  },
];

export const Screen02Goals: React.FC = () => {
  const { selectedGoals, toggleGoal, navigateTo } = useSomatra();

  return (
    <div className="mx-auto max-w-2xl bg-[#0A0C10] space-y-6 pt-5 pb-28 sm:pt-8">
      <div className="space-y-5">
        <OnboardingStepHeader step={2} />
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Select your primary focuses
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
            Somatra tailors your daily workouts and readiness alerts around these pillars.
          </p>
        </div>
      </div>

      <StaggerList className="space-y-3">
        {GOALS_LIST.map((goal) => {
          const active = selectedGoals.includes(goal.id);
          const Icon = goal.icon;
          return (
            <StaggerItem key={goal.id}>
              <TactileButton
                type="button"
                onClick={() => toggleGoal(goal.id)}
                className={`flex w-full items-center justify-between gap-4 rounded-2xl border p-4 text-left transition ${
                  active
                    ? 'border-[#EF233C]/70 bg-[#11141B] shadow-lg shadow-[#EF233C]/10'
                    : 'border-white/10 bg-[#11141B] hover:border-white/20'
                }`}
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
                    style={{
                      backgroundColor: `${goal.accent}1A`,
                      color: goal.accent,
                    }}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white sm:text-base">{goal.title}</h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{goal.subtitle}</p>
                  </div>
                </div>

                <motion.div
                  animate={{
                    scale: active ? 1 : 0.9,
                    backgroundColor: active ? '#EF233C' : 'rgba(255,255,255,0.06)',
                  }}
                  transition={SOMATRA_SPRING}
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                    active ? '' : 'border border-white/10'
                  }`}
                >
                  {active && <Check className="h-4 w-4 stroke-[3] text-white" />}
                </motion.div>
              </TactileButton>
            </StaggerItem>
          );
        })}
      </StaggerList>

      <OnboardingStickyFooter
        maxWidthClass="max-w-2xl"
        onBack={() => navigateTo('01_welcome')}
        primaryLabel="Continue"
        onPrimary={() => navigateTo('03_pairing')}
        primaryVariant="white"
        primaryDisabled={selectedGoals.length === 0}
      />
    </div>
  );
};

/**
 * SCREEN 03: Health Connect & Bluetooth HR Sensor Setup
 */
export const Screen03Pairing: React.FC = () => {
  const {
    activeWearableId,
    isWearableConnected,
    bleHrState,
    isBleSavedConnected,
    navigateTo,
  } = useSomatra();

  const healthCopy = getNativeHealthPlatformCopy();
  const hasAnyLinked =
    isWearableConnected || bleHrState.status === 'connected' || isBleSavedConnected;

  return (
    <div className="mx-auto max-w-2xl bg-[#0A0C10] space-y-5 pt-5 pb-28 sm:pt-8">
      <div className="space-y-4">
        <OnboardingStepHeader
          step={3}
          rightAction={
            <button
              type="button"
              onClick={() => {
                // Skip ONLY advances to the next step; never disconnects or clears an existing wearable.
                const next = resolveOnboardingWearableSkipState({
                  activeWearableId,
                  isWearableConnected,
                });
                navigateTo(next.nextScreen);
              }}
              className="min-h-[36px] rounded-lg px-2 py-1 text-right text-xs font-medium text-slate-400 transition hover:text-white"
            >
              {hasAnyLinked
                ? 'Skip — Keep connected'
                : 'Skip — Continue without connecting'}
            </button>
          }
        />
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Connect your health &amp; sensors
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
            Link {healthCopy.fullName} for daily sleep &amp; biometrics, a Bluetooth HR monitor for
            live workout BPM, or both at once.
          </p>
        </div>
      </div>

      <WearablePicker />

      <OnboardingStickyFooter
        maxWidthClass="max-w-2xl"
        onBack={() => navigateTo('02_goals')}
        primaryLabel={hasAnyLinked ? 'Continue' : 'Continue without connecting'}
        onPrimary={() => navigateTo('04_baseline')}
        primaryVariant="white"
      />
    </div>
  );
};

/**
 * SCREEN 04: Baseline & Permissions (Calibration + Privacy/Wellness Badges)
 */
export const Screen04Baseline: React.FC = () => {
  const {
    isWearableConnected,
    bleHrState,
    isBleSavedConnected,
    bleSavedDeviceName,
    isPro,
    openProPaywall,
    morningBriefPreferences,
    updateMorningBriefPreferences,
    completeOnboarding,
    navigateTo,
  } = useSomatra();
  const [sleepGoalHours, setSleepGoalHours] = useState(8);
  const healthCopy = getNativeHealthPlatformCopy();
  const isBleLinked = bleHrState.status === 'connected' || isBleSavedConnected;
  const connectedLabel =
    isWearableConnected && isBleLinked
      ? `${healthCopy.shortName} + BLE HR`
      : isWearableConnected
        ? healthCopy.fullName
        : isBleLinked
          ? bleHrState.deviceName ?? bleSavedDeviceName ?? 'Bluetooth HR Monitor (BLE)'
          : null;
  const connectedViaLabel =
    isWearableConnected && isBleLinked
      ? `${healthCopy.fullName} & Bluetooth LE (0x180D)`
      : isWearableConnected
        ? `Synced via ${healthCopy.fullName}`
        : isBleLinked
          ? 'Connected via Bluetooth LE (0x180D)'
          : null;

  const sleepProgressPct = ((sleepGoalHours - 6) / (9.5 - 6)) * 100;
  const formattedSleepGoal =
    sleepGoalHours % 0.5 === 0 ? sleepGoalHours.toFixed(1) : sleepGoalHours.toFixed(2);

  return (
    <div className="mx-auto max-w-2xl bg-[#0A0C10] space-y-6 pt-5 pb-28 sm:pt-8">
      <div className="space-y-5">
        <OnboardingStepHeader step={4} />
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Baseline &amp; Telemetry Permissions
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
            {connectedLabel ? (
              <>
                Preparing automatic baseline calibration for{' '}
                <span className="font-semibold text-white">{connectedLabel}</span>.
              </>
            ) : (
              `Set your personal sleep target and preferences. You can connect ${healthCopy.shortName} or a BLE sensor anytime in Settings.`
            )}
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#11141B] p-5 text-center">
          <div
            className={`flex h-16 w-16 items-center justify-center rounded-full border ${
              connectedLabel
                ? 'border-[#EF233C]/40 bg-[#EF233C]/12 text-[#EF233C]'
                : 'border-white/15 bg-white/[0.05] text-slate-300'
            }`}
          >
            {connectedLabel ? <Activity className="h-7 w-7" /> : <Watch className="h-7 w-7" />}
          </div>
          <span
            className={`mt-3.5 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
              connectedLabel
                ? 'border-[#EF233C]/35 bg-[#EF233C]/12 text-[#FF6B7B]'
                : 'border-white/10 bg-white/[0.05] text-slate-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${connectedLabel ? 'bg-[#EF233C]' : 'bg-slate-400'}`}
            />
            {connectedLabel ? 'Ready to Sync · Auto-Calibrating' : 'No Sensor Linked Yet'}
          </span>
          <p className="mt-2.5 text-sm font-bold text-white">
            {connectedLabel ?? 'Manual Tracking Ready'}
          </p>
          <p className="mt-1 max-w-[240px] text-xs leading-relaxed text-slate-400">
            {connectedLabel
              ? 'Learns your RHR & HRV baseline over your first 3–5 nights.'
              : `Log workouts and sleep right away. Connect ${healthCopy.shortName} or a BLE strap anytime in Settings.`}
          </p>
          {connectedViaLabel && (
            <p className="mt-2 text-[11px] font-medium text-slate-500">{connectedViaLabel}</p>
          )}
        </div>

        <div className="flex flex-col justify-between space-y-4 rounded-2xl border border-white/10 bg-[#11141B] p-5">
          <div className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3">
            <HeartPulse className="mt-0.5 h-4 w-4 shrink-0 text-[#EF233C]" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white">Resting HR &amp; HRV Baselines</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                {connectedLabel
                  ? `Auto-calibrates from synced ${healthCopy.shortName} history or over your first 3–5 days of wear.`
                  : 'Auto-calibrates once you pair a wearable—using synced Health history or your first 3–5 days of wear.'}
              </p>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-300">Nightly Sleep Target</span>
              <span className="font-mono-telemetry font-bold text-white">
                {formattedSleepGoal} hrs
              </span>
            </div>
            <input
              type="range"
              aria-label="Nightly Sleep Target"
              min={6}
              max={9.5}
              step={0.25}
              value={sleepGoalHours}
              onChange={(e) => setSleepGoalHours(Number(e.target.value))}
              style={{ '--range-progress': `${sleepProgressPct}%` } as React.CSSProperties}
              className="somatra-range-crimson w-full"
            />
          </div>

          <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5">
            <div className="flex items-start gap-2.5">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#00F5A0]/12 text-[#00F5A0] ring-1 ring-[#00F5A0]/25">
                <Sparkles className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-xs font-bold text-white">Morning Readiness Brief</p>
                  {!isPro && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#EF233C]/15 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-[#EF233C] ring-1 ring-[#EF233C]/35">
                      <Crown className="h-2.5 w-2.5 shrink-0" />
                      PRO
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                  Somatra automatically generates your daily brief as soon as your sleep syncs or is
                  logged.
                </p>
              </div>
            </div>

            {isPro ? (
              <div className="space-y-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={morningBriefPreferences.enabled}
                  onClick={() =>
                    updateMorningBriefPreferences({
                      enabled: !morningBriefPreferences.enabled,
                    })
                  }
                  className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#0A0C10]/70 px-3 py-2 text-left transition hover:border-white/15"
                >
                  <span className="inline-flex min-w-0 items-center gap-2 text-xs font-semibold text-slate-200">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#00F5A0]" />
                    <span className="leading-snug">Auto-generate on sleep sync</span>
                  </span>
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
                    className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#0A0C10]/70 px-3 py-2 text-left transition hover:border-white/15"
                  >
                    <span className="inline-flex min-w-0 items-center gap-2 text-xs font-semibold text-slate-200">
                      <Bell className="h-3.5 w-3.5 shrink-0 text-[#EF233C]" />
                      <span className="leading-snug">Notify when brief is ready</span>
                    </span>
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
            ) : (
              <div className="pt-0.5">
                <TactileButton
                  type="button"
                  onClick={() => openProPaywall('AI Morning Readiness Brief')}
                  className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#EF233C]/15 px-3.5 py-2 text-xs font-extrabold text-[#EF233C] ring-1 ring-[#EF233C]/35 transition hover:bg-[#EF233C]/25"
                >
                  <Crown className="h-3.5 w-3.5 shrink-0" />
                  Unlock with Pro
                </TactileButton>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Privacy & Wellness Badges */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4">
          <Lock className="h-4 w-4 text-[#EF233C]" />
          <p className="mt-2.5 text-xs font-bold text-white">Private by Design</p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            Your health data is encrypted and locked strictly to your account.
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4">
          <Activity className="h-4 w-4 text-white" />
          <p className="mt-2.5 text-xs font-bold text-white">Read-Only Biometrics</p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            Somatra never sells or shares your personal health data.
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#11141B] p-4">
          <ShieldCheck className="h-4 w-4 text-slate-300" />
          <p className="mt-2.5 text-xs font-bold text-white">Wellness Guidance</p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            Designed for fitness &amp; recovery insights—not medical diagnosis.
          </p>
        </div>
      </div>

      <OnboardingStickyFooter
        maxWidthClass="max-w-2xl"
        onBack={() => navigateTo('03_pairing')}
        primaryLabel="Enter Somatra"
        onPrimary={completeOnboarding}
        primaryVariant="crimson"
      />
    </div>
  );
};
