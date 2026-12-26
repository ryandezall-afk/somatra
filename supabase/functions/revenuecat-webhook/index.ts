// ============================================================================
// Supabase Edge Function: revenuecat-webhook
// File: somatra/supabase/functions/revenuecat-webhook/index.ts
//
// Receives RevenueCat server-to-server subscription webhooks and updates
// server-authoritative Somatra Pro columns (`is_pro`, `pro_expires_at`) on
// `public.profiles` using `SUPABASE_SERVICE_ROLE_KEY`.
//
// Matches the exact entitlement check used by `supabase/functions/daily-brief`:
//   profileRow?.is_pro === true &&
//   (!profileRow.pro_expires_at || Date.parse(profileRow.pro_expires_at) > Date.now())
//
// Required Supabase Edge Function Secrets:
//   - SUPABASE_URL
//   - SUPABASE_SERVICE_ROLE_KEY
//   - REVENUECAT_WEBHOOK_SECRET
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface RevenueCatWebhookEvent {
  id?: string;
  type?: string;
  app_user_id?: string | null;
  original_app_user_id?: string | null;
  aliases?: string[] | null;
  entitlement_id?: string | null;
  entitlement_ids?: string[] | null;
  expiration_at_ms?: number | null;
  product_id?: string | null;
  store?: string | null;
  environment?: string | null;
}

interface RevenueCatWebhookBody {
  api_version?: string;
  event?: RevenueCatWebhookEvent;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PRO_GRANT_EVENTS = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'PRODUCT_CHANGE',
  'UNCANCELLATION',
  'NON_RENEWING_PURCHASE',
]);

const PRO_REVOKE_EVENTS = new Set(['EXPIRATION']);

const PRO_EXPIRATION_SYNC_ONLY_EVENTS = new Set(['CANCELLATION', 'BILLING_ISSUE']);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

