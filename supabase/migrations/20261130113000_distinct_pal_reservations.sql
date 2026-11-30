-- Preserve existing content; reserve distinct titles across simultaneous Pal preparation.
create or replace function public.studio_inspiration_action(wid uuid, actor uuid, action text, payload jsonb default '{}')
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
    'recent',coalesce((select jsonb_agg(v.title) from ((select body->>'title' title from public.studio_inspirations where workspace_id=wid order by created_at desc limit 32) union all select pending->>'title' title from public.studio_inspiration_slots where workspace_id=wid and pending is not null and pal<>s.pal) v),'[]'));
 elsif action in ('draft','complete','fail') then
  select * into s from public.studio_inspiration_slots where workspace_id=wid and pal=payload->>'pal' and token=(payload->>'token')::uuid for update;
  if not found then raise exception 'This preparation was already handled. Refresh your ideas.'; end if;
  -- The workspace advisory lock above makes the check and draft reservation atomic.
  -- Include pending briefs, so two browser/device workers cannot reserve the same title.
  if action in ('draft','complete') then
   b:=case when action='draft' then payload->'body' else s.pending end;
   if exists(select 1 from public.studio_inspiration_slots other
     left join public.studio_inspirations existing_idea on existing_idea.id=other.current_id
     where other.workspace_id=wid and other.pal<>s.pal and (
      lower(regexp_replace(btrim(other.pending->>'title'),'\s+',' ','g'))=lower(regexp_replace(btrim(b->>'title'),'\s+',' ','g'))
      or lower(regexp_replace(btrim(existing_idea.body->>'title'),'\s+',' ','g'))=lower(regexp_replace(btrim(b->>'title'),'\s+',' ','g')))) then
    update public.studio_inspiration_slots set pending=null,token=null,expires_at=null,retry_at=now()+interval '10 seconds',error='Another Pal has this angle covered. Try Prepare my ideas again for a different starting point, or return to Today.' where workspace_id=wid and pal=s.pal;
    return jsonb_build_object('status','paused','pal',s.pal,'message','Another Pal has this angle covered. Try Prepare my ideas again for a different starting point, or return to Today.');
   end if;
  end if;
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
