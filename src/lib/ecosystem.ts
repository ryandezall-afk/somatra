import {
  claimQrSignInSession,
  createQrSignInSession,
  getAccessToken,
  getConnectionDetails,
  getConnectionState,
  getEcosystemClient,
  getLinkedServers,
  getPrimaryServer,
  getProfile,
  getSession,
  handleAuthCallbackFromUrl,
  initEcosystem,
  isEcosystemConfigured,
  normalizeServerUrl,
  onAuthStateChange,
  parseEcosystemQrPayload,
  probeServerHealth,
  removeUserServer,
  resetEcosystemClientForTests,
  serverFetch,
  signOut,
  syncPreferences,
  updateProfile,
  upsertUserServer,
  type EcosystemConnectionDetails,
  type EcosystemConnectionState,
  type EcosystemProfile,
  type EcosystemStorageAdapter,
  type QrSignInSessionResult,
  type Session,
  type User,
  type UserServer,
} from '@pos/ecosystem-core';

import { nativeFetch } from './nativeFetch';
import { isNativeCapacitorApp } from './platform';

export const CUSTOM_SUPABASE_STORAGE_KEY = 'somatra.custom_supabase.v1';
export const SOMATRA_AUTH_STORAGE_KEY = 'pos.ecosystem.supabase.auth.v1';

export interface CustomSupabaseConfig {
  useCustomServer: boolean;
  customSupabaseUrl: string;
  customSupabaseAnonKey: string;
}

const fallbackMemory = new Map<string, string>();
let cachedAccessToken: string | null = null;
let unsubscribeAuthListener: (() => void) | null = null;
const serverModeListeners = new Set<(config: CustomSupabaseConfig) => void>();
let productionCloudLockOverrideForTests: boolean | null = null;

/**
 * In Vite production builds (`!import.meta.env.DEV`), Somatra v1 locks strictly
 * to the official cloud Supabase instance and ignores any custom server config
 * stored in localStorage. In Vite dev (`import.meta.env.DEV === true`) and Node
 * unit tests (`import.meta.env === undefined`), custom server support remains
 * intact so it can be tested and re-enabled in v2.
 */
export function isProductionCloudLocked(): boolean {
  if (productionCloudLockOverrideForTests !== null) {
    return productionCloudLockOverrideForTests;
  }
  return Boolean(import.meta.env && !import.meta.env.DEV);
}

function mirrorAuthStorageToNativePreferences(
  key: string,
  action: 'set' | 'remove',
  value?: string
): void {
  if (key !== SOMATRA_AUTH_STORAGE_KEY || !isNativeCapacitorApp()) return;
  void import('@capacitor/preferences')
    .then(({ Preferences }) => {
      if (action === 'set' && typeof value === 'string') {
        return Preferences.set({ key, value });
      }
      return Preferences.remove({ key });
    })
    .catch(() => {
      // Ignore if @capacitor/preferences is unavailable
    });
}

/**
 * Hydrates `SOMATRA_AUTH_STORAGE_KEY` from native `@capacitor/preferences` (`UserDefaults`
 * on iOS / `SharedPreferences` on Android) into memory & `localStorage` BEFORE Supabase
 * initializes, so iOS WKWebView `localStorage` eviction never signs users out unexpectedly.
 */
export async function hydrateNativeAuthStorage(): Promise<void> {
  if (!isNativeCapacitorApp()) return;
  try {
    const { Preferences } = await import('@capacitor/preferences');
    const { value } = await Preferences.get({ key: SOMATRA_AUTH_STORAGE_KEY });
    if (typeof value === 'string' && value.length > 0) {
      fallbackMemory.set(SOMATRA_AUTH_STORAGE_KEY, value);
      try {
        if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
          globalThis.localStorage.setItem(SOMATRA_AUTH_STORAGE_KEY, value);
        }
      } catch {
        // ignore restricted WebView localStorage writes
      }
      return;
    }

    // Migrate any existing localStorage auth token into native Preferences once
    const existingLocal = readRawStorage(SOMATRA_AUTH_STORAGE_KEY);
    if (existingLocal) {
      await Preferences.set({ key: SOMATRA_AUTH_STORAGE_KEY, value: existingLocal });
    }
  } catch {
    // Fall back cleanly to localStorage / memory storage
  }
}

function readRawStorage(key: string): string | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      const localVal = globalThis.localStorage.getItem(key);
      if (localVal !== null) return localVal;
    }
  } catch {
    // Restricted WebView or Node test context
  }
  return fallbackMemory.get(key) ?? null;
}

