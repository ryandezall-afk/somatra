import { getEcosystemClient, type Session } from '../lib/ecosystem';
import { getNativeHealthPlatformCopy } from '../lib/platform';
import type { FitnessGoalId, ScreenId, WearableProviderId } from '../types/somatra';
import { WEARABLE_PROVIDERS_CATALOG } from './wearableAdapter';

const LOCAL_ONBOARDING_KEY_PREFIX = 'somatra_onboarding_v1_';
const LOCAL_WEARABLE_KEY_PREFIX = 'somatra_wearable_v1_';
const LOCAL_WEARABLES_MAP_KEY_PREFIX = 'somatra_wearables_v2_';

const VALID_FITNESS_GOALS = new Set<FitnessGoalId>([
  'strength',
  'hiit',
  'mobility',
  'better_sleep',
  'heart_health',
]);

const VALID_WEARABLE_PROVIDERS = new Set<WearableProviderId>(
  Object.keys(WEARABLE_PROVIDERS_CATALOG) as WearableProviderId[]
);

export interface LocalOnboardingCache {
  completed: boolean;
  completedAt: string | null;
  goals?: FitnessGoalId[];
}

export interface PersistedWearableRecord {
  providerId: WearableProviderId;
  brand: string;
  status: 'connected' | 'disconnected';
  isPrimary?: boolean;
  lastSyncedAt: string | null;
  connectedAt: string;
  updatedAt: string;
}

export interface OnboardingHydrationSignals {
  profileOnboardingCompleted?: boolean | null;
  metadataOnboardingCompleted?: boolean | null;
  localOnboardingCompleted?: boolean;
  profileFitnessGoals?: FitnessGoalId[] | null;
  hasExistingWorkouts?: boolean;
  hasExistingWearables?: boolean;
  hasExistingHealthData?: boolean;
  profileTotalXp?: number | null;
  hasMorningBriefPreferences?: boolean;
}

export interface OnboardingResolution {
  completed: boolean;
  reason: 'profile_flag' | 'metadata_flag' | 'local_cache' | 'existing_data' | 'new_user';
  shouldBackfillRemote: boolean;
}

export interface HydratedWearableResolution {
  connected: boolean;
  providerId: WearableProviderId | null;
  lastSyncedAt: string | null;
  shouldBackfillRemote: boolean;
  record: PersistedWearableRecord | null;
}

export interface HydratedIntegrationsResolution {
  healthConnect: {
    connected: boolean;
    lastSyncedAt: string | null;
    record: PersistedWearableRecord | null;
    shouldBackfillRemote: boolean;
  };
  bleHr: {
    connected: boolean;
    deviceName: string | null;
    lastSyncedAt: string | null;
    record: PersistedWearableRecord | null;
    shouldBackfillRemote: boolean;
  };
}

export interface HydratedUserAccountState {
  userId: string;
  onboarding: OnboardingResolution;
  fitnessGoals: FitnessGoalId[];
  wearable: HydratedWearableResolution;
  integrations: HydratedIntegrationsResolution;
}

function safeReadStorage<T>(key: string): T | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function safeWriteStorage(key: string, value: unknown): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / restricted webview errors
  }
}

export function sanitizeFitnessGoals(raw: unknown): FitnessGoalId[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<FitnessGoalId>();
  const cleaned: FitnessGoalId[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && VALID_FITNESS_GOALS.has(item as FitnessGoalId)) {
      const id = item as FitnessGoalId;
      if (!seen.has(id)) {
        seen.add(id);
        cleaned.push(id);
      }
    }
  }
  return cleaned;
}

export function isValidWearableProviderId(value: unknown): value is WearableProviderId {
  return typeof value === 'string' && VALID_WEARABLE_PROVIDERS.has(value as WearableProviderId);
}

