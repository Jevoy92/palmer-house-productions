-- Run against a test database or as this single rollback-only transaction.
-- No fixture is committed, no video is made public, and existing members are not changed.
BEGIN;
DO $$
DECLARE
 a uuid; b uuid; wid uuid:=gen_random_uuid(); other_wid uuid:=gen_random_uuid();
 take1 uuid:=gen_random_uuid(); take2 uuid:=gen_random_uuid(); path1 text; post1 uuid;
 home jsonb; c text; mission text; result jsonb; rejected boolean;
BEGIN
 SELECT id INTO a FROM auth.users ORDER BY created_at LIMIT 1;
 SELECT id INTO b FROM auth.users WHERE id<>a ORDER BY created_at LIMIT 1;
 IF a IS NULL OR b IS NULL THEN RAISE EXCEPTION 'Test requires two existing accounts; no accounts were created.'; END IF;
 INSERT INTO public.workspaces(id,name,slug,created_by) VALUES(wid,'Quest transaction test','quest-test-'||wid,a),(other_wid,'Other quest transaction test','quest-test-'||other_wid,b);
 INSERT INTO public.workspace_members(workspace_id,user_id,role) VALUES(wid,a,'owner'),(other_wid,b,'owner') ON CONFLICT DO NOTHING;
 IF has_table_privilege('authenticated','public.studio_quest_posts','SELECT') OR has_table_privilege('anon','public.studio_quest_posts','SELECT') THEN RAISE EXCEPTION 'Client table grants leaked'; END IF;
 IF has_function_privilege('authenticated','public.studio_quest_action(uuid,uuid,text,jsonb)','EXECUTE') OR has_function_privilege('anon','public.studio_quest_source(uuid,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Client RPC grants leaked'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class WHERE relname LIKE 'studio_quest_%' AND relkind='r' AND NOT relrowsecurity) THEN RAISE EXCEPTION 'RLS missing'; END IF;
 rejected:=false;
 BEGIN PERFORM public.studio_quest_action(b,wid,'questHome','{}'); EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Cross-workspace request succeeded'; END IF;
 home:=public.studio_quest_action(a,wid,'questHome','{}');
 c:=home->'challenges'->0->>'id'; mission:=home->'challenges'->0->'missionIDs'->>0;
 IF c IS NULL OR mission IS NULL THEN RAISE EXCEPTION 'Shared challenge missing'; END IF;
 PERFORM public.studio_quest_action(a,wid,'questJoin',jsonb_build_object('challengeID',c));
 PERFORM public.studio_quest_action(a,wid,'questJoin',jsonb_build_object('challengeID',c));
 IF (SELECT count(*) FROM public.studio_quest_members WHERE workspace_id=wid)<>1 THEN RAISE EXCEPTION 'Duplicate join'; END IF;
 IF (public.studio_quest_action(a,wid,'questPostStatus',jsonb_build_object('takeID',take1))->>'posted')::boolean THEN RAISE EXCEPTION 'Unshared take marked posted'; END IF;
 path1:=wid::text||'/'||a::text||'/'||take1::text||'.mp4';
 INSERT INTO storage.objects(bucket_id,name,owner_id,metadata) VALUES('studio-quest-clips',path1,a::text,'{"size":1024,"mimetype":"video/mp4"}');
 result:=public.studio_quest_action(a,wid,'questPublish',jsonb_build_object('takeID',take1,'missionID',mission,'caption','Rollback test','path',path1,'seconds',30));
 post1:=(result->>'id')::uuid;
 PERFORM public.studio_quest_action(a,wid,'questPublish',jsonb_build_object('takeID',take1,'missionID',mission,'caption','Rollback test','path',path1,'seconds',30));
 IF (SELECT count(*) FROM public.studio_quest_posts WHERE workspace_id=wid)<>1 THEN RAISE EXCEPTION 'Duplicate post'; END IF;
 home:=public.studio_quest_action(a,wid,'questHome','{}');
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(home->'leaderboard') l WHERE l->>'id'=a::text||':'||wid::text AND (l->>'score')::int=1) THEN RAISE EXCEPTION 'First shared mission did not score'; END IF;
 INSERT INTO storage.objects(bucket_id,name,owner_id,metadata) VALUES('studio-quest-clips',wid::text||'/'||a::text||'/'||take2::text||'.mp4',a::text,'{"size":1024}');
 PERFORM public.studio_quest_action(a,wid,'questPublish',jsonb_build_object('takeID',take2,'missionID',mission,'caption','Same mission again','path',wid::text||'/'||a::text||'/'||take2::text||'.mp4','seconds',30));
 home:=public.studio_quest_action(a,wid,'questHome','{}');
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(home->'leaderboard') l WHERE l->>'id'=a::text||':'||wid::text AND (l->>'score')::int=1) THEN RAISE EXCEPTION 'Repeated mission inflated score'; END IF;
 PERFORM public.studio_quest_action(b,other_wid,'questReact',jsonb_build_object('postID',post1,'liked',true,'saved',true));
 PERFORM public.studio_quest_action(b,other_wid,'questReact',jsonb_build_object('postID',post1,'liked',true,'saved',true));
 IF (SELECT count(*) FROM public.studio_quest_reactions WHERE post_id=post1)<>1 THEN RAISE EXCEPTION 'Duplicate like'; END IF;
 rejected:=false;
 BEGIN PERFORM public.studio_quest_action(b,other_wid,'questRemove',jsonb_build_object('postID',post1)); EXCEPTION WHEN raise_exception THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'Other user removed post'; END IF;
 PERFORM public.studio_quest_action(b,other_wid,'questReport',jsonb_build_object('postID',post1,'reason','Rollback test'));
 home:=public.studio_quest_action(b,other_wid,'questHome','{}');
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(home->'posts') p WHERE p->>'id'=post1::text) THEN RAISE EXCEPTION 'Reported clip still visible'; END IF;
 PERFORM public.studio_quest_action(b,other_wid,'questBlock',jsonb_build_object('postID',post1));
 home:=public.studio_quest_action(b,other_wid,'questHome','{}');
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(home->'posts') p WHERE p->>'path' LIKE wid::text||'/%') THEN RAISE EXCEPTION 'Blocked author visible'; END IF;
 PERFORM public.studio_quest_action(a,wid,'questLeave',jsonb_build_object('challengeID',c));
 home:=public.studio_quest_action(a,wid,'questHome','{}');
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(home->'leaderboard') l WHERE l->>'id'=a::text||':'||wid::text) THEN RAISE EXCEPTION 'Opt-out still ranked'; END IF;
 PERFORM public.studio_quest_action(a,wid,'questRemove',jsonb_build_object('postID',post1));
 IF NOT EXISTS(SELECT 1 FROM public.studio_quest_posts WHERE id=post1 AND removed_at IS NOT NULL) THEN RAISE EXCEPTION 'Removal not recorded'; END IF;
 RAISE NOTICE 'Studio Quest integration checks passed; fixture transaction will roll back.';
END $$;
ROLLBACK;
