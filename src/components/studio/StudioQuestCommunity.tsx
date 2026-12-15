import { useCallback, useEffect, useState } from "react";
import { Bookmark, ExternalLink, Heart, PlayCircle, RefreshCw, Trophy } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { studioErrorMessage } from "@/lib/studio-error-message";
import { questMissions } from "@/lib/studio-quest-missions";
import {
  questHome,
  type QuestCall,
  type QuestHome,
  type QuestPayload,
} from "@/lib/studio-quest-community";
import { useStudio } from "./StudioProvider";
import { StudioQuestShare } from "./StudioQuestShare";
import "./studio-quest-community.css";

type Props = {
  missionID?: string;
  onClose: () => void;
  onMission: (id: string) => void;
  clip?: File;
  takeID?: string;
  onShared?: () => void;
};
const missionTitle = (id: string) => questMissions.find((mission) => mission.id === id)?.title;

export function StudioQuestCommunity({ missionID, onClose, onMission, ...share }: Props) {
  const { session, workspace } = useStudio();
  const userID = session?.user.id;
  const token = session?.access_token;
  const workspaceId = workspace?.id;
  const scope = `${userID}:${workspaceId}`;
  const [initialScope] = useState(scope);
  const [posting, setPosting] = useState(false);
  useEffect(() => {
    if (scope !== initialScope) onClose();
  }, [scope, initialScope, onClose]);
  const call = useCallback<QuestCall>(
    async (payload, signal) => {
      const response = await fetch("/api/studio/mobile", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...payload, version: 1, workspaceId }),
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(90000)])
          : AbortSignal.timeout(90000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(result?.error || "The community is unavailable. Please try again.");
      return result;
    },
    [token, workspaceId],
  );

  if (scope !== initialScope) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !posting) onClose();
      }}
    >
      <DialogContent
        closeDisabled={posting}
        className="studio-app studio-tool-dialog quest-community"
      >
        <DialogTitle className="pr-8">
          {missionID ? "Share to Studio" : "Studio community"}
        </DialogTitle>
        <DialogDescription>
          {missionID
            ? missionTitle(missionID) || "Video mission"
            : "Join a challenge, watch member clips and see this week’s rankings."}
        </DialogDescription>
        {!userID || !workspaceId ? (
          <p>Sign in to your Studio workspace to access the community.</p>
        ) : missionID ? (
          <StudioQuestShare
            {...share}
            key={missionID + (share.takeID || "")}
            missionID={missionID}
            userID={userID}
            workspaceId={workspaceId}
            call={call}
            posting={posting}
            setPosting={setPosting}
            onClose={onClose}
          />
        ) : (
          <CommunityHome call={call} onMission={onMission} />
        )}
      </DialogContent>
    </Dialog>
  );
}

type Mutation = Exclude<QuestPayload, { action: "questHome" | "questPublish" | "questPostStatus" }>;
function CommunityHome({ call, onMission }: { call: QuestCall; onMission: Props["onMission"] }) {
  const [tab, setTab] = useState("Challenges");
  const [home, setHome] = useState<QuestHome | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    setBusy(true);
    setError("");
    void call({ action: "questHome" }, request.signal)
      .then((result) => {
        const parsed = questHome.safeParse(result);
        if (!parsed.success)
          throw new Error("We couldn’t load the community. Refresh and try again.");
        if (!request.signal.aborted) setHome(parsed.data);
      })
      .catch((reason) => {
        if (!request.signal.aborted) setError(studioErrorMessage(reason));
      })
      .finally(() => {
        if (!request.signal.aborted) setBusy(false);
      });
    return () => request.abort();
  }, [call, refresh]);

  async function change(payload: Mutation) {
    if (busy || !home) return;
    setBusy(true);
    setError("");
    try {
      const receipt = await call(payload);
      if (!receipt || typeof receipt !== "object" || !("ok" in receipt) || receipt.ok !== true) {
        throw new Error("This change wasn’t confirmed. Refresh and try again.");
      }
      if (payload.action === "questReact") {
        // Keep signed URLs and active playback intact during reactions.
        setHome({
          ...home,
          posts: home.posts.map((post) =>
            post.id !== payload.postID
              ? post
              : {
                  ...post,
                  liked: payload.liked,
                  saved: payload.saved,
                  likes: post.likes + Number(payload.liked) - Number(post.liked),
                },
          ),
        });
        setBusy(false);
      } else {
        setHome(null);
        setRefresh((value) => value + 1);
      }
    } catch (reason) {
      setError(studioErrorMessage(reason));
      setBusy(false);
    }
  }

  return (
    <>
      <div className="quest-community-tabs" role="group" aria-label="Community sections">
        {["Challenges", "Clips", "Leaderboard"].map((name) => (
          <button key={name} type="button" aria-pressed={name === tab} onClick={() => setTab(name)}>
            {name}
          </button>
        ))}
      </div>
      <div className="quest-community-body" key={tab} aria-busy={busy}>
        {error && <p role="alert">{error}</p>}
        {busy && !home && <p role="status">Loading community…</p>}
        {tab === "Challenges" && home && (
          <>
            <p>
              Each different mission you share after joining earns one point. Private takes stay
              private.
            </p>
            {!home.challenges.length && (
              <p>No challenges are open this week. You can still work on personal missions.</p>
            )}
            {home.challenges.map((challenge) => (
              <article key={challenge.id}>
                <h3>{challenge.title}</h3>
                <p>{challenge.detail}</p>
                <small>Ends {challenge.endsAt}</small>
                {challenge.joined && (
                  <>
                    <strong>You’re in</strong>
                    {challenge.missionIDs.map(
                      (id) =>
                        missionTitle(id) && (
                          <button
                            type="button"
                            key={id}
                            className="secondary-action"
                            onClick={() => onMission(id)}
                          >
                            <PlayCircle size={18} />
                            {missionTitle(id)}
                          </button>
                        ),
                    )}
                  </>
                )}
                <button
                  type="button"
                  className={challenge.joined ? "secondary-action" : "primary-action"}
                  disabled={busy}
                  onClick={() =>
                    void change({
                      action: challenge.joined ? "questLeave" : "questJoin",
                      challengeID: challenge.id,
                    })
                  }
                >
                  {challenge.joined ? "Leave challenge" : "Join challenge"}
                </button>
              </article>
            ))}
          </>
        )}
        {tab === "Leaderboard" && home && (
          <>
            <h3 className="flex items-center gap-2">
              <Trophy size={18} />
              This week’s makers
            </h3>
            <p>
              One point per different challenge mission shared after joining. Ties share a rank.
              Likes don’t change the score.
            </p>
            {!home.leaderboard.length && (
              <p>No missions shared yet. Join a challenge to get started.</p>
            )}
            {home.leaderboard.map((entry) => (
              <div key={entry.id} className="quest-community-rank">
                <strong>#{entry.rank}</strong>
                <span>
                  {entry.name}
                  <small>{entry.business}</small>
                </span>
                <strong>
                  {entry.score} {entry.score === 1 ? "point" : "points"}
                </strong>
              </div>
            ))}
          </>
        )}
        {tab === "Clips" && home && (
          <>
            {!home.posts.length && (
              <p>No clips yet. Choose a video mission and share a take when you’re ready.</p>
            )}
            {home.posts.map((post) => (
              <CommunityClip
                key={post.id}
                post={post}
                busy={busy}
                onMission={onMission}
                change={change}
              />
            ))}
          </>
        )}
      </div>
      <button
        type="button"
        disabled={busy}
        className="secondary-action"
        onClick={() => setRefresh((value) => value + 1)}
      >
        <RefreshCw size={15} />
        {busy ? "Updating…" : "Refresh community"}
      </button>
    </>
  );
}

