import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type {
  CustomerInfo,
  PurchasesIntroPrice,
  PurchasesPackage,
} from '@revenuecat/purchases-capacitor';
import {
  getEcosystemClient,
  getSession,
  isSelfHostedCustomServerActive,
  somatraPersistentStorage,
  subscribeCustomServerChanges,
} from '../lib/ecosystem';
import { getNativeHealthPlatformCopy, openExternalUrl } from '../lib/platform';

export type SomatraEntitlementId = 'pro';

export const PRO_STORAGE_KEY = 'somatra.revenuecat.pro_override.v1';

export interface EntitlementState {
  granted: boolean;
  reason: 'self_hosted_bypass' | 'pro_subscription' | 'free_tier';
  revenueCatConfigured: boolean;
}

export interface SomatraOfferingPackage {
  identifier: string;
  packageType: 'annual' | 'monthly';
  title: string;
  priceString: string;
  periodLabel: string;
  monthlyEquivalentString: string;
  savingsBadge?: string;
  trialCopy?: string;
  rawPackage?: PurchasesPackage;
}

export interface PurchaseActionResult {
  success: boolean;
  isPro: boolean;
  cancelled?: boolean;
  message?: string;
}

export interface SomatraOfferingMetadata {
  annualBadge: string;
  paywallSubtitle: string;
}

export interface SomatraOfferingsResult {
  packages: SomatraOfferingPackage[];
  metadata: SomatraOfferingMetadata;
}

export const DEFAULT_OFFERING_METADATA: SomatraOfferingMetadata = {
  annualBadge: 'LAUNCH PRICE · SAVE 37%',
  paywallSubtitle: 'Early-access rate — lock in your launch price for life.',
};

export const DEFAULT_WEB_OFFERINGS: SomatraOfferingPackage[] = [
  {
    identifier: '$rc_annual',
    packageType: 'annual',
    title: 'Annual Plan',
    priceString: '$59.99',
    periodLabel: '/yr',
    monthlyEquivalentString: '$4.99/mo · billed annually',
    savingsBadge: DEFAULT_OFFERING_METADATA.annualBadge,
    trialCopy: '7-day free trial, cancel anytime',
  },
  {
    identifier: '$rc_monthly',
    packageType: 'monthly',
    title: 'Monthly Plan',
    priceString: '$7.99',
    periodLabel: '/mo',
    monthlyEquivalentString: 'Flexible monthly billing · cancel anytime',
  },
];

export const APPLE_STANDARD_EULA_URL =
  'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

export const DEFAULT_PRIVACY_POLICY_URL =
  'https://ryandezall-afk.github.io/somatra-site/privacypolicy.html';

export function resolveLegalUrls(): { termsUrl: string; privacyPolicyUrl: string } {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const customTerms = env?.VITE_TERMS_URL?.trim();
  const customPrivacy = env?.VITE_PRIVACY_POLICY_URL?.trim();
  return {
    termsUrl: customTerms && /^https?:\/\//i.test(customTerms) ? customTerms : APPLE_STANDARD_EULA_URL,
    privacyPolicyUrl:
      customPrivacy && /^https?:\/\//i.test(customPrivacy)
        ? customPrivacy
        : DEFAULT_PRIVACY_POLICY_URL,
  };
}

/**
 * Formats StoreKit / Play Billing introductory offer metadata into accurate user-facing copy.
 * Returns `undefined` when no introductory offer exists or when the user is ineligible on iOS.
 */
export function formatIntroPriceCopy(
  introPrice: PurchasesIntroPrice | null | undefined,
  eligibilityStatus?: number | null
): string | undefined {
  // INTRO_ELIGIBILITY_STATUS: 1 = INELIGIBLE, 3 = NO_INTRO_OFFER_EXISTS
  if (eligibilityStatus === 1 || eligibilityStatus === 3) {
    return undefined;
  }
  if (!introPrice) return undefined;

  const units = Math.max(1, Math.round(introPrice.periodNumberOfUnits || 0));
  const rawUnit = String(introPrice.periodUnit || '').toUpperCase();
  const unitSingular =
    rawUnit === 'DAY'
      ? 'day'
      : rawUnit === 'WEEK'
        ? 'week'
        : rawUnit === 'MONTH'
          ? 'month'
          : rawUnit === 'YEAR'
            ? 'year'
            : '';

  if (introPrice.price === 0) {
    if (unitSingular) {
      return `${units}-${unitSingular} free trial, cancel anytime`;
    }
    return 'Free trial included, cancel anytime';
  }

  if (introPrice.price > 0 && introPrice.priceString) {
    const unitLabel = unitSingular ? `${units} ${unitSingular}${units === 1 ? '' : 's'}` : 'intro period';
    return `Intro offer: ${introPrice.priceString} for ${unitLabel}`;
  }

  return undefined;
}

