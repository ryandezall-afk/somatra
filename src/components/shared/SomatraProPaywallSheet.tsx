import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  Bluetooth,
  Check,
  Crown,
  Loader2,
  Moon,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useSomatra } from '../../state/SomatraContext';
import {
  isNativePurchasesPlatform,
  resolveLegalUrls,
  setLocalProSubscriptionFlag,
} from '../../services/entitlement';
import { getNativeHealthPlatformCopy, openExternalUrl } from '../../lib/platform';
import { SomatraLogo } from '../SomatraLogo';
import { SOMATRA_SPRING, TactileButton } from '../motion/MotionPrimitives';
import { useAppScrollLock } from '../../lib/scrollLock';

function buildProHighlights(healthPlatformShortName: string) {
  return [
    {
      icon: Sparkles,
      title: 'AI Morning Readiness Brief',
      desc: 'Once-a-day coaching summary, daily plan & muscle-recovery workout picks',
    },
    {
      icon: Moon,
      title: 'Sleep Stages & Diagnostics',
      desc: 'Hypnogram, Sleep Debt, Circadian Consistency & Overnight Alerts',
    },
    {
      icon: Activity,
      title: 'Full Wearable Sync',
      desc: `Automatic 7-day ${healthPlatformShortName} sync (HRV, SpO2, Respiratory Rate)`,
    },
    {
      icon: Bluetooth,
      title: 'Live BLE Heart Rate & Zones',
      desc: 'Real-time BPM, Z1–Z5 zones & +30% Intensity XP Multiplier',
    },
    {
      icon: BarChart3,
      title: 'Unlimited Analytics',
      desc: 'Full training load & recovery history across every workout',
    },
  ];
}