export function sanitizeWearableRecord(raw: unknown): PersistedWearableRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const providerRaw = obj.providerId ?? obj.provider_id;
  if (!isValidWearableProviderId(providerRaw)) return null;

  const statusRaw = obj.status ?? obj.connection_status;
  const status: 'connected' | 'disconnected' =
    statusRaw === 'disconnected' ? 'disconnected' : 'connected';
  const meta = WEARABLE_PROVIDERS_CATALOG[providerRaw];
  const nowIso = new Date().toISOString();

  return {
    providerId: providerRaw,
    brand:
      typeof obj.brand === 'string' && obj.brand.trim().length > 0
        ? obj.brand.trim()
        : meta.displayName,
    status,
    isPrimary:
      typeof obj.isPrimary === 'boolean'
        ? obj.isPrimary
        : typeof obj.is_primary === 'boolean'
          ? obj.is_primary
          : true,
    lastSyncedAt:
      typeof obj.lastSyncedAt === 'string'
        ? obj.lastSyncedAt
        : typeof obj.last_synced_at === 'string'
          ? obj.last_synced_at
          : null,
    connectedAt:
      typeof obj.connectedAt === 'string'
        ? obj.connectedAt
        : typeof obj.connected_at === 'string'
          ? obj.connected_at
          : nowIso,
    updatedAt:
      typeof obj.updatedAt === 'string'
        ? obj.updatedAt
        : typeof obj.updated_at === 'string'
          ? obj.updated_at
          : nowIso,
  };
}

// ---------------------------------------------------------------------------
// Per-User Local Storage Cache (keyed by user.id)
// ---------------------------------------------------------------------------

export function getLocalOnboardingKey(userId: string): string {
  return `${LOCAL_ONBOARDING_KEY_PREFIX}${userId}`;
}

export function getLocalWearableKey(userId: string): string {
  return `${LOCAL_WEARABLE_KEY_PREFIX}${userId}`;
}

export function getLocalWearablesMapKey(userId: string): string {
  return `${LOCAL_WEARABLES_MAP_KEY_PREFIX}${userId}`;
}

export function getLocalOnboardingCache(userId: string): LocalOnboardingCache | null {
  if (!userId) return null;
  const parsed = safeReadStorage<Partial<LocalOnboardingCache>>(getLocalOnboardingKey(userId));
  if (!parsed || typeof parsed.completed !== 'boolean') return null;
  return {
    completed: parsed.completed,
    completedAt: typeof parsed.completedAt === 'string' ? parsed.completedAt : null,
    goals: parsed.goals ? sanitizeFitnessGoals(parsed.goals) : undefined,
  };
}

export function getLocalOnboardingCompleted(userId: string): boolean {
  return Boolean(getLocalOnboardingCache(userId)?.completed);
}

export function saveLocalOnboardingCache(
  userId: string,
  cache: { completed: boolean; completedAt?: string | null; goals?: FitnessGoalId[] }
): void {
  if (!userId) return;
  const existing = getLocalOnboardingCache(userId);
  const next: LocalOnboardingCache = {
    completed: Boolean(cache.completed),
    completedAt:
      cache.completedAt !== undefined
        ? cache.completedAt
        : cache.completed
          ? existing?.completedAt ?? new Date().toISOString()
          : null,
    goals: cache.goals !== undefined ? sanitizeFitnessGoals(cache.goals) : existing?.goals,
  };
  safeWriteStorage(getLocalOnboardingKey(userId), next);
}

export function getLocalWearablesMap(
  userId: string
): Partial<Record<WearableProviderId, PersistedWearableRecord>> {
  if (!userId) return {};
  const map: Partial<Record<WearableProviderId, PersistedWearableRecord>> = {};

  // Read legacy single-wearable key first for backwards compatibility
  const legacyRaw = safeReadStorage<unknown>(getLocalWearableKey(userId));
  const legacy = sanitizeWearableRecord(legacyRaw);
  if (legacy) {
    map[legacy.providerId] = legacy;
  }

  // Merge multi-integration v2 map on top
  const rawMap = safeReadStorage<Record<string, unknown>>(getLocalWearablesMapKey(userId));
  if (rawMap && typeof rawMap === 'object') {
    for (const val of Object.values(rawMap)) {
      const sanitized = sanitizeWearableRecord(val);
      if (sanitized) {
        map[sanitized.providerId] = sanitized;
      }
    }
  }

  return map;
}

export function getLocalWearableByProvider(
  userId: string,
  providerId: WearableProviderId
): PersistedWearableRecord | null {
  return getLocalWearablesMap(userId)[providerId] ?? null;
}

export function getLocalConnectedWearable(userId: string): PersistedWearableRecord | null {
  const map = getLocalWearablesMap(userId);
  if (map.health_connect) return map.health_connect;
  const all = Object.values(map).filter((r): r is PersistedWearableRecord => Boolean(r));
  if (all.length === 0) return null;
  return all.find((r) => r.status === 'connected') ?? all[0];
}