export async function openManageSubscriptions(): Promise<void> {
  if (isNativePurchasesPlatform()) {
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      const maybeShow = (Purchases as unknown as { showManageSubscriptions?: () => Promise<void> })
        .showManageSubscriptions;
      if (typeof maybeShow === 'function') {
        await maybeShow();
        return;
      }
    } catch {
      // Fall back to official store subscriptions URL
    }
  }
  await openExternalUrl(getNativeHealthPlatformCopy().manageSubscriptionsUrl);
}

export function resolveOfferingMetadata(
  rawMetadata?: Record<string, unknown> | null
): SomatraOfferingMetadata {
  const annualBadge =
    typeof rawMetadata?.annual_badge === 'string' && rawMetadata.annual_badge.trim()
      ? rawMetadata.annual_badge.trim()
      : DEFAULT_OFFERING_METADATA.annualBadge;
  const paywallSubtitle =
    typeof rawMetadata?.paywall_subtitle === 'string' && rawMetadata.paywall_subtitle.trim()
      ? rawMetadata.paywall_subtitle.trim()
      : DEFAULT_OFFERING_METADATA.paywallSubtitle;
  return { annualBadge, paywallSubtitle };
}

const proListeners = new Set<() => void>();
let nativeProEntitlementActive = false;
let remoteProfileProActive = false;
let revenueCatInitializedForUser: string | null = null;
let cachedNativePackages = new Map<string, PurchasesPackage>();

function notifyProListeners(): void {
  for (const listener of proListeners) {
    listener();
  }
}

export function isNativePurchasesPlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function readRevenueCatApiKey(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const platform = Capacitor.getPlatform();
    if (platform === 'ios') {
      return (
        env?.VITE_REVENUECAT_APPLE_API_KEY?.trim() ||
        env?.VITE_REVENUECAT_PUBLIC_KEY?.trim() ||
        ''
      );
    }
    return (
      env?.VITE_REVENUECAT_GOOGLE_API_KEY?.trim() ||
      env?.VITE_REVENUECAT_PUBLIC_KEY?.trim() ||
      ''
    );
  } catch {
    return '';
  }
}

export function isRevenueCatConfigured(): boolean {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return Boolean(
      env?.VITE_REVENUECAT_PUBLIC_KEY?.trim() ||
        env?.VITE_REVENUECAT_APPLE_API_KEY?.trim() ||
        env?.VITE_REVENUECAT_GOOGLE_API_KEY?.trim()
    );
  } catch {
    return false;
  }
}

export function getLocalProSubscriptionFlag(): boolean {
  return somatraPersistentStorage.getItem(PRO_STORAGE_KEY) === 'true';
}

export function setLocalProSubscriptionFlag(enabled: boolean): void {
  if (enabled) {
    somatraPersistentStorage.setItem(PRO_STORAGE_KEY, 'true');
  } else {
    somatraPersistentStorage.removeItem(PRO_STORAGE_KEY);
  }
  notifyProListeners();
}

export function clearRemoteProEntitlement(): void {
  if (remoteProfileProActive) {
    remoteProfileProActive = false;
    notifyProListeners();
  }
}

export async function resetRevenueCatSession(): Promise<void> {
  nativeProEntitlementActive = false;
  remoteProfileProActive = false;
  cachedNativePackages.clear();
  setLocalProSubscriptionFlag(false);

  if (isNativePurchasesPlatform() && revenueCatInitializedForUser !== null) {
    revenueCatInitializedForUser = null;
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      await Purchases.logOut();
    } catch {
      // Ignore if already anonymous or SDK not configured
    }
  }
  notifyProListeners();
}

/**
 * Syncs server-authoritative Pro status (`profiles.is_pro` / `pro_expires_at`) from Supabase
 * so RevenueCat webhook grants and server entitlements unlock Pro seamlessly across devices.
 */