function CommunityClip({
  post,
  onMission,
  change,
  busy,
}: {
  post: QuestHome["posts"][number];
  onMission: Props["onMission"];
  change: (input: Mutation) => Promise<void>;
  busy: boolean;
}) {
  const [intent, setIntent] = useState<"Report" | "Block member" | "Remove clip" | null>(null);
  const [reason, setReason] = useState("");
  const [failed, setFailed] = useState(false);
  const postID = post.id;
  function act() {
    if (intent === "Report") void change({ action: "questReport", postID, reason });
    if (intent === "Block member") void change({ action: "questBlock", postID });
    if (intent === "Remove clip") void change({ action: "questRemove", postID });
  }

  return (
    <article>
      <h3>
        {post.author} · {post.business}
      </h3>
      <video
        controls
        playsInline
        preload="none"
        aria-label={`Clip by ${post.author}`}
        src={post.videoURL}
        onLoadedData={() => setFailed(false)}
        onError={() => setFailed(true)}
      />
      {failed && <p role="alert">This clip couldn’t play. Refresh the community for a new link.</p>}
      <p className="whitespace-pre-wrap">{post.caption}</p>
      {post.fullVideoURL && (
        <a
          href={post.fullVideoURL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 underline"
        >
          Watch full video <ExternalLink size={14} />
        </a>
      )}
      {missionTitle(post.missionID) && (
        <button type="button" className="primary-action" onClick={() => onMission(post.missionID)}>
          Try {missionTitle(post.missionID)}
        </button>
      )}
      <fieldset className="flex min-w-0 flex-wrap gap-2" disabled={busy}>
        <button
          type="button"
          className="secondary-action"
          aria-pressed={post.liked}
          onClick={() =>
            void change({ action: "questReact", postID, liked: !post.liked, saved: post.saved })
          }
        >
          <Heart size={16} /> {post.liked ? "Unlike" : "Like"} · {post.likes}
        </button>
        <button
          type="button"
          className="secondary-action"
          aria-pressed={post.saved}
          onClick={() =>
            void change({ action: "questReact", postID, liked: post.liked, saved: !post.saved })
          }
        >
          <Bookmark size={16} /> {post.saved ? "Saved" : "Save"}
        </button>
        {post.mine ? (
          <button
            type="button"
            className="secondary-action"
            onClick={() => setIntent("Remove clip")}
          >
            Remove clip
          </button>
        ) : (
          <>
            <button type="button" className="secondary-action" onClick={() => setIntent("Report")}>
              Report
            </button>
            <button
              type="button"
              className="secondary-action"
              onClick={() => setIntent("Block member")}
            >
              Block member
            </button>
          </>
        )}
      </fieldset>
      {intent && (
        <fieldset className="grid min-w-0 gap-3" disabled={busy}>
          {intent === "Report" ? (
            <label>
              Why are you reporting this clip?
              <textarea
                rows={2}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          ) : (
            <p>
              {intent === "Remove clip"
                ? "Remove this post from the community? Your local recording will stay in your library."
                : `Block ${post.author}? You’ll stop seeing each other’s clips and rankings.`}
            </p>
          )}
          <button
            type="button"
            className="primary-action"
            disabled={intent === "Report" && !reason.trim()}
            onClick={act}
          >
            {intent === "Report"
              ? "Submit report"
              : intent === "Block member"
                ? "Confirm block"
                : "Confirm removal"}
          </button>
          <button type="button" className="secondary-action" onClick={() => setIntent(null)}>
            Cancel
          </button>
        </fieldset>
      )}
    </article>
  );
}
