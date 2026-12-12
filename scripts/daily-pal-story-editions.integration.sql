-- Run only as this complete rollback-only transaction. No providers or real files are used.
BEGIN;
DO $$
DECLARE
 a uuid; b uuid; wid uuid:=gen_random_uuid(); other_wid uuid:=gen_random_uuid();
 cid uuid:=gen_random_uuid(); other_cid uuid:=gen_random_uuid();
 first_id uuid:=gen_random_uuid(); replacement_id uuid:=gen_random_uuid();
 plain_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid();
 today date:=(now() at time zone 'UTC')::date; original_story jsonb:='{"fixture":"immutable daily story"}';
 snapshot jsonb; edited_body jsonb; current_at timestamptz; rejected boolean; error_text text; role_name text; action_name text;
BEGIN
 SELECT id INTO a FROM auth.users ORDER BY created_at LIMIT 1;
 SELECT id INTO b FROM auth.users WHERE id<>a ORDER BY created_at LIMIT 1;
 IF a IS NULL OR b IS NULL THEN RAISE EXCEPTION 'Two existing caller IDs are required'; END IF;
 INSERT INTO public.workspaces(id,name,slug,created_by) VALUES
 (wid,'Daily edition rollback test','daily-edition-test-'||wid,a),
 (other_wid,'Other daily edition rollback test','daily-edition-test-'||other_wid,b);
 IF (SELECT count(*) FROM public.workspace_members WHERE workspace_id IN (wid,other_wid))<>2
 THEN RAISE EXCEPTION 'Owner memberships were duplicated or missing'; END IF;
 INSERT INTO public.campaigns(id,workspace_id,created_by,title,goal,topic) VALUES
 (cid,wid,a,'Daily edition fixture','Fixture goal','Fixture topic'),
 (other_cid,other_wid,b,'Other daily edition fixture','Fixture goal','Fixture topic');
 INSERT INTO public.campaign_assets(id,workspace_id,campaign_id,kind,title,content) VALUES
 (first_id,wid,cid,'short_script','First daily fixture','Fixture script'),
 (replacement_id,wid,cid,'short_script','Replacement daily fixture','Fixture script'),
 (plain_id,wid,cid,'short_script','No-story daily fixture','Fixture script'),
 (other_id,other_wid,other_cid,'short_script','Other workspace daily fixture','Fixture script');
 INSERT INTO public.studio_inspirations(id,workspace_id,campaign_id,pal,revision,body,image_path,suggested_date) VALUES
 (first_id,wid,cid,'kiana',1,jsonb_build_object('title','First daily fixture','hook','Fixture hook','caption','Fixture caption','channel','Instagram','story',original_story),wid||'/generated/daily-edition-test.png',today),
 (replacement_id,wid,cid,'kiana',2,'{"title":"Replacement daily fixture","story":{"fixture":"replacement"}}',wid||'/generated/daily-edition-test.png',today),
 (plain_id,wid,cid,'ryder',1,'{"title":"No-story daily fixture"}',wid||'/generated/daily-edition-test.png',today),
 (other_id,other_wid,other_cid,'kiana',1,'{"title":"Other workspace daily fixture","story":{"fixture":"other workspace"}}',other_wid||'/generated/daily-edition-test.png',today);
 IF (SELECT count(*) FROM public.studio_pal_story_editions WHERE workspace_id=wid AND day=today)<>1 OR
 (SELECT idea_id FROM public.studio_pal_story_editions WHERE workspace_id=wid AND day=today AND pal='kiana') IS DISTINCT FROM first_id
 THEN RAISE EXCEPTION 'Trigger did not pin the first story exactly once'; END IF;
 IF EXISTS(SELECT 1 FROM public.studio_pal_story_editions WHERE idea_id=plain_id)
 THEN RAISE EXCEPTION 'A non-story idea was pinned'; END IF;
 INSERT INTO public.studio_pal_story_editions(workspace_id,day,pal,idea_id) VALUES(wid,today-1,'kiana',first_id);
 INSERT INTO public.studio_inspiration_slots(workspace_id,pal,campaign_id,current_id,needs_refill) VALUES
 (wid,'kiana',cid,first_id,false),(wid,'ryder',cid,plain_id,false);
 EXECUTE 'SET LOCAL ROLE service_role';
 snapshot:=public.studio_inspiration_action(wid,a,'daily_snapshot','{}');
 IF jsonb_array_length(snapshot->'ideas')<>1 OR snapshot->'ideas'->0->>'id'<>first_id::text OR
 (snapshot->'ideas'->0->>'vote')::int<>0
 THEN RAISE EXCEPTION 'Daily snapshot mixed dates, replacements or workspaces'; END IF;
 RAISE NOTICE 'PASS trigger pins first story once, excludes non-story ideas; daily snapshot isolates date/workspace';
 PERFORM public.studio_inspiration_action(wid,a,'daily_refill','{}');
 IF (SELECT needs_refill FROM public.studio_inspiration_slots WHERE workspace_id=wid AND pal='kiana') OR
 NOT (SELECT needs_refill FROM public.studio_inspiration_slots WHERE workspace_id=wid AND pal='ryder')
 THEN RAISE EXCEPTION 'Daily refill did not respect existing daily editions'; END IF;
 RAISE NOTICE 'PASS daily refill marks only missing editions for preparation';
 SELECT updated_at INTO current_at FROM public.studio_inspirations WHERE id=first_id;
 edited_body:='{"title":"Edited daily fixture","hook":"Updated fixture hook","caption":"Updated fixture caption","channel":"Instagram","story":{"fixture":"attempted overwrite"}}';
 PERFORM public.studio_inspiration_action(wid,a,'save',jsonb_build_object('id',first_id,'expectedUpdatedAt',current_at,'body',edited_body));
 IF (SELECT body->'story' FROM public.studio_inspirations WHERE id=first_id) IS DISTINCT FROM original_story
 THEN RAISE EXCEPTION 'Explicit story overwrite was accepted'; END IF;
 SELECT updated_at INTO current_at FROM public.studio_inspirations WHERE id=first_id;
 PERFORM public.studio_inspiration_action(wid,a,'save',jsonb_build_object('id',first_id,'expectedUpdatedAt',current_at,'body',edited_body-'story','planned',true,'publishAt','2027-01-01T12:00:00Z'));
 IF (SELECT body->'story' FROM public.studio_inspirations WHERE id=first_id) IS DISTINCT FROM original_story OR
 NOT EXISTS(SELECT 1 FROM public.calendar_items WHERE workspace_id=wid AND id=first_id)
 THEN RAISE EXCEPTION 'Legacy save/plan did not preserve story'; END IF;
 RAISE NOTICE 'PASS both explicit overwrite and legacy save/plan preserve original story';
 PERFORM public.studio_inspiration_action(wid,a,'feedback',jsonb_build_object('id',first_id,'vote',-1,'reason','Fixture only'));
 UPDATE public.studio_inspirations SET state='archived' WHERE id=first_id;
 UPDATE public.studio_inspiration_slots SET current_id=replacement_id WHERE workspace_id=wid AND pal='kiana';
 snapshot:=public.studio_inspiration_action(wid,a,'daily_snapshot','{}');
 IF jsonb_array_length(snapshot->'ideas')<>1 OR snapshot->'ideas'->0->>'id'<>first_id::text OR
 (snapshot->'ideas'->0->>'vote')::int<>-1 OR snapshot->'ideas'->0->'body'->'story' IS DISTINCT FROM original_story
 THEN RAISE EXCEPTION 'Plan, dislike or replacement changed daily edition'; END IF;
 RAISE NOTICE 'PASS daily edition remains pinned after plan, dislike, archive and replacement';
 snapshot:=public.studio_inspiration_action(other_wid,b,'daily_snapshot','{}');
 IF jsonb_array_length(snapshot->'ideas')<>1 OR snapshot->'ideas'->0->>'id'<>other_id::text
 THEN RAISE EXCEPTION 'Other workspace daily snapshot leaked'; END IF;
 FOREACH action_name IN ARRAY ARRAY['daily_snapshot','daily_refill','snapshot','save'] LOOP
  rejected:=false;
  BEGIN PERFORM public.studio_inspiration_action(wid,b,action_name,jsonb_build_object('id',first_id,'body',edited_body));
  EXCEPTION WHEN raise_exception THEN
   GET STACKED DIAGNOSTICS error_text=MESSAGE_TEXT;
   IF error_text<>'Workspace access required' THEN RAISE; END IF;
   rejected:=true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Nonmember % access succeeded',action_name; END IF;
 END LOOP;
 RAISE NOTICE 'PASS service-role RPC rejects nonmember actor across new and delegated actions';
 snapshot:=public.studio_quest_action(a,wid,'questHome','{}');
 IF jsonb_array_length(snapshot->'challenges')<1 THEN RAISE EXCEPTION 'Existing Quest challenge unavailable'; END IF;
 RAISE NOTICE 'PASS existing Studio Quest home works in isolated fixture';
 EXECUTE 'RESET ROLE';
 FOREACH role_name IN ARRAY ARRAY['authenticated','anon'] LOOP
  PERFORM set_config('request.jwt.claims',case when role_name='authenticated' then jsonb_build_object('sub',a,'role',role_name)::text else '{"role":"anon"}' end,true);
  EXECUTE format('SET LOCAL ROLE %I',role_name);
  rejected:=false;
  BEGIN PERFORM 1 FROM public.studio_pal_story_editions;
  EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
  IF NOT rejected THEN RAISE EXCEPTION '% read daily editions directly',role_name; END IF;
  rejected:=false;
  BEGIN PERFORM public.studio_inspiration_action(wid,a,'daily_snapshot','{}');
  EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
  IF NOT rejected THEN RAISE EXCEPTION '% executed daily RPC directly',role_name; END IF;
  rejected:=false;
  BEGIN PERFORM public.studio_inspiration_before_stories(wid,a,'snapshot','{}');
  EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
  IF NOT rejected THEN RAISE EXCEPTION '% executed delegated RPC directly',role_name; END IF;
  EXECUTE 'RESET ROLE';
  RAISE NOTICE 'PASS % denied direct edition reads and both inspiration RPCs',role_name;
 END LOOP;
 RAISE NOTICE 'PASS all daily edition checks; every fixture will roll back';
END $$;
ROLLBACK;