export async function syncRemoteProEntitlementFromSupabase(): Promise<boolean> {
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) {
    clearRemoteProEntitlement();
    return false;
  }

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('is_pro, pro_expires_at')
      .eq('id', session.user.id)
      .maybeSingle();

    const appMetaPro = session.user.app_metadata?.is_pro === true;
    const profilePro =
      !error &&
      data?.is_pro === true &&
      (!data.pro_expires_at || Date.parse(String(data.pro_expires_at)) > Date.now());
    const nextActive = Boolean(profilePro || appMetaPro);

    if (remoteProfileProActive !== nextActive) {
      remoteProfileProActive = nextActive;
      notifyProListeners();
    }
    return nextActive;
  } catch {
    return remoteProfileProActive;
  }
}

function applyNativeCustomerInfo(customerInfo: CustomerInfo | null | undefined): boolean {
  const active = Boolean(customerInfo?.entitlements?.active?.['pro']);
  nativeProEntitlementActive = active;
  notifyProListeners();
  return active;
}

/**
 * Configures RevenueCat on native Android/iOS once a Supabase user ID is available.
 * Gracefully no-ops on Web without importing native modules.
 */
export async function configureRevenueCat(appUserId?: string | null): Promise<boolean> {
  if (!isNativePurchasesPlatform()) return false;

  const apiKey = readRevenueCatApiKey();
  if (!apiKey) return false;

  const normalizedUserId = appUserId?.trim() || 'anonymous';
  try {
    const { Purchases } = await import('@revenuecat/purchases-capacitor');

    if (revenueCatInitializedForUser === null) {
      await Purchases.configure({
        apiKey,
        appUserID: appUserId?.trim() || undefined,
      });
      revenueCatInitializedForUser = normalizedUserId;
    } else if (
      appUserId?.trim() &&
      revenueCatInitializedForUser !== normalizedUserId
    ) {
      await Purchases.logIn({ appUserID: appUserId.trim() });
      revenueCatInitializedForUser = normalizedUserId;
    }

    const { customerInfo } = await Purchases.getCustomerInfo();
    return applyNativeCustomerInfo(customerInfo);
  } catch (err) {
    console.warn('[RevenueCat] configure failed:', err);
    return false;
  }
}

export async function refreshRevenueCatProStatus(): Promise<boolean> {
  if (!isNativePurchasesPlatform() || revenueCatInitializedForUser === null) {
    return resolveEntitlement('pro').granted;
  }
  try {
    const { Purchases } = await import('@revenuecat/purchases-capacitor');
    const { customerInfo } = await Purchases.getCustomerInfo();
    return applyNativeCustomerInfo(customerInfo);
  } catch {
    return resolveEntitlement('pro').granted;
  }
}

/**
 * Loads live Monthly & Annual packages plus remote Offering metadata from RevenueCat on Android/iOS,
 * or returns clean display defaults (`$59.99/yr`, `$7.99/mo`) when offerings have not loaded yet.
 */
