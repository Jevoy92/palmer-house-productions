import { brandReady, setupPending } from "@/lib/studio-brand-setup";
import { studioCreditOperations } from "@/lib/studio-credits";
import { z } from "zod";
import { studioErrorMessage } from "@/lib/studio-error-message";
import { supabase } from "@/lib/supabase/client";
import { StudioBrandBadge } from "./StudioBrandIdentity";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import { Link, useLocation } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowLeft,
  ThumbsUp,
  ThumbsDown,
  Search,
  Layers,
  CalendarDays,
  Check,
  Copy,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useStudio } from "./StudioProvider";
import { palDirectory } from "@/lib/pal-directory";
import {
  currentInspirations,
  inspirationPals,
  type Inspiration,
  type InspirationSnapshot,
} from "@/lib/studio-inspiration";
import { dailyStories, linkedPosts } from "@/lib/studio-daily-stories";
import { StudioStories } from "./StudioStories";
import { StudioFilms } from "./StudioFilms";
import "./studio-inspiration.css";
const empty: InspirationSnapshot = { ideas: [], slots: [] };
const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const label = (
  date: string,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" },
) => new Date(date + "T12:00:00").toLocaleDateString(undefined, options);
type Experience = {
  snapshot: InspirationSnapshot;
  busy: boolean;
  message: string;
  load: () => Promise<void>;
  prepare: (daily?: boolean) => Promise<void>;
  mutate: (payload: Record<string, unknown>) => Promise<{ updatedAt?: string }>;
};
const Context = createContext<Experience | null>(null);
export function StudioInspirationProvider({ children }: { children: ReactNode }) {
  const { workspace, session, brand, refresh } = useStudio();
  const [snapshot, setSnapshot] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const scope = workspace?.id;
  const accessToken = session?.access_token;
  const ready = brandReady(brand) && !setupPending(brand);
  const active = useRef(scope);
  active.current = scope;
  const running = useRef(false);
  const latestLoad = useRef(0);
  useEffect(() => {
    active.current = scope;
    return () => {
      active.current = undefined;
    };
  }, [scope]);
  const api = useCallback(
    async (payload: Record<string, unknown>) => {
      if (!scope || !accessToken) throw new Error("Choose your Studio workspace.");
      const response = await fetch("/api/studio/inspiration", {
        method: "POST",
        // Let the current paid step settle if the tab closes. The loop stops on unmount.
        keepalive: payload.action === "prepare",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ ...payload, workspaceId: scope }),
      });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error || "Your ideas could not load.");
      return value;
    },
    [scope, accessToken],
  );
  const load = useCallback(async () => {
    const request = ++latestLoad.current;
    const value = await api({ action: "snapshot" });
    if (active.current === scope && request === latestLoad.current) setSnapshot(value);
  }, [api, scope]);
  // Only the Prepare button starts a paid batch. A vote or calendar save
  // marks work for the next batch without spending credits.
  const prepare = useCallback(
    async (daily = false) => {
      if (running.current || !scope || !ready) return;
      running.current = true;
      setBusy(true);
      setMessage("Your Pals are shaping eight different starting points…");
      try {
        for (let n = 0; n < 16; n++) {
          if (active.current !== scope) break;
          const result = await api({
            action: "prepare",
            today: localDate(),
            daily,
            requested: true,
          }).finally(() => window.dispatchEvent(new Event("studio:credits-changed")));
          if (active.current !== scope) break;
          if (result.status === "paused" || result.status === "needs_brand") {
            setMessage(result.message);
            break;
          }
          if (result.status === "idle") {
            setMessage("");
            break;
          }
          setMessage(
            `${String(result.pal || "Your Pal").replace(/^./, (s: string) => s.toUpperCase())} · ${result.status === "image_pending" ? "creating campaign artwork" : "your idea is ready"}`,
          );
          await load();
          if (n === 15 && active.current === scope) setMessage("");
        }
        if (active.current === scope) await refresh();
      } catch (error) {
        if (active.current === scope) setMessage(studioErrorMessage(error));
      } finally {
        running.current = false;
        if (active.current === scope) {
          setBusy(false);
          await load().catch(() => {});
        }
      }
    },
    [api, load, refresh, scope, ready],
  );
  useEffect(() => {
    void load().catch((e) => {
      if (active.current === scope) setMessage(studioErrorMessage(e));
    });
    const timer = setInterval(() => void load().catch(() => {}), 30000);
    return () => clearInterval(timer);
  }, [load, scope]);
  useEffect(() => {
    if (!scope) return;
    let timer: ReturnType<typeof setTimeout>;
    const channel = supabase.channel(`visual-studio:${scope}`);
    for (const table of [
      "studio_inspirations",
      "studio_inspiration_feedback",
      "brand_profiles",
      "calendar_items",
      "campaign_assets",
    ]) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: `workspace_id=eq.${scope}` },
        () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            void load().catch(() => {});
            void refresh();
          }, 400);
        },
      );
    }
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [scope, load, refresh]);
  const mutate = async (payload: Record<string, unknown>) => {
    if (active.current !== scope) throw new Error("Reopen this idea in its workspace.");
    const result = await api(payload);
    if (active.current !== scope) return result;
    // A failed refresh cannot undo a confirmed save.
    await Promise.all([load(), refresh()]).catch(() => {
      if (active.current === scope)
        setMessage("Your change was saved. Refresh to see the latest ideas.");
    });
    return result;
  };
  return (
    <Context.Provider value={{ snapshot, busy, message, load, prepare, mutate }}>
      {children}
    </Context.Provider>
  );
}
export function useExperience() {
  const value = useContext(Context);
  if (!value) throw new Error("Visual Studio context required");
  return value;
}
function Portrait({ idea }: { idea: Inspiration }) {
  const pal = palDirectory[idea.pal];
  return (
    <div className="vi-author">
      <img src={pal.headshot} alt="" />
      <span>
        <strong>{pal.name}</strong>
        <small style={{ color: pal.color }}>▸ {pal.role}</small>
      </span>
    </div>
  );
}
export function Cover({ idea, wide = false }: { idea: Inspiration; wide?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [idea.image_url]);
  return (
    <div className={`vi-art ${wide ? "wide" : ""}`}>
      {idea.image_url && !failed ? (
        <img
          src={idea.image_url}
          alt={`Campaign artwork: ${idea.body.title}`}
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="vi-image-pending">
          <RefreshCw size={24} />
          <span>Artwork temporarily unavailable</span>
        </div>
      )}
      <span className="vi-concept">Campaign artwork</span>
      <div className="vi-overlay">
        <small>
          {idea.body.channel} · {idea.body.format}
        </small>
        <h2>{idea.body.title}</h2>
      </div>
    </div>
  );
}
export function StudioStoryStrip() {
  const { snapshot, mutate } = useExperience();
  // Finished films are a separate delivery. The pitches below stay coaching for the owner.
  return (
    <>
      <StudioFilms />
      <StudioStories
        posts={dailyStories(snapshot)}
        vote={async (id, vote) => {
          await mutate({ action: "feedback", id, vote });
        }}
        renderPost={(post) => <PostEditor key={post.id} idea={post} />}
      />
    </>
  );
}
function Progress() {
  const { busy, message, prepare, snapshot } = useExperience();
  const { brand } = useStudio();
  if (!brandReady(brand))
    return (
      <div className="vi-progress" role="status">
        <strong>Give your Pals a starting point.</strong>
        <p>Add your business name and a description to start getting ideas.</p>
        <Link to="/studio/brand" className="text-sm underline">
          Review Brand Identity
        </Link>
      </div>
    );
  if (snapshot === empty) return <p role="status">{message || "Loading saved ideas…"}</p>;
  const count = currentInspirations(snapshot).length;
  const missingPitches =
    snapshot.daily !== undefined && snapshot.daily.length < inspirationPals.length;
  const refill = snapshot.slots.some((slot) => slot.needs_refill);
  const preparing = snapshot.slots.some((slot) => slot.preparing);
  const complete = !missingPitches && !refill && count >= inspirationPals.length;
  if (!busy && complete && !message) return null;
  return (
    <div className="vi-progress" role="status">
      <strong>
        {busy || preparing
          ? "Your crew is on it."
          : missingPitches
            ? `${snapshot.daily?.length} of 8 pitches ready today`
            : count
              ? `${count} visual ideas ready`
              : "Let’s fill your Studio."}
      </strong>
      <p>
        {message ||
          (preparing
            ? "An idea is already in progress. This page will update when it’s ready."
            : missingPitches && count
              ? "Prepare the rest of today’s pitches when you’re ready. Today’s existing stories stay in place."
              : refill && count
                ? "You can request new suggestions to replace ideas you planned or passed on. Your saved work stays in place."
                : "Choose Prepare to get eight distinct ideas with campaign artwork from your Pals.")}
      </p>
      <div className="vi-crew">
        {inspirationPals.map((p) => (
          <img
            key={p}
            src={palDirectory[p].headshot}
            className={
              (
                missingPitches
                  ? snapshot.daily?.some((i) => i.pal === p)
                  : snapshot.slots.find((s) => s.pal === p)?.current_id
              )
                ? "ready"
                : ""
            }
            alt={palDirectory[p].name}
          />
        ))}
      </div>
      {!busy && !preparing && (
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => void prepare(missingPitches)}>
            {missingPitches ? "Prepare today’s ideas" : "Prepare my ideas"} <ArrowRight size={16} />
          </button>
          <Link to="/studio/billing" className="text-sm underline">
            Credits & top-ups
          </Link>
          <Link to="/studio/brand" className="text-sm underline">
            Review Brand Identity
          </Link>
        </div>
      )}
      <small>
        Browsing, planning and rating ideas are free. Each new idea uses{" "}
        {studioCreditOperations.directions.credits} credits and its artwork uses{" "}
        {studioCreditOperations.image.credits}. A full set of eight costs{" "}
        {inspirationPals.length *
          (studioCreditOperations.directions.credits + studioCreditOperations.image.credits)}{" "}
        credits. Fresh shared research adds {studioCreditOperations.analysis.credits} credits when
        needed.
      </small>
    </div>
  );
}
export function StudioVisualIdeas({ compact = false }: { compact?: boolean }) {
  const { snapshot, mutate } = useExperience();
  const [quick, setQuick] = useState(false);
  const [channel, setChannel] = useState("All");
  const [sort, setSort] = useState("Crew picks");
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [reason, setReason] = useState<Inspiration | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const current = currentInspirations(snapshot);
  const pool =
    filter === "Saved"
      ? linkedPosts(snapshot).filter((i) => i.vote === 1 || i.state === "planned")
      : current;
  const ideas = pool
    .filter(
      (i) =>
        (["All", "Saved"].includes(filter) || i.body.lane === filter.toLowerCase()) &&
        (!quick || i.body.minutes <= 15) &&
        (channel === "All" || i.body.channel === channel) &&
        `${i.body.title} ${i.body.caption} ${i.body.hook} ${i.pal}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "Quickest first"
        ? a.body.minutes - b.body.minutes
        : sort === "Newest first"
          ? b.created_at.localeCompare(a.created_at)
          : 0,
    )
    .slice(0, compact ? 2 : 200);
  const vote = async (i: Inspiration, value: number, why = "") => {
    setSaving(true);
    try {
      await mutate({
        action: "feedback",
        id: i.id,
        vote: i.vote === value ? 0 : value,
        reason: why,
      });
      setReason(null);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="vi-studio">
      <header className="vi-heading">
        <StudioBrandBadge />
        <h1>{compact ? "Your Pals. Already on it." : "A spark worth making."}</h1>
        <p>Fresh perspectives. A starting point you can make your own.</p>
      </header>
      {!compact && (
        <>
          <StudioStoryStrip />
          <Link className="vi-campaign-shortcut" to="/studio/campaigns">
            <Layers size={22} />
            <span>
              <strong>
                {new Set(current.map((i) => i.campaign_id)).size} campaigns from your crew
              </strong>
              <small>Eight different angles. One business: yours.</small>
            </span>
            <ArrowRight size={18} />
          </Link>
          <div className="vi-filters">
            {["All", "Saved", "Spotlight", "Reel", "Evergreen", "System"].map((f) => (
              <button key={f} aria-pressed={f === filter} onClick={() => setFilter(f)}>
                {f}
              </button>
            ))}
          </div>
          <div className="vi-idea-options">
            <select
              aria-label="Channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
            >
              <option value="All">All channels</option>
              {[...new Set(snapshot.ideas.map((i) => i.body.channel))].sort().map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
            <select aria-label="Sort ideas" value={sort} onChange={(e) => setSort(e.target.value)}>
              {["Crew picks", "Quickest first", "Newest first"].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
            <label>
              <input type="checkbox" checked={quick} onChange={(e) => setQuick(e.target.checked)} />{" "}
              15 minutes or less
            </label>
          </div>
          <label className="vi-search">
            <Search size={17} />
            <input
              placeholder="Find a good idea…"
              aria-label="Find an idea"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </>
      )}
      <Progress />
      {error && <p role="alert">{error}</p>}
      <div className="vi-grid">
        {ideas.map((i) => (
          <article className="vi-idea" key={i.id}>
            <Portrait idea={i} />
            <button
              className="vi-open"
              onClick={() => setSelected(i.id)}
              aria-label={`Develop ${i.body.title}`}
            >
              <Cover idea={i} />
            </button>
            <p className="vi-hook">“{i.body.hook}”</p>
            <div className="vi-card-actions">
              <button className="vi-make" onClick={() => setSelected(i.id)}>
                Make it yours <ArrowRight size={17} />
              </button>
              <button
                disabled={saving}
                aria-label={`More like ${i.body.title}`}
                aria-pressed={i.vote === 1}
                onClick={() => void vote(i, 1)}
              >
                <ThumbsUp size={18} />
              </button>
              <button
                disabled={saving}
                aria-label={`Change this idea: ${i.body.title}`}
                aria-pressed={i.vote === -1}
                onClick={() => (i.vote === -1 ? void vote(i, -1) : setReason(i))}
              >
                <ThumbsDown size={18} />
              </button>
            </div>
            <small className="vi-date">
              <CalendarDays size={13} />
              {i.state === "planned" ? "Planned" : "Suggested"} · {label(i.suggested_date)} ·{" "}
              {i.body.minutes} min to prepare
            </small>
          </article>
        ))}
      </div>
      {!ideas.length && current.length > 0 && (
        <p>
          No ideas match.{" "}
          <button
            className="underline"
            onClick={() => {
              setFilter("All");
              setQuick(false);
              setSearch("");
              setChannel("All");
              setSort("Crew picks");
            }}
          >
            Reset filters
          </button>
        </p>
      )}
      <Dialog open={!!reason} onOpenChange={(open) => !open && setReason(null)}>
        <DialogContent className="studio-tool-dialog" aria-describedby={undefined}>
          <DialogTitle>What should your Pal change?</DialogTitle>
          <p>Your feedback guides the next batch. Choose Prepare when you want new ideas.</p>
          {["Not relevant", "Wrong tone", "Too much effort", "Already covered", ""].map((r) => (
            <button
              className="secondary-action"
              disabled={saving}
              key={r}
              onClick={() => reason && void vote(reason, -1, r)}
            >
              {r || "Just try a different angle"}
            </button>
          ))}
        </DialogContent>
      </Dialog>
      <IdeaDialog id={selected} close={() => setSelected(null)} />
    </section>
  );
}
function IdeaDialog({ id, close }: { id: string | null; close: () => void }) {
  const { snapshot } = useExperience();
  const item = linkedPosts(snapshot).find((i) => i.id === id);
  return (
    <Dialog open={!!item} onOpenChange={(open) => !open && close()}>
      <DialogContent className="studio-tool-dialog vi-dialog" aria-describedby={undefined}>
        <DialogTitle className="sr-only">{item?.body.title || "Your idea"}</DialogTitle>
        {item && <PostEditor key={item.id} idea={item} />}
      </DialogContent>
    </Dialog>
  );
}
const postDraft = z.object({
  title: z.string().max(140),
  hook: z.string().max(400),
  caption: z.string().max(2400),
  checks: z.array(z.number().int().min(0).max(23)).max(24),
  date: z.string().max(10),
  version: z.string(),
});
function readPostDraft(key: string) {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw) return postDraft.parse(JSON.parse(raw));
  } catch {
    return null;
  }
}
export function PostEditor({ idea, initialStep = 0 }: { idea: Inspiration; initialStep?: number }) {
  const { mutate } = useExperience();
  const { session } = useStudio();
  const draftKey = `studio.post.v1:${session?.user.id}:${idea.workspace_id}:${idea.id}`;
  const [draft] = useState(() => readPostDraft(draftKey));
  const [dirty, setDirty] = useState(!!draft);
  const [step, setStep] = useState(initialStep);
  const [body, setBody] = useState(() =>
    draft
      ? { ...idea.body, title: draft.title, hook: draft.hook, caption: draft.caption }
      : idea.body,
  );
  const [checks, setChecks] = useState(draft?.checks ?? idea.checks);
  const [date, setDate] = useState(draft?.date ?? idea.suggested_date);
  const [version, setVersion] = useState(draft?.version ?? idea.updated_at);
  const [message, setMessage] = useState(
    draft === null ? "The earlier draft couldn’t be opened on this browser." : "",
  );
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({
          title: body.title,
          hook: body.hook,
          caption: body.caption,
          checks,
          date,
          version,
        }),
      );
    } catch {
      setMessage("Your browser couldn’t keep a draft. Save changes before leaving.");
    }
  }, [dirty, draftKey, body, checks, date, version]);
  function clearDraft() {
    setDirty(false);
    try {
      sessionStorage.removeItem(draftKey);
    } catch {
      /* A confirmed save remains authoritative. */
    }
  }
  function reset() {
    clearDraft();
    setBody(idea.body);
    setChecks(idea.checks);
    setDate(idea.suggested_date);
    setVersion(idea.updated_at);
    setMessage("Loaded the latest saved version.");
  }
  const save = async (planned = false) => {
    setBusy(true);
    try {
      const result = await mutate({
        action: "save",
        id: idea.id,
        expectedUpdatedAt: version,
        body: { ...body, story: undefined },
        checks,
        date,
        planned,
        publishAt: new Date(`${date}T12:00:00`).toISOString(),
      });
      clearDraft();
      if (result.updatedAt) setVersion(result.updatedAt);
      setMessage(
        planned
          ? "Saved to your plan. Nothing is published automatically."
          : "Your changes are saved across your Studio.",
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="vi-studio vi-editor">
      <Cover idea={{ ...idea, body }} wide />
      <fieldset
        className="vi-editor-body min-w-0"
        disabled={busy}
        onChangeCapture={() => setDirty(true)}
      >
        <Portrait idea={idea} />
        {dirty && (
          <p role="status">
            {version !== idea.updated_at
              ? "This post changed elsewhere. Copy your edits before loading the latest version."
              : "Unfinished edits stay in this tab."}{" "}
            <button className="underline" onClick={reset}>
              Discard edits and reload
            </button>
          </p>
        )}
        <div className="vi-workflow">
          {["Brief", "Make", "Plan"].map((s, n) => (
            <button aria-pressed={n === step} key={s} onClick={() => setStep(n)}>
              <small>0{n + 1}</small>
              {s}
            </button>
          ))}
        </div>
        {step === 0 ? (
          <>
            <label>
              Post title
              <input
                value={body.title}
                maxLength={140}
                onChange={(e) => setBody({ ...body, title: e.target.value })}
              />
            </label>
            <label>
              Your opening line
              <textarea
                maxLength={400}
                rows={2}
                value={body.hook}
                onChange={(e) => setBody({ ...body, hook: e.target.value })}
              />
            </label>
            <aside className="vi-pal-note">
              <strong>Why {palDirectory[idea.pal].name} chose this</strong>
              <p>{body.why}</p>
              {body.research?.status === "used" && (
                <div className="mt-3 space-y-2 text-sm">
                  <strong>Research behind this direction</strong>
                  {body.research.sources
                    .filter((s) => /^https?:\/\//i.test(s.url))
                    .map((s) => (
                      <a
                        key={s.url}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block underline"
                      >
                        {s.title}
                      </a>
                    ))}
                  <small>
                    Checked {body.research.checkedAt?.slice(0, 10)} · shared across your Pals.
                    Creative suggestions are not verified business claims.
                  </small>
                </div>
              )}
              {body.research?.notice && <p className="mt-3 text-sm">{body.research.notice}</p>}
            </aside>
            <label>
              Caption draft · {body.caption.length} / 2400 characters
              <textarea
                maxLength={2400}
                rows={7}
                value={body.caption}
                onChange={(e) => setBody({ ...body, caption: e.target.value })}
              />
            </label>
            <button
              className="vi-text-button"
              onClick={() =>
                void navigator.clipboard
                  .writeText(body.caption)
                  .then(() => setMessage("Caption copied."))
                  .catch(() => setMessage("Select the caption to copy it."))
              }
            >
              <Copy size={15} /> Copy caption
            </button>
          </>
        ) : step === 1 ? (
          <>
            <h2>Your filming checklist</h2>
            <p>Use your own footage. The cover is a visual direction.</p>
            <div className="vi-shots">
              {body.shots.map((shot, n) => (
                <label key={n}>
                  <input
                    type="checkbox"
                    checked={checks.includes(n)}
                    onChange={() =>
                      setChecks(checks.includes(n) ? checks.filter((v) => v !== n) : [...checks, n])
                    }
                  />
                  <span>0{n + 1}</span>
                  {shot}
                </label>
              ))}
            </div>
            <progress max={body.shots.length} value={checks.length} />
            <small>
              {checks.length}/{body.shots.length} shots prepared
            </small>
          </>
        ) : (
          <>
            <h2>Give it a place in your week.</h2>
            <p>A suggested date is a starting point. Choose what works for you.</p>
            <label>
              Planned date
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <p>
              {body.channel} · {body.format}
            </p>
            <button className="vi-primary" disabled={busy || !date} onClick={() => void save(true)}>
              Save to my plan <Check size={17} />
            </button>
            <small>You finish posting from your social account. Planning does not publish.</small>
          </>
        )}
        <div className="vi-editor-actions">
          <button disabled={busy || !date} className="vi-primary" onClick={() => void save()}>
            Save changes
          </button>
          {step < 2 && (
            <button onClick={() => setStep(step + 1)}>
              Next: {step === 0 ? "Make" : "Plan"} <ArrowRight size={16} />
            </button>
          )}
        </div>
        <p role="status">{message}</p>
      </fieldset>
    </div>
  );
}
export function StudioVisualCampaigns() {
  const { snapshot } = useExperience();
  const current = currentInspirations(snapshot);
  return (
    <section className="vi-studio">
      <header className="vi-heading">
        <small>CAMPAIGNS</small>
        <h1>A bigger picture.</h1>
        <p>Eight perspectives. Ideas that work together toward a goal.</p>
      </header>
      <Progress />
      <div className="vi-grid">
        {current.map((i) => (
          <Link
            className="vi-campaign"
            to="/studio/campaigns/$campaignId"
            params={{ campaignId: i.campaign_id }}
            key={i.pal}
          >
            <Cover idea={i} wide />
            <div className="vi-campaign-body">
              <Portrait idea={i} />
              <h2>{i.body.campaign}</h2>
              <p>{i.body.goal}</p>
              <span>
                {snapshot.ideas.filter((a) => a.campaign_id === i.campaign_id).length} prepared
                posts <ArrowRight size={16} />
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
export function StudioVisualCampaign({
  campaignId,
  fallback,
}: {
  campaignId?: string;
  fallback: ReactNode;
}) {
  const { snapshot } = useExperience();
  const [selected, setSelected] = useState<string | null>(null);
  const linkedId = useLocation({ select: (location) => location.hash });
  const items = linkedPosts(snapshot).filter((i) => i.campaign_id === campaignId);
  const idea = items.find((item) => item.id === linkedId) ?? items[0];
  if (!idea) return <>{fallback}</>;
  return (
    <section className="vi-studio vi-campaign-detail">
      <Link to="/studio/campaigns" className="vi-back">
        <ArrowLeft size={17} /> Campaigns
      </Link>
      <div className="vi-detail-layout">
        <Cover idea={idea} />
        <div>
          <Portrait idea={idea} />
          <h1>{idea.body.campaign}</h1>
          <p>{idea.body.goal}</p>
          <aside className="vi-pal-note">
            <strong>A note from {palDirectory[idea.pal].name}</strong>
            <p>{idea.body.why}</p>
          </aside>
          <small>WHO IT’S FOR</small>
          <p>{idea.body.audience}</p>
          <button className="vi-primary" onClick={() => setSelected(idea.id)}>
            Edit this post <ArrowRight size={17} />
          </button>
        </div>
      </div>
      <h2>Start here. Build from here.</h2>
      <div className="vi-grid">
        {items.map((i) => (
          <button className="vi-followup" key={i.id} onClick={() => setSelected(i.id)}>
            <img src={i.image_url} alt="" />
            <span>
              <small>
                {i.body.channel} · {i.state}
              </small>
              <strong>{i.body.title}</strong>
            </span>
            <ArrowRight size={17} />
          </button>
        ))}
      </div>
      <h2>Where this could go next</h2>
      {idea.body.followups.map((f, n) => (
        <div className="vi-next" key={f}>
          <span>0{n + 2}</span>
          <p>
            {f}
            <small>Follow-up direction · develop with your Pal</small>
          </p>
        </div>
      ))}
      <IdeaDialog id={selected} close={() => setSelected(null)} />
    </section>
  );
}
export function StudioVisualCalendar() {
  const { snapshot } = useExperience();
  const { calendar } = useStudio();
  const [focus, setFocus] = useState(() => {
    const id = typeof window !== "undefined" ? window.location.hash.slice(1) : "";
    const linked = calendar.find((item) => item.id === id);
    return linked ? localDate(new Date(linked.publish_at)) : localDate();
  });
  const [mode, setMode] = useState<"Week" | "Month">("Week");
  const [selected, setSelected] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const base = new Date(focus + "T12:00:00");
  if (mode === "Week") base.setDate(base.getDate() - base.getDay());
  else {
    base.setDate(1);
    base.setDate(base.getDate() - base.getDay());
  }
  const dates = Array.from({ length: mode === "Week" ? 7 : 42 }, (_, n) => {
    const d = new Date(base);
    d.setDate(d.getDate() + n);
    return localDate(d);
  });
  const active = currentInspirations(snapshot).filter((i) => i.state === "suggested");
  const rows = [
    ...active.map((i) => ({
      id: i.id,
      date: i.suggested_date,
      title: i.body.title,
      channel: i.body.channel,
      image: i.image_url,
      pal: i.pal,
      status: "Suggested",
      idea: i.id,
    })),
    ...calendar.map((c) => {
      const i = snapshot.ideas.find((i) => i.id === c.asset_id);
      return {
        id: c.id,
        date: localDate(new Date(c.publish_at)),
        title: c.title,
        channel: c.channel,
        image: i?.image_url,
        pal: i?.pal,
        status: c.status,
        idea: i?.id,
      };
    }),
  ]
    .filter((r) => (day ? r.date === day : dates.includes(r.date)))
    .sort((a, b) => a.date.localeCompare(b.date));
  const move = (delta: number) => {
    const d = new Date(focus + "T12:00:00");
    if (mode === "Week") d.setDate(d.getDate() + delta * 7);
    else {
      d.setDate(1);
      d.setMonth(d.getMonth() + delta);
    }
    setFocus(localDate(d));
    setDay(null);
  };
  return (
    <section className="vi-studio vi-calendar">
      <header className="vi-heading">
        <small>YOUR RHYTHM</small>
        <h1>Room for good ideas.</h1>
        <p>Your Pals penciled in a starting plan. Make it yours.</p>
      </header>
      <div className="vi-calendar-toolbar">
        <h2>{label(focus, { month: "long", year: "numeric" })}</h2>
        <div>
          {(["Week", "Month"] as const).map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              onClick={() => {
                setMode(m);
                setDay(null);
              }}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
      <div className="vi-calendar-nav">
        <button aria-label="Previous period" onClick={() => move(-1)}>
          <ChevronLeft />
        </button>
        <button
          onClick={() => {
            setFocus(localDate());
            setDay(null);
          }}
        >
          Today
        </button>
        <button aria-label="Next period" onClick={() => move(1)}>
          <ChevronRight />
        </button>
      </div>
      <div className="vi-days">
        {dates.map((d) => (
          <button aria-pressed={day === d} key={d} onClick={() => setDay(day === d ? null : d)}>
            <small>{label(d, { weekday: "narrow" })}</small>
            <strong>{label(d, { day: "numeric" })}</strong>
            <span>
              {active
                .filter((i) => i.suggested_date === d)
                .slice(0, 3)
                .map((i) => (
                  <i key={i.id} style={{ background: palDirectory[i.pal].color }} />
                ))}
              {calendar.some((c) => localDate(new Date(c.publish_at)) === d) && (
                <i className="planned" />
              )}
            </span>
          </button>
        ))}
      </div>
      <p className="vi-legend">○ Pal suggestions · ● Your confirmed plan</p>
      <div className="vi-agenda">
        {rows.map((r) => (
          <button key={r.id} disabled={!r.idea} onClick={() => setSelected(r.idea || null)}>
            <time>
              <strong>{label(r.date, { day: "numeric" })}</strong>
              <small>{label(r.date, { weekday: "short" })}</small>
            </time>
            {r.image ? <img src={r.image} alt="" /> : <CalendarDays size={24} />}
            <span>
              <small>
                {r.status} {r.pal ? `· ${palDirectory[r.pal].name}` : ""}
              </small>
              <strong>{r.title}</strong>
              <small>{r.channel}</small>
            </span>
            {r.idea && <ArrowRight size={17} />}
          </button>
        ))}
      </div>
      {!rows.length && (
        <p>No items on these dates. Choose another week or prepare your next ideas below.</p>
      )}
      <Progress />
      <p className="vi-legend">
        Suggestions are not scheduled social posts. Nothing publishes without you.
      </p>
      <IdeaDialog id={selected} close={() => setSelected(null)} />
    </section>
  );
}
