-- Shared visual suggestions. Existing authored records are never replaced.
create table public.studio_inspiration_slots (
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 pal text not null check(pal in ('kiana','kareem','ryder','raquel','cyrus','clara','silas','samira')),
 campaign_id uuid references public.campaigns(id) on delete set null,
 current_id uuid, needs_refill boolean not null default true,
 pending jsonb, token uuid, expires_at timestamptz,
 retry_at timestamptz, error text, revision integer not null default 0,
 primary key(workspace_id,pal)
);
create table public.studio_inspirations (
 id uuid primary key references public.campaign_assets(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 pal text not null, revision integer not null, body jsonb not null,
 image_path text not null, suggested_date date not null,
 state text not null default 'suggested' check(state in ('suggested','planned','archived')),
 checks integer[] not null default '{}', owner_edited boolean not null default false, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(workspace_id,pal,revision)
);
create index studio_inspirations_workspace on public.studio_inspirations(workspace_id,created_at desc);
create table public.studio_inspiration_feedback (
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 idea_id uuid not null references public.studio_inspirations(id) on delete cascade,
 user_id uuid not null references auth.users(id), vote integer not null check(vote in (-1,0,1)),
 reason text not null default '', updated_at timestamptz not null default now(),
 primary key(idea_id,user_id)
);
create table public.studio_inspiration_events (
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces(id) on delete cascade,
 idea_id uuid not null references public.studio_inspirations(id) on delete cascade,
 user_id uuid not null references auth.users(id), vote integer not null check(vote in (-1,0,1)),
 reason text not null default '', created_at timestamptz not null default now()
);
create index studio_inspiration_events_workspace on public.studio_inspiration_events(workspace_id,created_at desc);
alter table public.studio_inspiration_slots enable row level security;
alter table public.studio_inspirations enable row level security;
alter table public.studio_inspiration_feedback enable row level security;
alter table public.studio_inspiration_events enable row level security;
revoke all on public.studio_inspiration_slots,public.studio_inspirations,public.studio_inspiration_feedback,public.studio_inspiration_events from public,anon,authenticated;
grant all on public.studio_inspiration_slots,public.studio_inspirations,public.studio_inspiration_feedback,public.studio_inspiration_events to service_role;
grant select on public.studio_inspirations to authenticated;
create policy inspiration_read on public.studio_inspirations for select to authenticated using(private.is_workspace_member(workspace_id));

-- Service-only RPC. Every action independently verifies workspace membership.
create function public.studio_inspiration_action(wid uuid, actor uuid, action text, payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.studio_inspiration_slots; i public.studio_inspirations; claim uuid;
 cid uuid; iid uuid; image_id uuid; date_value date; result jsonb; b jsonb; pal_key text; old_vote integer;
begin
 if not exists(select 1 from public.workspace_members where workspace_id=wid and user_id=actor) then raise exception 'Workspace access required'; end if;
 if action='snapshot' then
  return jsonb_build_object(
   'ideas',coalesce((select jsonb_agg(to_jsonb(v) order by v.created_at desc) from (select x.*,coalesce(f.vote,0) vote from public.studio_inspirations x left join public.studio_inspiration_feedback f on f.idea_id=x.id and f.user_id=actor where x.workspace_id=wid and (x.state<>'archived' or exists(select 1 from public.studio_inspiration_slots z where z.workspace_id=wid and z.current_id=x.id)) order by x.created_at desc limit 200) v),'[]'),
   'slots',coalesce((select jsonb_agg(jsonb_build_object('pal',pal,'current_id',current_id,'needs_refill',needs_refill,'preparing',token is not null and expires_at>now(),'retry_at',retry_at,'error',error)) from public.studio_inspiration_slots where workspace_id=wid),'[]'));
 end if;
 perform pg_advisory_xact_lock(hashtextextended(wid::text,301130));
 if action='roll_dates' then
  update public.studio_inspirations x set suggested_date=(payload->>'date')::date + (array_position(array['kiana','kareem','ryder','raquel','cyrus','clara','silas','samira'],x.pal)-1),updated_at=now()
   where x.workspace_id=wid and x.state='suggested' and not x.owner_edited and x.suggested_date<(payload->>'date')::date and exists(select 1 from public.studio_inspiration_slots z where z.workspace_id=wid and z.current_id=x.id);
  return jsonb_build_object('status','refreshed');
 elsif action='claim' then
  insert into public.studio_inspiration_slots(workspace_id,pal) select wid,unnest(array['kiana','kareem','ryder','raquel','cyrus','clara','silas','samira']) on conflict do nothing;
  select * into s from public.studio_inspiration_slots where workspace_id=wid and needs_refill and (token is null or expires_at<now()) and (retry_at is null or retry_at<=now()) order by revision, array_position(array['kiana','kareem','ryder','raquel','cyrus','clara','silas','samira'],pal) limit 1 for update;
  if not found then return jsonb_build_object('status','idle'); end if;
  claim:=gen_random_uuid();
  update public.studio_inspiration_slots set token=claim,expires_at=now()+interval '5 minutes',error=null where workspace_id=wid and pal=s.pal;
  return jsonb_build_object('status','claimed','pal',s.pal,'token',claim,'pending',s.pending,'revision',s.revision+1,
    'feedback',coalesce((select jsonb_agg(jsonb_build_object('title',x.body->>'title','pal',x.pal,'vote',f.vote,'reason',f.reason)) from (select * from public.studio_inspiration_feedback where workspace_id=wid and vote<>0 order by updated_at desc limit 24) f join public.studio_inspirations x on x.id=f.idea_id),'[]'),
    'recent',coalesce((select jsonb_agg(v.title) from (select body->>'title' title from public.studio_inspirations where workspace_id=wid order by created_at desc limit 32) v),'[]'));
 elsif action in ('draft','complete','fail') then
  select * into s from public.studio_inspiration_slots where workspace_id=wid and pal=payload->>'pal' and token=(payload->>'token')::uuid for update;
  if not found then raise exception 'This preparation was already handled. Refresh your ideas.'; end if;
  if action='fail' then
   update public.studio_inspiration_slots set token=null,expires_at=null,error=left(payload->>'error',400),retry_at=now()+interval '10 minutes' where workspace_id=wid and pal=s.pal;
   return jsonb_build_object('status','paused');
  elsif action='draft' then
   update public.studio_inspiration_slots set pending=payload->'body',token=null,expires_at=null where workspace_id=wid and pal=s.pal;
   return jsonb_build_object('status','image_pending','pal',s.pal);
  end if;
  b:=s.pending; iid:=(payload->>'id')::uuid; cid:=coalesce(s.campaign_id,gen_random_uuid());
  if b is null or length(payload->>'image_path')<10 or not starts_with(payload->>'image_path',wid::text||'/generated/') then raise exception 'A complete brief and workspace image are required'; end if;
  date_value:=(payload->>'date')::date; image_id:=gen_random_uuid();
  if s.campaign_id is null then
   insert into public.campaigns(id,workspace_id,created_by,title,goal,topic,audience,primary_lane,status,strategy) values(cid,wid,actor,b->>'campaign',b->>'goal',b->>'title',b->>'audience',b->>'lane','ready',jsonb_build_object('inspiration',true,'pal',s.pal));
  end if;
  insert into public.campaign_assets(id,workspace_id,campaign_id,kind,title,content,metadata) values(image_id,wid,cid,'image',(b->>'title')||' · thumbnail concept',b->>'visual',jsonb_build_object('targetAssetId',iid,'generated',true,'storagePath',payload->>'image_path','mimeType',payload->>'mime_type','visualConcept',true,'originatingPal',s.pal));
  insert into public.campaign_assets(id,workspace_id,campaign_id,kind,title,content,metadata) values(iid,wid,cid,'short_script',b->>'title',(b->>'hook')||E'\n\n'||(b->>'caption'),jsonb_build_object('inspiration',true,'originatingPal',s.pal,'imagePath',payload->>'image_path','mediaAssetId',image_id,'visualConcept',true,'brief',b));
  insert into public.studio_inspirations(id,workspace_id,campaign_id,pal,revision,body,image_path,suggested_date) values(iid,wid,cid,s.pal,s.revision+1,b,payload->>'image_path',date_value);
  -- Suggestions are projected from the canonical idea; only an owner plan creates a calendar row.
  if s.current_id is not null then update public.studio_inspirations set state='archived',updated_at=now() where id=s.current_id and state='suggested'; end if;
  insert into public.studio_feed_posts(workspace_id,created_by,title,body,lane,author,asset_id,generated) values(wid,actor,b->>'title',b->>'why',b->>'lane',jsonb_build_object('kind','pal','name',initcap(s.pal),'pal',s.pal),iid,true);
  update public.studio_inspiration_slots set campaign_id=cid,current_id=iid,revision=revision+1,needs_refill=false,pending=null,token=null,expires_at=null,retry_at=null,error=null where workspace_id=wid and pal=s.pal;
  return jsonb_build_object('status','ready','id',iid,'pal',s.pal);
 elsif action in ('feedback','save') then
  select * into i from public.studio_inspirations where id=(payload->>'id')::uuid and workspace_id=wid for update;
  if not found then raise exception 'This idea is unavailable in this workspace'; end if;
  if action='feedback' then
   if (payload->>'vote')::integer not in (-1,0,1) then raise exception 'Invalid feedback'; end if;
   insert into public.studio_inspiration_feedback(workspace_id,idea_id,user_id,vote,reason) values(wid,i.id,actor,(payload->>'vote')::integer,left(coalesce(payload->>'reason',''),180)) on conflict(idea_id,user_id) do update set vote=excluded.vote,reason=excluded.reason,updated_at=now();
   insert into public.studio_inspiration_events(workspace_id,idea_id,user_id,vote,reason) values(wid,i.id,actor,(payload->>'vote')::integer,left(coalesce(payload->>'reason',''),180));
   update public.studio_inspiration_slots set needs_refill=((payload->>'vote')::integer=-1 or i.state='planned') where workspace_id=wid and current_id=i.id;
  else
   if i.updated_at<>(payload->>'expectedUpdatedAt')::timestamptz then raise exception 'This idea changed on another device. Refresh before saving.'; end if;
   b:=coalesce(payload->'body',i.body);
   date_value:=coalesce((payload->>'date')::date,i.suggested_date);
   update public.studio_inspirations set body=b,suggested_date=date_value,owner_edited=true,checks=array(select jsonb_array_elements_text(coalesce(payload->'checks','[]'))::integer),state=case when payload->>'planned'='true' then 'planned' else state end,updated_at=now() where id=i.id;
   update public.campaign_assets set title=b->>'title',content=(b->>'hook')||E'\n\n'||(b->>'caption'),metadata=metadata||jsonb_build_object('brief',b),updated_at=now() where id=i.id and workspace_id=wid;
   if payload->>'planned'='true' then
    insert into public.calendar_items(id,workspace_id,campaign_id,asset_id,title,channel,publish_at,status,notes) values(i.id,wid,i.campaign_id,i.id,b->>'title',b->>'channel',(payload->>'publishAt')::timestamptz,'planned','Planned by you. Publish from your social app when ready.') on conflict(id) do update set title=excluded.title,channel=excluded.channel,publish_at=excluded.publish_at,updated_at=now();
    update public.studio_inspiration_slots set needs_refill=true where workspace_id=wid and current_id=i.id;
   end if;
  end if;
  return jsonb_build_object('status','saved','updatedAt',(select updated_at from public.studio_inspirations where id=i.id));
 end if;
 raise exception 'Unsupported inspiration action';
end $$;
revoke all on function public.studio_inspiration_action(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.studio_inspiration_action(uuid,uuid,text,jsonb) to service_role;

alter table public.studio_credit_usage drop constraint studio_credit_usage_operation_check;
alter table public.studio_credit_usage add constraint studio_credit_usage_operation_check check(operation in ('chat','directions','analysis','campaign','image','pdf','avatar','feed','automatic_feed','transcription','automatic_idea','automatic_visual'));
create or replace function public.reserve_studio_credits(target_workspace_id uuid, actor_id uuid, operation_name text, credit_count integer, cost_ceiling numeric, global_monthly_budget numeric, workspace_monthly_budget numeric, automatic_monthly_budget numeric, allowance integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare period_info jsonb; used numeric; available integer; need integer; grant_row record; take integer; allocations jsonb:='[]'; result uuid; automatic boolean:=operation_name in ('automatic_feed','automatic_idea','automatic_visual'); debt integer;
begin
  perform pg_advisory_xact_lock(280200,1);
  perform pg_advisory_xact_lock(hashtextextended(target_workspace_id::text,280200));
  if not exists(select 1 from public.workspace_members where workspace_id=target_workspace_id and user_id=actor_id) then raise exception 'Not authorized'; end if;
  if credit_count<0 or credit_count>10000 or cost_ceiling<=0 or cost_ceiling>10 or global_monthly_budget<=0 or workspace_monthly_budget<=0 then raise exception 'Invalid usage reservation'; end if;
  period_info:=public.refresh_studio_credits(target_workspace_id,allowance);
  if not (period_info->>'active')::boolean then raise exception 'Your membership is not active. Open Usage & billing to renew.'; end if;
  select coalesce(sum(case when status='reserved' then cost_ceiling_usd else estimated_cost_usd end),0) into used
    from public.studio_credit_usage where created_at>=date_trunc('month',now());
  if used+cost_ceiling>global_monthly_budget then raise exception 'Studio is at its provider spending limit. No credits were used. Contact Palmer House.'; end if;
  select coalesce(sum(case when status='reserved' then cost_ceiling_usd else estimated_cost_usd end),0) into used
    from public.studio_credit_usage where workspace_id=target_workspace_id and status in ('reserved','released') and created_at>=date_trunc('month',now());
  if used+cost_ceiling>workspace_monthly_budget then raise exception 'Several generations need attention before more work can start. No credits were used. Contact Palmer House.'; end if;
  if automatic then
    if credit_count<>0 then raise exception 'Automatic discussions cannot debit member credits'; end if;
    select coalesce(sum(case when status='reserved' then cost_ceiling_usd else estimated_cost_usd end),0) into used
      from public.studio_credit_usage where workspace_id=target_workspace_id and operation in ('automatic_feed','automatic_idea','automatic_visual') and created_at>=date_trunc('month',now());
    if used+cost_ceiling>automatic_monthly_budget then raise exception 'Automatic discussion budget is resting until next month.'; end if;
  else
    if credit_count=0 then raise exception 'Paid actions require credits'; end if;
    select coalesce(credits,0) into debt from public.studio_credit_debts where workspace_id=target_workspace_id;
    if coalesce(debt,0)>0 then raise exception 'Billing adjustment pending. Contact your workspace owner before generating.'; end if;
    select coalesce(sum(remaining),0) into available from public.studio_credit_grants
      where workspace_id=target_workspace_id and (expires_at is null or expires_at>now());
    if available<credit_count then raise exception 'Not enough Studio credits. Add credits in Usage & billing; your work is saved.'; end if;
    need:=credit_count;
    for grant_row in select * from public.studio_credit_grants where workspace_id=target_workspace_id and remaining>0 and (expires_at is null or expires_at>now()) order by expires_at asc nulls last,created_at for update loop
      take:=least(need,grant_row.remaining);
      update public.studio_credit_grants set remaining=remaining-take where id=grant_row.id;
      allocations:=allocations||jsonb_build_array(jsonb_build_object('grantId',grant_row.id,'credits',take));
      need:=need-take; exit when need=0;
    end loop;
  end if;
  insert into public.studio_credit_usage(workspace_id,user_id,operation,credits,cost_ceiling_usd,allocations)
    values(target_workspace_id,actor_id,operation_name,credit_count,cost_ceiling,allocations) returning id into result;
  return result;
end $$;

-- Broadcast only rows protected by the member's existing workspace access.
grant select on public.studio_inspiration_feedback to authenticated;
create policy inspiration_feedback_read on public.studio_inspiration_feedback for select to authenticated using(private.is_workspace_member(workspace_id));
do $$ declare t text; begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  foreach t in array array['studio_inspirations','studio_inspiration_feedback','brand_profiles','campaign_assets','calendar_items'] loop
   if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then execute format('alter publication supabase_realtime add table public.%I',t); end if;
  end loop;
 end if;
end $$;
