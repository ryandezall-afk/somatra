-- ============================================================================
-- Somatra — Workout Window Timestamps & Nullable Pending Watch Sync Calories
-- File: supabase/migrations/20261226133000_add_workout_window_timestamps.sql
--
-- 1. Adds `started_at` and `ended_at` to `public.fitness_workout_logs` so
--    post-workout Health Connect sync can query `HeartRate` and
--    `ActiveCaloriesBurned` samples within [started_at - 2m, ended_at + 2m].
-- 2. Makes `calories_burned` nullable so sessions awaiting watch sync store
--    `null` instead of guessed values until real telemetry arrives.
-- ============================================================================

alter table public.fitness_workout_logs
  add column if not exists started_at timestamptz,
  add column if not exists ended_at timestamptz;

alter table public.fitness_workout_logs
  alter column calories_burned drop not null;
