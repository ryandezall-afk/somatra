// ============================================================================
// Supabase Edge Function: delete-account
// File: somatra/supabase/functions/delete-account/index.ts
//
// Permanently deletes the authenticated user's account and associated data
// (required for Apple App Store Guideline 5.1.1(v) compliance).
//
// Security:
// - Verifies the caller's Supabase user JWT (`Authorization: Bearer <token>`).
// - Uses `SUPABASE_SERVICE_ROLE_KEY` strictly server-side to clean up any
//   user-scoped rows and call `auth.admin.deleteUser(user.id)`.
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, DELETE, OPTIONS',
};

const USER_ID_TABLES = [
  'user_wearables',
  'daily_briefs',
  'user_achievements',
  'xp_ledger',
  'league_standings',
  'fitness_curated_sessions',
  'fitness_followed_creators',
  'fitness_saved_playlists',
  'fitness_daily_wellness',
  'fitness_health_vitals',
  'fitness_sleep_sessions',
  'fitness_workout_logs',
  'qr_login_sessions',
  'user_servers',
] as const;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

function isMissingRelationError(code?: string | null, message?: string | null): boolean {
  if (code === '42P01' || code === 'PGRST205') return true;
  const msg = (message ?? '').toLowerCase();
  return msg.includes('does not exist') || msg.includes('could not find the table');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST' && req.method !== 'DELETE') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
    const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse(
        { error: 'Server configuration error: missing Supabase credentials' },
        500
      );
    }

    // 1. Authenticate caller via Supabase JWT
    const authHeader = req.headers.get('Authorization') ?? '';
    const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!tokenMatch?.[1]) {
      return jsonResponse({ error: 'Unauthorized: missing Bearer token' }, 401);
    }
    const jwt = tokenMatch[1].trim();

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: authData, error: authError } = await adminClient.auth.getUser(jwt);
    if (authError || !authData?.user?.id) {
      return jsonResponse({ error: 'Unauthorized: invalid or expired session token' }, 401);
    }

    const userId = authData.user.id;

    // 2. Defensive cleanup of user rows that may not have ON DELETE CASCADE in older deployments
    const { error: friendsErr } = await adminClient
      .from('friendships')
      .delete()
      .or(`user_id.eq.${userId},friend_id.eq.${userId}`);
    if (friendsErr && !isMissingRelationError(friendsErr.code, friendsErr.message)) {
      console.warn('[delete-account] friendships cleanup warning:', friendsErr.message);
    }

    for (const table of USER_ID_TABLES) {
      const { error: tblErr } = await adminClient.from(table).delete().eq('user_id', userId);
      if (tblErr && !isMissingRelationError(tblErr.code, tblErr.message)) {
        console.warn(`[delete-account] ${table} cleanup warning:`, tblErr.message);
      }
    }

    const { error: profileErr } = await adminClient.from('profiles').delete().eq('id', userId);
    if (profileErr && !isMissingRelationError(profileErr.code, profileErr.message)) {
      console.warn('[delete-account] profiles cleanup warning:', profileErr.message);
    }

    // 3. Permanently delete the Supabase Auth user (cascades any remaining foreign keys)
    const { error: deleteErr } = await adminClient.auth.admin.deleteUser(userId);
    if (deleteErr) {
      console.error('[delete-account] auth.admin.deleteUser failed:', deleteErr.message);
      return jsonResponse(
        { error: deleteErr.message || 'Unable to delete account right now.' },
        500
      );
    }

    return jsonResponse({
      deleted: true,
      userId,
    });
  } catch (err) {
    console.error('[delete-account] Unhandled error:', err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal account deletion error' },
      500
    );
  }
});
