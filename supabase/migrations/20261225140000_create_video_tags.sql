-- ============================================================================
-- Somatra — AI-Powered Video Tagging (`public.video_tags`)
-- File: supabase/migrations/20261225140000_create_video_tags.sql
--
-- Caches structured AI / deterministic workout tags (muscle groups, body focus,
-- category, equipment, difficulty, and search keywords) keyed by YouTube video ID.
-- Public/authenticated read access supports Discovery before & after login;
-- writes are strictly restricted to the `tag-videos` Edge Function (`service_role`).
-- ============================================================================

create table if not exists public.video_tags (
  youtube_video_id text primary key,
  muscle_groups text[] not null default '{}',
  body_focus text not null check (
    body_focus in ('upper_body', 'lower_body', 'full_body', 'core', 'mobility')
  ),
  category text not null,
  equipment text[] not null default '{}',
  difficulty text not null check (
    difficulty in ('beginner', 'intermediate', 'advanced')
  ),
  search_keywords text[] not null default '{}',
  tagged_at timestamptz not null default now()
);

create index if not exists video_tags_muscle_groups_gin_idx
  on public.video_tags using gin (muscle_groups);

create index if not exists video_tags_equipment_gin_idx
  on public.video_tags using gin (equipment);

create index if not exists video_tags_search_keywords_gin_idx
  on public.video_tags using gin (search_keywords);

create index if not exists video_tags_body_focus_idx
  on public.video_tags (body_focus);

alter table public.video_tags enable row level security;

-- Drop any legacy or client write policies defensively
drop policy if exists "video_tags_select_public" on public.video_tags;
drop policy if exists "video_tags_insert_authenticated" on public.video_tags;
drop policy if exists "video_tags_update_authenticated" on public.video_tags;
drop policy if exists "video_tags_delete_authenticated" on public.video_tags;

-- Allow authenticated & anon clients to read cached tags for Discovery search
create policy "video_tags_select_public"
  on public.video_tags for select
  to authenticated, anon
  using (true);
