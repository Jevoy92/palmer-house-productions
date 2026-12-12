-- Immutable daily membership; later plans, dislikes and replacements keep today's pitch intact.
create table public.studio_pal_story_editions (
  workspace_id uuid not null references public.workspaces on delete cascade,
  day date not null,
  pal text not null,
  idea_id uuid not null references public.studio_inspirations on delete cascade,
  primary key(workspace_id,day,pal)
);
grant all on public.studio_pal_story_editions to service_role;
create index studio_pal_story_editions_idea_idx on public.studio_pal_story_editions(idea_id);
alter table public.studio_pal_story_editions enable row level security;
revoke all on public.studio_pal_story_editions from public,anon,authenticated;

create function public.studio_pin_pal_story() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.body ? 'story' then
    insert into public.studio_pal_story_editions values
      (new.workspace_id,(now() at time zone 'UTC')::date,new.pal,new.id)
      on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.studio_pin_pal_story() from public,anon,authenticated;
create trigger studio_pin_pal_story after insert on public.studio_inspirations
for each row execute function public.studio_pin_pal_story();

alter function public.studio_inspiration_action(uuid,uuid,text,jsonb) rename to studio_inspiration_before_stories;
create function public.studio_inspiration_action(wid uuid,actor uuid,action text,payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare today date := (now() at time zone 'UTC')::date;
begin
  if action not in ('daily_snapshot','daily_refill') then
    -- Older clients can edit a brief without sending its immutable story.
    if action='save' and payload ? 'body' then
      payload := jsonb_set(payload,'{body}',((payload->'body') - 'story') ||
        coalesce((select jsonb_build_object('story',i.body->'story')
        from public.studio_inspirations i where i.workspace_id=wid and i.id=(payload->>'id')::uuid
        and i.body ? 'story'),'{}'::jsonb));
    end if;
    return public.studio_inspiration_before_stories(wid,actor,action,payload);
  end if;
  if not exists(select 1 from public.workspace_members where workspace_id=wid and user_id=actor)
    then raise exception 'Workspace access required'; end if;
  if action='daily_snapshot' then
    return jsonb_build_object('ideas',coalesce((select jsonb_agg(to_jsonb(i)||jsonb_build_object('vote',coalesce(f.vote,0)))
      from public.studio_pal_story_editions e join public.studio_inspirations i on i.id=e.idea_id
      left join public.studio_inspiration_feedback f on f.idea_id=i.id and f.user_id=actor
      where e.workspace_id=wid and e.day=today),'[]'));
  end if;
  perform pg_advisory_xact_lock(hashtextextended(wid::text,301130));
  update public.studio_inspiration_slots s set needs_refill=true
    where s.workspace_id=wid and not s.needs_refill and not exists
    (select 1 from public.studio_pal_story_editions e where e.workspace_id=wid and e.day=today and e.pal=s.pal);
  return jsonb_build_object('status','ready');
end $$;
revoke all on function public.studio_inspiration_action(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.studio_inspiration_action(uuid,uuid,text,jsonb) to service_role;
