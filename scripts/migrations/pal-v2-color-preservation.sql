-- Preserve the initial conflict guard; restore color using the post-legacy-save row.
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

-- Keep pre-existing editable-column grants, but remove the table-wide color grant.
revoke update on public.studio_pal_profiles from authenticated;
-- PostgreSQL also revokes column UPDATE grants; restore exactly the earlier editable fields.
grant update(name,base_pal,personality,avatar_path,updated_at) on public.studio_pal_profiles to authenticated;
grant update(accent_color) on public.studio_pal_profiles to authenticated;