function writeRawStorage(key: string, value: string): void {
  fallbackMemory.set(key, value);
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      globalThis.localStorage.setItem(key, value);
    }
  } catch {
    // Fall back to in-memory map
  }
  mirrorAuthStorageToNativePreferences(key, 'set', value);
}

function removeRawStorage(key: string): void {
  fallbackMemory.delete(key);
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      globalThis.localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
  mirrorAuthStorageToNativePreferences(key, 'remove');
}

export const somatraPersistentStorage: EcosystemStorageAdapter = {
  getItem: readRawStorage,
  setItem: writeRawStorage,
  removeItem: removeRawStorage,
};

export function getCustomSupabaseConfig(): CustomSupabaseConfig {
  if (isProductionCloudLocked()) {
    return {
      useCustomServer: false,
      customSupabaseUrl: '',
      customSupabaseAnonKey: '',
    };
  }
  const raw = readRawStorage(CUSTOM_SUPABASE_STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<CustomSupabaseConfig>;
      return {
        useCustomServer: Boolean(parsed.useCustomServer),
        customSupabaseUrl:
          typeof parsed.customSupabaseUrl === 'string' ? parsed.customSupabaseUrl.trim() : '',
        customSupabaseAnonKey:
          typeof parsed.customSupabaseAnonKey === 'string'
            ? parsed.customSupabaseAnonKey.trim()
            : '',
      };
    } catch {
      // ignore corrupted storage
    }
  }
  return {
    useCustomServer: false,
    customSupabaseUrl: '',
    customSupabaseAnonKey: '',
  };
}

export function isSelfHostedCustomServerActive(): boolean {
  if (isProductionCloudLocked()) {
    return false;
  }
  const cfg = getCustomSupabaseConfig();
  return Boolean(cfg.useCustomServer && cfg.customSupabaseUrl && cfg.customSupabaseAnonKey);
}

function saveCustomSupabaseConfig(config: CustomSupabaseConfig): CustomSupabaseConfig {
  const clean: CustomSupabaseConfig = {
    useCustomServer: Boolean(config.useCustomServer),
    customSupabaseUrl: config.customSupabaseUrl.trim().replace(/\/+$/, ''),
    customSupabaseAnonKey: config.customSupabaseAnonKey.trim(),
  };
  writeRawStorage(CUSTOM_SUPABASE_STORAGE_KEY, JSON.stringify(clean));
  return clean;
}

function readViteEnv(key: 'VITE_SUPABASE_URL' | 'VITE_SUPABASE_ANON_KEY'): string {
  const staticVal =
    key === 'VITE_SUPABASE_URL'
      ? import.meta.env && import.meta.env.VITE_SUPABASE_URL
      : import.meta.env && import.meta.env.VITE_SUPABASE_ANON_KEY;

  if (typeof staticVal === 'string' && staticVal.trim()) {
    return staticVal.trim();
  }

  try {
    const procEnv = (
      globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }
    ).process?.env;
    const procVal = procEnv?.[key];
    if (typeof procVal === 'string' && procVal.trim()) {
      return procVal.trim();
    }
  } catch {
    // ignore
  }
  return '';
}

export function resolveActiveSupabaseCredentials(): {
  supabaseUrl: string;
  supabaseAnonKey: string;
  mode: 'custom' | 'official' | 'unconfigured';
} {
  if (!isProductionCloudLocked()) {
    const custom = getCustomSupabaseConfig();
    if (custom.useCustomServer && custom.customSupabaseUrl && custom.customSupabaseAnonKey) {
      return {
        supabaseUrl: custom.customSupabaseUrl.replace(/\/+$/, ''),
        supabaseAnonKey: custom.customSupabaseAnonKey,
        mode: 'custom',
      };
    }
  }
  const supabaseUrl = readViteEnv('VITE_SUPABASE_URL');
  const supabaseAnonKey = readViteEnv('VITE_SUPABASE_ANON_KEY');
  if (supabaseUrl && supabaseAnonKey) {
    return {
      supabaseUrl: supabaseUrl.replace(/\/+$/, ''),
      supabaseAnonKey,
      mode: 'official',
    };
  }
  return {
    supabaseUrl: '',
    supabaseAnonKey: '',
    mode: 'unconfigured',
  };
}