export function saveLocalConnectedWearable(
  userId: string,
  record: PersistedWearableRecord | null
): void {
  if (!userId) return;
  if (!record) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(getLocalWearableKey(userId));
        localStorage.removeItem(getLocalWearablesMapKey(userId));
      }
    } catch {
      // ignore
    }
    return;
  }

  // Merge by providerId so saving `ble_hr` NEVER overwrites `health_connect` and vice versa
  const existingMap = getLocalWearablesMap(userId);
  existingMap[record.providerId] = record;
  safeWriteStorage(getLocalWearablesMapKey(userId), existingMap);

  // Also keep legacy single key updated for Health Connect / primary provider
  if (record.providerId !== 'ble_hr') {
    safeWriteStorage(getLocalWearableKey(userId), record);
  }
}

// ---------------------------------------------------------------------------
// Pure Decision Resolvers & Formatters (Unit-Testable)
// ---------------------------------------------------------------------------

/**
 * Determines whether a signed-in user should bypass `Flow1Onboarding` and route
 * directly to Home (`05_home`). Returning users with `onboarding_completed === true`
 * OR existing goals/workouts/wearables/health records/XP automatically bypass onboarding.
 */
export function resolveUserOnboardingDecision(
  signals: OnboardingHydrationSignals
): OnboardingResolution {
  if (signals.profileOnboardingCompleted === true) {
    return {
      completed: true,
      reason: 'profile_flag',
      shouldBackfillRemote: false,
    };
  }

  if (signals.metadataOnboardingCompleted === true) {
    return {
      completed: true,
      reason: 'metadata_flag',
      shouldBackfillRemote: true,
    };
  }

  if (signals.localOnboardingCompleted === true) {
    return {
      completed: true,
      reason: 'local_cache',
      shouldBackfillRemote: true,
    };
  }

  const hasExistingData =
    Boolean(signals.profileFitnessGoals && signals.profileFitnessGoals.length > 0) ||
    Boolean(signals.hasExistingWorkouts) ||
    Boolean(signals.hasExistingWearables) ||
    Boolean(signals.hasExistingHealthData) ||
    (typeof signals.profileTotalXp === 'number' && signals.profileTotalXp > 0) ||
    Boolean(signals.hasMorningBriefPreferences);

  if (hasExistingData) {
    return {
      completed: true,
      reason: 'existing_data',
      shouldBackfillRemote: true,
    };
  }

  return {
    completed: false,
    reason: 'new_user',
    shouldBackfillRemote: false,
  };
}

export function resolvePostAuthTargetScreen(onboardingCompleted: boolean): ScreenId {
  return onboardingCompleted ? '05_home' : '02_goals';
}

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Merges remote (`user_wearables`), `auth.user_metadata`, and per-user `localStorage`
 * wearable records for a single integration provider.
 */
export function resolveHydratedWearableState(sources: {
  remoteWearable?: PersistedWearableRecord | null;
  metadataWearable?: PersistedWearableRecord | null;
  localWearable?: PersistedWearableRecord | null;
}): HydratedWearableResolution {
  const remote = sources.remoteWearable ?? null;
  const meta = sources.metadataWearable ?? null;
  const local = sources.localWearable ?? null;

  const remoteCandidate = remote ?? meta;

  let chosen: PersistedWearableRecord | null = null;
  let shouldBackfillRemote = false;

  if (remoteCandidate && local) {
    const remoteTs = parseTimestampMs(remoteCandidate.updatedAt);
    const localTs = parseTimestampMs(local.updatedAt);
    if (localTs > remoteTs) {
      chosen = local;
      shouldBackfillRemote = true;
    } else {
      chosen = remoteCandidate;
      shouldBackfillRemote = !remote && Boolean(meta);
    }
  } else if (remoteCandidate) {
    chosen = remoteCandidate;
    shouldBackfillRemote = !remote && Boolean(meta);
  } else if (local) {
    chosen = local;
    shouldBackfillRemote = true;
  }

  if (!chosen) {
    return {
      connected: false,
      providerId: null,
      lastSyncedAt: null,
      shouldBackfillRemote: false,
      record: null,
    };
  }

  return {
    connected: chosen.status === 'connected',
    providerId: chosen.providerId,
    lastSyncedAt: chosen.lastSyncedAt,
    shouldBackfillRemote,
    record: chosen,
  };
}

