import { useEffect, useState } from 'react';
import {
  isSelfHostedCustomServerActive,
  somatraPersistentStorage,
  subscribeCustomServerChanges,
} from '../lib/ecosystem';

export type SomatraEntitlementId = 'pro';

export const PRO_STORAGE_KEY = 'somatra.revenuecat.pro_override.v1';

export interface EntitlementState {
  granted: boolean;
  reason: 'self_hosted_bypass' | 'pro_subscription' | 'free_tier';
  revenueCatConfigured: boolean;
}

const proListeners = new Set<() => void>();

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
  for (const listener of proListeners) {
    listener();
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
    if (getLocalProSubscriptionFlag()) {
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