export async function fetchRevenueCatOfferings(): Promise<SomatraOfferingsResult> {
  if (!isNativePurchasesPlatform() || !readRevenueCatApiKey()) {
    return {
      packages: DEFAULT_WEB_OFFERINGS,
      metadata: DEFAULT_OFFERING_METADATA,
    };
  }

  try {
    if (revenueCatInitializedForUser === null) {
      await configureRevenueCat();
    }
    const { Purchases } = await import('@revenuecat/purchases-capacitor');
    const offerings = await Purchases.getOfferings();
    const current = offerings.current;
    if (!current) {
      return {
        packages: DEFAULT_WEB_OFFERINGS,
        metadata: DEFAULT_OFFERING_METADATA,
      };
    }

    const metadata = resolveOfferingMetadata(
      (current as { metadata?: Record<string, unknown> }).metadata
    );

    const mapped: SomatraOfferingPackage[] = [];
    const nextCache = new Map<string, PurchasesPackage>();

    const annualPkg =
      current.annual ??
      current.availablePackages.find(
        (p) =>
          String(p.packageType).toUpperCase() === 'ANNUAL' ||
          p.identifier.toLowerCase().includes('annual') ||
          p.identifier.toLowerCase().includes('year')
      );

    const monthlyPkg =
      current.monthly ??
      current.availablePackages.find(
        (p) =>
          String(p.packageType).toUpperCase() === 'MONTHLY' ||
          p.identifier.toLowerCase().includes('month')
      );

    // Check StoreKit intro/trial eligibility on iOS so returning users aren't promised an ineligible trial
    const eligibilityMap: Record<string, number | undefined> = {};
    if (Capacitor.getPlatform() === 'ios') {
      const productIds = [annualPkg?.product?.identifier, monthlyPkg?.product?.identifier].filter(
        (id): id is string => Boolean(id)
      );
      if (productIds.length > 0) {
        try {
          const elig = await Purchases.checkTrialOrIntroductoryPriceEligibility({
            productIdentifiers: productIds,
          });
          for (const [prodId, info] of Object.entries(elig ?? {})) {
            eligibilityMap[prodId] = info?.status;
          }
        } catch {
          // If StoreKit eligibility lookup fails, fall back cleanly to introPrice metadata
        }
      }
    }

    if (annualPkg) {
      nextCache.set(annualPkg.identifier, annualPkg);
      const priceNum = Number(annualPkg.product.price) || 59.99;
      const monthlyEq = (priceNum / 12).toFixed(2);
      const currencySymbol = annualPkg.product.priceString.replace(/[\d.,\s]+/g, '') || '$';
      const trialCopy = formatIntroPriceCopy(
        annualPkg.product.introPrice,
        eligibilityMap[annualPkg.product.identifier]
      );
      mapped.push({
        identifier: annualPkg.identifier,
        packageType: 'annual',
        title: 'Annual Plan',
        priceString: annualPkg.product.priceString,
        periodLabel: '/yr',
        monthlyEquivalentString: `${currencySymbol}${monthlyEq}/mo · billed annually`,
        savingsBadge: metadata.annualBadge,
        ...(trialCopy ? { trialCopy } : {}),
        rawPackage: annualPkg,
      });
    }

    if (monthlyPkg) {
      nextCache.set(monthlyPkg.identifier, monthlyPkg);
      const monthlyTrialCopy = formatIntroPriceCopy(
        monthlyPkg.product.introPrice,
        eligibilityMap[monthlyPkg.product.identifier]
      );
      mapped.push({
        identifier: monthlyPkg.identifier,
        packageType: 'monthly',
        title: 'Monthly Plan',
        priceString: monthlyPkg.product.priceString,
        periodLabel: '/mo',
        monthlyEquivalentString: 'Flexible monthly billing · cancel anytime',
        ...(monthlyTrialCopy ? { trialCopy: monthlyTrialCopy } : {}),
        rawPackage: monthlyPkg,
      });
    }

    if (mapped.length > 0) {
      cachedNativePackages = nextCache;
      return { packages: mapped, metadata };
    }

    return {
      packages: DEFAULT_WEB_OFFERINGS.map((p) =>
        p.packageType === 'annual' ? { ...p, savingsBadge: metadata.annualBadge } : p
      ),
      metadata,
    };
  } catch (err) {
    console.warn('[RevenueCat] getOfferings failed, using display defaults:', err);
    return {
      packages: DEFAULT_WEB_OFFERINGS,
      metadata: DEFAULT_OFFERING_METADATA,
    };
  }
}

/**
 * Triggers the native Google Play / App Store billing sheet via RevenueCat.
 * On Web, returns clean user-facing copy without crashing.
 */
export async function purchaseRevenueCatPackage(
  packageIdentifier: string
): Promise<PurchaseActionResult> {
  if (!isNativePurchasesPlatform()) {
    return {
      success: false,
      isPro: resolveEntitlement('pro').granted,
      message: 'Subscriptions are available in the Somatra mobile app.',
    };
  }

  try {
    if (revenueCatInitializedForUser === null) {
      await configureRevenueCat();
    }
    if (!cachedNativePackages.has(packageIdentifier)) {
      await fetchRevenueCatOfferings();
    }
    const targetPkg = cachedNativePackages.get(packageIdentifier);
    if (!targetPkg) {
      return {
        success: false,
        isPro: resolveEntitlement('pro').granted,
        message: 'This subscription plan is temporarily unavailable. Please try again shortly.',
      };
    }

    const { Purchases } = await import('@revenuecat/purchases-capacitor');
    const result = await Purchases.purchasePackage({ aPackage: targetPkg });
    const isPro = applyNativeCustomerInfo(result.customerInfo);
    return {
      success: isPro,
      isPro,
      message: isPro
        ? 'Welcome to Somatra Pro! Full biometrics and live telemetry unlocked.'
        : 'Purchase completed, awaiting entitlement activation.',
    };
  } catch (err) {
    const code = (err as { code?: string | number; userCancelled?: boolean })?.userCancelled;
    const msg = err instanceof Error ? err.message : 'Purchase could not be completed.';
    const cancelled = Boolean(code) || /cancel/i.test(msg);
    return {
      success: false,
      isPro: resolveEntitlement('pro').granted,
      cancelled,
      message: cancelled ? undefined : msg,
    };
  }
}

