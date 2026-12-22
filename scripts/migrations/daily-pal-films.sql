-- Daily Pal Stories: finished films behind a reversible workspace flag.
-- Additive only. No existing table, row, policy or grant is changed.
-- Direct client access is closed. The Studio server checks membership, then
-- uses these service-role tables and functions; the render worker never has database access.
set local lock_timeout = '5s';

create table public.studio_film_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  enabled boolean not null default false,
  time_zone text not null default 'UTC',
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Owner-approved inventory. One row is one verified business detail with its source.
create table public.studio_film_facts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','revoked')),
  body jsonb not null check (jsonb_typeof(body) = 'object' and octet_length(body::text) < 8000),
  created_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  check (status <> 'approved' or approved_at is not null)
);
create index studio_film_facts_workspace on public.studio_film_facts(workspace_id, status);
create index studio_film_facts_creator on public.studio_film_facts(created_by);
create index studio_film_facts_approver on public.studio_film_facts(approved_by);

-- One logical slot per workspace, local date and Pal. The row is the feed entity:
-- plan, job state and, only once verified, the delivered film.
create table public.studio_film_slots (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  local_date date not null,
  pal text not null check (pal in ('kiana','kareem','ryder','raquel','cyrus','clara','silas','samira')),
  time_zone text not null,
  generation int not null default 1 check (generation > 0),
  status text not null check (status in ('queued','resolving','timing','rendering','verifying','ready','retrying','blocked','insufficient_material')),
  fact_id uuid,
  manifest jsonb,
  fingerprint text,
  variety jsonb,
  codes text[] not null default '{}',
  attempts int not null default 0,
  retry_at timestamptz,
  lease_token uuid,
  lease_expires_at timestamptz,
  worker text,
  block_code text,
  video_path text,
  cover_path text,
  bytes bigint,
  sha256 text,
  verification jsonb,
  render_ms int,
  ready_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, local_date, pal),
  foreign key (workspace_id, fact_id) references public.studio_film_facts(workspace_id, id),
  -- A plan, a queued job or a failed export can never be stored as a delivery.
  constraint studio_film_ready_is_verified check (
    status <> 'ready' or (
      video_path is not null and cover_path is not null and sha256 ~ '^[0-9a-f]{64}$'
      and bytes > 0 and verification is not null and ready_at is not null
      and video_path like workspace_id::text || '/%' and cover_path like workspace_id::text || '/%'
    )
  ),
  constraint studio_film_only_ready_has_files check (status = 'ready' or (video_path is null and cover_path is null)),
  constraint studio_film_active_has_plan check (
    status in ('blocked','insufficient_material')
    or (manifest is not null and fingerprint is not null and fact_id is not null)
  )
);
create index studio_film_slots_queue on public.studio_film_slots(status, retry_at);
create index studio_film_slots_fact on public.studio_film_slots(workspace_id, fact_id);
create index studio_film_slots_creator on public.studio_film_slots(created_by);

-- Share sheet opened is tracked separately from any confirmed publication.
create table public.studio_film_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  local_date date not null,
  pal text not null,
  generation int not null,
  user_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('viewed','share_opened','share_cancelled','downloaded','caption_copied','shared_as_is','too_similar','wrong_for_us','wrong_fact','love_this_style')),
  created_at timestamptz not null default now()
);
create index studio_film_events_slot on public.studio_film_events(workspace_id, local_date, pal);
create index studio_film_events_user on public.studio_film_events(user_id);

alter table public.studio_film_settings enable row level security;
alter table public.studio_film_facts enable row level security;
alter table public.studio_film_slots enable row level security;
alter table public.studio_film_events enable row level security;
revoke all on public.studio_film_settings, public.studio_film_facts, public.studio_film_slots, public.studio_film_events from public, anon, authenticated;
grant select, insert, update, delete on public.studio_film_settings, public.studio_film_facts, public.studio_film_slots, public.studio_film_events to service_role;
grant usage, select on sequence public.studio_film_events_id_seq to service_role;

