-- Research is on by default. Recent research is reused; members can request fresh paid research at any time.
alter table public.workspace_settings add column if not exists proactive_web_research boolean not null default true;
create table if not exists public.studio_shared_research (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  token uuid not null,
  context_hash text not null,
  state text not null check (state in ('working','complete')),
  result jsonb,
  attempted_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);
alter table public.studio_shared_research enable row level security;
revoke all on public.studio_shared_research from public, anon, authenticated;
grant select,insert,update on public.studio_shared_research to service_role;

create or replace function public.claim_studio_shared_research(wid uuid, actor uuid, fingerprint text, refresh_now boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.studio_shared_research; claimed integer; next_token uuid := gen_random_uuid();
begin
  if not exists(select 1 from public.workspace_members where workspace_id=wid and user_id=actor) then raise exception 'Workspace unavailable'; end if;
  if not exists(select 1 from public.workspace_settings where workspace_id=wid and proactive_web_research) then return jsonb_build_object('state','disabled'); end if;
  if fingerprint !~ '^[a-f0-9]{64}$' or fingerprint is null then raise exception 'Invalid research context'; end if;
  insert into public.studio_shared_research(workspace_id,token,context_hash,state)
    values(wid,next_token,fingerprint,'working') on conflict (workspace_id) do nothing;
  get diagnostics claimed = row_count;
  select * into r from public.studio_shared_research where workspace_id=wid for update;
  if claimed=1 then return jsonb_build_object('state','claimed','token',next_token); end if;
  if r.expires_at<=now() or (refresh_now and r.state='complete') then
    update public.studio_shared_research set token=next_token,context_hash=fingerprint,state='working',result=null,attempted_at=now(),expires_at=now()+interval '24 hours' where workspace_id=wid;
    return jsonb_build_object('state','claimed','token',next_token);
  end if;
  if r.context_hash<>fingerprint then return jsonb_build_object('state','context_changed','nextCheckAt',r.expires_at); end if;
  return jsonb_build_object('state',r.state,'result',r.result,'nextCheckAt',r.expires_at);
end $$;
create or replace function public.finish_studio_shared_research(wid uuid, lease uuid, value jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare changed integer;
begin
  if value is null or jsonb_typeof(value)<>'object' or octet_length(value::text)>40000 then raise exception 'Invalid research result'; end if;
  update public.studio_shared_research set state='complete',result=value where workspace_id=wid and token=lease and state='working';
  get diagnostics changed = row_count;
  return changed=1;
end $$;
revoke all on function public.claim_studio_shared_research(uuid,uuid,text,boolean), public.finish_studio_shared_research(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.claim_studio_shared_research(uuid,uuid,text,boolean), public.finish_studio_shared_research(uuid,uuid,jsonb) to service_role;
