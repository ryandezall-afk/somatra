-- ============================================================================
-- Somatra — Server-Authoritative Pro Entitlement Columns on `public.profiles`
-- File: supabase/migrations/20261225160000_add_profiles_pro_entitlement.sql
--
-- Stores server-authoritative Somatra Pro status (`is_pro`, `pro_expires_at`)
-- on `public.profiles` so Edge Functions (such as `daily-brief`) can verify
-- Pro subscriptions server-side before invoking paid AI models.
--
-- Security:
-- - A BEFORE UPDATE trigger prevents authenticated/anon clients from modifying
--   `is_pro` or `pro_expires_at` directly via RLS; only `service_role` (e.g.,
--   RevenueCat webhooks or server admin tasks) may grant/revoke Pro status.
-- ============================================================================

alter table public.profiles
  add column if not exists is_pro boolean not null default false,
  add column if not exists pro_expires_at timestamptz;

create or replace function public.prevent_client_pro_escalation()
returns trigger
language plpgsql
as $$
begin
  if auth.role() in ('authenticated', 'anon') then
    if new.is_pro is distinct from old.is_pro
       or new.pro_expires_at is distinct from old.pro_expires_at then
      raise exception 'Subscription entitlement fields are server-managed'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_prevent_client_pro_escalation on public.profiles;
create trigger trg_profiles_prevent_client_pro_escalation
  before update on public.profiles
  for each row execute function public.prevent_client_pro_escalation();