function timingSafeEqualString(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function verifyWebhookAuthorization(authHeader: string | null, expectedSecret: string): boolean {
  const incoming = (authHeader ?? '').trim();
  if (!incoming || !expectedSecret) return false;

  if (timingSafeEqualString(incoming, expectedSecret)) {
    return true;
  }

  const bearerMatch = /^Bearer\s+(.+)$/i.exec(incoming);
  if (bearerMatch?.[1] && timingSafeEqualString(bearerMatch[1].trim(), expectedSecret)) {
    return true;
  }

  return false;
}

function resolveSupabaseUserId(event: RevenueCatWebhookEvent): string | null {
  const candidates: string[] = [];
  if (typeof event.app_user_id === 'string') {
    candidates.push(event.app_user_id.trim());
  }
  if (typeof event.original_app_user_id === 'string') {
    candidates.push(event.original_app_user_id.trim());
  }
  if (Array.isArray(event.aliases)) {
    for (const alias of event.aliases) {
      if (typeof alias === 'string') {
        candidates.push(alias.trim());
      }
    }
  }

  for (const id of candidates) {
    if (UUID_PATTERN.test(id)) {
      return id;
    }
  }
  return null;
}

function referencesProEntitlement(event: RevenueCatWebhookEvent): boolean {
  const ids: string[] = [];
  if (Array.isArray(event.entitlement_ids)) {
    for (const id of event.entitlement_ids) {
      if (typeof id === 'string' && id.trim()) {
        ids.push(id.trim().toLowerCase());
      }
    }
  }
  if (typeof event.entitlement_id === 'string' && event.entitlement_id.trim()) {
    ids.push(event.entitlement_id.trim().toLowerCase());
  }

  // If RevenueCat omits entitlement IDs on an event, default to handling it for the Pro tier
  if (ids.length === 0) return true;
  return ids.includes('pro');
}

function parseExpirationIso(expirationAtMs: unknown): string | null {
  if (typeof expirationAtMs === 'number' && Number.isFinite(expirationAtMs) && expirationAtMs > 0) {
    return new Date(expirationAtMs).toISOString();
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
    const serviceRoleKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
    const webhookSecret = (Deno.env.get('REVENUECAT_WEBHOOK_SECRET') ?? '').trim();

    if (!supabaseUrl || !serviceRoleKey || !webhookSecret) {
      return jsonResponse(
        { error: 'Server configuration error: missing required webhook or Supabase secrets' },
        500
      );
    }

    if (!verifyWebhookAuthorization(req.headers.get('Authorization'), webhookSecret)) {
      return jsonResponse({ error: 'Unauthorized: invalid webhook authorization header' }, 401);
    }

    let body: RevenueCatWebhookBody;
    try {
      body = (await req.json()) as RevenueCatWebhookBody;
    } catch {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }

    const event = body?.event;
    if (!event || typeof event !== 'object') {
      return jsonResponse({ error: 'Missing RevenueCat event object' }, 400);
    }

    const eventType = typeof event.type === 'string' ? event.type.trim().toUpperCase() : '';
    if (!eventType) {
      return jsonResponse({ error: 'Missing event.type' }, 400);
    }

    if (eventType === 'TEST') {
      return jsonResponse({ ok: true, ignored: true, reason: 'test_event' });
    }

    if (!referencesProEntitlement(event)) {
      return jsonResponse({
        ok: true,
        ignored: true,
        eventType,
        reason: 'non_pro_entitlement',
      });
    }

    const userId = resolveSupabaseUserId(event);
    if (!userId) {
      // Return 200 so RevenueCat does not retry anonymous pre-login purchases indefinitely
      return jsonResponse({
        ok: true,
        ignored: true,
        eventType,
        reason: 'no_supabase_user_uuid',
      });
    }

    const isGrant = PRO_GRANT_EVENTS.has(eventType);
    const isRevoke = PRO_REVOKE_EVENTS.has(eventType);
    const isExpirationSyncOnly = PRO_EXPIRATION_SYNC_ONLY_EVENTS.has(eventType);

    if (!isGrant && !isRevoke && !isExpirationSyncOnly) {
      return jsonResponse({
        ok: true,
        ignored: true,
        eventType,
        reason: 'unhandled_event_type',
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const expirationIso = parseExpirationIso(event.expiration_at_ms);

    if (isExpirationSyncOnly) {
      // On CANCELLATION or BILLING_ISSUE, user retains Pro access until the current
      // billing period ends (RevenueCat will emit EXPIRATION when access actually lapses).
      if (!expirationIso) {
        return jsonResponse({
          ok: true,
          ignored: true,
          eventType,
          reason: 'no_expiration_timestamp_to_sync',
        });
      }

      const { error: syncErr } = await adminClient
        .from('profiles')
        .update({ pro_expires_at: expirationIso })
        .eq('id', userId);

      if (syncErr) {
        console.error('[revenuecat-webhook] Failed syncing pro_expires_at:', syncErr.message);
        return jsonResponse({ error: 'Failed to update profile expiration timestamp' }, 500);
      }

      return jsonResponse({
        ok: true,
        eventType,
        userId,
        pro_expires_at: expirationIso,
      });
    }

    const updatePayload = isGrant
      ? {
          is_pro: true,
          pro_expires_at: expirationIso,
        }
      : {
          is_pro: false,
          pro_expires_at: expirationIso ?? new Date().toISOString(),
        };

    const { data: updatedRows, error: updateErr } = await adminClient
      .from('profiles')
      .update(updatePayload)
      .eq('id', userId)
      .select('id, is_pro, pro_expires_at');

    if (updateErr) {
      console.error('[revenuecat-webhook] Profile update failed:', updateErr.message);
      return jsonResponse({ error: 'Failed to update profile Pro entitlement' }, 500);
    }

    if (!updatedRows || updatedRows.length === 0) {
      // Profile row may not exist yet for a newly-created user; upsert defensively
      const { error: upsertErr } = await adminClient.from('profiles').upsert(
        {
          id: userId,
          ...updatePayload,
        },
        { onConflict: 'id' }
      );
      if (upsertErr) {
        console.error('[revenuecat-webhook] Profile upsert failed:', upsertErr.message);
        return jsonResponse({ error: 'Failed to persist profile Pro entitlement' }, 500);
      }
    }

    return jsonResponse({
      ok: true,
      eventType,
      userId,
      is_pro: updatePayload.is_pro,
      pro_expires_at: updatePayload.pro_expires_at,
    });
  } catch (err) {
    console.error('[revenuecat-webhook] Unhandled error:', err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Internal webhook error' },
      500
    );
  }
});
