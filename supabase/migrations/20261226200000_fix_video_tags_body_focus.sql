-- ============================================================================
-- Somatra — Fix `public.video_tags` Body-Focus Constraint & Clean Stale Rows
-- File: supabase/migrations/20261226200000_fix_video_tags_body_focus.sql
--
-- 1. Updates the `video_tags.body_focus` CHECK constraint idempotently to allow
--    `'recovery'` for Meditation / Mindfulness / Breathwork videos.
-- 2. Deletes stale/contradictory rows in `public.video_tags` where a video was
--    tagged as `full_body` even though its `fitness_videos.title` explicitly
--    specifies a split (`upper body`, `lower body`, `arms`, `legs`, `glutes`,
--    `abs`, `core`) or Meditation/Mindfulness (and NOT `full body`/`total body`),
--    so `tag-videos` cleanly re-tags them on the next load.
-- ============================================================================

do $$
declare
  cname text;
begin
  for cname in
    select conname
    from pg_constraint
    where conrelid = 'public.video_tags'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%body_focus%'
  loop
    execute format('alter table public.video_tags drop constraint if exists %I', cname);
  end loop;
end $$;

alter table public.video_tags
  add constraint video_tags_body_focus_check
  check (body_focus in ('upper_body', 'lower_body', 'full_body', 'core', 'mobility', 'recovery'));

delete from public.video_tags vt
using public.fitness_videos fv
where fv.youtube_video_id = vt.youtube_video_id
  and (
    (
      (vt.body_focus = 'full_body' or 'full_body' = any(vt.muscle_groups))
      and fv.title ~* '\y(upper\s*body|lower\s*body|arms?|legs?|glutes?|abs?|core|meditation|mindfulness)\y'
      and fv.title !~* '\y(full\s*body|total\s*body|whole\s*body)\y'
    )
    or (
      (
        fv.category = 'Meditation'
        or fv.title ~* '\y(meditation|mindfulness|breathwork|breathing|sleep\s*meditation|guided\s*relaxation)\y'
      )
      and (
        vt.body_focus <> 'recovery'
        or coalesce(array_length(vt.muscle_groups, 1), 0) > 0
      )
    )
  );
