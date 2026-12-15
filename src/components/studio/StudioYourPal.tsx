import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Check, Expand, LoaderCircle, Sparkles, Upload } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { studioErrorMessage } from "@/lib/studio-error-message";
import {
  changedPal,
  hasPalDraft,
  palDraftKey,
  palPreviewRequest,
  palSaveRequest,
  savedPal,
  validatedPalDraft,
  type PalDraft,
  type PalLook,
} from "@/lib/studio-pal-editor";
import { useStudio } from "./StudioProvider";
import { StudioCreditCost } from "./StudioCredits";
import "./studio-your-pal.css";

type Props = {
  open: boolean;
  onClose: () => void;
  returnFocusTo?: RefObject<HTMLButtonElement | null>;
};

const colors = ["#D7B4FF", "#62C2AD", "#76B4F6", "#FFB86B", "#F284A4", "#D2C36D"];
const styles = ["Playful clay", "Cinematic 3D", "Illustrated", "Tools of my trade"];
const inspiration =
  "Create a friendly full-body character inspired by my Brand Identity, using relevant clothing, materials, brand colors and one or two accessories.";

export function StudioYourPal(props: Props) {
  const { workspace, user, brand } = useStudio();
  if (!props.open) return null;
  if (!workspace || !user || !brand || brand.workspace_id !== workspace.id)
    return (
      <Dialog open onOpenChange={props.onClose}>
        <DialogContent className="studio-app">
          <DialogTitle>Your Pal</DialogTitle>
          <DialogDescription>Add your Brand Identity to create your own Pal.</DialogDescription>
          <Link className="primary-action" to="/studio/brand">
            Open Brand Identity
          </Link>
        </DialogContent>
      </Dialog>
    );
  const storageKey = palDraftKey(user.id, workspace.id);
  return <Editor key={storageKey} {...props} storageKey={storageKey} workspaceId={workspace.id} />;
}