/**
 * Restores previous purchases via RevenueCat (required by Google Play & Apple).
 */
export async function restoreRevenueCatPurchases(): Promise<PurchaseActionResult> {
  if (!isNativePurchasesPlatform()) {
    const currentPro = resolveEntitlement('pro').granted;
    return {
      success: currentPro,
      isPro: currentPro,
      message: currentPro
        ? 'Somatra Pro is already active.'
        : 'Restore Purchases is available in the Somatra mobile app.',
    };
  }

  try {
    if (revenueCatInitializedForUser === null) {
      await configureRevenueCat();
    }
    const { Purchases } = await import('@revenuecat/purchases-capacitor');
    const { customerInfo } = await Purchases.restorePurchases();
    const isPro = applyNativeCustomerInfo(customerInfo);
    const storeAccountName = getNativeHealthPlatformCopy().storeAccountName;
    return {
      success: isPro,
      isPro,
      message: isPro
        ? 'Somatra Pro subscription restored!'
        : `No active Somatra Pro subscription found on this ${storeAccountName}.`,
    };
  } catch (err) {
    return {
      success: false,
      isPro: resolveEntitlement('pro').granted,
      message: err instanceof Error ? err.message : 'Unable to restore purchases right now.',
    };
  }
}

/**
 * Pure resolver for unit testing and non-React callers:
 * - YouTube workout library is ALWAYS 100% free (never checked against 'pro').
 * - Self-Hosted Custom Server mode AUTOMATICALLY returns `granted: true` (`self_hosted_bypass`).
 * - Official Cloud mode checks RevenueCat / active Pro subscription state.
 */
export function resolveEntitlement(entitlement: SomatraEntitlementId): EntitlementState {
  const revenueCatConfigured = isRevenueCatConfigured();

  if (entitlement === 'pro') {
    if (isSelfHostedCustomServerActive()) {
      return {
        granted: true,
        reason: 'self_hosted_bypass',
        revenueCatConfigured,
      };
    }
    if (nativeProEntitlementActive || remoteProfileProActive || getLocalProSubscriptionFlag()) {
      return {
        granted: true,
        reason: 'pro_subscription',
        revenueCatConfigured,
      };
    }
  }

  return {
    granted: false,
    reason: 'free_tier',
    revenueCatConfigured,
  };
}

/**
 * RevenueCat-ready React hook for gating advanced health intelligence
 * (deep sleep diagnostics, multi-wearable cloud sync, long-term vitals trends).
 * Automatically returns `true` when Self-Hosted Custom Server mode is active.
 */
export function useEntitlement(entitlement: SomatraEntitlementId): boolean {
  const [granted, setGranted] = useState<boolean>(() => resolveEntitlement(entitlement).granted);

  useEffect(() => {
    const sync = () => {
      setGranted(resolveEntitlement(entitlement).granted);
    };
    sync();

    const unsubServer = subscribeCustomServerChanges(sync);
    proListeners.add(sync);
    return () => {
      unsubServer();
      proListeners.delete(sync);
    };
  }, [entitlement]);

  return granted;
}

export function useEntitlementDetails(entitlement: SomatraEntitlementId): EntitlementState {
  const [details, setDetails] = useState<EntitlementState>(() => resolveEntitlement(entitlement));

  useEffect(() => {
    const sync = () => {
      setDetails(resolveEntitlement(entitlement));
    };
    sync();

    const unsubServer = subscribeCustomServerChanges(sync);
    proListeners.add(sync);
    return () => {
      unsubServer();
      proListeners.delete(sync);
    };
  }, [entitlement]);

  return details;
}
