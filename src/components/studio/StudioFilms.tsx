import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import { Check, Copy, Download, Film, Plus, Share2, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { filmGlyphs } from "@/lib/pal-film/contract";
import { shareFilm } from "@/lib/pal-film/share";
import { palDirectory } from "@/lib/pal-directory";
import {
  filmStatusLabel,
  type FilmEventKind,
  type FilmFactView,
  type FilmSlotView,
  type FilmSnapshot,
} from "@/lib/studio-film";
import { useStudio } from "./StudioProvider";
import "./studio-films.css";

/**
 * Daily Pal Stories: finished films. Separate from the Pal pitches below it,
 * which stay coaching for the owner. Hidden unless the workspace flag is on.
 */
const working = ["queued", "resolving", "timing", "rendering", "verifying", "retrying"];

export function StudioFilms() {
  const { session, workspace } = useStudio();
  const scope = workspace?.id;
  const token = session?.access_token;
  const [snapshot, setSnapshot] = useState<FilmSnapshot | null>(null);
  const [open, setOpen] = useState<FilmSlotView | null>(null);
  const [error, setError] = useState("");
  const active = useRef(scope);
  active.current = scope;

  const api = useCallback(
    async (payload: Record<string, unknown>) => {
      if (!scope || !token) throw new Error("Choose your Studio workspace.");
      const response = await fetch("/api/studio/films", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...payload, workspaceId: scope }),
      });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error || "Finished films could not load.");
      return value;
    },
    [scope, token],
  );
  const act = useCallback(
    async (payload: Record<string, unknown>) => {
      setError("");
      try {
        const value = await api(payload);
        if (active.current === scope && "enabled" in value) setSnapshot(value as FilmSnapshot);
        return true;
      } catch (e) {
        if (active.current === scope)
          setError(e instanceof Error ? e.message : "Something went wrong.");
        return false;
      }
    },
    [api, scope],
  );
  useEffect(() => {
    setSnapshot(null);
    setOpen(null);
    if (scope && token) void act({ action: "snapshot" });
  }, [scope, token, act]);
  // Reading the feed is free. Refresh quietly while a film is being made.
  const waiting = !!snapshot?.slots.some((slot) => working.includes(slot.status));
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void act({ action: "snapshot" }), 20000);
    return () => clearInterval(timer);
  }, [waiting, act]);

  if (!snapshot) return null;
  if (!snapshot.enabled) {
    if (!snapshot.operator) return null;
    return (
      <section className="vf-films" aria-label="Finished films rollout">
        <p className="vf-note">
          Finished films are off for this workspace.{" "}
          <button
            className="vf-link"
            onClick={() =>
              void act({
                action: "flag",
                enabled: true,
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
              })
            }
          >
            Turn on for this workspace
          </button>
        </p>
        {error && <p role="alert">{error}</p>}
      </section>
    );
  }
  const event = (slot: FilmSlotView, kind: FilmEventKind) =>
    void api({ action: "event", localDate: slot.localDate, pal: slot.pal, kind }).catch(() => {});
  return (
    <section className="vf-films" aria-label="Today’s finished films">
      <div className="vf-head">
        <h2>Today’s finished films</h2>
        <small>Private until you share · {snapshot.localDate}</small>
      </div>
      {snapshot.slots.length ? (
        <div className="vf-strip">
          {snapshot.slots.map((slot) => (
            <FilmCard key={slot.pal} slot={slot} onOpen={() => setOpen(slot)} />
          ))}
        </div>
      ) : (
        <p className="vf-note">
          Approve one fact about your business below and your Pals will turn it into a finished
          film.
        </p>
      )}
      {!!snapshot.earlier.length && (
        <details className="vf-earlier">
          <summary>Earlier films</summary>
          <div className="vf-strip">
            {snapshot.earlier.map((slot) => (
              <FilmCard
                key={slot.localDate + slot.pal}
                slot={slot}
                dated
                onOpen={() => setOpen(slot)}
              />
            ))}
          </div>
        </details>
      )}
      <Facts snapshot={snapshot} act={act} />
      {snapshot.operator && (
        <p className="vf-note">
          Rollout: on · {snapshot.timeZone}.{" "}
          <button
            className="vf-link"
            onClick={() =>
              void act({ action: "flag", enabled: false, timeZone: snapshot.timeZone })
            }
          >
            Turn off
          </button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <Dialog open={!!open} onOpenChange={(value) => !value && setOpen(null)}>
        <DialogContent className="studio-tool-dialog vf-modal" aria-describedby={undefined}>
          <DialogTitle className="sr-only">Finished film</DialogTitle>
          {open?.film && <Player key={open.localDate + open.pal} slot={open} event={event} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function FilmCard({
  slot,
  onOpen,
  dated,
}: {
  slot: FilmSlotView;
  onOpen: () => void;
  dated?: boolean;
}) {
  const pal = palDirectory[slot.pal];
  const style = { "--pal": pal.color } as CSSProperties;
  const label = filmStatusLabel(slot);
  if (!slot.film)
    return (
      <div
        className="vf-card is-waiting"
        style={style}
        role="group"
        aria-label={`${pal.name}: ${label}`}
      >
        <div className="vf-cover">
          <img src={pal.headshot} alt="" />
        </div>
        <strong>{pal.name}</strong>
        <small>{label}</small>
      </div>
    );
  return (
    <button
      className="vf-card"
      style={style}
      onClick={onOpen}
      aria-label={`Play ${pal.name}’s film${dated ? ` from ${slot.localDate}` : ""}: ${slot.film.takeaway}`}
    >
      <div className="vf-cover">
        <img src={slot.film.coverUrl} alt="" loading="lazy" width={270} height={480} />
        <span>{Math.round(slot.film.durationMs / 1000)}s</span>
      </div>
      <strong>Directed by {pal.name}</strong>
      <small>{dated ? slot.localDate : label}</small>
    </button>
  );
}

function Player({
  slot,
  event,
}: {
  slot: FilmSlotView;
  event: (slot: FilmSlotView, kind: FilmEventKind) => void;
}) {
  const film = slot.film!;
  const pal = palDirectory[slot.pal];
  const [file, setFile] = useState<File | null>(null);
  const [fileUrl, setFileUrl] = useState("");
  const [notice, setNotice] = useState("");
  const [fileOnly, setFileOnly] = useState(false);
  const [asked, setAsked] = useState(false);
  // Prepare the real file before the tap, so the share sheet opens within the same gesture.
  useEffect(() => {
    let url = "";
    let live = true;
    event(slot, "viewed");
    fetch(film.videoUrl)
      .then((response) =>
        response.ok ? response.blob() : Promise.reject(new Error("unavailable")),
      )
      .then((blob) => {
        if (!live) return;
        const ready = new File([blob], film.fileName, { type: "video/mp4" });
        url = URL.createObjectURL(ready);
        setFile(ready);
        setFileUrl(url);
      })
      .catch(
        () => live && setNotice("The file could not be prepared. Close and reopen this film."),
      );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [film.videoUrl]);
  function download() {
    if (!fileUrl) return;
    const link = document.createElement("a");
    link.href = fileUrl;
    link.download = film.fileName;
    link.click();
    event(slot, "downloaded");
    setNotice("MP4 saved to your downloads. The caption is below to copy.");
  }
  async function share(withCaption: boolean) {
    if (!file) return;
    setNotice("");
    event(slot, "share_opened");
    const outcome = await shareFilm(navigator, file, withCaption ? film.caption : null, download);
    setFileOnly(outcome === "file_only_needed");
    if (outcome === "cancelled") {
      event(slot, "share_cancelled");
      setNotice("Share cancelled. Your caption is still here.");
    } else if (outcome === "file_only_needed")
      setNotice(
        "That app would not take the video with its caption. Share the video alone, then paste the caption.",
      );
    else if (outcome === "sheet_completed") {
      setAsked(true);
      setNotice("Handed to your app. You choose where and when it is posted.");
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(film.caption);
      event(slot, "caption_copied");
      setNotice("Caption copied.");
    } catch {
      setNotice("Select the caption below and copy it.");
    }
  }
  return (
    <div className="vf-player" style={{ "--pal": pal.color } as CSSProperties}>
      <div className="vf-player-head">
        <img src={pal.headshot} alt="" />
        <strong>Directed by {pal.name}</strong>
        <small>{slot.localDate}</small>
      </div>
      <video
        src={fileUrl || film.videoUrl}
        poster={film.coverUrl}
        controls
        playsInline
        preload="metadata"
        aria-label={film.description}
      />
      <div className="vf-actions">
        <button className="vf-primary" disabled={!file} onClick={() => void share(!fileOnly)}>
          <Share2 size={18} />{" "}
          {!file ? "Preparing file…" : fileOnly ? "Share video only" : "Share video"}
        </button>
        <button disabled={!file} onClick={download}>
          <Download size={18} /> Download MP4
        </button>
        <button onClick={() => void copy()}>
          <Copy size={18} /> Copy caption
        </button>
      </div>
      <label className="vf-caption">
        Caption
        <textarea
          readOnly
          rows={3}
          value={film.caption}
          onFocus={(e) => e.currentTarget.select()}
        />
      </label>
      <p role="status">{notice}</p>
      {asked && (
        <p className="vf-ask">
          Did you post it unchanged?{" "}
          <button
            className="vf-link"
            onClick={() => {
              event(slot, "shared_as_is");
              setAsked(false);
              setNotice("Thank you. Noted.");
            }}
          >
            Yes, shared as-is
          </button>
        </p>
      )}
      <label className="vf-feedback">
        Tell {pal.name}
        <select
          defaultValue=""
          onChange={(e) => {
            if (!e.target.value) return;
            event(slot, e.target.value as FilmEventKind);
            setNotice("Feedback saved for future films.");
            e.target.value = "";
          }}
        >
          <option value="">Choose feedback…</option>
          <option value="love_this_style">Love this style</option>
          <option value="too_similar">Too similar</option>
          <option value="wrong_for_us">Wrong for us</option>
          <option value="wrong_fact">Wrong fact</option>
        </select>
      </label>
      <details className="vf-evidence">
        <summary>Why this is true</summary>
        <p>{film.takeaway}</p>
        <ul>
          {film.evidence.map((item) => (
            <li key={item.source}>
              {item.source} · {item.date}
            </li>
          ))}
        </ul>
        <p>Private to your workspace. It is not part of the video.</p>
      </details>
    </div>
  );
}

const blank = {
  kind: "process",
  topic: "",
  audience: "",
  question: "",
  statement: "",
  reason: "",
  payoff: "",
  offer: "",
  takeaway: "",
  caption: "",
  partA: "",
  glyphA: "tile",
  partB: "",
  glyphB: "tile",
  sourceNote: "",
  sourceDate: "",
};
const fields: [keyof typeof blank, string, number, string][] = [
  ["topic", "Topic", 60, "Granola cup"],
  ["audience", "Who it is for", 120, "Takeaway breakfast customers"],
  ["question", "The question a customer asks", 44, "Why the tiny cup?"],
  ["statement", "What you do", 44, "Granola rides separately."],
  ["reason", "Why", 44, "So it stays crunchy."],
  ["payoff", "What it means for them", 44, "Pour when you’re ready."],
  ["offer", "The product or service", 44, "Takeaway yogurt + granola"],
  ["partA", "First thing shown", 20, "Granola cup"],
  ["partB", "Second thing shown", 20, "Yogurt bowl"],
  ["takeaway", "The takeaway in one sentence", 160, "Separate packing helps preserve crunch."],
  ["caption", "Caption to post with it", 500, "The little cup has a job…"],
  ["sourceNote", "Where this is written down", 200, "Menu item 17 and our packing note"],
];

function Facts({
  snapshot,
  act,
}: {
  snapshot: FilmSnapshot;
  act: (payload: Record<string, unknown>) => Promise<boolean>;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(blank);
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { partA, glyphA, partB, glyphB, ...rest } = draft;
    const saved = await act({
      action: "fact_save",
      fact: {
        ...rest,
        parts: [
          { label: partA, glyph: glyphA },
          { label: partB, glyph: glyphB },
        ],
        expiresOn: null,
      },
    });
    setBusy(false);
    if (saved) {
      setDraft(blank);
      setAdding(false);
    }
  }
  const shown = snapshot.facts.filter((fact) => fact.status !== "revoked");
  return (
    <details className="vf-facts">
      <summary>
        Facts your Pals can film · {shown.filter((fact) => fact.status === "approved").length}{" "}
        approved
      </summary>
      <p>
        Each film tells one true detail in your own words. Nothing is filmed until an owner or admin
        approves it, and withdrawing a fact stops its films from being shared.
      </p>
      <ul>
        {shown.map((fact: FilmFactView) => (
          <li key={fact.id}>
            <div>
              <strong>{fact.topic}</strong>
              <span>
                {fact.question} {fact.statement} {fact.reason}
              </span>
              <small>
                {fact.status === "approved" ? "APPROVED" : "WAITING FOR APPROVAL"} ·{" "}
                {fact.sourceNote}
              </small>
            </div>
            {snapshot.canApprove && fact.status === "pending" && (
              <button onClick={() => void act({ action: "fact_approve", id: fact.id })}>
                <Check size={16} /> Approve
              </button>
            )}
            {snapshot.canApprove && (
              <button
                aria-label={`Withdraw ${fact.topic}`}
                onClick={() => void act({ action: "fact_revoke", id: fact.id })}
              >
                <X size={16} /> Withdraw
              </button>
            )}
          </li>
        ))}
      </ul>
      {adding ? (
        <form onSubmit={(e) => void save(e)}>
          {fields.map(([key, label, max, example]) => (
            <label key={key}>
              {label}
              <input
                required
                maxLength={max}
                placeholder={example}
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            </label>
          ))}
          {(["glyphA", "glyphB"] as const).map((key, index) => (
            <label key={key}>
              Drawing for the {index ? "second" : "first"} thing
              <select
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              >
                {filmGlyphs.map((name) => (
                  <option key={name} value={name}>
                    {name === "tile" ? "simple shape" : name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            Kind of detail
            <select
              value={draft.kind}
              onChange={(e) => setDraft({ ...draft, kind: e.target.value })}
            >
              {["process", "question", "offer", "detail", "value", "event", "outcome"].map(
                (kind) => (
                  <option key={kind}>{kind}</option>
                ),
              )}
            </select>
          </label>
          <label>
            Date of that source
            <input
              required
              type="date"
              value={draft.sourceDate}
              onChange={(e) => setDraft({ ...draft, sourceDate: e.target.value })}
            />
          </label>
          <div className="vf-actions">
            <button className="vf-primary" disabled={busy}>
              <Film size={16} /> Save for approval
            </button>
            <button type="button" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button className="vf-add" onClick={() => setAdding(true)}>
          <Plus size={16} /> Add a fact
        </button>
      )}
    </details>
  );
}
