-- Daily Pal Stories job lifecycle. Run as this single rollback-only transaction.
-- Uses two existing account IDs only as fixture owners. Nothing is committed.
BEGIN;
DO $$
DECLARE
 a uuid; b uuid; wid uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
 f1 uuid:=gen_random_uuid(); f2 uuid:=gen_random_uuid(); f3 uuid:=gen_random_uuid();
 day date:=(now() at time zone 'UTC')::date; j jsonb; t1 uuid; t2 uuid; t3 uuid; n int; r text; ok boolean; paths jsonb;
 plan jsonb:='{"schemaVersion":1}'; sha text:=repeat('a',64);
 slot_of text:='{"pal":"%s","status":"queued","factId":"%s","manifest":{"schemaVersion":1},"fingerprint":"fp","variety":{},"codes":[]}';
BEGIN
 SELECT id INTO a FROM auth.users ORDER BY created_at LIMIT 1;
 SELECT id INTO b FROM auth.users WHERE id<>a ORDER BY created_at LIMIT 1;
 IF a IS NULL OR b IS NULL THEN RAISE EXCEPTION 'Test requires two existing accounts; no accounts were created.'; END IF;
 -- 1. Clients cannot read the tables or run the functions; every table has row security.
 IF has_table_privilege('authenticated','public.studio_film_slots','SELECT') OR has_table_privilege('anon','public.studio_film_slots','SELECT')
  OR has_table_privilege('authenticated','public.studio_film_facts','INSERT') OR has_table_privilege('anon','public.studio_film_settings','UPDATE')
  OR has_table_privilege('authenticated','public.studio_film_events','SELECT') THEN RAISE EXCEPTION 'Client table grants leaked'; END IF;
 IF has_function_privilege('authenticated','public.studio_film_promote(uuid,date,text,uuid,int,text,text,text,bigint,text,jsonb,int)','EXECUTE')
  OR has_function_privilege('anon','public.studio_film_claim(text,int,int)','EXECUTE')
  OR has_function_privilege('authenticated','public.studio_film_plan_day(uuid,uuid,date,text,jsonb)','EXECUTE')
  OR has_function_privilege('authenticated','public.studio_film_revoke_fact(uuid,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Client function grants leaked'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class WHERE relname LIKE 'studio_film_%' AND relkind='r' AND NOT relrowsecurity) THEN RAISE EXCEPTION 'RLS missing'; END IF;
 IF EXISTS(SELECT 1 FROM pg_policies WHERE tablename LIKE 'studio_film_%') THEN RAISE EXCEPTION 'Unexpected client policy'; END IF;

 INSERT INTO public.workspaces(id,name,slug,created_by) VALUES(wid,'Film transaction test','film-test-'||wid,a),(other,'Other film transaction test','film-test-'||other,b);
 INSERT INTO public.workspace_members(workspace_id,user_id,role) VALUES(wid,a,'owner'),(other,b,'owner') ON CONFLICT DO NOTHING;
 INSERT INTO public.studio_film_facts(id,workspace_id,status,body,approved_by,approved_at) VALUES
  (f1,wid,'approved','{"expiresOn":null}',a,now()),(f2,wid,'approved','{"expiresOn":null}',a,now()),(f3,other,'approved','{"expiresOn":null}',b,now());

 -- 2. The flag is off by default: nothing can be planned.
 ok:=false; BEGIN PERFORM public.studio_film_plan_day(wid,a,day,'UTC','[]'); EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'Planned while the flag was off'; END IF;
 INSERT INTO public.studio_film_settings(workspace_id,enabled) VALUES(wid,true),(other,true);
 -- 3. A member of another workspace cannot plan here.
 ok:=false; BEGIN PERFORM public.studio_film_plan_day(wid,b,day,'UTC','[]'); EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'Cross-workspace plan succeeded'; END IF;
 -- 4. One slot per Pal and day; a fact from another workspace is never accepted; replays add nothing.
 j:=('['||format(slot_of,'clara',f1)||',{"pal":"kiana","status":"insufficient_material","codes":["no_supported_premise"]},'||format(slot_of,'cyrus',f3)||']')::jsonb;
 n:=public.studio_film_plan_day(wid,a,day,'UTC',j);
 IF n<>2 THEN RAISE EXCEPTION 'Expected 2 slots, got %',n; END IF;
 IF public.studio_film_plan_day(wid,a,day,'UTC',j)<>0 THEN RAISE EXCEPTION 'Replay created a duplicate slot'; END IF;
 IF (SELECT count(*) FROM public.studio_film_slots WHERE workspace_id=wid)<>2 THEN RAISE EXCEPTION 'Duplicate slots'; END IF;
 IF EXISTS(SELECT 1 FROM public.studio_film_slots WHERE workspace_id=wid AND pal='cyrus') THEN RAISE EXCEPTION 'Other workspace fact accepted'; END IF;
 -- 5. A queued plan cannot be stored as a delivery.
 ok:=false; BEGIN UPDATE public.studio_film_slots SET status='ready' WHERE workspace_id=wid AND pal='clara'; EXCEPTION WHEN check_violation THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'Queued film marked ready'; END IF;
 ok:=false; BEGIN UPDATE public.studio_film_slots SET status='ready',video_path=other::text||'/x.mp4',cover_path=other::text||'/x.jpg',sha256=sha,bytes=1,verification='{}',ready_at=now() WHERE workspace_id=wid AND pal='clara'; EXCEPTION WHEN check_violation THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'Another workspace file accepted as ready'; END IF;
 -- 6. Claim under a lease; one active job per workspace; shortages are never rendered.
 j:=public.studio_film_claim('test',2,300); t1:=(j->>'token')::uuid;
 IF j->>'pal'<>'clara' OR j->>'workspaceId'<>wid::text OR (j->>'attempt')::int<>1 THEN RAISE EXCEPTION 'Unexpected claim %',j; END IF;
 IF public.studio_film_claim('test',2,300) IS NOT NULL THEN RAISE EXCEPTION 'Second concurrent claim'; END IF;
 IF public.studio_film_stage(wid,day,'clara',gen_random_uuid(),1,'rendering',300) THEN RAISE EXCEPTION 'Stage accepted a wrong lease'; END IF;
 IF public.studio_film_stage(other,day,'clara',t1,1,'rendering',300) THEN RAISE EXCEPTION 'Stage crossed workspaces'; END IF;
 IF NOT public.studio_film_stage(wid,day,'clara',t1,1,'rendering',300) THEN RAISE EXCEPTION 'Stage rejected its lease'; END IF;
 -- 7. A failed encode retries with backoff and is not ready.
 r:=public.studio_film_fail(wid,day,'clara',t1,1,'encode_failed',true);
 IF r<>'retrying' OR (SELECT retry_at FROM public.studio_film_slots WHERE workspace_id=wid AND pal='clara')<=now() THEN RAISE EXCEPTION 'No bounded retry: %',r; END IF;
 IF public.studio_film_claim('test',2,300) IS NOT NULL THEN RAISE EXCEPTION 'Retried before backoff'; END IF;
 UPDATE public.studio_film_slots SET retry_at=now()-interval '1 second' WHERE workspace_id=wid AND pal='clara';
 j:=public.studio_film_claim('test',2,300); t2:=(j->>'token')::uuid;
 IF (j->>'attempt')::int<>2 OR t2=t1 THEN RAISE EXCEPTION 'Retry did not take a new lease'; END IF;
 -- 8. A stale worker cannot overwrite the newer attempt.
 IF public.studio_film_promote(wid,day,'clara',t1,1,'fp',wid::text||'/s.mp4',wid::text||'/s.jpg',1000,sha,'{}',10)<>'stale' THEN RAISE EXCEPTION 'Stale worker promoted'; END IF;
 IF public.studio_film_fail(wid,day,'clara',t1,1,'late',false)<>'stale' THEN RAISE EXCEPTION 'Stale worker failed the job'; END IF;
 -- 9. A crashed worker's lease expires and the same approved plan is retried.
 UPDATE public.studio_film_slots SET lease_expires_at=now()-interval '1 second' WHERE workspace_id=wid AND pal='clara';
 j:=public.studio_film_claim('test',2,300); t3:=(j->>'token')::uuid;
 IF (j->>'attempt')::int<>3 OR j->'manifest'<>plan THEN RAISE EXCEPTION 'Crash recovery changed the plan'; END IF;
 IF public.studio_film_promote(wid,day,'clara',t3,2,'fp',wid::text||'/s.mp4',wid::text||'/s.jpg',1000,sha,'{}',10)<>'stale' THEN RAISE EXCEPTION 'Wrong generation promoted'; END IF;
 -- 10. Another workspace: a file outside its own folder is refused and never becomes ready.
 IF public.studio_film_plan_day(other,b,day,'UTC',('['||format(slot_of,'cyrus',f3)||']')::jsonb)<>1 THEN RAISE EXCEPTION 'Other plan failed'; END IF;
 j:=public.studio_film_claim('test',2,300);
 IF j->>'workspaceId'<>other::text THEN RAISE EXCEPTION 'Expected the other workspace job'; END IF;
 r:=public.studio_film_promote(other,day,'cyrus',(j->>'token')::uuid,1,'fp',wid::text||'/s.mp4',wid::text||'/s.jpg',1000,sha,'{}',10);
 IF r<>'blocked:wrong_storage_scope' OR EXISTS(SELECT 1 FROM public.studio_film_slots WHERE workspace_id=other AND (status='ready' OR video_path IS NOT NULL)) THEN RAISE EXCEPTION 'Cross-workspace file promoted: %',r; END IF;
 -- 11. Promote once; a duplicate delivery changes nothing.
 r:=public.studio_film_promote(wid,day,'clara',t3,1,'fp',wid::text||'/d/clara.mp4',wid::text||'/d/clara.jpg',1000,sha,'{"ok":true}',10);
 IF r<>'ready' THEN RAISE EXCEPTION 'Promote failed: %',r; END IF;
 IF public.studio_film_promote(wid,day,'clara',t3,1,'fp',wid::text||'/d/other.mp4',wid::text||'/d/other.jpg',2000,sha,'{}',10)<>'stale' THEN RAISE EXCEPTION 'Duplicate delivery accepted'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.studio_film_slots WHERE workspace_id=wid AND pal='clara' AND status='ready' AND video_path=wid::text||'/d/clara.mp4' AND bytes=1000 AND lease_token IS NULL) THEN RAISE EXCEPTION 'Ready film altered'; END IF;
 -- 12. A changed plan is blocked, not delivered.
 IF public.studio_film_plan_day(wid,a,day,'UTC',('['||format(slot_of,'ryder',f2)||','||format(slot_of,'samira',f2)||','||format(slot_of,'silas',f2)||']')::jsonb)<>3 THEN RAISE EXCEPTION 'Second plan failed'; END IF;
 j:=public.studio_film_claim('test',2,300);
 IF j->>'pal'<>'ryder' THEN RAISE EXCEPTION 'Expected ryder, got %',j->>'pal'; END IF;
 r:=public.studio_film_promote(wid,day,'ryder',(j->>'token')::uuid,1,'different',wid::text||'/d/r.mp4',wid::text||'/d/r.jpg',1000,sha,'{}',10);
 IF r<>'blocked:plan_changed' THEN RAISE EXCEPTION 'Changed plan promoted: %',r; END IF;
 -- 13. Attempts are bounded.
 UPDATE public.studio_film_slots SET attempts=3 WHERE workspace_id=wid AND pal='samira';
 IF public.studio_film_claim('test',2,300) IS NOT NULL THEN RAISE EXCEPTION 'Exhausted job claimed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.studio_film_slots WHERE workspace_id=wid AND pal='samira' AND status='blocked' AND block_code='attempts_exhausted') THEN RAISE EXCEPTION 'Attempts not bounded'; END IF;
 -- 14. Rollback of the flag stops new jobs, blocks an in-flight delivery and keeps finished films.
 j:=public.studio_film_claim('test',2,300);
 IF j->>'pal'<>'silas' THEN RAISE EXCEPTION 'Expected silas'; END IF;
 UPDATE public.studio_film_settings SET enabled=false WHERE workspace_id=wid;
 r:=public.studio_film_promote(wid,day,'silas',(j->>'token')::uuid,1,'fp',wid::text||'/d/s.mp4',wid::text||'/d/s.jpg',1000,sha,'{}',10);
 IF r<>'blocked:rollout_paused' THEN RAISE EXCEPTION 'Delivered while paused: %',r; END IF;
 ok:=false; BEGIN PERFORM public.studio_film_plan_day(wid,a,day,'UTC','[]'); EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'Planned while paused'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.studio_film_slots WHERE workspace_id=wid AND pal='clara' AND status='ready') THEN RAISE EXCEPTION 'Finished film lost on rollback'; END IF;
 UPDATE public.studio_film_settings SET enabled=true WHERE workspace_id=wid;
 -- 15. Withdrawing a source: only an owner or admin of this workspace; sharing stops; unrelated films stay.
 UPDATE public.studio_film_slots SET status='ready',block_code=null,video_path=wid::text||'/d/r.mp4',cover_path=wid::text||'/d/r.jpg',bytes=1000,sha256=sha,verification='{}',ready_at=now() WHERE workspace_id=wid AND pal='ryder';
 ok:=false; BEGIN PERFORM public.studio_film_revoke_fact(wid,b,f1); EXCEPTION WHEN raise_exception THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'Other workspace withdrew a fact'; END IF;
 paths:=public.studio_film_revoke_fact(wid,a,f1);
 IF jsonb_array_length(paths)<>2 THEN RAISE EXCEPTION 'Expected two files to remove, got %',paths; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.studio_film_slots WHERE workspace_id=wid AND pal='clara' AND status='blocked' AND block_code='source_revoked' AND generation=2 AND video_path IS NULL AND sha256 IS NULL) THEN RAISE EXCEPTION 'Withdrawn film still shareable'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.studio_film_slots WHERE workspace_id=wid AND pal='ryder' AND status='ready') THEN RAISE EXCEPTION 'Unrelated film affected'; END IF;
 IF public.studio_film_plan_day(wid,a,day,'UTC',('['||format(slot_of,'raquel',f1)||']')::jsonb)<>0 THEN RAISE EXCEPTION 'Withdrawn fact planned'; END IF;
 RAISE NOTICE 'Daily Pal film checks passed; fixture transaction will roll back.';
END $$;
ROLLBACK;