function attachTokenSubscription(): void {
  if (unsubscribeAuthListener) {
    unsubscribeAuthListener();
    unsubscribeAuthListener = null;
  }
  if (!isEcosystemConfigured()) {
    cachedAccessToken = null;
    return;
  }
  void getSession()
    .then((session) => {
      cachedAccessToken = session?.access_token ?? null;
    })
    .catch(() => {
      cachedAccessToken = null;
    });

  unsubscribeAuthListener = onAuthStateChange((_event, session) => {
    cachedAccessToken = session?.access_token ?? null;
  });
}

function ensureEcosystemInitialized(forceReinit = false): void {
  if (forceReinit || !isEcosystemConfigured()) {
    const { supabaseUrl, supabaseAnonKey } = resolveActiveSupabaseCredentials();
    if (!supabaseUrl || !supabaseAnonKey) {
      resetEcosystemClientForTests();
      return;
    }
    initEcosystem({
      supabaseUrl,
      supabaseAnonKey,
      storageKey: SOMATRA_AUTH_STORAGE_KEY,
      storage: somatraPersistentStorage,
      fetch: nativeFetch,
    });
  }
}

export function initSomatraEcosystem(): void {
  ensureEcosystemInitialized(false);
  attachTokenSubscription();
}

export function subscribeCustomServerChanges(
  listener: (config: CustomSupabaseConfig) => void
): () => void {
  serverModeListeners.add(listener);
  return () => {
    serverModeListeners.delete(listener);
  };
}

/**
 * Switches between Official Cloud and Self-Hosted Custom Server mode.
 * Always signs out & clears active auth storage tokens before re-initializing
 * `@pos/ecosystem-core` so sessions never leak across Supabase tenants.
 */
export async function applyCustomSupabaseConfig(config: CustomSupabaseConfig): Promise<void> {
  if (isProductionCloudLocked()) {
    ensureEcosystemInitialized(true);
    attachTokenSubscription();
    const locked = getCustomSupabaseConfig();
    for (const listener of serverModeListeners) {
      listener(locked);
    }
    return;
  }

  try {
    await signOut();
  } catch {
    // ignore sign-out errors if previous endpoint is offline
  }
  removeRawStorage(SOMATRA_AUTH_STORAGE_KEY);
  cachedAccessToken = null;

  const saved = saveCustomSupabaseConfig(config);
  ensureEcosystemInitialized(true);
  attachTokenSubscription();

  for (const listener of serverModeListeners) {
    listener(saved);
  }
}

export async function resetToOfficialCloud(): Promise<void> {
  const current = getCustomSupabaseConfig();
  await applyCustomSupabaseConfig({
    ...current,
    useCustomServer: false,
  });
}

export interface FormattedAuthError {
  message: string;
  code?: string;
  status?: number;
  hint?: string;
}

/**
 * Normalizes an email address before calling Supabase auth so Android keyboard
 * autofill capitalization and trailing spaces never trigger `400 Invalid login credentials`.
 */
export function normalizeAuthEmail(email: string): string {
  return email.trim().toLowerCase();
}

function extractSupabaseHost(supabaseUrl?: string): string | null {
  if (!supabaseUrl) return null;
  try {
    return new URL(supabaseUrl).host || null;
  } catch {
    return null;
  }
}

/**
 * Extracts and formats the actual Supabase auth error message cleanly for the UI,
 * pairing the exact provider error with actionable guidance for invalid credentials,
 * unconfirmed emails, or unreachable/wrong servers.
 */
export function formatAuthError(
  err: unknown,
  options?: { supabaseUrl?: string; mode?: 'signin' | 'signup' | 'qr' | 'reset' }
): FormattedAuthError {
  const errObj =
    typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : null;

  const rawCandidates = [
    err instanceof Error ? err.message : '',
    typeof errObj?.error_description === 'string' ? errObj.error_description : '',
    typeof errObj?.msg === 'string' ? errObj.msg : '',
    typeof errObj?.message === 'string' ? errObj.message : '',
    typeof err === 'string' ? err : '',
  ];
  const rawMessage = rawCandidates.find((m) => m.trim().length > 0)?.trim() ?? '';
  const status = typeof errObj?.status === 'number' ? errObj.status : undefined;
  const rawCode =
    typeof errObj?.code === 'string' && errObj.code.trim().length > 0
      ? errObj.code.trim()
      : undefined;
  const code = rawCode ? rawCode.toLowerCase() : '';
  const lower = rawMessage.toLowerCase();
  const host = extractSupabaseHost(options?.supabaseUrl);

  const displayMessage =
    rawMessage || (status ? `Authentication failed (HTTP ${status}).` : 'Authentication failed.');

  const baseError: FormattedAuthError = {
    message: displayMessage,
    ...(rawCode ? { code: rawCode } : {}),
    ...(status !== undefined ? { status } : {}),
  };

  if (code === 'email_not_confirmed' || lower.includes('email not confirmed')) {
    return {
      ...baseError,
      hint: 'Check your inbox and confirm your email address before signing in.',
    };
  }

  if (
    code === 'invalid_credentials' ||
    lower.includes('invalid login credentials') ||
    lower.includes('invalid credentials')
  ) {
    return {
      ...baseError,
      hint: host
        ? `Double-check your email and password, or confirm this account exists on ${host}.`
        : 'Double-check your email and password and try again.',
    };
  }

  const isServerOrNetworkError =
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('fetch failed') ||
    lower.includes('invalid api key') ||
    lower.includes('no api key') ||
    lower.includes('unexpected token') ||
    status === 401 ||
    status === 404 ||
    (typeof status === 'number' && status >= 500);

  if (isServerOrNetworkError) {
    return {
      ...baseError,
      hint: host
        ? `Could not authenticate with ${host}. Check your connection or verify you are pointing to the right server.`
        : 'Could not reach the authentication server. Check your connection or server configuration.',
    };
  }

  return baseError;
}

