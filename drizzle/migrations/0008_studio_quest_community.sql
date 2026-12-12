-- Private personal takes stay on device. Only an explicit Share creates a community post.
CREATE TABLE public.studio_quest_challenges (
 id text PRIMARY KEY, title text NOT NULL, detail text NOT NULL,
 mission_ids text[] NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 CHECK (ends_at > starts_at), CHECK (cardinality(mission_ids) BETWEEN 1 AND 52)
);
CREATE TABLE public.studio_quest_members (
 challenge_id text NOT NULL REFERENCES public.studio_quest_challenges(id),
 workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 joined_at timestamptz NOT NULL DEFAULT now(), active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(challenge_id,workspace_id,user_id)
);
CREATE TABLE public.studio_quest_posts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), take_id uuid NOT NULL,
 workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 mission_id text NOT NULL, caption text NOT NULL CHECK (length(caption) BETWEEN 1 AND 2000),
 media_path text NOT NULL UNIQUE, seconds numeric NOT NULL CHECK (seconds > 0 AND seconds <= 60.1),
 full_video_url text CHECK (full_video_url ~ '^https://'),
 created_at timestamptz NOT NULL DEFAULT now(), removed_at timestamptz,
 UNIQUE(workspace_id,user_id,take_id)
);
CREATE INDEX studio_quest_posts_feed ON public.studio_quest_posts(created_at DESC) WHERE removed_at IS NULL;
CREATE TABLE public.studio_quest_reactions (
 post_id uuid NOT NULL REFERENCES public.studio_quest_posts(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 liked boolean NOT NULL DEFAULT false, saved boolean NOT NULL DEFAULT false,
 PRIMARY KEY(post_id,user_id)
);
CREATE TABLE public.studio_quest_blocks (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 blocked_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 PRIMARY KEY(user_id,blocked_user_id), CHECK(user_id <> blocked_user_id)
);
CREATE TABLE public.studio_quest_reports (
 post_id uuid NOT NULL REFERENCES public.studio_quest_posts(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz,
 PRIMARY KEY(post_id,user_id)
);
-- Access is exclusively through the authenticated server endpoint. No client table grants.
ALTER TABLE public.studio_quest_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_quest_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_quest_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_quest_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_quest_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_quest_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_quest_challenges,public.studio_quest_members,public.studio_quest_posts,
 public.studio_quest_reactions,public.studio_quest_blocks,public.studio_quest_reports FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.studio_quest_challenges,public.studio_quest_members,public.studio_quest_posts,
 public.studio_quest_reactions,public.studio_quest_blocks,public.studio_quest_reports TO service_role;
-- Isolated private immutable copies; no storage policy grants clients access.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('studio-quest-clips','studio-quest-clips',false,52428800,ARRAY['video/mp4']) ON CONFLICT(id) DO NOTHING;

CREATE FUNCTION public.studio_quest_action(actor uuid,wid uuid,operation text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
 p public.studio_quest_posts; c public.studio_quest_challenges;
 week_start timestamptz := date_trunc('week',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
 week_key text; pool text[] := ARRAY['homepage-hero','founder-story','offer-explainer','behind-scenes','hook-first-tip','myth-busters'];
 result jsonb; post_rows jsonb; challenge_rows jsonb; leaders jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.workspace_members m WHERE m.workspace_id=wid AND m.user_id=actor)
 THEN RAISE EXCEPTION 'Connect a workspace you belong to.'; END IF;
 week_key := 'week-' || to_char(week_start AT TIME ZONE 'UTC','YYYY-MM-DD');
 IF operation='questHome' THEN
  INSERT INTO public.studio_quest_challenges(id,title,detail,mission_ids,starts_at,ends_at)
  VALUES(week_key,'The weekly makers club','Three different ways to show what makes your business yours. Film together, in your own style.',
    ARRAY[pool[1+mod(floor(extract(epoch FROM week_start)/604800)::int,6)],
          pool[1+mod(1+floor(extract(epoch FROM week_start)/604800)::int,6)],
          pool[1+mod(2+floor(extract(epoch FROM week_start)/604800)::int,6)]],week_start,week_start+interval '7 days')
  ON CONFLICT(id) DO NOTHING;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'title',q.title,'detail',q.detail,
    'missionIDs',q.mission_ids,'endsAt',to_char(q.ends_at AT TIME ZONE 'UTC','Mon DD, YYYY HH24:MI "UTC"'),
    'joined',exists(SELECT 1 FROM public.studio_quest_members m WHERE m.challenge_id=q.id AND m.workspace_id=wid AND m.user_id=actor AND m.active)) ORDER BY q.starts_at),'[]')
    INTO challenge_rows FROM public.studio_quest_challenges q WHERE now() >= q.starts_at AND now() < q.ends_at;
  SELECT coalesce(jsonb_agg(row_data ORDER BY created_at DESC),'[]') INTO post_rows FROM (
   SELECT q.created_at,jsonb_build_object('id',q.id,'author',coalesce(nullif(pr.full_name,''),'Studio member'),
    'business',w.name,'caption',q.caption,'path',q.media_path,'missionID',q.mission_id,'fullVideoURL',q.full_video_url,
    'mine',q.user_id=actor,'likes',(SELECT count(*) FROM public.studio_quest_reactions r WHERE r.post_id=q.id AND r.liked),
    'liked',coalesce(r.liked,false),'saved',coalesce(r.saved,false)) AS row_data
   FROM public.studio_quest_posts q JOIN public.workspaces w ON w.id=q.workspace_id
   LEFT JOIN public.profiles pr ON pr.id=q.user_id
   LEFT JOIN public.studio_quest_reactions r ON r.post_id=q.id AND r.user_id=actor
   WHERE q.removed_at IS NULL
    AND EXISTS(SELECT 1 FROM public.workspace_members m WHERE m.workspace_id=q.workspace_id AND m.user_id=q.user_id)
    AND NOT EXISTS(SELECT 1 FROM public.studio_quest_blocks b WHERE (b.user_id=actor AND b.blocked_user_id=q.user_id) OR (b.user_id=q.user_id AND b.blocked_user_id=actor))
    AND NOT EXISTS(SELECT 1 FROM public.studio_quest_reports f WHERE f.post_id=q.id AND f.user_id=actor)
   ORDER BY q.created_at DESC LIMIT 60
  ) feed;
  WITH scores AS (
   SELECT q.user_id,q.workspace_id,count(DISTINCT q.mission_id)::int AS score
   FROM public.studio_quest_posts q
   JOIN public.studio_quest_members m ON m.user_id=q.user_id AND m.workspace_id=q.workspace_id AND m.active
   JOIN public.studio_quest_challenges ch ON ch.id=m.challenge_id AND ch.id=week_key
   WHERE q.removed_at IS NULL AND q.created_at>=greatest(m.joined_at,ch.starts_at) AND q.created_at<ch.ends_at
    AND q.mission_id=ANY(ch.mission_ids)
    AND EXISTS(SELECT 1 FROM public.workspace_members wm WHERE wm.workspace_id=q.workspace_id AND wm.user_id=q.user_id)
   GROUP BY q.user_id,q.workspace_id
  ), ranked AS (SELECT *,dense_rank() OVER(ORDER BY score DESC)::int AS rank FROM scores)
  SELECT coalesce(jsonb_agg(entry ORDER BY rank,business,id),'[]') INTO leaders FROM (
   SELECT s.rank,w.name AS business,s.user_id::text||':'||s.workspace_id::text AS id,
    jsonb_build_object('id',s.user_id::text||':'||s.workspace_id::text,'name',coalesce(nullif(pr.full_name,''),'Studio member'),
     'business',w.name,'score',s.score,'rank',s.rank) AS entry
   FROM ranked s JOIN public.workspaces w ON w.id=s.workspace_id LEFT JOIN public.profiles pr ON pr.id=s.user_id
   WHERE NOT EXISTS(SELECT 1 FROM public.studio_quest_blocks b WHERE (b.user_id=actor AND b.blocked_user_id=s.user_id) OR (b.user_id=s.user_id AND b.blocked_user_id=actor))
   ORDER BY s.rank,w.name,s.user_id LIMIT 100
  ) board;
  RETURN jsonb_build_object('posts',post_rows,'challenges',challenge_rows,'leaderboard',leaders);
 ELSIF operation IN ('questJoin','questLeave') THEN
  SELECT * INTO c FROM public.studio_quest_challenges WHERE id=payload->>'challengeID' AND now()>=starts_at AND now()<ends_at;
  IF NOT FOUND THEN RAISE EXCEPTION 'This challenge has ended. Refresh for the next one.'; END IF;
  IF operation='questJoin' THEN
   INSERT INTO public.studio_quest_members(challenge_id,workspace_id,user_id) VALUES(c.id,wid,actor)
   ON CONFLICT(challenge_id,workspace_id,user_id) DO UPDATE SET active=true;
  ELSE UPDATE public.studio_quest_members SET active=false WHERE challenge_id=c.id AND workspace_id=wid AND user_id=actor; END IF;
  RETURN jsonb_build_object('ok',true);
 ELSIF operation='questPostStatus' THEN
  SELECT * INTO p FROM public.studio_quest_posts WHERE workspace_id=wid AND user_id=actor AND take_id=(payload->>'takeID')::uuid;
  IF FOUND AND p.removed_at IS NOT NULL THEN RAISE EXCEPTION 'This clip was removed. Record a new take to share again.'; END IF;
  RETURN jsonb_build_object('posted',FOUND);
 ELSIF operation='questPublish' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,812));
  SELECT * INTO p FROM public.studio_quest_posts WHERE workspace_id=wid AND user_id=actor AND take_id=(payload->>'takeID')::uuid;
  IF FOUND THEN
   IF p.removed_at IS NOT NULL THEN RAISE EXCEPTION 'This clip was removed. Record a new take to share again.'; END IF;
   RETURN jsonb_build_object('id',p.id,'posted',true);
  END IF;
  IF (SELECT count(*) FROM public.studio_quest_posts WHERE user_id=actor AND created_at>now()-interval '1 day')>=20
   THEN RAISE EXCEPTION 'You have shared 20 clips today. Please come back tomorrow.'; END IF;
  IF NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='studio-quest-clips' AND o.name=payload->>'path'
   AND o.name LIKE wid::text||'/'||actor::text||'/%') THEN RAISE EXCEPTION 'The clip is not ready. Retry sharing.'; END IF;
  INSERT INTO public.studio_quest_posts(take_id,workspace_id,user_id,mission_id,caption,media_path,seconds,full_video_url)
  VALUES((payload->>'takeID')::uuid,wid,actor,payload->>'missionID',payload->>'caption',payload->>'path',(payload->>'seconds')::numeric,payload->>'fullVideoURL') RETURNING * INTO p;
  RETURN jsonb_build_object('id',p.id,'posted',true);
 ELSE
  SELECT * INTO p FROM public.studio_quest_posts WHERE id=(payload->>'postID')::uuid AND removed_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'This clip is no longer available. Refresh the feed.'; END IF;
  IF operation='questRemove' THEN
   IF p.user_id<>actor OR p.workspace_id<>wid THEN RAISE EXCEPTION 'Only the author can remove this clip.'; END IF;
   UPDATE public.studio_quest_posts SET removed_at=now() WHERE id=p.id;
  ELSIF operation='questBlock' THEN
   IF p.user_id=actor THEN RAISE EXCEPTION 'You cannot block yourself.'; END IF;
   INSERT INTO public.studio_quest_blocks VALUES(actor,p.user_id) ON CONFLICT DO NOTHING;
  ELSIF operation='questReport' THEN
   INSERT INTO public.studio_quest_reports(post_id,user_id,reason) VALUES(p.id,actor,payload->>'reason')
   ON CONFLICT(post_id,user_id) DO UPDATE SET reason=excluded.reason,resolved_at=NULL;
  ELSIF operation='questReact' THEN
   IF EXISTS(SELECT 1 FROM public.studio_quest_blocks b WHERE (b.user_id=actor AND b.blocked_user_id=p.user_id) OR (b.user_id=p.user_id AND b.blocked_user_id=actor))
    THEN RAISE EXCEPTION 'This clip is unavailable.'; END IF;
   INSERT INTO public.studio_quest_reactions(post_id,user_id,liked,saved)
   VALUES(p.id,actor,(payload->>'liked')::boolean,(payload->>'saved')::boolean)
   ON CONFLICT(post_id,user_id) DO UPDATE SET liked=excluded.liked,saved=excluded.saved;
  ELSE RAISE EXCEPTION 'Unknown community action.'; END IF;
  RETURN jsonb_build_object('ok',true);
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.studio_quest_action(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.studio_quest_action(uuid,uuid,text,jsonb) TO service_role;

-- Storage's schema is deliberately not exposed through PostgREST.
CREATE FUNCTION public.studio_quest_source(actor uuid,wid uuid,source_path text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
 SELECT jsonb_build_object('bytes',(o.metadata->>'size')::bigint)
 FROM storage.objects o
 WHERE o.bucket_id='campaign-assets' AND o.name=source_path AND o.owner_id=actor::text
 AND source_path LIKE wid::text||'/journey/%'
 AND EXISTS(SELECT 1 FROM public.workspace_members m WHERE m.workspace_id=wid AND m.user_id=actor)
 LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.studio_quest_source(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.studio_quest_source(uuid,uuid,text) TO service_role;