function Editor({
  storageKey,
  workspaceId,
  onClose,
  returnFocusTo,
}: Props & { storageKey: string; workspaceId: string }) {
  const {
    brand,
    session,
    customPals,
    refresh,
    startConversation,
    resolvePalAvatar,
    uploadPalAvatar,
  } = useStudio();
  const navigate = useNavigate();
  const saved = useMemo(
    () => savedPal(workspaceId, brand!.updated_at, brand!.brand_details),
    [brand, workspaceId],
  );
  const [initial] = useState(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw)
        return {
          draft: validatedPalDraft(workspaceId, JSON.parse(raw)),
          notice: "Your unfinished Pal is ready to continue.",
        };
      return { draft: saved.draft, notice: "" };
    } catch {
      return {
        draft: saved.draft,
        notice: "Your earlier draft couldn’t be opened. Check your browser storage.",
      };
    }
  });
  const [draft, setDraft] = useState(initial.draft);
  const [notice, setNotice] = useState(initial.notice);
  const [storageError, setStorageError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"preview" | "upload" | "save" | "chat" | "refresh" | null>(null);
  const [zoom, setZoom] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const screen = useRef<HTMLDivElement>(null);
  const dirty = changedPal(draft, saved.draft);
  const stale = draft.version !== saved.draft.version;
  const canSave = !!draft.path && !!draft.name.trim() && draft.personality.trim().length >= 3;
  const hasDraft = hasPalDraft(draft, saved.draft);
  const name = draft.name.trim();
  const preview = urls[draft.path];
  const savedProfile = customPals.find((item) => item.id === saved.profileId);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Refresh short-lived links on reopen. Neither tokens nor signed URLs enter browser storage.
  const resolving = useRef(new Set<string>());
  const resolve = useCallback(
    (path: string) => {
      if (resolving.current.has(path)) return;
      resolving.current.add(path);
      void resolvePalAvatar(path)
        .catch(() => "")
        .then((url) => {
          resolving.current.delete(path);
          if (mounted.current) setUrls((current) => ({ ...current, [path]: url }));
        });
    },
    [resolvePalAvatar],
  );
  useEffect(() => {
    for (const item of draft.looks) {
      if (!(item.path in urls)) resolve(item.path);
    }
  }, [draft.looks, urls, resolve]);

  function persist(next?: PalDraft) {
    try {
      if (next) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
      setStorageError("");
    } catch {
      setStorageError(
        next
          ? "This browser couldn’t keep your draft. Leave this window open until you save."
          : "This browser couldn’t remove the earlier draft.",
      );
    }
  }
  function update(change: Partial<PalDraft>) {
    const next = { ...draft, ...change };
    setDraft(next);
    setNotice("");
    setError("");
    persist(hasPalDraft(next, saved.draft) ? next : undefined);
  }
  function discard() {
    if (!window.confirm("Discard this draft and return to the saved Pal?")) return;
    setDraft(saved.draft);
    setError("");
    setNotice("");
    persist();
  }
  function close() {
    if (busy) return;
    if (
      hasDraft &&
      storageError &&
      !window.confirm("This draft couldn’t be stored. Leave without saving?")
    )
      return;
    if (hasDraft && !storageError) toast.info("Your Pal draft is saved in this browser.");
    onClose();
  }
  async function api(
    body: ReturnType<typeof palPreviewRequest>["body"] | ReturnType<typeof palSaveRequest>,
  ) {
    if (!session) throw new Error("Sign in again to update your Pal.");
    const response = await fetch("/api/studio/mobile", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ version: 1, workspaceId, ...body }),
      signal: AbortSignal.timeout(180_000),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) {
      // Only a definitive rejection can retire a paid request. Keep the key on timeout or 409.
      if (mounted.current && body.action === "businessPal" && response.status === 422)
        update({ request: undefined });
      throw new Error(result?.error || "Your Pal could not be updated. Please retry.");
    }
    return result;
  }
  function showLook(look: PalLook, generated?: { url: string }) {
    const looks = [look, ...draft.looks.filter((item) => item.path !== look.path)];
    const next = validatedPalDraft(workspaceId, {
      ...draft,
      path: look.path,
      looks,
      request: undefined,
    });
    if (generated?.url) setUrls((current) => ({ ...current, [look.path]: generated.url }));
    update({ ...next, prompt: generated ? "" : draft.prompt });
    setNotice("Preview ready. Refine this look or save it to your Studio.");
    screen.current?.scrollTo({ top: 0 });
  }
  async function createLook(file?: File) {
    if (busy) return;
    setError("");
    setNotice("");
    setBusy(file ? "upload" : "preview");
    try {
      if (file) {
        const path = await uploadPalAvatar(file);
        if (mounted.current) showLook({ path, description: "Uploaded artwork for my Pal." });
      } else {
        const { request, body } = palPreviewRequest(draft);
        update({ request });
        const result = await api(body);
        if (mounted.current)
          showLook(
            { path: result.storagePath, description: body.palDesign.description },
            { url: result.url || "" },
          );
      }
    } catch (reason) {
      if (mounted.current)
        setError(studioErrorMessage(reason, "Your look couldn’t load. Please retry."));
    } finally {
      if (!file) window.dispatchEvent(new Event("studio:credits-changed"));
      if (mounted.current) setBusy(null);
    }
  }

  async function save(chat: boolean) {
    if (busy || !canSave || stale) return;
    if (
      draft.prompt.trim() &&
      !window.confirm(
        "Your appearance instructions haven’t been generated. Continue with the current look and discard these instructions?",
      )
    )
      return;
    setError("");
    setNotice("");
    setBusy("save");
    let profileId = saved.profileId;
    try {
      if (dirty || !profileId) {
        const result = await api(palSaveRequest(draft));
        if (!mounted.current) return;
        if (!result.profileId || !result.updatedAt)
          throw new Error("Studio couldn’t confirm this save. Refresh and retry.");
        profileId = result.profileId;
        persist();
        setDraft({ ...draft, prompt: "", version: result.updatedAt, request: undefined });
        toast.success(`${name} is saved to your Studio.`);
        await refresh();
        if (!mounted.current) return;
      }
      if (chat) {
        setBusy("chat");
        const conversationId = await startConversation(
          savedProfile?.base_pal || "kiana",
          undefined,
          profileId,
        );
        if (!mounted.current) return;
        await navigate({ to: "/studio/conversations/$conversationId", params: { conversationId } });
      }
      if (mounted.current) {
        persist();
        onClose();
      }
    } catch (reason) {
      if (mounted.current)
        setError(
          studioErrorMessage(reason, "Your Pal couldn’t be updated. Your draft is still here."),
        );
    } finally {
      if (mounted.current) setBusy(null);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        className="studio-app your-pal"
        closeDisabled={!!busy}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          screen.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (returnFocusTo?.current?.isConnected) {
            event.preventDefault();
            returnFocusTo.current.focus();
          }
        }}
      >
        <header>
          <DialogTitle>Your Pal</DialogTitle>
          <DialogDescription>
            Personalize your creative partner for {brand?.business_name || "this workspace"}.
          </DialogDescription>
        </header>
        <div className="your-pal-scroll" ref={screen} tabIndex={-1}>
          <fieldset disabled={!!busy} className="your-pal-layout">
            <div className="your-pal-art">
              <div className="your-pal-preview" style={{ borderColor: draft.color }}>
                {preview ? (
                  <button
                    type="button"
                    aria-label="Enlarge Pal preview"
                    onClick={() => setZoom(true)}
                  >
                    <img
                      src={preview}
                      alt={name || "Your Pal"}
                      onError={() => setUrls((current) => ({ ...current, [draft.path]: "" }))}
                    />
                    <Expand size={18} />
                  </button>
                ) : draft.path && preview === "" ? (
                  <button type="button" onClick={() => resolve(draft.path)}>
                    Reload preview
                  </button>
                ) : draft.path || busy === "preview" ? (
                  <LoaderCircle className="animate-spin" aria-label="Loading look" />
                ) : (
                  <div>
                    <Sparkles size={38} />
                    <strong>Meet {name || "your Pal"}</strong>
                    <p>Describe your Pal or upload a look to get started.</p>
                  </div>
                )}
              </div>
              {draft.looks.length > 0 && (
                <div>
                  <strong>Your looks</strong>
                  <div className="your-pal-looks">
                    {draft.looks.map((look, index) => (
                      <button
                        key={look.path}
                        type="button"
                        aria-label={`Choose look ${index + 1}`}
                        aria-pressed={draft.path === look.path}
                        onClick={() => update({ path: look.path })}
                      >
                        {urls[look.path] ? <img src={urls[look.path]} alt="" /> : index + 1}
                        {draft.path === look.path && <Check size={15} />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <input
                  type="file"
                  hidden
                  ref={fileInput}
                  accept="image/png,image/jpeg,image/webp"
                  aria-label="Upload Pal artwork"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void createLook(file);
                  }}
                />
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => fileInput.current?.click()}
                >
                  <Upload size={16} /> {busy === "upload" ? "Uploading…" : "Upload a look"}
                </button>
                <p>PNG, JPEG or WebP up to 5 MB</p>
              </div>
            </div>
            <div className="your-pal-fields">
              <div>
                <label>
                  Name
                  <input
                    value={draft.name}
                    placeholder="Name your Pal"
                    maxLength={60}
                    onChange={(event) => update({ name: event.target.value })}
                  />
                </label>
                <div className="your-pal-chips">
                  {["Pip", "Scout", "Remy", "Nova"].map((item) => (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={item === name}
                      onClick={() => update({ name: item })}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <strong>Main color</strong>
                <div className="your-pal-colors">
                  {colors.map((color) => (
                    <button
                      type="button"
                      aria-label={`Choose color ${color}`}
                      aria-pressed={draft.color === color}
                      key={color}
                      style={{ backgroundColor: color }}
                      onClick={() => update({ color })}
                    />
                  ))}
                  <input
                    type="color"
                    aria-label="Choose a custom color"
                    value={draft.color}
                    onChange={(event) => update({ color: event.target.value.toUpperCase() })}
                  />
                </div>
                <p>Used for their accent and the next look you create.</p>
              </div>
              <div>
                <label>
                  {draft.path ? "What would you like to change?" : "Their look"}
                  <textarea
                    maxLength={1200}
                    rows={3}
                    value={draft.prompt}
                    placeholder={
                      draft.path
                        ? "Keep the glasses and make the jacket blue…"
                        : "A clay character in a green jacket with round glasses and a sketchbook…"
                    }
                    onChange={(event) => update({ prompt: event.target.value })}
                  />
                </label>
                <div className="your-pal-chips">
                  {styles.map((style) => {
                    const phrase = "Style: " + style + ".";
                    const chosen = draft.prompt.includes(phrase);
                    const next = chosen
                      ? draft.prompt.replace(phrase, "").trim()
                      : [draft.prompt, phrase].filter(Boolean).join("\n");
                    return (
                      <button
                        key={style}
                        type="button"
                        disabled={next.length > 1200}
                        aria-pressed={chosen}
                        onClick={() => update({ prompt: next })}
                      >
                        {style}
                      </button>
                    );
                  })}
                </div>
                <button
                  className="your-pal-inspiration"
                  type="button"
                  onClick={() =>
                    update({ prompt: [draft.prompt, inspiration].filter(Boolean).join("\n") })
                  }
                  disabled={
                    draft.prompt.includes(inspiration) ||
                    draft.prompt.length + inspiration.length + 1 > 1200
                  }
                >
                  <Sparkles size={15} /> Use my business as inspiration
                </button>
                <button
                  type="button"
                  className="secondary-action"
                  disabled={!name || draft.prompt.trim().length < 8}
                  onClick={() => void createLook()}
                >
                  {busy === "preview" ? (
                    <>
                      <LoaderCircle size={16} className="animate-spin" /> Creating preview…
                    </>
                  ) : draft.path ? (
                    "Update preview"
                  ) : (
                    "Create a look"
                  )}
                </button>
                <StudioCreditCost operation="avatar" compact />
              </div>
              <details>
                <summary>Personality</summary>
                <label>
                  How should your Pal talk and work with you?
                  <textarea
                    rows={3}
                    maxLength={1600}
                    value={draft.personality}
                    onChange={(event) => update({ personality: event.target.value })}
                  />
                </label>
                <p>
                  {draft.personality.trim().length < 3
                    ? "Add at least 3 characters."
                    : `${draft.personality.length} / 1,600`}
                </p>
              </details>
            </div>
          </fieldset>
        </div>
        <footer>
          {storageError && <p role="alert">{storageError}</p>}
          {error && (
            <p role="alert">
              {error}{" "}
              <button
                type="button"
                disabled={!!busy}
                onClick={async () => {
                  setBusy("refresh");
                  try {
                    await refresh();
                    setError("");
                  } catch (reason) {
                    setError(
                      studioErrorMessage(
                        reason,
                        "Couldn’t refresh Studio. Your draft is still here.",
                      ),
                    );
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                Refresh Studio
              </button>
            </p>
          )}
          {stale && !busy ? (
            <p role="alert">
              Brand Identity changed since this draft. Saving will update the current Pal,{" "}
              {saved.draft.name}.{" "}
              <button
                type="button"
                onClick={() =>
                  update({
                    version: saved.draft.version,
                    looks: [
                      ...draft.looks,
                      ...saved.draft.looks.filter(
                        (item) => !draft.looks.some((existing) => existing.path === item.path),
                      ),
                    ],
                  })
                }
              >
                Keep my edits
              </button>{" "}
              <button type="button" onClick={discard}>
                Use saved Pal
              </button>
            </p>
          ) : notice ? (
            <p role="status">{notice}</p>
          ) : null}
          <div>
            {hasDraft && !stale && (
              <button type="button" className="your-pal-reset" disabled={!!busy} onClick={discard}>
                Discard draft
              </button>
            )}
            <button
              type="button"
              className="secondary-action"
              disabled={!!busy || !canSave || stale || (!dirty && !!saved.profileId)}
              onClick={() => void save(false)}
            >
              Save
            </button>
            <button
              type="button"
              className="primary-action"
              disabled={!!busy || !canSave || stale}
              onClick={() => void save(true)}
            >
              {busy === "save"
                ? "Saving…"
                : busy === "chat"
                  ? "Opening…"
                  : dirty || !saved.profileId
                    ? "Save & chat"
                    : "Chat"}{" "}
              <ArrowRight size={16} />
            </button>
          </div>
        </footer>
        <Dialog open={zoom} onOpenChange={setZoom}>
          <DialogContent className="studio-app your-pal-zoom">
            <DialogTitle>{name || "Your Pal"}</DialogTitle>
            <DialogDescription className="sr-only">Your selected Pal artwork</DialogDescription>
            {preview && <img src={preview} alt={name || "Your Pal"} />}
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
