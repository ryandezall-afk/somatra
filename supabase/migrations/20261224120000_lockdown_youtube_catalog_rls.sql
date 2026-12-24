-- ============================================================================
-- Somatra — Lock Down Shared YouTube Catalog Tables (Read-Only for Clients)
-- File: supabase/migrations/20261224120000_lockdown_youtube_catalog_rls.sql
--
-- Drops all client INSERT / UPDATE (and DELETE) RLS policies on
-- `public.fitness_videos` and `public.youtube_creator_cache` so authenticated
-- users have strictly read-only (`SELECT`) access.
-- All writes are performed server-side by the `youtube-proxy` and
-- `sync-followed-creators` Edge Functions using `service_role`.
-- ============================================================================

alter table public.fitness_videos        enable row level security;
alter table public.youtube_creator_cache enable row level security;

-- 1. Drop known client write policies on `fitness_videos`
drop policy if exists "fitness_videos_insert_authenticated" on public.fitness_videos;
drop policy if exists "fitness_videos_update_authenticated" on public.fitness_videos;
drop policy if exists "fitness_videos_delete_authenticated" on public.fitness_videos;

-- 2. Drop known client write policies on `youtube_creator_cache`
drop policy if exists "youtube_creator_cache_insert_authenticated" on public.youtube_creator_cache;
drop policy if exists "youtube_creator_cache_update_authenticated" on public.youtube_creator_cache;
drop policy if exists "youtube_creator_cache_delete_authenticated" on public.youtube_creator_cache;

-- 3. Defensively drop any other non-SELECT policies on both tables
do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('fitness_videos', 'youtube_creator_cache')
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  loop
    execute format(
      'drop policy if exists %I on %I.%I',
      pol.policyname,
      pol.schemaname,
      pol.tablename
    );
  end loop;
end $$;

-- 4. Ensure authenticated read-only (`SELECT`) policies are in place
drop policy if exists "fitness_videos_select_authenticated" on public.fitness_videos;
create policy "fitness_videos_select_authenticated"
  on public.fitness_videos for select
  to authenticated
  using (true);

drop policy if exists "youtube_creator_cache_select_authenticated" on public.youtube_creator_cache;
create policy "youtube_creator_cache_select_authenticated"
  on public.youtube_creator_cache for select
  to authenticated
  using (true);
