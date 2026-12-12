alter table public.studio_pal_profiles add column if not exists accent_color text not null default '#D7B4FF' check (accent_color ~ '^#[0-9A-Fa-f]{6}$');

create or replace function public.ensure_studio_pal_conversation(wid uuid, base_pal text, profile_id uuid default null)
returns public.conversations language plpgsql security invoker set search_path=public,pg_temp as $$
declare c public.conversations%rowtype; pname text;
begin
 if auth.uid() is null or not private.is_workspace_member(wid) then raise exception 'Workspace access required'; end if;
 if base_pal not in ('kiana','kareem','ryder','raquel','cyrus','clara','silas','samira') then raise exception 'Choose a Pal'; end if;
 pname:=initcap(base_pal);
 if profile_id is not null then
  select name into pname from public.studio_pal_profiles where workspace_id=wid and id=profile_id and studio_pal_profiles.base_pal=ensure_studio_pal_conversation.base_pal;
  if not found then raise exception 'Your Pal is unavailable'; end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(wid::text || ':' || coalesce(profile_id::text,base_pal),0));
 select * into c from public.conversations where workspace_id=wid and pal=base_pal and pal_profile_id is not distinct from profile_id and archived = false order by created_at,id limit 1;
 if not found then
  insert into public.conversations(workspace_id,created_by,pal,pal_profile_id,title) values(wid,auth.uid(),base_pal,profile_id,'With ' || pname) returning * into c;
 end if;
 return c;
end $$;

create or replace function public.studio_pal_history(wid uuid, thread_id uuid, page_offset integer default 0, page_size integer default 200)
returns setof public.assistant_messages language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare c public.conversations%rowtype;
begin
 if auth.uid() is null or not private.is_workspace_member(wid) then raise exception 'Workspace access required'; end if;
 select * into c from public.conversations where workspace_id=wid and id=thread_id;
 if not found then raise exception 'Conversation unavailable'; end if;
 return query select m.* from public.assistant_messages m join public.conversations t on t.id=m.conversation_id and t.workspace_id=m.workspace_id
 where t.workspace_id=wid and t.pal=c.pal and t.pal_profile_id is not distinct from c.pal_profile_id and (t.archived = false or t.id=thread_id)
 order by m.created_at desc,m.id desc limit greatest(1,least(page_size,200)) offset greatest(0,page_offset);
end $$;