/**
 * Resolves both real integrations (`health_connect` and `ble_hr`) independently so
 * both can be connected at the same time without interfering with each other.
 * Legacy brand rows (e.g. `garmin`, `fitbit`, `oura`) migrate seamlessly into Health Connect.
 */
export function resolveHydratedIntegrations(sources: {
  remoteRecords?: PersistedWearableRecord[];
  metadataRecords?: PersistedWearableRecord[];
  localMap?: Partial<Record<WearableProviderId, PersistedWearableRecord>>;
}): HydratedIntegrationsResolution {
  const remoteList = sources.remoteRecords ?? [];
  const metaList = sources.metadataRecords ?? [];
  const localMap = sources.localMap ?? {};

  const pickHealthConnectCandidate = (
    list: PersistedWearableRecord[]
  ): PersistedWearableRecord | null => {
    const explicit = list.find((r) => r.providerId === 'health_connect');
    if (explicit) return explicit;
    // Legacy brand rows (anything other than `ble_hr` / `basic_band`) count as Health Connect
    const legacy = list.find(
      (r) => r.providerId !== 'ble_hr' && r.providerId !== 'basic_band'
    );
    return legacy ?? null;
  };

  const localList = Object.values(localMap).filter(
    (r): r is PersistedWearableRecord => Boolean(r)
  );

  const hc = resolveHydratedWearableState({
    remoteWearable: pickHealthConnectCandidate(remoteList),
    metadataWearable: pickHealthConnectCandidate(metaList),
    localWearable: pickHealthConnectCandidate(localList),
  });

  const ble = resolveHydratedWearableState({
    remoteWearable: remoteList.find((r) => r.providerId === 'ble_hr') ?? null,
    metadataWearable: metaList.find((r) => r.providerId === 'ble_hr') ?? null,
    localWearable: localMap.ble_hr ?? null,
  });

  return {
    healthConnect: {
      connected: hc.connected,
      lastSyncedAt: hc.lastSyncedAt,
      record: hc.record,
      shouldBackfillRemote: hc.shouldBackfillRemote,
    },
    bleHr: {
      connected: ble.connected,
      deviceName: ble.record?.brand ?? null,
      lastSyncedAt: ble.lastSyncedAt,
      record: ble.record,
      shouldBackfillRemote: ble.shouldBackfillRemote,
    },
  };
}

/**
 * Pure transition for the Onboarding wearable step "Skip" action:
 * strictly advances to `04_baseline` and NEVER disconnects, nulls, or overwrites
 * an existing connected wearable.
 */
export function resolveOnboardingWearableSkipState(current: {
  activeWearableId: WearableProviderId;
  isWearableConnected: boolean;
}): {
  nextScreen: '04_baseline';
  activeWearableId: WearableProviderId;
  isWearableConnected: boolean;
} {
  return {
    nextScreen: '04_baseline',
    activeWearableId: current.activeWearableId,
    isWearableConnected: current.isWearableConnected,
  };
}

