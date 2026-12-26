-- ============================================================================
-- Somatra — AI Morning Readiness Brief (`public.daily_briefs`)
-- File: supabase/migrations/20261225120000_create_daily_briefs.sql
--
-- Stores one cached AI Morning Readiness Brief per authenticated user per local
-- calendar day (`brief_date`). Strict RLS allows authenticated users to SELECT
-- and INSERT only their own rows (`auth.uid() = user_id`).
-- ============================================================================

create table if not exists public.daily_briefs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  brief_date date not null,
  readiness_tier text not null check (readiness_tier in ('recovery', 'moderate', 'push')),
  headline text not null,
  summary text not null,
  day_plan jsonb not null,
  recommended_workouts jsonb not null,
  model_used text,
  created_at timestamptz not null default now(),
  constraint daily_briefs_user_date_unique unique (user_id, brief_date)
);

create index if not exists daily_briefs_user_date_idx
  on public.daily_briefs (user_id, brief_date desc);

alter table public.daily_briefs enable row level security;

drop policy if exists "daily_briefs_select_own" on public.daily_briefs;
create policy "daily_briefs_select_own"
  on public.daily_briefs for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "daily_briefs_insert_own" on public.daily_briefs;
create policy "daily_briefs_insert_own"
  on public.daily_briefs for insert
  to authenticated
  with check (auth.uid() = user_id);
