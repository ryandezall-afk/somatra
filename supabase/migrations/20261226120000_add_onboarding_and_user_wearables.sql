-- ============================================================================
-- Somatra — Onboarding Completion & Persistent Connected Wearables
-- File: supabase/migrations/20261226120000_add_onboarding_and_user_wearables.sql
--
-- 1. Adds `onboarding_completed`, `onboarding_completed_at`, and `fitness_goals`
--    to `public.profiles` so returning signed-in users never re-enter onboarding
--    across restarts, reinstalls, or devices.
-- 2. Creates `public.user_wearables` with strict per-user RLS so connected
--    wearables (provider/brand, connection status, last sync timestamp) persist
--    across sessions and devices and are only disconnected explicitly in Settings.
-- ============================================================================

alter table public.profiles
  add column if not exists onboarding_completed boolean not null default false,
  add column if not exists onboarding_completed_at timestamptz,
  add column if not exists fitness_goals text[] not null default '{}'::text[];

create table if not exists public.user_wearables (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_id text not null,
  brand text not null,
  connection_status text not null default 'connected'
    check (connection_status in ('connected', 'disconnected')),
  is_primary boolean not null default true,
  last_synced_at timestamptz,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_wearables_user_provider_unique unique (user_id, provider_id)
);

create index if not exists user_wearables_user_status_idx
  on public.user_wearables (user_id, connection_status, updated_at desc);

alter table public.user_wearables enable row level security;

drop policy if exists "user_wearables_select_own" on public.user_wearables;
create policy "user_wearables_select_own"
  on public.user_wearables for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "user_wearables_insert_own" on public.user_wearables;
create policy "user_wearables_insert_own"
  on public.user_wearables for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "user_wearables_update_own" on public.user_wearables;
create policy "user_wearables_update_own"
  on public.user_wearables for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "user_wearables_delete_own" on public.user_wearables;
create policy "user_wearables_delete_own"
  on public.user_wearables for delete
  to authenticated
  using (auth.uid() = user_id);