export function formatRelativeSyncTime(
  iso: string | null | undefined,
  nowMs: number = Date.now()
): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return null;
  const diffMin = Math.max(0, Math.round((nowMs - parsed) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.round(diffHr / 24)}d ago`;
}

/**
 * Formats the Home screen top sync banner using active real integration names
 * instead of hardcoded watch brands.
 */
export function formatActiveIntegrationsSyncBanner(params: {
  isDemoMode: boolean;
  healthConnectConnected: boolean;
  healthConnectLastSyncedAt?: string | null;
  bleConnected: boolean;
  bleDeviceName?: string | null;
  nowMs?: number;
}): string {
  const healthLabel = getNativeHealthPlatformCopy().shortName;

  if (params.isDemoMode) {
    return `Demo Mode · Synced with ${healthLabel} · Just now`;
  }

  const relativeTime = formatRelativeSyncTime(params.healthConnectLastSyncedAt, params.nowMs);

  if (params.healthConnectConnected && params.bleConnected) {
    return relativeTime
      ? `Synced with ${healthLabel} + BLE HR · ${relativeTime}`
      : `Connected to ${healthLabel} + BLE HR`;
  }

  if (params.healthConnectConnected) {
    return relativeTime
      ? `Synced with ${healthLabel} · ${relativeTime}`
      : `Connected to ${healthLabel}`;
  }

  if (params.bleConnected) {
    const label = params.bleDeviceName?.trim() || 'Bluetooth HR (BLE)';
    return `Connected to ${label} · Live BPM ready`;
  }

  return 'No integration connected · Workouts & manual logs sync to Supabase';
}

// ---------------------------------------------------------------------------
// Supabase Persistence & Hydration (with graceful metadata + local fallback)
// ---------------------------------------------------------------------------

export function buildWearableRecord(params: {
  providerId: WearableProviderId;
  brand?: string;
  status: 'connected' | 'disconnected';
  lastSyncedAt?: string | null;
  previous?: PersistedWearableRecord | null;
  nowIso?: string;
}): PersistedWearableRecord {
  const now = params.nowIso ?? new Date().toISOString();
  const meta = WEARABLE_PROVIDERS_CATALOG[params.providerId];
  return {
    providerId: params.providerId,
    brand: params.brand?.trim() || meta.displayName,
    status: params.status,
    isPrimary: params.providerId === 'health_connect' ? params.status === 'connected' : false,
    lastSyncedAt:
      params.lastSyncedAt !== undefined
        ? params.lastSyncedAt
        : params.previous?.providerId === params.providerId
          ? params.previous.lastSyncedAt
          : null,
    connectedAt:
      params.previous?.providerId === params.providerId && params.previous.connectedAt
        ? params.previous.connectedAt
        : now,
    updatedAt: now,
  };
}

export async function persistOnboardingCompleted(
  userId: string,
  options?: { goals?: FitnessGoalId[] }
): Promise<boolean> {
  if (!userId) return false;
  const nowIso = new Date().toISOString();
  const cleanGoals = options?.goals ? sanitizeFitnessGoals(options.goals) : undefined;

  saveLocalOnboardingCache(userId, {
    completed: true,
    completedAt: nowIso,
    goals: cleanGoals,
  });

  const supabase = getEcosystemClient();
  if (!supabase) return false;

  let persistedRemote = false;

  try {
    const profilePatch: Record<string, unknown> = {
      id: userId,
      onboarding_completed: true,
      onboarding_completed_at: nowIso,
      updated_at: nowIso,
    };
    if (cleanGoals && cleanGoals.length > 0) {
      profilePatch.fitness_goals = cleanGoals;
    }
    const { error } = await supabase
      .from('profiles')
      .upsert(profilePatch, { onConflict: 'id' });
    if (!error) {
      persistedRemote = true;
    }
  } catch {
    // Gracefully fall through to user_metadata mirror
  }

  try {
    const metaPatch: Record<string, unknown> = {
      somatra_onboarding_completed: true,
      somatra_onboarding_completed_at: nowIso,
    };
    if (cleanGoals && cleanGoals.length > 0) {
      metaPatch.somatra_fitness_goals = cleanGoals;
    }
    const { error } = await supabase.auth.updateUser({ data: metaPatch });
    if (!error) {
      persistedRemote = true;
    }
  } catch {
    // ignore offline errors
  }

  return persistedRemote;
}

export async function persistFitnessGoals(
  userId: string,
  goals: FitnessGoalId[]
): Promise<void> {
  if (!userId) return;
  const cleanGoals = sanitizeFitnessGoals(goals);
  const existing = getLocalOnboardingCache(userId);
  saveLocalOnboardingCache(userId, {
    completed: Boolean(existing?.completed),
    completedAt: existing?.completedAt ?? null,
    goals: cleanGoals,
  });

  const supabase = getEcosystemClient();
  if (!supabase) return;

  try {
    await supabase
      .from('profiles')
      .upsert(
        {
          id: userId,
          fitness_goals: cleanGoals,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
  } catch {
    // ignore if migration pending
  }

  try {
    await supabase.auth.updateUser({
      data: { somatra_fitness_goals: cleanGoals },
    });
  } catch {
    // ignore offline errors
  }
}

/**
 * Persists a single integration (`health_connect` or `ble_hr`) to per-user
 * `localStorage`, `public.user_wearables`, and `auth.user_metadata` WITHOUT
 * overwriting or clearing other connected integrations.
 */
export async function persistWearableState(
  userId: string,
  record: PersistedWearableRecord
): Promise<boolean> {
  if (!userId) return false;

  // 1. Immediately merge into per-user localStorage map (never wipes sibling integrations)
  saveLocalConnectedWearable(userId, record);

  const supabase = getEcosystemClient();
  if (!supabase) return false;

  let persistedRemote = false;

  // 2. Upsert ONLY this `(user_id, provider_id)` row in `public.user_wearables`
  try {
    const { error } = await supabase.from('user_wearables').upsert(
      {
        user_id: userId,
        provider_id: record.providerId,
        brand: record.brand,
        connection_status: record.status,
        is_primary: record.providerId === 'health_connect' ? record.status === 'connected' : false,
        last_synced_at: record.lastSyncedAt,
        connected_at: record.connectedAt,
        updated_at: record.updatedAt,
      },
      { onConflict: 'user_id,provider_id' }
    );
    if (!error) {
      persistedRemote = true;
    }
  } catch {
    // Gracefully fall through to user_metadata mirror
  }

  // 3. Mirror full multi-integration map on Supabase auth user_metadata
  try {
    const mergedMap = getLocalWearablesMap(userId);
    const metaPayload: Record<string, unknown> = {
      somatra_connected_wearables: mergedMap,
    };
    if (record.providerId !== 'ble_hr') {
      metaPayload.somatra_connected_wearable = record;
    }
    const { error } = await supabase.auth.updateUser({ data: metaPayload });
    if (!error) {
      persistedRemote = true;
    }
  } catch {
    // ignore offline errors
  }

  return persistedRemote;
}

function extractMetadataWearables(userMeta: Record<string, unknown>): PersistedWearableRecord[] {
  const out = new Map<WearableProviderId, PersistedWearableRecord>();

  const legacy = sanitizeWearableRecord(userMeta.somatra_connected_wearable);
  if (legacy) {
    out.set(legacy.providerId, legacy);
  }

  const rawMap = userMeta.somatra_connected_wearables;
  if (rawMap && typeof rawMap === 'object') {
    for (const val of Object.values(rawMap as Record<string, unknown>)) {
      const rec = sanitizeWearableRecord(val);
      if (rec) {
        out.set(rec.providerId, rec);
      }
    }
  }

  return Array.from(out.values());
}

/**
 * Hydrates a signed-in user's onboarding status, fitness goals, and connected integrations
 * (`health_connect` and `ble_hr` independently) from Supabase + per-user `localStorage`.
 */
export async function hydrateUserAccountState(
  session: Session
): Promise<HydratedUserAccountState> {
  const userId = session.user.id;
  const userMeta = (session.user.user_metadata ?? {}) as Record<string, unknown>;
  const localOnboarding = getLocalOnboardingCache(userId);
  const localMap = getLocalWearablesMap(userId);

  const metadataOnboardingCompleted =
    typeof userMeta.somatra_onboarding_completed === 'boolean'
      ? userMeta.somatra_onboarding_completed
      : null;
  const metadataGoals = sanitizeFitnessGoals(userMeta.somatra_fitness_goals);
  const metadataRecords = extractMetadataWearables(userMeta);
  const hasMorningBriefPreferences = Boolean(
    userMeta.morning_brief_preferences && typeof userMeta.morning_brief_preferences === 'object'
  );

  let profileOnboardingCompleted: boolean | null = null;
  let profileGoals: FitnessGoalId[] = [];
  let profileTotalXp: number | null = null;
  let remoteRecords: PersistedWearableRecord[] = [];
  let hasExistingWorkouts = false;
  let hasExistingHealthData = false;

  const supabase = getEcosystemClient();
  if (supabase) {
    const [
      profileRes,
      wearablesRes,
      workoutsRes,
      sleepRes,
      vitalsRes,
      wellnessRes,
      playlistsRes,
    ] = await Promise.all([
      (async () => {
        try {
          const res = await supabase
            .from('profiles')
            .select('onboarding_completed, fitness_goals, total_xp')
            .eq('id', userId)
            .maybeSingle();
          if (!res.error) return res.data as Record<string, unknown> | null;
          const fallback = await supabase
            .from('profiles')
            .select('total_xp')
            .eq('id', userId)
            .maybeSingle();
          return (fallback.data as Record<string, unknown> | null) ?? null;
        } catch {
          return null;
        }
      })(),
      (async () => {
        try {
          const res = await supabase
            .from('user_wearables')
            .select(
              'provider_id, brand, connection_status, is_primary, last_synced_at, connected_at, updated_at'
            )
            .eq('user_id', userId)
            .order('updated_at', { ascending: false })
            .limit(10);
          if (res.error || !Array.isArray(res.data)) return [] as PersistedWearableRecord[];
          return res.data
            .map((row) => sanitizeWearableRecord(row))
            .filter((r): r is PersistedWearableRecord => r !== null);
        } catch {
          return [] as PersistedWearableRecord[];
        }
      })(),
      (async () => {
        try {
          const res = await supabase
            .from('fitness_workout_logs')
            .select('id')
            .eq('user_id', userId)
            .limit(1);
          return !res.error && Array.isArray(res.data) && res.data.length > 0;
        } catch {
          return false;
        }
      })(),
      (async () => {
        try {
          const res = await supabase
            .from('fitness_sleep_sessions')
            .select('id')
            .eq('user_id', userId)
            .limit(1);
          return !res.error && Array.isArray(res.data) && res.data.length > 0;
        } catch {
          return false;
        }
      })(),
      (async () => {
        try {
          const res = await supabase
            .from('fitness_health_vitals')
            .select('id')
            .eq('user_id', userId)
            .limit(1);
          return !res.error && Array.isArray(res.data) && res.data.length > 0;
        } catch {
          return false;
        }
      })(),
      (async () => {
        try {
          const res = await supabase
            .from('fitness_daily_wellness')
            .select('id')
            .eq('user_id', userId)
            .limit(1);
          return !res.error && Array.isArray(res.data) && res.data.length > 0;
        } catch {
          return false;
        }
      })(),
      (async () => {
        try {
          const res = await supabase
            .from('fitness_playlists')
            .select('id')
            .eq('user_id', userId)
            .limit(1);
          return !res.error && Array.isArray(res.data) && res.data.length > 0;
        } catch {
          return false;
        }
      })(),
    ]);

    if (profileRes) {
      if (typeof profileRes.onboarding_completed === 'boolean') {
        profileOnboardingCompleted = profileRes.onboarding_completed;
      }
      profileGoals = sanitizeFitnessGoals(profileRes.fitness_goals);
      if (typeof profileRes.total_xp === 'number') {
        profileTotalXp = profileRes.total_xp;
      }
    }

    remoteRecords = wearablesRes;
    hasExistingWorkouts = workoutsRes;
    hasExistingHealthData = sleepRes || vitalsRes || wellnessRes || playlistsRes;
  }

  const resolvedGoals =
    profileGoals.length > 0
      ? profileGoals
      : metadataGoals.length > 0
        ? metadataGoals
        : localOnboarding?.goals ?? [];

  const integrations = resolveHydratedIntegrations({
    remoteRecords,
    metadataRecords,
    localMap,
  });

  const wearable: HydratedWearableResolution = {
    connected: integrations.healthConnect.connected,
    providerId: integrations.healthConnect.connected
      ? 'health_connect'
      : integrations.healthConnect.record?.providerId ?? null,
    lastSyncedAt: integrations.healthConnect.lastSyncedAt,
    shouldBackfillRemote: integrations.healthConnect.shouldBackfillRemote,
    record: integrations.healthConnect.record,
  };

  const onboarding = resolveUserOnboardingDecision({
    profileOnboardingCompleted,
    metadataOnboardingCompleted,
    localOnboardingCompleted: localOnboarding?.completed ?? false,
    profileFitnessGoals: resolvedGoals,
    hasExistingWorkouts,
    hasExistingWearables:
      integrations.healthConnect.connected ||
      integrations.bleHr.connected ||
      remoteRecords.length > 0,
    hasExistingHealthData,
    profileTotalXp,
    hasMorningBriefPreferences,
  });

  if (onboarding.completed) {
    saveLocalOnboardingCache(userId, {
      completed: true,
      goals: resolvedGoals.length > 0 ? resolvedGoals : undefined,
    });
  }
  if (integrations.healthConnect.record) {
    saveLocalConnectedWearable(userId, integrations.healthConnect.record);
  }
  if (integrations.bleHr.record) {
    saveLocalConnectedWearable(userId, integrations.bleHr.record);
  }

  if (onboarding.completed && onboarding.shouldBackfillRemote) {
    void persistOnboardingCompleted(userId, {
      goals: resolvedGoals.length > 0 ? resolvedGoals : undefined,
    });
  }
  if (integrations.healthConnect.record && integrations.healthConnect.shouldBackfillRemote) {
    void persistWearableState(userId, integrations.healthConnect.record);
  }
  if (integrations.bleHr.record && integrations.bleHr.shouldBackfillRemote) {
    void persistWearableState(userId, integrations.bleHr.record);
  }

  return {
    userId,
    onboarding,
    fitnessGoals: resolvedGoals,
    wearable,
    integrations,
  };
}