export const SomatraProPaywallSheet: React.FC = () => {
  const {
    proPaywallOpen,
    proPaywallFeatureLabel,
    closeProPaywall,
    proOfferings,
    proOfferingMetadata,
    purchasePro,
    restorePurchases,
  } = useSomatra();

  const annualDefault =
    proOfferings.find((p) => p.packageType === 'annual')?.identifier ??
    proOfferings[0]?.identifier ??
    '$rc_annual';

  const [selectedPkgId, setSelectedPkgId] = useState<string>(annualDefault);
  const [purchasing, setPurchasing] = useState<boolean>(false);
  const [restoring, setRestoring] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [privacySheetOpen, setPrivacySheetOpen] = useState<boolean>(false);

  const healthCopy = getNativeHealthPlatformCopy();
  const proHighlights = buildProHighlights(healthCopy.shortName);
  const legalUrls = resolveLegalUrls();

  useAppScrollLock(proPaywallOpen);

  useEffect(() => {
    if (proPaywallOpen) {
      setSelectedPkgId(annualDefault);
      setStatusMsg(null);
      setPurchasing(false);
      setRestoring(false);
      setPrivacySheetOpen(false);
    }
  }, [proPaywallOpen, annualDefault]);

  useEffect(() => {
    if (!proPaywallOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeProPaywall();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [proPaywallOpen, closeProPaywall]);

  const selectedPlan =
    proOfferings.find((p) => p.identifier === selectedPkgId) ?? proOfferings[0];
  const isNative = isNativePurchasesPlatform();

  const handleContinue = async () => {
    if (!selectedPlan || purchasing || restoring) return;
    setPurchasing(true);
    setStatusMsg(null);
    try {
      const res = await purchasePro(selectedPlan.identifier);
      if (res.message) {
        setStatusMsg(res.message);
      }
    } finally {
      setPurchasing(false);
    }
  };

  const handleRestore = async () => {
    if (purchasing || restoring) return;
    setRestoring(true);
    setStatusMsg(null);
    try {
      const res = await restorePurchases();
      if (res.message) {
        setStatusMsg(res.message);
      }
    } finally {
      setRestoring(false);
    }
  };

  const handleWebPreviewUnlock = () => {
    setLocalProSubscriptionFlag(true);
    closeProPaywall();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {proPaywallOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-end justify-center pt-safe sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="somatra-pro-paywall-title"
        >
          {/* Obsidian Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeProPaywall}
            onTouchMove={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            style={{ touchAction: 'none' }}
            className="fixed inset-0 touch-none bg-black/80 backdrop-blur-md"
          />

          {/* Paywall Sheet */}
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 32, scale: 0.98 }}
            transition={SOMATRA_SPRING}
            style={{ touchAction: 'auto' }}
            className="pointer-events-auto relative z-10 flex max-h-[calc(100dvh-24px)] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-white/12 bg-[#0A0C10] shadow-[0_24px_80px_rgba(0,0,0,0.85)] sm:rounded-3xl"
          >
            {/* Subtle top crimson radial accent */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(ellipse_at_top,rgba(239,35,60,0.22),transparent_70%)]"
            />

            {/* Close Button */}
            <button
              type="button"
              onClick={closeProPaywall}
              aria-label="Close Somatra Pro paywall"
              className="absolute right-4 top-4 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-[#11141B]/90 text-slate-300 transition hover:border-white/25 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Scrollable Body */}
            <div
              style={{ touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' }}
              className="relative z-10 flex-1 min-h-0 space-y-5 overflow-y-auto overscroll-contain touch-pan-y px-5 pt-6 pb-[max(24px,env(safe-area-inset-bottom,0px))]"
            >
              {/* Header */}
              <div className="space-y-3 pr-8">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#EF233C]/40 bg-[#EF233C]/15 shadow-[0_0_24px_rgba(239,35,60,0.3)]">
                    <SomatraLogo variant="icon" size={22} />
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EF233C]/40 bg-[#EF233C]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#EF233C]">
                    <Crown className="h-3 w-3" />
                    SOMATRA PRO
                  </span>
                </div>

                <div>
                  <h2
                    id="somatra-pro-paywall-title"
                    className="text-2xl font-extrabold leading-tight tracking-tight text-white"
                  >
                    Unlock Full Biometrics &amp; Live Telemetry
                  </h2>
                  {proPaywallFeatureLabel ? (
                    <p className="mt-1.5 text-xs font-medium text-slate-300">
                      Upgrade to unlock{' '}
                      <span className="font-bold text-white">{proPaywallFeatureLabel}</span> —{' '}
                      {proOfferingMetadata.paywallSubtitle}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-xs text-slate-300">
                      {proOfferingMetadata.paywallSubtitle}
                    </p>
                  )}
                </div>
              </div>

              {/* Value Breakdown */}
              <div className="space-y-2.5 rounded-2xl border border-white/8 bg-[#11141B]/90 p-3.5">
                {proHighlights.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.title} className="flex items-start gap-3">
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EF233C]/12 text-[#EF233C]">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-white">{item.title}</p>
                        <p className="text-[11px] leading-snug text-slate-400">{item.desc}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Plan Selector Cards */}
              <div className="space-y-2.5" role="radiogroup" aria-label="Choose a Somatra Pro plan">
                {proOfferings.map((pkg) => {
                  const selected = pkg.identifier === selectedPkgId;
                  const isAnnual = pkg.packageType === 'annual';
                  return (
                    <button
                      key={pkg.identifier}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setSelectedPkgId(pkg.identifier)}
                      className={`relative flex w-full items-center justify-between gap-3 rounded-2xl border p-4 text-left transition ${
                        selected
                          ? 'border-[#EF233C] bg-[#EF233C]/10 shadow-[0_0_24px_rgba(239,35,60,0.18)]'
                          : 'border-white/10 bg-[#11141B] hover:border-white/25'
                      }`}
                    >
                      {isAnnual && (pkg.savingsBadge || proOfferingMetadata.annualBadge) && (
                        <span className="absolute -top-2.5 left-4 rounded-full bg-[#EF233C] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white shadow-sm">
                          {pkg.savingsBadge || proOfferingMetadata.annualBadge}
                        </span>
                      )}

                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                            selected
                              ? 'border-[#EF233C] bg-[#EF233C] text-white'
                              : 'border-white/25 bg-transparent'
                          }`}
                        >
                          {selected && <Check className="h-3 w-3 stroke-[3]" />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-white">{pkg.title}</p>
                          <p className="text-[11px] text-slate-400">
                            {pkg.monthlyEquivalentString}
                          </p>
                          {pkg.trialCopy && (
                            <p className="mt-0.5 text-[11px] font-semibold text-[#FF6B7B]">
                              {pkg.trialCopy}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="font-mono-telemetry text-lg font-extrabold text-white tabular-nums">
                          {pkg.priceString}
                          <span className="text-xs font-semibold text-slate-400">
                            {pkg.periodLabel}
                          </span>
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Status / Error Message */}
              {statusMsg && (
                <div className="rounded-xl border border-white/10 bg-[#11141B] px-3.5 py-2.5 text-center text-xs text-slate-300">
                  {statusMsg}
                </div>
              )}

              {/* Primary Crimson Pulse CTA */}
              <div className="space-y-2">
                <TactileButton
                  type="button"
                  disabled={purchasing || restoring}
                  onClick={() => void handleContinue()}
                  className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#EF233C] px-5 py-3.5 text-sm font-extrabold text-white shadow-[0_8px_28px_rgba(239,35,60,0.4)] transition hover:bg-[#dc1e35] disabled:opacity-70"
                >
                  {purchasing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Processing…
                    </>
                  ) : selectedPlan?.trialCopy ? (
                    'Start Free Trial'
                  ) : (
                    'Continue'
                  )}
                </TactileButton>

                {import.meta.env.DEV && !isNative && (
                  <button
                    type="button"
                    onClick={handleWebPreviewUnlock}
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-bold text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#EF233C]" />
                    Unlock Pro (Local Dev)
                  </button>
                )}

                {/* App Store Guideline 3.1.2 Auto-Renewal Disclosure */}
                <p className="pt-1 text-center text-[10px] leading-relaxed text-slate-400">
                  {selectedPlan
                    ? `${selectedPlan.title} (${selectedPlan.priceString}${selectedPlan.periodLabel}). `
                    : ''}
                  {healthCopy.isIos
                    ? 'Payment will be charged to your Apple Account at confirmation of purchase (or at the end of any eligible free trial). Subscription automatically renews unless canceled at least 24 hours before the end of the current period. Manage or cancel anytime in your Apple Account Settings.'
                    : 'Payment is billed through your store account at confirmation of purchase (or after any eligible free trial). Subscription automatically renews unless canceled at least 24 hours before the end of the current period. Manage or cancel anytime in your store subscription settings.'}
                </p>
              </div>

              {/* Footer: Restore Purchases + Terms (EULA) + Privacy Policy */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-3 text-[11px] text-slate-400">
                <button
                  type="button"
                  disabled={restoring || purchasing}
                  onClick={() => void handleRestore()}
                  className="inline-flex items-center gap-1.5 font-semibold text-slate-300 transition hover:text-white disabled:opacity-60"
                >
                  {restoring ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3 w-3" />
                  )}
                  Restore Purchases
                </button>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(legalUrls.termsUrl)}
                    className="underline-offset-2 transition hover:text-white hover:underline"
                  >
                    Terms of Use (EULA)
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (legalUrls.privacyPolicyUrl) {
                        void openExternalUrl(legalUrls.privacyPolicyUrl);
                      } else if (!isNative) {
                        void openExternalUrl('/privacypolicy.html');
                      } else {
                        setPrivacySheetOpen((open) => !open);
                      }
                    }}
                    className="underline-offset-2 transition hover:text-white hover:underline"
                  >
                    Privacy Policy
                  </button>
                </div>
              </div>

              {privacySheetOpen && (
                <div className="space-y-2 rounded-2xl border border-white/10 bg-[#11141B] p-3.5 text-[11px] leading-relaxed text-slate-300">
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-white">Health Data &amp; Privacy Summary</p>
                    <button
                      type="button"
                      onClick={() => setPrivacySheetOpen(false)}
                      className="text-[10px] font-bold text-slate-400 hover:text-white"
                    >
                      Hide
                    </button>
                  </div>
                  <p>
                    Somatra reads only the {healthCopy.fullName} metrics you explicitly authorize
                    (sleep, heart rate, HRV, SpO2, respiratory rate, VO2 Max, steps, and workouts)
                    to generate recovery and training insights. Health data is never sold or used
                    for advertising.
                  </p>
                  <p className="text-slate-400">
                    Manage permissions anytime in{' '}
                    {healthCopy.isIos
                      ? 'iOS Settings → Health → Data Access & Devices → Somatra'
                      : 'Android Settings → Health Connect → App permissions → Somatra'}
                    , or permanently delete your account under Somatra Settings → Account &amp;
                    Privacy.
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