export async function signIn(
  email: string,
  password: string
): Promise<{ session: Session | null; user: User | null }> {
  ensureEcosystemInitialized(false);
  const supabase = getEcosystemClient();
  if (!supabase) {
    throw new Error('Supabase is not configured. Check your server configuration and try again.');
  }
  const normalizedEmail = normalizeAuthEmail(email);
  const { data, error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });
  if (error) {
    throw error;
  }
  return { session: data.session, user: data.user };
}

export async function signUp(
  email: string,
  password: string,
  metadata?: { username?: string; avatar_url?: string }
): Promise<{ session: Session | null; user: User | null; isExistingAccount: boolean }> {
  ensureEcosystemInitialized(false);
  const supabase = getEcosystemClient();
  if (!supabase) {
    throw new Error('Supabase is not configured. Check your server configuration and try again.');
  }
  const normalizedEmail = normalizeAuthEmail(email);
  const { data, error } = await supabase.auth.signUp({
    email: normalizedEmail,
    password,
    options: metadata ? { data: metadata } : undefined,
  });
  if (error) {
    throw error;
  }
  const isExistingAccount = Boolean(
    !data.session &&
      data.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
  );
  return { session: data.session, user: data.user, isExistingAccount };
}

export const SOMATRA_PASSWORD_RESET_REDIRECT_URL =
  'https://ryandezall-afk.github.io/somatra-site/reset-password.html';

export async function requestPasswordReset(
  email: string,
  redirectTo: string = SOMATRA_PASSWORD_RESET_REDIRECT_URL
): Promise<void> {
  ensureEcosystemInitialized(false);
  const supabase = getEcosystemClient();
  if (!supabase) {
    throw new Error('Supabase is not configured. Check your server configuration and try again.');
  }
  const normalizedEmail = normalizeAuthEmail(email);
  if (!normalizedEmail) {
    throw new Error('Enter your email address.');
  }
  const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
    redirectTo,
  });
  if (error) {
    throw error;
  }
}

export function getCachedEcosystemAccessToken(): string | null {
  return cachedAccessToken;
}

export function _setProductionCloudLockForTests(locked: boolean | null): void {
  productionCloudLockOverrideForTests = locked;
}

export function _resetSomatraEcosystemForTests(): void {
  if (unsubscribeAuthListener) {
    unsubscribeAuthListener();
    unsubscribeAuthListener = null;
  }
  productionCloudLockOverrideForTests = null;
  cachedAccessToken = null;
  fallbackMemory.clear();
  resetEcosystemClientForTests();
}

export {
  claimQrSignInSession,
  createQrSignInSession,
  getAccessToken,
  getConnectionDetails,
  getConnectionState,
  getEcosystemClient,
  getLinkedServers,
  getPrimaryServer,
  getProfile,
  getSession,
  handleAuthCallbackFromUrl,
  initEcosystem,
  isEcosystemConfigured,
  normalizeServerUrl,
  onAuthStateChange,
  parseEcosystemQrPayload,
  probeServerHealth,
  removeUserServer,
  serverFetch,
  signOut,
  syncPreferences,
  updateProfile,
  upsertUserServer,
};

export type {
  EcosystemConnectionDetails,
  EcosystemConnectionState,
  EcosystemProfile,
  QrSignInSessionResult,
  Session,
  User,
  UserServer,
};
