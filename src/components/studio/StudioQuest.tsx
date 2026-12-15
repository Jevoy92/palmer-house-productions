import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Check, ChevronRight, Flame, MessageCircle, Video } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { questCollections, questMissions, type QuestMission } from "@/lib/studio-quest-missions";
import {
  momentum,
  missionTitles,
  personalChallenge,
  challengePeriod,
  type Take,
} from "@/lib/studio-quest-progress";
import { privateTakes } from "@/lib/studio-quest-storage";
import { palDirectory } from "@/lib/pal-directory";
import { useStudio } from "./StudioProvider";
import { StudioQuestCommunity } from "./StudioQuestCommunity";
import { PalAvatar } from "./PalAvatar";
import type { QuestPage } from "./StudioQuestEntry";
import "./studio-quest.css";

const periods = ["day", "week", "month"] as const;
export default function StudioQuest({
  initial,
  onClose,
  scope,
}: {
  initial: QuestPage;
  onClose: () => void;
  scope: string;
}) {
  const { brand, startConversation, setConversationDrafts } = useStudio();
  const navigate = useNavigate();
  const [page, setPage] = useState<QuestPage>(initial);
  const [mission, setMission] = useState<QuestMission>();
  const [share, setShare] = useState<Take>();
  const [takes, setTakes] = useState<Take[]>([]);
  const [selected, setSelected] = useState<File>();
  const [playable, setPlayable] = useState(false);
  const [pending, setPending] = useState(true);
  const [failure, setFailure] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [receipt, setReceipt] = useState("");
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(() => new Date());
  const [swapsByKey, setSwapsByKey] = useState<Record<string, number>>({});
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    void privateTakes(scope)
      .then((rows) => {
        if (active) setTakes(rows);
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setPending(false);
      });
    return () => {
      active = false;
    };
  }, [scope]);
  useEffect(() => {
    if (viewport.current) viewport.current.scrollTop = 0;
  }, [page, mission]);
  const streak = momentum(takes, now);
  const completed = new Set(takes.map((t) => t.missionID));
  const history = takes.filter((t) => t.missionID === mission?.id);
  const titles = mission ? missionTitles(mission, brand) : [];
  const search = query.trim().toLowerCase();
  function focus(id?: string) {
    setMission(questMissions.find((item) => item.id === id));
    setSelected(undefined);
    setReceipt("");
    setFailure("");
    setPlayable(false);
  }
  function turn(next: QuestPage) {
    focus();
    setPage(next);
  }
  async function record(remove?: string) {
    if (!mission || pending || loadError) return;
    setPending(true);
    setFailure("");
    try {
      const take = {
        scope,
        id: crypto.randomUUID(),
        missionID: mission.id,
        loggedAt: Date.now(),
        clip: selected,
      };
      const rows = await privateTakes(scope, remove ? { remove } : { add: take });
      setTakes(rows);
      setNow(new Date());
      setReceipt(remove ? "" : take.id);
      setSelected(undefined);
      setPlayable(false);
    } catch {
      setFailure(
        "Your browser couldn’t save this change. Check available storage and try again. Earlier takes are unchanged.",
      );
    } finally {
      setPending(false);
    }
  }
  async function attach(id: string, clip: File) {
    if (pending || loadError) return;
    setPending(true);
    setFailure("");
    try {
      setTakes(await privateTakes(scope, { attach: id, clip }));
      setReceipt("");
      setNow(new Date());
    } catch (reason) {
      setFailure(
        reason instanceof Error && reason.message.startsWith("This take changed")
          ? reason.message
          : "Couldn’t attach this video. Check your browser storage. Your original log is unchanged.",
      );
    } finally {
      setPending(false);
    }
  }
  async function ask(m: QuestMission, intent: "script" | "titles") {
    if (pending) return;
    setPending(true);
    try {
      const id = await startConversation(m.pal);
      const prompt =
        intent === "script"
          ? `Help me script “${m.title}” for my brand in ${m.length}. ${m.assignment} Use these shots: ${m.shots.join(", ")}.`
          : `Give me five more specific video titles for “${m.title}”. ${m.assignment} Use my brand’s service and audience. Avoid repeating these: ${titles.join(", ")}.`;
      setConversationDrafts((all) => ({
        ...all,
        [id]: {
          text: [all[id]?.text, prompt].filter(Boolean).join("\n\n"),
          files: all[id]?.files || [],
        },
      }));
      await navigate({
        to: "/studio/conversations/$conversationId",
        params: { conversationId: id },
      });
      onClose();
    } catch (reason) {
      setFailure(reason instanceof Error ? reason.message : "Your Pal could not open.");
    } finally {
      setPending(false);
    }
  }
  if (page === "community" || share)
    return (
      <StudioQuestCommunity
        missionID={share?.missionID}
        clip={share?.clip}
        takeID={share?.id}
        onClose={() => {
          if (share) setShare(undefined);
          else if (initial === "community") onClose();
          else turn("challenges");
        }}
        onMission={(id) => {
          turn("missions");
          focus(id);
          setShare(undefined);
        }}
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="studio-app studio-tool-dialog sq-dialog" ref={viewport}>
        {mission && (
          <button type="button" onClick={() => focus()} className="sq-link">
            <ArrowLeft size={16} /> Back to {page}
          </button>
        )}
        <DialogTitle>
          {mission?.title || (page === "missions" ? "Video missions" : "Your momentum")}
        </DialogTitle>
        <DialogDescription>
          {mission?.assignment ||
            "Your takes and progress stay in this browser. Share a clip only when you’re ready."}
        </DialogDescription>
        {loadError && (
          <p role="alert">
            Private storage is unavailable. Allow site storage and reopen to see your takes.
          </p>
        )}
        {failure && <p role="alert">{failure}</p>}
        {pending && <p role="status">Working…</p>}
        {!mission ? (
          <>
            {!pending && !loadError && (
              <section className="sq-score" aria-label="Filming progress">
                <strong>
                  <Flame size={18} />
                  {streak.current}-day streak
                </strong>
                <span>
                  Best · {streak.best} {streak.best === 1 ? "day" : "days"}
                </span>
                <span>
                  {completed.size} / {questMissions.length} missions
                </span>
                <div aria-label="Last seven days">
                  {streak.week.map((done, i) => {
                    const date = new Date(now);
                    date.setDate(now.getDate() - 6 + i);
                    return (
                      <span
                        key={i}
                        data-done={done}
                        aria-label={date.toLocaleDateString() + (done ? " filmed" : " no take")}
                      >
                        {date.toLocaleDateString(undefined, { weekday: "short" })}
                      </span>
                    );
                  })}
                </div>
              </section>
            )}
            <nav aria-label="Quest views">
              <button aria-pressed={page === "challenges"} onClick={() => turn("challenges")}>
                Challenges
              </button>
              <button aria-pressed={page === "missions"} onClick={() => turn("missions")}>
                Missions
              </button>
              <button onClick={() => turn("community")}>Community</button>
            </nav>
            {page === "challenges" ? (
              periods.map((period) => {
                const key = `studio.swap.v1:${scope}:${period}:${challengePeriod(period, now).start}`;
                let swaps = swapsByKey[key] ?? 0;
                if (!(key in swapsByKey)) {
                  try {
                    const stored = Number(localStorage.getItem(key));
                    if (Number.isSafeInteger(stored) && stored >= 0) swaps = stored;
                  } catch {
                    /* Use this visit. */
                  }
                }
                const challenge = personalChallenge(period, now, swaps, takes);
                return (
                  <section key={period}>
                    <div className="sq-line">
                      <PalAvatar pal={challenge.pal} />
                      <div>
                        <small>
                          {palDirectory[challenge.pal].name} ·{" "}
                          {period === "day" ? "Today" : "This " + period}
                        </small>
                        <h3>{challenge.title}</h3>
                      </div>
                    </div>
                    <p>{challenge.complete ? challenge.payoff : challenge.dare}</p>
                    {challenge.missions.map((id) => (
                      <button key={id} className="sq-row" onClick={() => focus(id)}>
                        {challenge.done.has(id) ? <Check size={17} /> : <Video size={17} />}
                        {questMissions.find((m) => m.id === id)?.title}
                        <ChevronRight size={16} />
                      </button>
                    ))}
                    {!challenge.complete && (
                      <button
                        className="sq-link"
                        onClick={() => {
                          try {
                            localStorage.setItem(key, String(swaps + 1));
                          } catch {
                            /* session only */
                          }
                          setSwapsByKey((current) => ({ ...current, [key]: swaps + 1 }));
                        }}
                      >
                        Swap prompt
                      </button>
                    )}
                  </section>
                );
              })
            ) : (
              <>
                <input
                  type="search"
                  className="w-full rounded-xl border p-3"
                  aria-label="Search missions"
                  placeholder="Search all 52 missions"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {Object.entries(questCollections).map(([id, group]) => {
                  const items = questMissions.filter((m) => m.collection === id);
                  const visible = items.filter((m) =>
                    [m.title, m.assignment, m.pal, group.title]
                      .join(" ")
                      .toLowerCase()
                      .includes(search),
                  );
                  const count = items.filter((m) => completed.has(m.id)).length;
                  return visible.length ? (
                    <section key={id}>
                      <h3>
                        {group.title} · {count}/{items.length}
                      </h3>
                      <p>{count === items.length ? group.payoff : group.purpose}</p>
                      {visible.map((item) => (
                        <button key={item.id} className="sq-row" onClick={() => focus(item.id)}>
                          {completed.has(item.id) ? (
                            <Check size={17} />
                          ) : (
                            <PalAvatar pal={item.pal} size="xs" />
                          )}
                          {item.title}
                          <ChevronRight size={16} />
                        </button>
                      ))}
                    </section>
                  ) : null;
                })}
                {search &&
                  !questMissions.some((m) =>
                    [m.title, m.assignment, m.pal, questCollections[m.collection].title]
                      .join(" ")
                      .toLowerCase()
                      .includes(search),
                  ) && <p>No missions match this search.</p>}
              </>
            )}
          </>
        ) : (
          <>
            <section>
              <div className="sq-line">
                <PalAvatar pal={mission.pal} />
                <strong>
                  {palDirectory[mission.pal].name} · {mission.length}
                </strong>
              </div>
              <p>Try opening with “{mission.firstLine}”</p>
              <ol>
                {mission.shots.map((shot, i) => (
                  <li key={shot}>
                    {i + 1}. {shot}
                  </li>
                ))}
              </ol>
              <p>{mission.finish}</p>
              <button
                className="secondary-action"
                disabled={pending}
                onClick={() => void ask(mission, "script")}
              >
                <MessageCircle size={16} />
                Help me script it
              </button>
            </section>
            <section>
              <h3>Title ideas</h3>
              {titles.length ? (
                <>
                  <ul>
                    {titles.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                  <button
                    className="sq-link"
                    disabled={pending}
                    onClick={() => void ask(mission, "titles")}
                  >
                    Ask {palDirectory[mission.pal].name} for more
                  </button>
                </>
              ) : (
                <Link to="/studio/brand" className="sq-link" onClick={onClose}>
                  Add your business, service and audience in Brand DNA
                </Link>
              )}
            </section>
            <section>
              <h3>Log a take</h3>
              <p>
                {mission.usuallyPrivate ? "This mission is usually private. " : ""}Takes stay in
                this browser. Clearing site data removes them. Keep your original video.
              </p>
              {selected ? (
                <>
                  <TakeVideo
                    key={selected.name}
                    file={selected}
                    onReady={() => setPlayable(true)}
                    onError={() => {
                      setPlayable(false);
                      setFailure("Choose a playable video file.");
                    }}
                  />
                  <button
                    type="button"
                    className="secondary-action"
                    onClick={() => {
                      setSelected(undefined);
                      setPlayable(false);
                      setFailure("");
                    }}
                  >
                    Choose another
                  </button>
                </>
              ) : (
                <label>
                  Choose a video
                  <input
                    className="mt-2 block w-full min-w-0 text-sm"
                    type="file"
                    accept="video/*"
                    disabled={pending || loadError}
                    onChange={(e) => {
                      setFailure("");
                      setSelected(e.target.files?.[0]);
                    }}
                  />
                </label>
              )}
              <button
                className="primary-action"
                disabled={pending || loadError || Boolean(selected && !playable)}
                onClick={() => void record()}
              >
                {selected ? "Use this take" : "Log without a video"}
              </button>
              {receipt && (
                <p role="status">Take saved privately. {completed.size} of 52 missions filmed.</p>
              )}
            </section>
            {history.map((take, i) => (
              <section key={take.id}>
                <h3>
                  Take {history.length - i} · {new Date(take.loggedAt).toLocaleString()}
                </h3>
                {take.clip ? (
                  <TakeVideo file={take.clip} />
                ) : (
                  <AttachTake disabled={pending} save={(file) => void attach(take.id, file)} />
                )}
                <div className="sq-line">
                  <button
                    className="secondary-action"
                    disabled={pending}
                    onClick={() => setShare(take)}
                  >
                    Share to Studio
                  </button>
                  <button
                    className="sq-link"
                    disabled={pending}
                    onClick={() => {
                      if (
                        take.id === receipt ||
                        window.confirm(
                          "Remove this private take and its progress from this browser? Shared posts stay separate.",
                        )
                      )
                        void record(take.id);
                    }}
                  >
                    {take.id === receipt ? "Undo" : "Remove take"}
                  </button>
                </div>
              </section>
            ))}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
function AttachTake({ disabled, save }: { disabled: boolean; save: (file: File) => void }) {
  const [file, setFile] = useState<File>();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  return (
    <details>
      <summary className="sq-link cursor-pointer">Attach a video to this take</summary>
      <p>This keeps the original date and streak. The video stays in this browser.</p>
      <input
        type="file"
        accept="video/*"
        aria-label="Video for this logged take"
        className="my-3 block w-full min-w-0 text-sm"
        disabled={disabled}
        onChange={(event) => {
          setFile(event.target.files?.[0]);
          setReady(false);
          setError(false);
        }}
      />
      {file && (
        <>
          <TakeVideo
            key={file.name + file.lastModified}
            file={file}
            onReady={() => setReady(true)}
            onError={() => {
              setReady(false);
              setError(true);
            }}
          />
          {error && <p role="alert">Choose a playable video.</p>}
          <button
            className="primary-action mt-3"
            type="button"
            onClick={() => save(file)}
            disabled={!ready || disabled}
          >
            Attach privately
          </button>
        </>
      )}
    </details>
  );
}
function TakeVideo({
  file,
  onReady,
  onError,
}: {
  file: File;
  onReady?: () => void;
  onError?: () => void;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url ? (
    <video
      playsInline
      controls
      preload="metadata"
      src={url}
      onLoadedMetadata={(e) => {
        const video = e.currentTarget;
        if (video.videoWidth && Number.isFinite(video.duration) && video.duration > 0) onReady?.();
        else onError?.();
      }}
      onError={onError}
    />
  ) : null;
}
