import { toast } from "sonner";
import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  Film,
  MessageCircle,
  Target,
  Users,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import type { Tables, Json } from "@/lib/supabase/database.types";
import {
  readJourney,
  journeyEvent,
  approveJourneyVersion,
  type StudioJourney,
} from "@/lib/studio-journey";
import { StudioBrief } from "@/lib/studio-mobile";
import { palDirectory } from "@/lib/pal-directory";
import { useStudio } from "./StudioProvider";
import { PalAvatar } from "./PalAvatar";
import "./studio-journey.css";

type Asset = Tables<"campaign_assets">;
export function StudioJourneyButton({ asset }: { asset: Asset }) {
  const [open, setOpen] = useState(false);
  const { assets } = useStudio();
  const current = assets.find((item) => item.id === asset.id) || asset;
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button className="secondary-action">
          <ArrowUpRight size={16} /> Open content
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="studio-app studio-navigation-backdrop" />
        <Dialog.Content className="studio-app studio-edit-dialog">
          <Dialog.Title className="sr-only">Your content</Dialog.Title>
          <Dialog.Description className="sr-only">
            Your script, filming plan, versioned review and publishing plan stay together.
          </Dialog.Description>
          <Dialog.Close className="studio-icon-button journey-close" aria-label="Close content">
            <X size={20} />
          </Dialog.Close>
          {open && <JourneyEditor asset={current} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function StudioJourneyList() {
  const { assets } = useStudio();
  const items = assets.filter((a) => readJourney(a.metadata));
  return items.length ? (
    <section className="journey-list" aria-label="Content in progress">
      {items.map((asset) => (
        <article key={asset.id}>
          <small>{readJourney(asset.metadata)?.stage}</small>
          <h3>{asset.title}</h3>
          <p>{asset.content.slice(0, 150)}</p>
          <StudioJourneyButton asset={asset} />
        </article>
      ))}
    </section>
  ) : null;
}
export function StudioJourneyFromChat({ conversationId }: { conversationId: string }) {
  const { session, workspace, user, assets, conversations, refresh } = useStudio();
  const [created, setCreated] = useState<Asset | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const existing =
    created || assets.find((a) => readJourney(a.metadata)?.conversationID === conversationId);
  async function create() {
    if (busy || !workspace || !session || !user) return;
    setBusy(true);
    setError("");
    try {
      const key = `studio-journey-request:${user.id}:${workspace.id}:${conversationId}`;
      const requestId = localStorage.getItem(key) || crypto.randomUUID();
      localStorage.setItem(key, requestId);
      const recovered = await supabase
        .from("campaign_assets")
        .select("*")
        .eq("workspace_id", workspace.id)
        .eq("id", requestId)
        .maybeSingle();
      if (recovered.error) throw recovered.error;
      if (recovered.data) {
        setCreated(recovered.data);
        return;
      }
      const pal = conversations.find((c) => c.id === conversationId)?.pal || "kiana";
      const response = await fetch("/api/studio/mobile", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          version: 1,
          workspaceId: workspace.id,
          conversationId,
          requestId,
          pal,
          action: "brief",
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 422) localStorage.removeItem(key);
        throw new Error(result.error || "The script could not be created.");
      }
      const brief = StudioBrief.parse(result.brief);
      const journey = journeyEvent(
        {
          version: 1,
          conversationID: conversationId,
          pal,
          sourceText: "",
          goal: brief.goal,
          audience: brief.audience,
          message: brief.message,
          cta: brief.cta,
          shots: brief.shots,
          caption: brief.caption,
          stage: "draft",
          checkedShots: [],
          media: [],
          notes: [],
          events: [],
        },
        `Script created with ${pal}`,
      );
      const inserted = await supabase
        .from("campaign_assets")
        .insert({
          id: requestId,
          workspace_id: workspace.id,
          title: brief.title,
          content: brief.script,
          kind: "short_script",
          metadata: { conversation_id: conversationId, studio_journey: journey as unknown as Json },
        })
        .select()
        .single();
      if (inserted.error) throw inserted.error;
      setCreated(inserted.data);
      await refresh().catch(() =>
        toast.info("Your script is saved. Reopen My Ideas to refresh the list."),
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not create your script. Retry to recover it.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <aside className="studio-journey-chat-card">
      <strong>{existing ? existing.title : "Make something from this"}</strong>
      <p>
        {existing
          ? "Your script, filming plan and review are ready to continue."
          : "Turn this conversation into an editable script and filming plan."}
      </p>
      {existing ? (
        <StudioJourneyButton asset={existing} />
      ) : (
        <button disabled={busy} className="primary-action" onClick={() => void create()}>
          {busy ? "Shaping your script…" : "Create my script · 1 credit"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </aside>
  );
}
function JourneyEditor({ asset }: { asset: Asset }) {
  const studio = useStudio();
  const [base, setBase] = useState(asset);
  const [journey, setJourney] = useState(() => readJourney(asset.metadata)!);
  const [title, setTitle] = useState(asset.title),
    [script, setScript] = useState(asset.content);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const [video, setVideo] = useState(""),
    [note, setNote] = useState(""),
    [production, setProduction] = useState(false);
  const [date, setDate] = useState(""),
    [channel, setChannel] = useState("Instagram");
  const videoRef = useRef<HTMLVideoElement>(null),
    uploadRef = useRef<HTMLInputElement>(null);
  const calendarID = useRef(crypto.randomUUID());
  const latest = journey.media.at(-1);
  const pal = palDirectory[journey.pal as keyof typeof palDirectory] || palDirectory.kiana;
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
      await studio
        .refresh()
        .catch(() =>
          toast.info("Your changes are saved. Reopen the Studio to refresh the other views."),
        );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Your edits are still here.");
    } finally {
      setBusy(false);
    }
  }
  async function persist(next = journey) {
    if (studio.workspace?.id !== base.workspace_id)
      throw new Error("Your workspace changed. Reopen this item.");
    const metadata = {
      ...(base.metadata as Record<string, Json>),
      studio_journey: next as unknown as Json,
    };
    const result = await supabase
      .from("campaign_assets")
      .update({ title, content: script, metadata })
      .eq("id", base.id)
      .eq("workspace_id", base.workspace_id)
      .eq("updated_at", base.updated_at)
      .select()
      .maybeSingle();
    if (result.error) throw result.error;
    if (!result.data)
      throw new Error(
        "This item changed on another device. Reopen it to review the latest version; your current edits are still here.",
      );
    setBase(result.data);
    setJourney(next);
    setSaved(true);
    return result.data;
  }
  function field(key: "goal" | "audience" | "message" | "cta" | "caption", label: string) {
    return (
      <label>
        {label}
        <textarea
          value={journey[key]}
          rows={key === "caption" ? 4 : 2}
          onChange={(e) => {
            setJourney({ ...journey, [key]: e.target.value });
            setSaved(false);
          }}
        />
      </label>
    );
  }
  async function upload(file: File) {
    if (file.type !== "video/mp4" || file.size > 50 * 1024 * 1024)
      throw new Error("Choose an MP4 under 50 MB.");
    const id = crypto.randomUUID(),
      path = `${base.workspace_id}/journey/${id}.mp4`;
    const result = await supabase.storage
      .from("campaign-assets")
      .upload(path, file, { contentType: "video/mp4", upsert: false });
    if (result.error) throw result.error;
    const next = journeyEvent(
      {
        ...journey,
        stage: "review",
        media: [
          ...journey.media,
          { id, name: file.name, path, createdAt: new Date().toISOString() },
        ],
      },
      `Uploaded video version ${journey.media.length + 1}`,
    );
    await persist(next);
    setVideo("");
  }
  async function openVideo() {
    if (!latest?.path.startsWith(base.workspace_id + "/") || latest.path.includes(".."))
      throw new Error("This video is unavailable.");
    const result = await supabase.storage.from("campaign-assets").createSignedUrl(latest.path, 300);
    if (result.error) throw result.error;
    setVideo(result.data.signedUrl);
  }
  async function requestProduction() {
    if (!studio.user) throw new Error("Sign in again.");
    const id = journey.productionRequestID || crypto.randomUUID();
    let next: StudioJourney = { ...journey, productionRequestID: id };
    const reserved = await persist(next);
    const existing = await supabase
      .from("service_requests")
      .select("id")
      .eq("workspace_id", base.workspace_id)
      .eq("id", id)
      .maybeSingle();
    if (existing.error) throw existing.error;
    if (!existing.data) {
      const result = await supabase.from("service_requests").insert({
        id,
        workspace_id: base.workspace_id,
        user_id: studio.user.id,
        request_type: "full_production",
        notes: `Content item: ${base.id}\n${title}\n\n${script}\n\n${journey.shots.join("\n")}`,
      });
      if (result.error) throw result.error;
    }
    next = journeyEvent({ ...next, productionConfirmed: true }, "Sent a production request");
    setJourney(next);
    setProduction(false);
    /* Save against the revision returned by the reservation. */ const metadata = {
      ...(reserved.metadata as Record<string, Json>),
      studio_journey: next as unknown as Json,
    };
    const result = await supabase
      .from("campaign_assets")
      .update({ metadata })
      .eq("id", base.id)
      .eq("workspace_id", base.workspace_id)
      .eq("updated_at", reserved.updated_at)
      .select()
      .single();
    if (result.error)
      throw new Error("Your production request was sent. Reopen this item to refresh its status.");
    setBase(result.data);
  }
  async function plan() {
    await persist();
    const existing = studio.calendar.find((item) => item.asset_id === base.id);
    if (existing)
      throw new Error("This item is already on your Calendar. Open Calendar to change its date.");
    const check = await supabase
      .from("calendar_items")
      .select("id")
      .eq("workspace_id", base.workspace_id)
      .eq("id", calendarID.current)
      .maybeSingle();
    if (check.error) throw check.error;
    if (!check.data) {
      const result = await supabase.from("calendar_items").insert({
        id: calendarID.current,
        workspace_id: base.workspace_id,
        asset_id: base.id,
        title,
        channel,
        publish_at: new Date(date).toISOString(),
        status: "planned",
        notes: journey.caption,
      });
      if (result.error) throw result.error;
    }
    setSaved(true);
    setDate("");
  }
  return (
    <div className="studio-journey">
      <header>
        <PalAvatar pal={pal} size="sm" />
        <div>
          <strong>{pal.name}</strong>
          <span>{journey.stage} · Shared with your Studio</span>
        </div>
      </header>
      <label className="journey-title">
        Your idea
        <input
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setSaved(false);
          }}
        />
      </label>
      <fieldset disabled={busy}>
        <section>
          <h3>
            <Target size={18} /> The idea
          </h3>
          {field("goal", "Goal")}
          {field("audience", "Audience")}
          {field("message", "Key message")}
          {field("cta", "Call to action")}
        </section>
        <section>
          <h3>
            <MessageCircle size={18} /> Your script
          </h3>
          <label className="sr-only" htmlFor="journey-script">
            Script
          </label>
          <textarea
            id="journey-script"
            rows={12}
            value={script}
            onChange={(e) => {
              setScript(e.target.value);
              setSaved(false);
            }}
          />
          <button
            className="primary-action"
            onClick={() =>
              void run(async () => {
                await persist();
              })
            }
          >
            {saved ? "Saved to Studio" : "Save changes"}
          </button>
          <Link
            to="/studio/conversations/$conversationId"
            params={{ conversationId: journey.conversationID }}
          >
            Continue with your Pal <ArrowUpRight size={16} />
          </Link>
        </section>
        <section>
          <h3>
            <Film size={18} /> Make it
          </h3>
          {journey.shots.map((shot, index) => (
            <label className="journey-check" key={index}>
              <input
                type="checkbox"
                checked={journey.checkedShots.includes(index)}
                onChange={(e) => {
                  setJourney({
                    ...journey,
                    checkedShots: e.target.checked
                      ? [...journey.checkedShots, index]
                      : journey.checkedShots.filter((i) => i !== index),
                  });
                  setSaved(false);
                }}
              />
              {shot}
            </label>
          ))}
          <button
            className="secondary-action"
            onClick={() =>
              void run(async () => {
                await persist(
                  journey.stage === "draft"
                    ? journeyEvent({ ...journey, stage: "making" }, "Started filming")
                    : journey,
                );
              })
            }
          >
            Save filming progress
          </button>
          <button
            className="secondary-action"
            disabled={journey.productionConfirmed}
            onClick={() => setProduction(!production)}
          >
            <Users size={16} />
            {journey.productionConfirmed
              ? "Production request sent"
              : "Ask Palmer House to produce it"}
          </button>
          {production && (
            <div>
              <p>
                Attach this script to a production request. This does not book a session or take
                payment.
              </p>
              <button className="primary-action" onClick={() => void run(requestProduction)}>
                Send production request
              </button>
            </div>
          )}
        </section>
        <section>
          <h3>
            <CheckCircle2 size={18} /> Review
          </h3>
          {latest ? (
            <>
              <h4>
                Version {journey.media.length} · {latest.name}
              </h4>
              {video ? (
                <video ref={videoRef} src={video} controls />
              ) : (
                <button className="secondary-action" onClick={() => void run(openVideo)}>
                  Open video
                </button>
              )}
              <p>{latest.approvedAt ? "This version is approved" : "Waiting for your review"}</p>
              {journey.notes
                .filter((n) => n.versionID === latest.id)
                .map((n) => (
                  <p key={n.id}>
                    <b>
                      {Math.floor(n.seconds / 60)}:
                      {String(Math.floor(n.seconds % 60)).padStart(2, "0")}
                    </b>{" "}
                    {n.text}
                  </p>
                ))}
              <label>
                Review note
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
              </label>
              <button
                className="secondary-action"
                disabled={!note.trim() || !video}
                onClick={() =>
                  void run(async () => {
                    await persist(
                      journeyEvent(
                        {
                          ...journey,
                          notes: [
                            ...journey.notes,
                            {
                              id: crypto.randomUUID(),
                              versionID: latest.id,
                              seconds: videoRef.current?.currentTime || 0,
                              text: note,
                            },
                          ],
                        },
                        "Added a review note",
                      ),
                    );
                    setNote("");
                  })
                }
              >
                Save note at playhead
              </button>
              <button
                className="primary-action"
                disabled={!!latest.approvedAt}
                onClick={() =>
                  void run(async () => {
                    await persist(approveJourneyVersion(journey, latest.id));
                  })
                }
              >
                Approve this version
              </button>
            </>
          ) : (
            <p>
              Bring your first cut. Watch it, leave timed notes and approve the version you want to
              use.
            </p>
          )}
          <input
            className="sr-only"
            type="file"
            accept="video/mp4"
            ref={uploadRef}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void run(() => upload(file));
              e.target.value = "";
            }}
          />
          <button className="secondary-action" onClick={() => uploadRef.current?.click()}>
            Upload {latest ? "a new version" : "first cut"}
          </button>
          <small>MP4 · up to 50 MB. A new version needs its own approval.</small>
        </section>
        <section>
          <h3>
            <CalendarDays size={18} /> Ready for the world
          </h3>
          {field("caption", "Caption")}
          <label>
            Planned date
            <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            Channel
            <input value={channel} onChange={(e) => setChannel(e.target.value)} />
          </label>
          <button
            className="primary-action"
            disabled={!date || !channel.trim()}
            onClick={() => void run(plan)}
          >
            Plan a post
          </button>
          <Link to="/studio/calendar">Open Calendar</Link>
          <button
            className="secondary-action"
            onClick={() =>
              void run(async () => {
                await navigator.clipboard.writeText(journey.caption || script);
                toast.success("Caption copied.");
              })
            }
          >
            Copy caption
          </button>
          <p>Your calendar is a plan. Post in your social app when you’re ready.</p>
        </section>
        {journey.sourceText && (
          <details>
            <summary>Where this started</summary>
            <p>{journey.sourceText}</p>
          </details>
        )}
        <details>
          <summary>Activity</summary>
          {journey.events
            .slice()
            .reverse()
            .map((e) => (
              <p key={e.id}>
                {e.title} · {new Date(e.date).toLocaleString()}
              </p>
            ))}
        </details>
      </fieldset>
      {busy && <p role="status">Saving your next step…</p>}
      {error && (
        <p role="alert" className="journey-error">
          {error}
        </p>
      )}
    </div>
  );
}
