-- Retain all Studio asset kinds and allow a standalone iPhone Library recording.
set local lock_timeout = '5s';
alter table public.campaign_assets
  drop constraint campaign_assets_kind_check,
  add constraint campaign_assets_kind_check check (
    kind in ('anchor_script','short_script','caption','linkedin','newsletter','faq','carousel','thumbnail','cta','production_note','platform_post','article','image','document','video')
  );
