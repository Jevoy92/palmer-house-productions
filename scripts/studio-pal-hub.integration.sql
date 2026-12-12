-- Execute only as this complete BEGIN/ROLLBACK transaction.
-- Existing account IDs simulate callers; no accounts, files or provider calls are created.
BEGIN;
DO $$
DECLARE
 a uuid; b uuid; wid uuid:=gen_random_uuid(); other_wid uuid:=gen_random_uuid();
 canonical public.conversations; retry public.conversations; custom_thread public.conversations;
 other_thread public.conversations; legacy uuid:=gen_random_uuid(); unrelated uuid:=gen_random_uuid();
 first_message uuid:=gen_random_uuid(); legacy_message uuid:=gen_random_uuid(); custom_message uuid:=gen_random_uuid();
 saved jsonb; repeated jsonb; proposal jsonb; changed jsonb; request uuid; kind text; total integer;
 initial_at timestamptz; saved_at timestamptz; profile_id uuid; artwork text;
 before_profile jsonb; before_brand jsonb; rejected boolean; error_text text;
BEGIN
 IF has_table_privilege('authenticated','public.studio_pal_profiles','UPDATE') OR
 NOT has_column_privilege('authenticated','public.studio_pal_profiles','accent_color','UPDATE') OR
 has_column_privilege('authenticated','public.studio_pal_profiles','id','UPDATE') OR
 has_column_privilege('authenticated','public.studio_pal_profiles','workspace_id','UPDATE') OR
 has_column_privilege('authenticated','public.studio_pal_profiles','created_by','UPDATE') OR
 has_column_privilege('authenticated','public.studio_pal_profiles','created_at','UPDATE')
 THEN RAISE EXCEPTION 'Pal color grant is broader than required'; END IF;
 RAISE NOTICE 'PASS color grant is column-only; identity and ownership columns cannot be updated';
 SELECT id INTO a FROM auth.users ORDER BY created_at LIMIT 1;
 SELECT id INTO b FROM auth.users WHERE id<>a ORDER BY created_at LIMIT 1;
 IF a IS NULL OR b IS NULL THEN RAISE EXCEPTION 'Two existing caller accounts required'; END IF;
 INSERT INTO public.workspaces(id,name,slug,created_by) VALUES
 (wid,'Pal hub rollback test','pal-hub-test-'||wid,a),
 (other_wid,'Other Pal hub rollback test','pal-hub-test-'||other_wid,b);
 IF (SELECT count(*) FROM public.workspace_members WHERE workspace_id IN (wid,other_wid))<>2
 THEN RAISE EXCEPTION 'Owner trigger did not create exactly two memberships'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.brand_profiles WHERE workspace_id=wid)
 THEN RAISE EXCEPTION 'Owner trigger did not create Brand Identity'; END IF;
 artwork:=wid::text||'/pals/pal-hub-test.png';
 INSERT INTO storage.objects(bucket_id,name,owner_id,metadata)
 VALUES('campaign-assets',artwork,a::text,'{"size":1024,"mimetype":"image/png"}');
 SELECT updated_at INTO initial_at FROM public.brand_profiles WHERE workspace_id=wid;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 canonical:=public.ensure_studio_pal_conversation(wid,'kiana',null);
 retry:=public.ensure_studio_pal_conversation(wid,'kiana',null);
 IF canonical.id IS DISTINCT FROM retry.id OR
 (SELECT count(*) FROM public.conversations WHERE workspace_id=wid AND pal='kiana' AND pal_profile_id IS NULL)<>1
 THEN RAISE EXCEPTION 'Canonical conversation was duplicated'; END IF;
 RAISE NOTICE 'PASS canonical conversation returns same ID twice';
 saved:=public.save_studio_business_pal_v2(wid,initial_at,'Fixture Pal','A full-body clay artist',artwork,'Curious and practical','#62c2ad');
 profile_id:=(saved->>'profileId')::uuid; saved_at:=(saved->>'updatedAt')::timestamptz;
 -- now() is transaction-stable; use an explicitly stale timestamp for retry/conflict checks.
 initial_at:=saved_at-interval '1 day';
 IF (SELECT accent_color FROM public.studio_pal_profiles WHERE id=profile_id)<>'#62C2AD' OR
 (SELECT brand_details->'business_pal'->>'color' FROM public.brand_profiles WHERE workspace_id=wid)<>'#62C2AD'
 THEN RAISE EXCEPTION 'Custom color was not persisted'; END IF;
 SELECT to_jsonb(p) INTO before_profile FROM public.studio_pal_profiles p WHERE id=profile_id;
 SELECT to_jsonb(p) INTO before_brand FROM public.brand_profiles p WHERE workspace_id=wid;
 repeated:=public.save_studio_business_pal_v2(wid,initial_at,'Fixture Pal','A full-body clay artist',artwork,'Curious and practical','#62c2ad');
 IF repeated IS DISTINCT FROM saved OR
 (SELECT to_jsonb(p) FROM public.studio_pal_profiles p WHERE id=profile_id) IS DISTINCT FROM before_profile OR
 (SELECT to_jsonb(p) FROM public.brand_profiles p WHERE workspace_id=wid) IS DISTINCT FROM before_brand OR
 (SELECT count(*) FROM public.studio_pal_profiles WHERE workspace_id=wid)<>1
 THEN RAISE EXCEPTION 'Identical color retry changed records'; END IF;
 RAISE NOTICE 'PASS custom color persists and identical stale-timestamp retry is idempotent';
 rejected:=false;
 BEGIN
  PERFORM public.save_studio_business_pal_v2(wid,initial_at,'Fixture Pal','A full-body clay artist',artwork,'Curious and practical','#123456');
 EXCEPTION WHEN raise_exception THEN
  GET STACKED DIAGNOSTICS error_text=MESSAGE_TEXT;
  IF error_text NOT LIKE 'Brand Identity changed%' THEN RAISE; END IF;
  rejected:=true;
 END;
 IF NOT rejected OR
 (SELECT to_jsonb(p) FROM public.studio_pal_profiles p WHERE id=profile_id) IS DISTINCT FROM before_profile OR
 (SELECT to_jsonb(p) FROM public.brand_profiles p WHERE workspace_id=wid) IS DISTINCT FROM before_brand
 THEN RAISE EXCEPTION 'Stale color edit was not rejected atomically'; END IF;
 RAISE NOTICE 'PASS stale color edit rejects without changes';
 repeated:=public.save_studio_business_pal_v2(wid,saved_at,'Fixture Pal','A full-body clay artist',artwork,'Curious and practical',null);
 IF repeated IS DISTINCT FROM saved THEN RAISE EXCEPTION 'NULL color did not preserve selection'; END IF;
 RAISE NOTICE 'PASS omitted color preserves existing selection';
 saved:=public.save_studio_business_pal_v2(wid,saved_at,'Renamed Fixture Pal','A full-body clay artist',artwork,'Calm and inventive','#62c2ad');
 saved_at:=(saved->>'updatedAt')::timestamptz;
 IF (saved->>'profileId')::uuid IS DISTINCT FROM profile_id OR
 (SELECT name FROM public.studio_pal_profiles WHERE id=profile_id)<>'Renamed Fixture Pal' OR
 (SELECT personality FROM public.studio_pal_profiles WHERE id=profile_id)<>'Calm and inventive' OR
 (SELECT accent_color FROM public.studio_pal_profiles WHERE id=profile_id) IS DISTINCT FROM '#62C2AD' OR
 (SELECT brand_details->'business_pal'->>'color' FROM public.brand_profiles WHERE workspace_id=wid) IS DISTINCT FROM '#62C2AD' OR
 (SELECT brand_details->'business_pal_history'->-1->>'color' FROM public.brand_profiles WHERE workspace_id=wid) IS DISTINCT FROM '#62C2AD'
 THEN RAISE EXCEPTION 'Same-color name/personality edit lost color or history'; END IF;
 RAISE NOTICE 'PASS name/personality edit preserves same profile, chosen color in both rows, and prior history color';
 SELECT to_jsonb(p) INTO before_profile FROM public.studio_pal_profiles p WHERE id=profile_id;
 SELECT to_jsonb(p) INTO before_brand FROM public.brand_profiles p WHERE workspace_id=wid;
 repeated:=public.save_studio_business_pal_v2(wid,saved_at-interval '1 day','Renamed Fixture Pal','A full-body clay artist',artwork,'Calm and inventive','#62c2ad');
 IF repeated IS DISTINCT FROM saved OR
 (SELECT to_jsonb(p) FROM public.studio_pal_profiles p WHERE id=profile_id) IS DISTINCT FROM before_profile OR
 (SELECT to_jsonb(p) FROM public.brand_profiles p WHERE workspace_id=wid) IS DISTINCT FROM before_brand OR
 (SELECT count(*) FROM public.studio_pal_profiles WHERE workspace_id=wid)<>1
 THEN RAISE EXCEPTION 'Same-color edited payload retry changed records'; END IF;
 RAISE NOTICE 'PASS identical edited payload retry returns same response without record changes';
 rejected:=false;
 BEGIN
  PERFORM public.save_studio_business_pal_v2(wid,saved_at-interval '1 day','Stale Name Fixture','A full-body clay artist',artwork,'Stale personality','#62c2ad');
 EXCEPTION WHEN raise_exception THEN
  GET STACKED DIAGNOSTICS error_text=MESSAGE_TEXT;
  IF error_text NOT LIKE 'Brand Identity changed%' THEN RAISE; END IF;
  rejected:=true;
 END;
 IF NOT rejected OR
 (SELECT to_jsonb(p) FROM public.studio_pal_profiles p WHERE id=profile_id) IS DISTINCT FROM before_profile OR
 (SELECT to_jsonb(p) FROM public.brand_profiles p WHERE workspace_id=wid) IS DISTINCT FROM before_brand
 THEN RAISE EXCEPTION 'Stale same-color details edit was not rejected atomically'; END IF;
 RAISE NOTICE 'PASS stale same-color name/personality edit rejects without changes';
 saved:=public.save_studio_business_pal_v2(wid,saved_at,'Null Color Fixture Pal','A full-body clay artist',artwork,'Calm and observant',null);
 saved_at:=(saved->>'updatedAt')::timestamptz;
 IF (saved->>'profileId')::uuid IS DISTINCT FROM profile_id OR
 (SELECT accent_color FROM public.studio_pal_profiles WHERE id=profile_id) IS DISTINCT FROM '#62C2AD' OR
 (SELECT brand_details->'business_pal'->>'color' FROM public.brand_profiles WHERE workspace_id=wid) IS DISTINCT FROM '#62C2AD'
 THEN RAISE EXCEPTION 'NULL color edit lost existing selection'; END IF;
 SELECT to_jsonb(p) INTO before_profile FROM public.studio_pal_profiles p WHERE id=profile_id;
 SELECT to_jsonb(p) INTO before_brand FROM public.brand_profiles p WHERE workspace_id=wid;
 repeated:=public.save_studio_business_pal_v2(wid,saved_at-interval '1 day','Null Color Fixture Pal','A full-body clay artist',artwork,'Calm and observant',null);
 IF repeated IS DISTINCT FROM saved OR
 (SELECT to_jsonb(p) FROM public.studio_pal_profiles p WHERE id=profile_id) IS DISTINCT FROM before_profile OR
 (SELECT to_jsonb(p) FROM public.brand_profiles p WHERE workspace_id=wid) IS DISTINCT FROM before_brand
 THEN RAISE EXCEPTION 'NULL color edited payload retry changed records'; END IF;
 RAISE NOTICE 'PASS omitted/NULL color preserves choice during name/personality edit and retry';
 custom_thread:=public.ensure_studio_pal_conversation(wid,'kiana',profile_id);
 retry:=public.ensure_studio_pal_conversation(wid,'kiana',profile_id);
 IF retry.id IS DISTINCT FROM custom_thread.id OR custom_thread.id=canonical.id
 THEN RAISE EXCEPTION 'Custom and built-in canonical conversations were mixed'; END IF;
 INSERT INTO public.conversations(id,workspace_id,created_by,pal,title,is_legacy) VALUES
 (legacy,wid,a,'kiana','Legacy fixture',true),(unrelated,wid,a,'ryder','Other built-in fixture',false);
 INSERT INTO public.assistant_messages(id,workspace_id,user_id,role,pal,body,conversation_id) VALUES
 (first_message,wid,a,'user','kiana','Canonical fixture',canonical.id),
 (legacy_message,wid,a,'assistant','kiana','Legacy fixture',legacy),
 (custom_message,wid,a,'assistant','kiana','Custom fixture',custom_thread.id),
 (gen_random_uuid(),wid,a,'assistant','ryder','Unrelated fixture',unrelated);
 IF (SELECT count(*) FROM public.studio_pal_history(wid,canonical.id,0,200))<>2 OR
 NOT EXISTS(SELECT 1 FROM public.studio_pal_history(wid,canonical.id,0,200) WHERE id=legacy_message) OR
 EXISTS(SELECT 1 FROM public.studio_pal_history(wid,canonical.id,0,200) WHERE id=custom_message)
 THEN RAISE EXCEPTION 'Built-in history did not isolate and aggregate legacy messages'; END IF;
 IF (SELECT count(*) FROM public.studio_pal_history(wid,custom_thread.id,0,200))<>1
 THEN RAISE EXCEPTION 'Custom history included built-in messages'; END IF;
 RAISE NOTICE 'PASS legacy built-in history aggregates and excludes custom Pal using same base';
 FOREACH kind IN ARRAY ARRAY['campaign','calendar','memory'] LOOP
  request:=gen_random_uuid();
  proposal:=jsonb_build_object('title','Fixture '||kind,'body','Rollback-only action details');
  IF kind='calendar' THEN proposal:=proposal||jsonb_build_object('channel','Instagram','publishAt','2027-01-01T12:00:00Z'); END IF;
  saved:=public.apply_studio_pal_action(wid,canonical.id,request,kind,proposal);
  repeated:=public.apply_studio_pal_action(wid,canonical.id,request,kind,proposal);
  IF saved IS DISTINCT FROM repeated OR saved->>'id' IS NULL THEN RAISE EXCEPTION 'Duplicate % action returned different result',kind; END IF;
  IF kind='campaign' THEN SELECT count(*) INTO total FROM public.campaigns WHERE workspace_id=wid AND id=(saved->>'id')::uuid;
  ELSIF kind='calendar' THEN SELECT count(*) INTO total FROM public.calendar_items WHERE workspace_id=wid AND id=(saved->>'id')::uuid;
  ELSE SELECT count(*) INTO total FROM public.workspace_memories WHERE workspace_id=wid AND id=(saved->>'id')::uuid; END IF;
  IF total<>1 OR (SELECT count(*) FROM public.studio_pal_action_receipts WHERE workspace_id=wid AND request_id=request)<>1
  THEN RAISE EXCEPTION 'Duplicate % action created wrong number of records',kind; END IF;
  changed:=jsonb_set(proposal,'{body}','"Changed fixture details"'); rejected:=false;
  BEGIN PERFORM public.apply_studio_pal_action(wid,canonical.id,request,kind,changed);
  EXCEPTION WHEN raise_exception THEN
   GET STACKED DIAGNOSTICS error_text=MESSAGE_TEXT;
   IF error_text<>'This request changed. Start a new action.' THEN RAISE; END IF;
   rejected:=true;
  END;
  IF NOT rejected OR (SELECT payload FROM public.studio_pal_action_receipts WHERE workspace_id=wid AND request_id=request) IS DISTINCT FROM proposal
  THEN RAISE EXCEPTION 'Changed % action was not rejected without receipt changes',kind; END IF;
  RAISE NOTICE 'PASS % duplicate returns same ID, one record; changed request rejects',kind;
 END LOOP;
 IF (SELECT count(*) FROM public.campaigns WHERE workspace_id=wid)<>1 OR
 (SELECT count(*) FROM public.calendar_items WHERE workspace_id=wid)<>1 OR
 (SELECT count(*) FROM public.workspace_memories WHERE workspace_id=wid)<>1 OR
 (SELECT count(*) FROM public.studio_pal_action_receipts WHERE workspace_id=wid)<>3
 THEN RAISE EXCEPTION 'Action totals were not exactly one per kind'; END IF;
 rejected:=false;
 BEGIN PERFORM public.apply_studio_pal_action(wid,canonical.id,gen_random_uuid(),'calendar','{"title":"Invalid fixture","body":"Missing calendar fields"}');
 EXCEPTION WHEN raise_exception THEN
  GET STACKED DIAGNOSTICS error_text=MESSAGE_TEXT;
  IF error_text<>'Choose a channel and date before saving' THEN RAISE; END IF;
  rejected:=true;
 END;
 IF NOT rejected THEN RAISE EXCEPTION 'Missing calendar fields were accepted'; END IF;
 rejected:=false;
 BEGIN PERFORM public.apply_studio_pal_action(wid,canonical.id,gen_random_uuid(),'calendar','{"title":"Invalid fixture","body":"Invalid calendar timestamp","channel":"Instagram","publishAt":"not-a-date"}');
 EXCEPTION WHEN invalid_datetime_format THEN rejected:=true; END;
 IF NOT rejected OR (SELECT count(*) FROM public.calendar_items WHERE workspace_id=wid)<>1 OR
 (SELECT count(*) FROM public.studio_pal_action_receipts WHERE workspace_id=wid)<>3
 THEN RAISE EXCEPTION 'Invalid calendar input was not rejected atomically'; END IF;
 RAISE NOTICE 'PASS missing calendar fields and invalid timestamp reject without records';
 EXECUTE 'RESET ROLE';
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 other_thread:=public.ensure_studio_pal_conversation(other_wid,'kiana',null);
 FOREACH kind IN ARRAY ARRAY['conversation','history','color','action'] LOOP
  rejected:=false;
  BEGIN
   IF kind='conversation' THEN PERFORM public.ensure_studio_pal_conversation(wid,'kiana',null);
   ELSIF kind='history' THEN PERFORM public.studio_pal_history(wid,canonical.id,0,200);
   ELSIF kind='color' THEN PERFORM public.save_studio_business_pal_v2(wid,initial_at,'Fixture Pal','A full-body clay artist',artwork,'Curious and practical','#123456');
   ELSE PERFORM public.apply_studio_pal_action(wid,canonical.id,gen_random_uuid(),'campaign','{"title":"Denied fixture","body":"Denied fixture details"}'); END IF;
  EXCEPTION WHEN raise_exception THEN
   GET STACKED DIAGNOSTICS error_text=MESSAGE_TEXT;
   IF error_text<>'Workspace access required' THEN RAISE; END IF;
   rejected:=true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Nonmember % access succeeded',kind; END IF;
  RAISE NOTICE 'PASS nonmember/cross-workspace caller denied for %',kind;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.studio_pal_action_receipts WHERE workspace_id=wid)
 THEN RAISE EXCEPTION 'Other workspace receipts leaked'; END IF;
 FOREACH kind IN ARRAY ARRAY['conversation','history','action'] LOOP
  rejected:=false;
  BEGIN
   IF kind='conversation' THEN PERFORM public.ensure_studio_pal_conversation(other_wid,'kiana',profile_id);
   ELSIF kind='history' THEN PERFORM public.studio_pal_history(other_wid,canonical.id,0,200);
   ELSE PERFORM public.apply_studio_pal_action(other_wid,canonical.id,gen_random_uuid(),'campaign','{"title":"Denied fixture","body":"Denied fixture details"}'); END IF;
  EXCEPTION WHEN raise_exception THEN
   GET STACKED DIAGNOSTICS error_text=MESSAGE_TEXT;
   IF error_text NOT IN ('Your Pal is unavailable','Conversation unavailable') THEN RAISE; END IF;
   rejected:=true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'Cross-workspace % attachment succeeded',kind; END IF;
  RAISE NOTICE 'PASS cross-workspace % reference denied',kind;
 END LOOP;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 EXECUTE 'SET LOCAL ROLE anon';
 FOREACH kind IN ARRAY ARRAY['conversation','history','color','action'] LOOP
  rejected:=false;
  BEGIN
   IF kind='conversation' THEN PERFORM public.ensure_studio_pal_conversation(wid,'kiana',null);
   ELSIF kind='history' THEN PERFORM public.studio_pal_history(wid,canonical.id,0,200);
   ELSIF kind='color' THEN PERFORM public.save_studio_business_pal_v2(wid,initial_at,'Fixture Pal','A full-body clay artist',artwork,'Curious and practical','#123456');
   ELSE PERFORM public.apply_studio_pal_action(wid,canonical.id,gen_random_uuid(),'campaign','{"title":"Denied fixture","body":"Denied fixture details"}'); END IF;
  EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
  IF NOT rejected THEN RAISE EXCEPTION 'Anonymous % access succeeded',kind; END IF;
  RAISE NOTICE 'PASS anonymous caller denied for %',kind;
 END LOOP;
 rejected:=false;
 BEGIN PERFORM 1 FROM public.studio_pal_action_receipts LIMIT 1;
 EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Anonymous receipt access succeeded'; END IF;
 EXECUTE 'RESET ROLE';
 RAISE NOTICE 'PASS all Pal hub integration checks; rolling back every fixture';
END $$;
ROLLBACK;