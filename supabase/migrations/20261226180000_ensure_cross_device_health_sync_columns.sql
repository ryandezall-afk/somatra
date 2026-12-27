-- ============================================================================
-- Somatra — Cross-Device Health Sync Schema Alignment
-- File: supabase/migrations/20261226180000_ensure_cross_device_health_sync_columns.sql
--
-- Idempotent migration ensuring Android (Health Connect) <-> iOS (Apple Health)
-- cross-device syncing preserves full sleep stages/hypnogram, overnight HR/HRV/
-- SpO2/respiratory rate metrics, daily vitals readiness/strain, and wellness
-- snapshots on the same Supabase account.
-- ============================================================================

-- 1. Ensure `fitness_sleep_sessions` has all cross-device sleep & overnight columns
alter table public.fitness_sleep_sessions
  add column if not exists bedtime_label text,
  add column if not exists wake_time_label text,
  add column if not exists subjective_rating integer
    check (subjective_rating is null or (subjective_rating between 1 and 5)),
  add column if not exists is_manual boolean not null default false,
  add column if not exists avg_hrv_ms numeric(6,2),
  add column if not exists respiratory_rate numeric(4,2),
  add column if not exists hr_dip_minute_offset integer not null default 0
    check (hr_dip_minute_offset >= 0),
  add column if not exists overnight_hr_curve jsonb not null default '[]'::jsonb,
  add column if not exists overnight_spo2_curve jsonb not null default '[]'::jsonb;

-- 2. Ensure `fitness_health_vitals` has optional readiness & strain columns
alter table public.fitness_health_vitals
  add column if not exists readiness_score integer
    check (readiness_score is null or (readiness_score between 0 and 100)),
  add column if not exists strain_score numeric(4,1)
    check (strain_score is null or (strain_score >= 0 and strain_score <= 21));

-- 3. Ensure `fitness_daily_wellness` has optional manual body weight column
alter table public.fitness_daily_wellness
  add column if not exists weight_kg numeric(5,2)
    check (weight_kg is null or (weight_kg between 20 and 400));

-- 4. Ensure unique constraints backing Supabase `onConflict` upserts exist
do $$
begin
  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'fitness_sleep_sessions'
      and con.contype = 'u'
  ) then
    alter table public.fitness_sleep_sessions
      add constraint fitness_sleep_sessions_user_id_session_date_key
      unique (user_id, session_date);
  end if;

  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'fitness_health_vitals'
      and con.contype = 'u'
  ) then
    alter table public.fitness_health_vitals
      add constraint fitness_health_vitals_user_date_provider_key
      unique (user_id, recorded_date, wearable_provider);
  end if;

  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'fitness_daily_wellness'
      and con.contype = 'u'
  ) then
    alter table public.fitness_daily_wellness
      add constraint fitness_daily_wellness_user_id_wellness_date_key
      unique (user_id, wellness_date);
  end if;
end $$;
