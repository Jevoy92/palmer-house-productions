begin;
alter table public.conversations add column if not exists pal_profile_id uuid;
alter table public.conversations add constraint conversations_pal_profile_workspace_fk
 foreign key (workspace_id,pal_profile_id) references public.studio_pal_profiles(workspace_id,id);
create index conversations_custom_pal on public.conversations(workspace_id,pal_profile_id,last_message_at desc) where pal_profile_id is not null;

-- One transaction preserves the chosen artwork and the matching chat identity together.
create or replace function public.save_studio_business_pal(wid uuid, expected_at timestamptz, pal_name text, direction text, image_path text, personality_text text)
returns jsonb language plpgsql security invoker set search_path = public,pg_temp as $$
declare b public.brand_profiles%rowtype; p public.studio_pal_profiles%rowtype; pid uuid; history jsonb;
begin
 if auth.uid() is null or not private.is_workspace_member(wid) then raise exception 'Workspace access required'; end if;
 if char_length(btrim(pal_name)) not between 1 and 60 or char_length(btrim(direction)) not between 8 and 1200 or char_length(btrim(personality_text)) not between 3 and 1600 then raise exception 'Check your Pal details'; end if;
 if image_path not like wid::text || '/pals/%' or image_path like '%..%' then raise exception 'Choose artwork from this workspace'; end if;
 if not exists(select 1 from storage.objects where bucket_id='campaign-assets' and name=image_path) then raise exception 'Your Pal image is unavailable'; end if;
 select * into b from public.brand_profiles where workspace_id=wid for update;
 if not found then raise exception 'Add your Brand Identity first'; end if;
 -- A retry of an already committed save must not create another persona or version.
 if b.brand_details->'business_pal'->>'name'=btrim(pal_name) and b.brand_details->'business_pal'->>'path'=image_path and b.brand_details->'business_pal'->>'description'=btrim(direction) and b.brand_details->'business_pal'->>'personality'=btrim(personality_text) and b.brand_details->'business_pal'->>'profileId' is not null then
  return jsonb_build_object('status','saved','updatedAt',b.updated_at,'profileId',b.brand_details->'business_pal'->>'profileId');
 end if;
 if b.updated_at is distinct from expected_at then raise exception 'Brand Identity changed on another device. Refresh before saving; your preview is kept.'; end if;
 pid := nullif(b.brand_details->'business_pal'->>'profileId','')::uuid;
 if pid is null then
  insert into public.studio_pal_profiles(workspace_id,created_by,name,base_pal,personality,avatar_path)
  values(wid,auth.uid(),btrim(pal_name),'kiana',btrim(personality_text),image_path) returning * into p;
 else
  update public.studio_pal_profiles set name=btrim(pal_name),personality=btrim(personality_text),avatar_path=image_path,updated_at=now() where workspace_id=wid and id=pid returning * into p;
  if not found then raise exception 'Your saved Pal is unavailable. Refresh before saving.'; end if;
 end if;
 history := coalesce(b.brand_details->'business_pal_history','[]'::jsonb);
 if b.brand_details->'business_pal' is not null then history:=history || jsonb_build_array(b.brand_details->'business_pal'); end if;
 select coalesce(jsonb_agg(value order by ord),'[]'::jsonb) into history from jsonb_array_elements(history) with ordinality as h(value,ord) where ord>jsonb_array_length(history)-12;
 update public.brand_profiles set brand_details=coalesce(b.brand_details,'{}'::jsonb) || jsonb_build_object('business_pal_history',history,'business_pal',jsonb_build_object('name',btrim(pal_name),'description',btrim(direction),'personality',btrim(personality_text),'path',image_path,'profileId',p.id,'chosen_at',now())) where workspace_id=wid returning * into b;
 return jsonb_build_object('status','saved','updatedAt',b.updated_at,'profileId',p.id);
end $$;
revoke all on function public.save_studio_business_pal(uuid,timestamptz,text,text,text,text) from public,anon;
grant execute on function public.save_studio_business_pal(uuid,timestamptz,text,text,text,text) to authenticated;
commit;
