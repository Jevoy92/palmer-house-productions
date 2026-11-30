-- Response recovery for mobile AI calls. Only the server can claim or write a result.
create table if not exists public.studio_mobile_operations (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  input_hash text not null,
  state text not null default 'working' check (state in ('working', 'complete')),
  result jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key(workspace_id, actor_id, request_id)
);
alter table public.studio_mobile_operations enable row level security;
revoke all on public.studio_mobile_operations from anon, authenticated;
grant select, insert, update on public.studio_mobile_operations to service_role;
create or replace function public.claim_studio_mobile_operation(wid uuid, actor uuid, request_key uuid, input_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare op public.studio_mobile_operations; inserted integer;
begin
  if not exists(select 1 from public.workspace_members where workspace_id=wid and user_id=actor) then raise exception 'Workspace unavailable'; end if;
  insert into public.studio_mobile_operations(workspace_id, actor_id, request_id, input_hash)
    values(wid,actor,request_key,input_hash) on conflict do nothing;
  get diagnostics inserted = row_count;
  if inserted=1 then return jsonb_build_object('state','claimed'); end if;
  select * into op from public.studio_mobile_operations where workspace_id=wid and actor_id=actor and request_id=request_key;
  if op.input_hash <> input_hash then return jsonb_build_object('state','mismatch'); end if;
  return jsonb_build_object('state',op.state,'result',op.result);
end $$;
revoke all on function public.claim_studio_mobile_operation(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.claim_studio_mobile_operation(uuid,uuid,uuid,text) to service_role;