-- Insert today's coordinated plan. A slot that already exists is left untouched,
-- so reopening the feed or retrying the request never creates a second film.
create function public.studio_film_plan_day(wid uuid, actor uuid, day date, tz text, slots jsonb)
returns int language plpgsql set search_path = '' as $$
declare added int;
begin
  if not exists (select 1 from public.workspace_members where workspace_id = wid and user_id = actor)
    then raise exception 'Workspace access required.'; end if;
  if not coalesce((select enabled from public.studio_film_settings where workspace_id = wid), false)
    then raise exception 'Daily films are not enabled for this workspace.'; end if;
  if jsonb_typeof(slots) is distinct from 'array' or jsonb_array_length(slots) > 8
    then raise exception 'Check the plan.'; end if;
  if day not between (now() at time zone 'UTC')::date - 1 and (now() at time zone 'UTC')::date + 1
    then raise exception 'Check the plan date.'; end if;
  insert into public.studio_film_slots(workspace_id, local_date, pal, time_zone, status, fact_id, manifest, fingerprint, variety, codes, block_code, created_by)
  select wid, day, s->>'pal', tz, s->>'status', f.id,
    case when f.id is not null then s->'manifest' end,
    case when f.id is not null then s->>'fingerprint' end,
    s->'variety',
    coalesce(array(select jsonb_array_elements_text(s->'codes')), '{}'),
    case when s->>'status' = 'insufficient_material' then 'no_supported_premise' end,
    actor
  from jsonb_array_elements(slots) s
  left join public.studio_film_facts f
    on f.workspace_id = wid and f.id = nullif(s->>'factId','')::uuid and f.status = 'approved'
  where s->>'status' = 'insufficient_material' or (s->>'status' = 'queued' and f.id is not null)
  on conflict (workspace_id, local_date, pal) do nothing;
  get diagnostics added = row_count;
  return added;
end $$;

-- Hand one job to a worker under a lease. Serialized so the concurrency limits hold.
create function public.studio_film_claim(worker_name text, max_active int, lease_seconds int)
returns jsonb language plpgsql set search_path = '' as $$
declare s public.studio_film_slots; f public.studio_film_facts;
begin
  perform pg_advisory_xact_lock(hashtextextended('studio_film_claim', 211));
  if (select count(*) from public.studio_film_slots
      where status in ('resolving','timing','rendering','verifying') and lease_expires_at > now()) >= greatest(1, least(max_active, 8))
    then return null; end if;
  select q.* into s from public.studio_film_slots q
    join public.studio_film_settings g on g.workspace_id = q.workspace_id and g.enabled
    where (q.status = 'queued'
        or (q.status = 'retrying' and q.retry_at <= now())
        or (q.status in ('resolving','timing','rendering','verifying') and q.lease_expires_at <= now()))
      and q.local_date >= (now() at time zone 'UTC')::date - 2
      and not exists (select 1 from public.studio_film_slots o
        where o.workspace_id = q.workspace_id and o.status in ('resolving','timing','rendering','verifying') and o.lease_expires_at > now())
    order by q.created_at, q.pal
    limit 1 for update of q skip locked;
  if not found then return null; end if;
  select * into f from public.studio_film_facts where workspace_id = s.workspace_id and id = s.fact_id;
  if f.status is distinct from 'approved' or (f.body->>'expiresOn') < s.local_date::text then
    update public.studio_film_slots set status = 'blocked', block_code = 'source_revoked', lease_token = null, lease_expires_at = null, updated_at = now()
      where workspace_id = s.workspace_id and local_date = s.local_date and pal = s.pal;
    return null;
  end if;
  if s.attempts >= 3 then
    update public.studio_film_slots set status = 'blocked', block_code = 'attempts_exhausted', lease_token = null, lease_expires_at = null, updated_at = now()
      where workspace_id = s.workspace_id and local_date = s.local_date and pal = s.pal;
    return null;
  end if;
  update public.studio_film_slots set status = 'resolving', attempts = attempts + 1, retry_at = null,
      lease_token = gen_random_uuid(), lease_expires_at = now() + make_interval(secs => greatest(60, least(lease_seconds, 900))),
      worker = left(worker_name, 80), updated_at = now()
    where workspace_id = s.workspace_id and local_date = s.local_date and pal = s.pal
    returning * into s;
  return jsonb_build_object('workspaceId', s.workspace_id, 'localDate', s.local_date, 'pal', s.pal,
    'generation', s.generation, 'token', s.lease_token, 'attempt', s.attempts,
    'manifest', s.manifest, 'fingerprint', s.fingerprint, 'factId', s.fact_id, 'fact', f.body);
end $$;

create function public.studio_film_stage(wid uuid, day date, p text, token uuid, gen int, stage text, lease_seconds int)
returns boolean language plpgsql set search_path = '' as $$
begin
  if stage not in ('resolving','timing','rendering','verifying') then return false; end if;
  update public.studio_film_slots set status = stage,
      lease_expires_at = now() + make_interval(secs => greatest(60, least(lease_seconds, 900))), updated_at = now()
    where workspace_id = wid and local_date = day and pal = p and lease_token = token and generation = gen
      and status in ('resolving','timing','rendering','verifying') and lease_expires_at > now();
  return found;
end $$;

