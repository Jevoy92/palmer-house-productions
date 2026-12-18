-- Opt-in production history for saved scripts. Run separately from the iOS billing migration.
-- Direct table access is closed. All member reads and writes recheck workspace membership.
set local lock_timeout = '5s';
create table public.studio_production_claims (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  asset_id uuid not null references public.campaign_assets(id) on delete cascade,
  revision int not null check (revision > 0),
  statement text not null, evidence text not null, boundary text not null,
  channel text not null, effective_on date not null, expires_on date not null,
  owner_id uuid references auth.users(id) on delete set null,
  reviewer_id uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz, closed_at timestamptz,
  source jsonb not null, created_at timestamptz not null default now(),
  unique(workspace_id,asset_id,revision), check(expires_on >= effective_on)
);
create table public.studio_production_events (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  asset_id uuid not null references public.campaign_assets(id) on delete cascade,
  seq int not null check(seq>0),
  claim_id uuid not null references public.studio_production_claims(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check(action in ('propose','approve','changes','plan','check','capture','clear','recordPost','measure','withdraw')),
  details jsonb not null, occurred_at timestamptz not null default now(),
  primary key (workspace_id,asset_id,seq)
);
create index studio_production_claim_events on public.studio_production_events(claim_id,seq);
-- The compound keys already start with workspace_id. Cover asset and user removal separately.
create index studio_production_claim_asset on public.studio_production_claims(asset_id);
create index studio_production_claim_owner on public.studio_production_claims(owner_id);
create index studio_production_claim_reviewer on public.studio_production_claims(reviewer_id);
create index studio_production_claim_approver on public.studio_production_claims(approved_by);
create index studio_production_event_asset on public.studio_production_events(asset_id);
create index studio_production_event_actor on public.studio_production_events(actor_id);
alter table public.studio_production_claims enable row level security;
alter table public.studio_production_events enable row level security;
revoke all on public.studio_production_claims, public.studio_production_events from public,anon,authenticated,service_role;
grant select on public.studio_production_claims, public.studio_production_events to service_role;

-- A single, locked transition owns the revision and its history. Expected sequence
-- numbers make double taps, lost replies and two reviewers safe to retry after refresh.
create function public.studio_production_record(
  wid uuid, target uuid, member_id uuid, operation text default 'read',
  expected_seq int default null, source_key text default null, fields jsonb default '{}'
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid:=auth.uid(); today date:=(statement_timestamp() at time zone 'UTC')::date;
  a public.campaign_assets; c public.studio_production_claims; e public.studio_production_events;
  src jsonb; list text; checked jsonb; idx int; media jsonb; media_key text; captured_key text; chosen uuid; permitted text[]; k text; n int; reason text; eligible boolean;
  history jsonb; args jsonb; roster jsonb; my_role text; effective date; expiry date;
begin
  if who is null or who is distinct from member_id then raise exception 'Sign in again.'; end if;
  select role into my_role from public.workspace_members
    where workspace_id=wid and user_id=who for share;
  if my_role is null then raise exception 'Workspace access required.'; end if;
  if operation = 'available' then return 'true'::jsonb; end if;
  if operation is null or jsonb_typeof(fields) is distinct from 'object' or octet_length(fields::text)>24000
    then raise exception 'Check the request.'; end if;
  if operation <> 'read' then
    perform pg_advisory_xact_lock(hashtextextended(wid::text||target::text,147));
  end if;
  select * into a from public.campaign_assets where id=target and workspace_id=wid
    and kind in ('anchor_script','short_script') and btrim(content)<>'' for share;
  if not found then raise exception 'Open a saved script in this workspace.'; end if;
  if a.campaign_id is not null and not exists (select 1 from public.campaigns where id=a.campaign_id and workspace_id=wid)
    then raise exception 'Campaign unavailable.'; end if;
  -- A prepared-shot check or a new comment does not change the words under review.
  src:=jsonb_build_object('title',a.title,'script',a.content,'campaign',a.campaign_id,
    'caption',coalesce(a.metadata#>>'{studio_journey,caption}',a.metadata#>>'{brief,caption}',''),
    'shots',coalesce(a.metadata#>'{studio_journey,shots}',a.metadata#>'{brief,shots}','[]'::jsonb));
  media:=a.metadata#>'{studio_journey,media,-1}';
  if media is not null and (coalesce(media->>'id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or media->>'path' is distinct from wid::text||'/journey/'||lower(media->>'id')||'.mp4')
    then raise exception 'Check the video in Review.'; end if;
  media_key:=coalesce(md5(lower(media->>'id')||'|'||(media->>'path')),'external');
  select * into e from public.studio_production_events where workspace_id=wid and asset_id=target order by seq desc limit 1;
  n:=coalesce(e.seq,0);
  select * into c from public.studio_production_claims where id=e.claim_id and workspace_id=wid and asset_id=target;
  select details->>'mediaKey' into captured_key from public.studio_production_events where claim_id=c.id and action='capture';
  select coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'name',coalesce(nullif(btrim(p.full_name),''),'Reviewer '||left(m.user_id::text,6))) order by m.user_id),'[]')
    into roster from public.workspace_members m left join public.profiles p on m.user_id=p.id
    where m.workspace_id=wid and m.role in ('owner','admin');
  if operation<>'read' then
    if expected_seq is distinct from n or source_key is distinct from md5(src::text||media_key)
      then raise exception 'The script or review changed. Refresh before continuing.'; end if;
    if c.id is not null and operation not in ('propose','withdraw','changes','measure') then
      if c.source<>src or c.closed_at is not null then raise exception 'Submit the changed script for review.'; end if;
      if today not between c.effective_on and c.expires_on then raise exception 'Check the claim dates.'; end if;
      if not exists(select 1 from public.workspace_members where workspace_id=wid and user_id=c.reviewer_id and role in ('owner','admin') for share)
        then raise exception 'Select a current reviewer.'; end if;
    end if;
    if operation in ('approve','changes','clear') and
      (my_role not in ('owner','admin') or who is distinct from c.reviewer_id)
      then raise exception 'Only the selected reviewer can make this decision.'; end if;
    case operation
      when 'propose' then
        permitted:=array['statement','evidence','boundary','channel','effective','expiry','reviewer','process'];
        if n>0 and e.action not in ('changes','withdraw','recordPost','measure') and
          who is distinct from c.owner_id and my_role not in ('owner','admin')
          then raise exception 'The author or an admin can replace an open version.'; end if;
      when 'approve' then
        if e.action is distinct from 'propose' then raise exception 'Review the current script.'; end if;
        permitted:='{}';
      when 'changes' then
        if n=0 or e.action not in ('propose','capture') then raise exception 'No decision pending.'; end if;
        permitted:=array['comment'];
      when 'plan' then
        if e.action is distinct from 'approve' then raise exception 'Approve the script first.'; end if;
        permitted:=array['call','location','access','people','prep','gear','shots'];
      when 'check' then
        if n=0 or e.action not in ('plan','check') then raise exception 'Complete the shoot plan first.'; end if;
        permitted:=array['index'];
      when 'capture' then
        if n=0 or e.action not in ('plan','check') then raise exception 'Complete the shoot plan first.'; end if;
        permitted:=array['take','cut','release','rightsUntil'];
      when 'clear' then
        if e.action is distinct from 'capture' then raise exception 'Record the cut and releases first.'; end if;
        permitted:='{}';
      when 'recordPost' then
        if e.action is distinct from 'clear' then raise exception 'Clear this cut first.'; end if;
        permitted:=array['permalink','posted'];
      when 'measure' then
        if e.action is distinct from 'recordPost' then raise exception 'Record the publication first.'; end if;
        permitted:=array['metric','amount','observed','measurementSource'];
      when 'withdraw' then
        if n=0 or c.closed_at is not null or (who is distinct from c.owner_id and my_role not in ('owner','admin'))
          then raise exception 'Only the author or an admin can withdraw a current version.'; end if;
        permitted:=array['comment'];
      else raise exception 'Unknown production action.';
    end case;
    -- Reject extra fields, including client-supplied approvals, actor IDs and dates.
    if fields - permitted <> '{}'::jsonb then raise exception 'Unexpected fields.'; end if;
    foreach k in array permitted loop
      if jsonb_typeof(fields->k) is distinct from 'string' or (fields->>k) !~ '[^[:space:]]'
         or char_length(fields->>k)>(case when k='shots' then 7200 else 1500 end)
        then raise exception 'Complete the required fields.'; end if;
      if k in ('effective','expiry','posted','observed','rightsUntil') and fields->>k !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        then raise exception 'Use a calendar date.'; end if;
    end loop;
    if operation='propose' then
      chosen:=(fields->>'reviewer')::uuid;
      if not exists(select 1 from public.workspace_members where workspace_id=wid and user_id=chosen and role in ('owner','admin') for share)
        then raise exception 'Select a current owner or admin.'; end if;
      effective:=(fields->>'effective')::date; expiry:=(fields->>'expiry')::date;
      if expiry<greatest(today,effective) then raise exception 'Check the claim dates.'; end if;
      if c.id is not null then
        update public.studio_production_claims set closed_at=coalesce(closed_at,now()) where id=c.id;
      end if;
      insert into public.studio_production_claims(workspace_id,asset_id,revision,statement,evidence,boundary,
        channel,effective_on,expires_on,owner_id,reviewer_id,source)
      values(wid,target,coalesce(c.revision,0)+1,fields->>'statement',fields->>'evidence',fields->>'boundary',
        fields->>'channel',effective,expiry,who,chosen,src) returning * into c;
    elsif operation='approve' then
      update public.studio_production_claims set approved_by=who,approved_at=now() where id=c.id returning * into c;
    elsif operation in ('withdraw','changes') then
      update public.studio_production_claims set closed_at=now() where id=c.id returning * into c;
    elsif operation='capture' and (fields->>'rightsUntil')::date<today then
      raise exception 'The recording needs current rights.';
    elsif operation in ('recordPost','clear') then
      select details into args from public.studio_production_events where claim_id=c.id and action='capture';
      if captured_key is distinct from media_key then raise exception 'The video changed. Review the new cut.'; end if;
      if args is null or (args->>'rightsUntil')::date<today then raise exception 'Usage rights expired.'; end if;
      if operation='recordPost' and (fields->>'permalink' !~ '^https://[^[:space:]@/?#]+/[^[:space:]]+$' or
        (fields->>'posted')::date not between (e.occurred_at at time zone 'UTC')::date and today)
        then raise exception 'Check the public link and posting date.'; end if;
    elsif operation='measure' and (fields->>'amount' !~ '^[0-9]{1,9}$'
      or (fields->>'observed')::date not between (e.details->>'posted')::date and today) then
      raise exception 'Check the result and its observation date.';
    end if;
    if operation='check' then
      select details->>'shots' into list from public.studio_production_events where claim_id=c.id and action='plan';
      if fields->>'index' !~ '^[0-9]{1,4}$' then raise exception 'Invalid shot.'; end if;
      idx:=(fields->>'index')::int;
      if list is null or idx>=cardinality(regexp_split_to_array(btrim(list,E'\r\n'),E'[\r\n]+'))
        then raise exception 'Invalid shot.'; end if;
      checked:=coalesce((e.details->>'checked')::jsonb,'[]'::jsonb);
      if checked @> jsonb_build_array(idx) then
        select coalesce(jsonb_agg(item),'[]') into checked from jsonb_array_elements(checked) item where item<>to_jsonb(idx);
      else checked:=checked||jsonb_build_array(idx); end if;
      fields:=jsonb_build_object('checked',checked::text);
    elsif operation='capture' then
      fields:=fields||jsonb_build_object('mediaKey',media_key);
      if media is not null then fields:=fields||jsonb_build_object('mediaID',media->>'id'); end if;
    end if;
    insert into public.studio_production_events(workspace_id,asset_id,seq,actor_id,claim_id,action,details)
      values(wid,target,n+1,who,c.id,operation,fields) returning * into e;
    n:=e.seq;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('action',x.action,'version',z.revision,'name',
      coalesce(nullif(btrim(p.full_name),''),'Member '||left(x.actor_id::text,6),'Former member'),
      'at',x.occurred_at,'comment',x.details->>'comment') order by x.seq),'[]')
    into history from public.studio_production_events x
    join public.studio_production_claims z on z.id=x.claim_id
    left join public.profiles p on p.id=x.actor_id
    where x.workspace_id=wid and x.asset_id=target and x.action<>'check';
  select coalesce(jsonb_object_agg(kv.key,kv.value order by x.seq),'{}') into args
    from public.studio_production_events x cross join lateral jsonb_each(x.details) kv where x.claim_id=c.id;
  eligible:=my_role in ('owner','admin') and who is not distinct from c.reviewer_id;
  if c.id is not null then
    reason:=case
      when c.closed_at is not null then 'This version is closed. Start a new review to use it again.'
      when src<>c.source then 'Your saved script changed. Review the new version before filming or sharing.'
      when not exists(select 1 from public.workspace_members where workspace_id=wid and user_id=c.reviewer_id and role in ('owner','admin')) then 'Select a current reviewer for a new version.'
      when args->>'mediaKey'<>media_key then 'The attached video changed. Review the replacement before use.'
      when today<c.effective_on then 'The claim takes effect on '||c.effective_on::text||'.'
      when today>c.expires_on then 'This claim expired. Confirm a current source before reuse.'
      when today>(args->>'rightsUntil')::date then 'Usage rights expired. Confirm a new release before reuse.'
    end;
  end if;
  return jsonb_build_object('seq',n,'version',coalesce(c.revision,0),'stage',case when e.action='check' then 'plan' else coalesce(e.action,'draft') end,
    'sourceKey',md5(src::text||media_key),'source',src,'mediaPath',media->>'path','mediaName',media->>'name','fields',args,'reviewers',roster,'canReview',eligible,
    'canReplace',n=0 or my_role in ('owner','admin') or who is not distinct from c.owner_id or e.action in ('changes','withdraw','recordPost','measure'),
    'canWithdraw',c.closed_at is null and n>0 and (my_role in ('owner','admin') or who is not distinct from c.owner_id),
    'block',reason,'history',history,'today',today);
end $$;
revoke all on function public.studio_production_record(uuid,uuid,uuid,text,int,text,jsonb) from public,anon,service_role;
grant execute on function public.studio_production_record(uuid,uuid,uuid,text,int,text,jsonb) to authenticated;
