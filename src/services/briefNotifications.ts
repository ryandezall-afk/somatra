import { getEcosystemClient, getSession } from '../lib/ecosystem';
import type { MorningBriefPreferences } from '../types/somatra';
import type { DailyBriefRecord } from './dailyBrief';

const LOCAL_BRIEF_PREFS_KEY = 'somatra_morning_brief_prefs_v1';
const notifiedDates = new Set<string>();

export const DEFAULT_MORNING_BRIEF_PREFERENCES: MorningBriefPreferences = {
  enabled: true,
  notifyWhenReady: true,
};

function sanitizePreferences(raw: unknown): MorningBriefPreferences | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const hasEnabled = typeof obj.enabled === 'boolean';
  const hasNotify = typeof obj.notifyWhenReady === 'boolean';
  if (!hasEnabled && !hasNotify) return null;
  return {
    enabled: hasEnabled ? (obj.enabled as boolean) : DEFAULT_MORNING_BRIEF_PREFERENCES.enabled,
    notifyWhenReady: hasNotify
      ? (obj.notifyWhenReady as boolean)
      : DEFAULT_MORNING_BRIEF_PREFERENCES.notifyWhenReady,
  };
}

export function getLocalMorningBriefPreferences(): MorningBriefPreferences {
  try {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_MORNING_BRIEF_PREFERENCES };
    }
    const raw = localStorage.getItem(LOCAL_BRIEF_PREFS_KEY);
    if (!raw) return { ...DEFAULT_MORNING_BRIEF_PREFERENCES };
    const parsed = sanitizePreferences(JSON.parse(raw));
    return parsed ?? { ...DEFAULT_MORNING_BRIEF_PREFERENCES };
  } catch {
    return { ...DEFAULT_MORNING_BRIEF_PREFERENCES };
  }
}

export function saveLocalMorningBriefPreferences(prefs: MorningBriefPreferences): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LOCAL_BRIEF_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function extractMorningBriefPreferencesFromMetadata(
  metadata: Record<string, unknown> | null | undefined
): MorningBriefPreferences | null {
  if (!metadata || typeof metadata !== 'object') return null;
  return sanitizePreferences(metadata.morning_brief_preferences);
}

/**
 * Persists `morningBriefPreferences` to the authenticated user's Supabase profile
 * metadata (`auth.updateUser`). Gracefully no-ops in Demo Mode or when offline.
 */
export async function syncMorningBriefPreferencesToSupabase(
  prefs: MorningBriefPreferences
): Promise<boolean> {
  const supabase = getEcosystemClient();
  if (!supabase) return false;
  const session = await getSession();
  if (!session?.user?.id) return false;

  try {
    const { error } = await supabase.auth.updateUser({
      data: {
        morning_brief_preferences: {
          enabled: prefs.enabled,
          notifyWhenReady: prefs.notifyWhenReady,
        },
      },
    });
    if (error) {
      console.warn('[BriefPrefs] Failed to sync morning_brief_preferences:', error.message);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Future notification hook invoked right after a new Morning Readiness Brief is saved.
 *
 * Kept as a clean no-op stub for now so hooking up Capacitor Local Notifications
 * (`@capacitor/local-notifications`) or Push Notifications later is a 5-line drop-in:
 *
 * ```ts
 * await LocalNotifications.schedule({
 *   notifications: [{
 *     id: Number(brief.briefDate.replace(/-/g, '')),
 *     title: brief.headline,
 *     body: brief.summary,
 *     extra: { screen: '05_home', briefDate: brief.briefDate },
 *   }],
 * });
 * ```
 */
export function onDailyBriefGenerated(
  brief: DailyBriefRecord,
  preferences?: MorningBriefPreferences
): boolean {
  const prefs = preferences ?? getLocalMorningBriefPreferences();
  if (!prefs.notifyWhenReady) {
    return false;
  }

  // Ensure at most one notification trigger per calendar date
  if (notifiedDates.has(brief.briefDate)) {
    return false;
  }
  notifiedDates.add(brief.briefDate);

  // Ready-to-wire no-op stub for Capacitor Local Notifications / Push delivery
  return true;
}

export function clearNotifiedBriefDatesForTests(): void {
  notifiedDates.clear();
}