-- Transient failures retry the same approved plan with bounded backoff. Anything else blocks.
create function public.studio_film_fail(wid uuid, day date, p text, token uuid, gen int, code text, transient boolean)
returns text language plpgsql set search_path = '' as $$
declare s public.studio_film_slots; next_status text;
begin
  select * into s from public.studio_film_slots
    where workspace_id = wid and local_date = day and pal = p for update;
  if not found or s.lease_token is distinct from token or s.generation <> gen
     or s.status not in ('resolving','timing','rendering','verifying') then return 'stale'; end if;
  next_status := case when transient and s.attempts < 3 then 'retrying' else 'blocked' end;
  update public.studio_film_slots set status = next_status, block_code = left(code, 60),
      retry_at = case when next_status = 'retrying' then now() + make_interval(mins => s.attempts * s.attempts) end,
      lease_token = null, lease_expires_at = null, updated_at = now()
    where workspace_id = wid and local_date = day and pal = p;
  return next_status;
end $$;

-- The only path to "ready". A stale worker, a changed plan, a paused rollout or a
-- withdrawn source can never promote a film.
create function public.studio_film_promote(wid uuid, day date, p text, token uuid, gen int, print text,
  video text, cover text, size bigint, digest text, report jsonb, ms int)
returns text language plpgsql set search_path = '' as $$
declare s public.studio_film_slots; f public.studio_film_facts; reason text;
begin
  select * into s from public.studio_film_slots
    where workspace_id = wid and local_date = day and pal = p for update;
  if not found or s.lease_token is distinct from token or s.generation <> gen
     or s.status not in ('resolving','timing','rendering','verifying') then return 'stale'; end if;
  select * into f from public.studio_film_facts where workspace_id = wid and id = s.fact_id;
  reason := case
    when s.fingerprint is distinct from print then 'plan_changed'
    when not coalesce((select enabled from public.studio_film_settings where workspace_id = wid), false) then 'rollout_paused'
    when f.status is distinct from 'approved' or (f.body->>'expiresOn') < day::text then 'source_revoked'
    when video not like wid::text || '/%' or cover not like wid::text || '/%' then 'wrong_storage_scope'
  end;
  if reason is not null then
    update public.studio_film_slots set status = 'blocked', block_code = reason, lease_token = null, lease_expires_at = null, updated_at = now()
      where workspace_id = wid and local_date = day and pal = p;
    return 'blocked:' || reason;
  end if;
  update public.studio_film_slots set status = 'ready', block_code = null, video_path = video, cover_path = cover,
      bytes = size, sha256 = digest, verification = report, render_ms = ms, ready_at = now(),
      lease_token = null, lease_expires_at = null, updated_at = now()
    where workspace_id = wid and local_date = day and pal = p;
  return 'ready';
end $$;

-- Withdrawing a source stops sharing of every film built on it. Unrelated films are untouched.
create function public.studio_film_revoke_fact(wid uuid, actor uuid, fact uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare paths jsonb;
begin
  if not exists (select 1 from public.workspace_members where workspace_id = wid and user_id = actor and role in ('owner','admin'))
    then raise exception 'Only an owner or admin can withdraw a fact.'; end if;
  update public.studio_film_facts set status = 'revoked', revoked_at = now(), updated_at = now()
    where workspace_id = wid and id = fact;
  if not found then raise exception 'Fact unavailable.'; end if;
  select coalesce(jsonb_agg(x), '[]') into paths from (
    select unnest(array[video_path, cover_path]) x from public.studio_film_slots
      where workspace_id = wid and fact_id = fact and status = 'ready') t where x is not null;
  update public.studio_film_slots set status = 'blocked', block_code = 'source_revoked', generation = generation + 1,
      lease_token = null, lease_expires_at = null, retry_at = null,
      video_path = null, cover_path = null, bytes = null, sha256 = null, verification = null, ready_at = null, updated_at = now()
    where workspace_id = wid and fact_id = fact and status <> 'insufficient_material';
  return paths;
end $$;

revoke all on function public.studio_film_plan_day(uuid,uuid,date,text,jsonb) from public, anon, authenticated;
revoke all on function public.studio_film_claim(text,int,int) from public, anon, authenticated;
revoke all on function public.studio_film_stage(uuid,date,text,uuid,int,text,int) from public, anon, authenticated;
revoke all on function public.studio_film_fail(uuid,date,text,uuid,int,text,boolean) from public, anon, authenticated;
revoke all on function public.studio_film_promote(uuid,date,text,uuid,int,text,text,text,bigint,text,jsonb,int) from public, anon, authenticated;
revoke all on function public.studio_film_revoke_fact(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.studio_film_plan_day(uuid,uuid,date,text,jsonb) to service_role;
grant execute on function public.studio_film_claim(text,int,int) to service_role;
grant execute on function public.studio_film_stage(uuid,date,text,uuid,int,text,int) to service_role;
grant execute on function public.studio_film_fail(uuid,date,text,uuid,int,text,boolean) to service_role;
grant execute on function public.studio_film_promote(uuid,date,text,uuid,int,text,text,text,bigint,text,jsonb,int) to service_role;
grant execute on function public.studio_film_revoke_fact(uuid,uuid,uuid) to service_role;