create or replace function public.save_studio_business_pal_v2(wid uuid, expected_at timestamptz, pal_name text, direction text, image_path text, personality_text text, main_color text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare b public.brand_profiles%rowtype; result jsonb;
begin
 if auth.uid() is null or not private.is_workspace_member(wid) then raise exception 'Workspace access required'; end if;
 select * into b from public.brand_profiles where workspace_id=wid for update;
 if not found then raise exception 'Add your Brand Identity first'; end if;
 main_color:=coalesce(main_color,b.brand_details->'business_pal'->>'color','#D7B4FF');
 if main_color !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Choose a valid Pal color'; end if;
 if coalesce(b.brand_details->'business_pal'->>'color','#D7B4FF') <> upper(main_color) and b.updated_at is distinct from expected_at then raise exception 'Brand Identity changed on another device. Refresh before saving; your preview is kept.'; end if;
 result:=public.save_studio_business_pal(wid,expected_at,pal_name,direction,image_path,personality_text);
 -- The legacy save rebuilds business_pal; compare the saved row, not its pre-save color.
 select * into b from public.brand_profiles where workspace_id=wid;
 update public.studio_pal_profiles set accent_color=upper(main_color),updated_at=now() where workspace_id=wid and id=(result->>'profileId')::uuid and accent_color is distinct from upper(main_color);
 if b.brand_details->'business_pal'->>'color' is distinct from upper(main_color) then
  update public.brand_profiles set brand_details=jsonb_set(brand_details,'{business_pal,color}',to_jsonb(upper(main_color))) where workspace_id=wid;
 end if;
 select * into b from public.brand_profiles where workspace_id=wid;
 return result || jsonb_build_object('updatedAt',b.updated_at);
end $$;

grant update(accent_color) on public.studio_pal_profiles to authenticated;

create table public.studio_pal_action_receipts (
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 actor_id uuid not null, request_id uuid not null,
 kind text not null check(kind in ('campaign','calendar','memory')), payload jsonb not null, result jsonb not null,
 created_at timestamptz not null default now(), primary key(workspace_id,actor_id,request_id)
);
create index studio_pal_action_receipts_actor_idx on public.studio_pal_action_receipts(actor_id);
grant select,insert on public.studio_pal_action_receipts to authenticated;
grant all on public.studio_pal_action_receipts to service_role;
alter table public.studio_pal_action_receipts enable row level security;
create policy pal_action_own on public.studio_pal_action_receipts for select to authenticated using(actor_id=(select auth.uid()) and private.is_workspace_member(workspace_id));
create policy pal_action_insert on public.studio_pal_action_receipts for insert to authenticated with check(actor_id=(select auth.uid()) and private.is_workspace_member(workspace_id));

create or replace function public.apply_studio_pal_action(wid uuid, thread_id uuid, request_id uuid, action_kind text, proposal jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare receipt public.studio_pal_action_receipts%rowtype; saved_id uuid; result jsonb; memory_result jsonb;
begin
 if auth.uid() is null or not private.is_workspace_member(wid) then raise exception 'Workspace access required'; end if;
 if not exists(select 1 from public.conversations where workspace_id=wid and id=thread_id) then raise exception 'Conversation unavailable'; end if;
 if action_kind not in ('campaign','calendar','memory') or char_length(coalesce(proposal->>'title','')) not between 1 and 100 or char_length(coalesce(proposal->>'body','')) not between 1 and 2000 then raise exception 'Review the title and details before saving'; end if;
 perform pg_advisory_xact_lock(hashtextextended(wid::text || ':' || auth.uid()::text || ':' || request_id::text,0));
 select * into receipt from public.studio_pal_action_receipts r where r.workspace_id=wid and r.actor_id=auth.uid() and r.request_id=apply_studio_pal_action.request_id;
 if found then
  if receipt.kind<>action_kind or receipt.payload<>proposal then raise exception 'This request changed. Start a new action.'; end if;
  return receipt.result;
 end if;
 saved_id:=gen_random_uuid();
 if action_kind='campaign' then
  insert into public.campaigns(id,workspace_id,created_by,conversation_id,title,goal,topic,audience,status,strategy)
  values(saved_id,wid,auth.uid(),thread_id,proposal->>'title',coalesce(proposal->>'goal',''),proposal->>'body',coalesce(proposal->>'audience',''),'draft',jsonb_build_object('pal_action',true,'summary',proposal->>'body'));
 elsif action_kind='calendar' then
  if coalesce(proposal->>'channel','')='' or coalesce(proposal->>'publishAt','')='' then raise exception 'Choose a channel and date before saving'; end if;
  insert into public.calendar_items(id,workspace_id,title,notes,channel,publish_at,status) values(saved_id,wid,proposal->>'title',proposal->>'body',proposal->>'channel',(proposal->>'publishAt')::timestamptz,'planned');
 else
  select to_jsonb(public.save_workspace_memory(wid,null,proposal->>'title',proposal->>'body',null)) into memory_result;
  saved_id:=(memory_result->>'id')::uuid;
 end if;
 result:=jsonb_build_object('id',saved_id,'kind',action_kind,'title',proposal->>'title','status','saved');
 insert into public.studio_pal_action_receipts(workspace_id,actor_id,request_id,kind,payload,result) values(wid,auth.uid(),request_id,action_kind,proposal,result);
 return result;
end $$;
revoke all on function public.ensure_studio_pal_conversation(uuid,text,uuid), public.studio_pal_history(uuid,uuid,integer,integer), public.save_studio_business_pal_v2(uuid,timestamptz,text,text,text,text,text), public.apply_studio_pal_action(uuid,uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.ensure_studio_pal_conversation(uuid,text,uuid), public.studio_pal_history(uuid,uuid,integer,integer), public.save_studio_business_pal_v2(uuid,timestamptz,text,text,text,text,text), public.apply_studio_pal_action(uuid,uuid,uuid,text,jsonb) to authenticated;
