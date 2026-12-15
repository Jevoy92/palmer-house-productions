import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Upload } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { studioErrorMessage } from "@/lib/studio-error-message";
import { isDuplicateVideoUpload } from "@/lib/studio-video";
import {
  inspectQuestClip,
  isQuestLink,
  questCaption,
  questCaptionKey,
  shareQuestClip,
  type QuestCall,
  type QuestClip,
} from "@/lib/studio-quest-community";

type Caption = { caption: string; link: string };
function recover(key: string) {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? { caption: "", link: "" } : questCaption.parse(JSON.parse(stored));
  } catch {
    return null;
  }
}

export function StudioQuestShare({
  userID,
  workspaceId,
  missionID,
  takeID,
  clip,
  onClose,
  onShared,
  call,
  posting,
  setPosting,
}: {
  userID: string;
  workspaceId: string;
  missionID: string;
  takeID?: string;
  clip?: File;
  onClose: () => void;
  onShared?: () => void;
  call: QuestCall;
  posting: boolean;
  setPosting: (value: boolean) => void;
}) {
  const key = questCaptionKey(userID, workspaceId, missionID, takeID);
  const [draft, setDraft] = useState<Caption | null>(() => recover(key));
  const [file, setFile] = useState(clip);
  const [candidate, setCandidate] = useState<QuestClip | null>(null);
  const [url, setUrl] = useState("");
  const [playable, setPlayable] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const [storageError, setStorageError] = useState("");
  const request = useRef<AbortController | null>(null);
  const linkValid = !draft?.link.trim() || isQuestLink(draft.link.trim());
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!file) return;
    let active = true;
    let preview = "";
    void inspectQuestClip(file, key)
      .then((value) => {
        if (!active) return;
        preview = URL.createObjectURL(file);
        setCandidate(value);
        setUrl(preview);
      })
      .catch((reason) => {
        if (active) setError(studioErrorMessage(reason));
      });
    return () => {
      active = false;
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [file, key]);

  function edit(next: Caption) {
    setConfirmed(false);
    setDraft(next);
    setError("");
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setStorageError("");
    } catch {
      setStorageError("Your browser couldn’t keep this caption. Copy it before closing.");
    }
  }

  async function publish() {
    if (!candidate || !playable || !draft || !confirmed || posting || request.current) return;
    const { signal } = (request.current = new AbortController());
    setPosting(true);
    setError("");
    try {
      const receipt = await shareQuestClip(
        { workspaceId, missionID, takeID, clip: candidate, ...draft, confirmed },
        call,
        async (path, file) => {
          const { data } = await supabase.auth.getSession();
          signal.throwIfAborted();
          if (data.session?.user.id !== userID)
            throw new Error("Sign in to the original account before sharing.");
          const result = await supabase.storage
            .from("campaign-assets")
            .upload(path, file, { contentType: "video/mp4", upsert: false });
          if (result.error && !isDuplicateVideoUpload(result.error)) {
            throw new Error("The private upload failed. Reopen this clip to retry sharing.");
          }
        },
        signal,
      );
      if (signal.aborted) return;
      setSaved(
        receipt === "existing"
          ? "This take was already shared. Your earlier post is unchanged."
          : "Clip shared with the Studio community.",
      );
      try {
        if (localStorage.getItem(key) === JSON.stringify(draft)) localStorage.removeItem(key);
        setStorageError("");
      } catch {
        setStorageError("Shared. The caption draft could not be cleared from this browser.");
      }
    } catch (reason) {
      if (!signal.aborted) setError(studioErrorMessage(reason));
      return;
    } finally {
      request.current = null;
      if (!signal.aborted) setPosting(false);
    }
    onShared?.();
  }

  if (saved)
    return (
      <>
        <p role="status" className="flex items-center gap-2">
          <CheckCircle2 size={20} />
          {saved}
        </p>
        {storageError && <p role="alert">{storageError}</p>}
        <button type="button" className="primary-action" onClick={onClose}>
          Done
        </button>
      </>
    );
  if (!draft)
    return (
      <p role="alert">
        This caption draft couldn’t be reopened. Check site storage and retry. Your clip is
        unchanged.
      </p>
    );

  return (
    <div className="quest-community-body quest-share">
      <fieldset disabled={posting} className="grid min-w-0 gap-3">
        <label>
          {clip ? "Use this take or choose a shorter excerpt" : "Choose a clip"} · MP4, up to 60
          seconds, 50 MB
          <input
            type="file"
            accept="video/mp4,.mp4"
            onChange={(e) => {
              const next = e.target.files?.[0];
              if (!next) return;
              setError("");
              setConfirmed(false);
              setPlayable(false);
              setCandidate(null);
              setUrl("");
              setFile(next);
            }}
          />
        </label>
        {candidate && url && (
          <div>
            <video
              controls
              playsInline
              preload="metadata"
              src={url}
              aria-label="Preview the clip before sharing"
              onLoadedMetadata={(e) => {
                if (e.currentTarget.videoWidth > 0) setPlayable(true);
                else setError("Choose a playable MP4 video.");
              }}
              onError={() => {
                setPlayable(false);
                setError("This clip couldn’t play. Choose a compatible MP4.");
              }}
            />
            <small>
              {candidate.file.name} · {Math.round(candidate.seconds * 10) / 10} s
            </small>
          </div>
        )}
        <label>
          Caption
          <textarea
            placeholder="What should people notice?"
            rows={3}
            maxLength={2000}
            value={draft.caption}
            onChange={(e) => edit({ ...draft, caption: e.target.value })}
          />
        </label>
        <label>
          Full video link (optional)
          <input
            type="url"
            placeholder="https://…"
            maxLength={2000}
            value={draft.link}
            aria-invalid={!linkValid}
            onChange={(e) => edit({ ...draft, link: e.target.value })}
          />
        </label>
        {!linkValid && <p role="alert">Use a full HTTPS link without a username or password.</p>}
        <label className="quest-community-confirm">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={!playable || !draft.caption.trim() || !linkValid}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          Share this entire clip, caption and any link with the Studio community under my name and
          business.
        </label>
        {storageError && <p role="alert">{storageError}</p>}
        {error && <p role="alert">{error}</p>}
        <button
          type="button"
          className="primary-action"
          onClick={() => void publish()}
          disabled={!playable || !draft.caption.trim() || !confirmed || !linkValid || posting}
        >
          <Upload size={16} />
          {posting ? "Sharing…" : "Post clip"}
        </button>
      </fieldset>
    </div>
  );
}
