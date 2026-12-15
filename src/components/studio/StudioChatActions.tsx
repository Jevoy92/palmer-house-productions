import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Brain, CalendarPlus, CheckCircle2, Layers, Sparkles } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  type ChatActionDraft,
  type ChatActionKind,
  canSubmitChatAction,
  chatActionKey,
  chatActionReceipt,
  chatActionRequest,
  localPlanTime,
  openChatAction,
  postChannels,
  reviewChatAction,
} from "@/lib/studio-chat-action";
import { studioErrorMessage } from "@/lib/studio-error-message";
import { useStudio } from "./StudioProvider";
import { StudioCreditCost } from "./StudioCredits";
import "./studio-chat-actions.css";

const actions = {
  campaign: {
    title: "Create campaign",
    icon: Layers,
    save: "Create campaign",
    placeholder: "Build a campaign around the idea we just discussed…",
    prompt:
      "Create a campaign from the latest useful idea in our conversation, using my Brand Identity.",
    description: "Review the idea, goal and audience before saving a campaign draft.",
  },
  calendar: {
    title: "Plan a post",
    icon: CalendarPlus,
    save: "Add to calendar",
    placeholder: "Turn our latest idea into an Instagram post…",
    prompt:
      "Turn the latest useful idea in our conversation into a planned post. I’ll choose a channel and date.",
    description: "Choose a channel and date for your plan. Nothing will be published.",
  },
  memory: {
    title: "Remember this",
    icon: Brain,
    save: "Save shared memory",
    placeholder: "I prefer playful language and short captions…",
    prompt: "",
    description: "Every Pal in this workspace can use a memory once you save it.",
  },
};

type ActionProps = {
  conversationId: string;
  palName: string;
  disabled?: boolean;
};

export function StudioChatActions({
  conversationId,
  ...props
}: Omit<ActionProps, "conversationId"> & {
  conversationId?: string | null;
}) {
  const { session, workspace, activeConversation } = useStudio();
  if (
    !session ||
    !workspace ||
    !conversationId ||
    activeConversation?.id !== conversationId ||
    activeConversation.workspace_id !== workspace.id ||
    activeConversation.archived
  )
    return null;
  return (
    <div className="studio-chat-actions" role="group" aria-label="Actions with your Pal">
      {(Object.keys(actions) as ChatActionKind[]).map((kind) => {
        const storageKey = chatActionKey(session.user.id, workspace.id, conversationId, kind);
        return (
          <ActionDialog
            {...props}
            key={storageKey}
            storageKey={storageKey}
            conversationId={conversationId}
            kind={kind}
          />
        );
      })}
    </div>
  );
}

function ActionDialog({
  kind,
  storageKey,
  conversationId,
  palName,
  disabled,
}: ActionProps & {
  kind: ChatActionKind;
  storageKey: string;
}) {
  const { session, workspace, refreshMemory, refresh } = useStudio();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ChatActionDraft | null>(null);
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const local = useRef<ReturnType<typeof openChatAction> | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const { title, icon: Icon, save, placeholder, prompt, description } = actions[kind];
  const proposal = draft?.proposal;
  const locked = busy || Boolean(draft?.pendingId);
  function toggle(next: boolean) {
    if (busy) return;
    setOpen(next);
    if (!next) return;
    setSaved("");
    setError("");
    try {
      local.current = openChatAction(storageKey);
      setDraft(local.current.draft);
    } catch {
      setDraft(null);
      setError(
        "Your earlier draft couldn’t be opened. Allow site storage and reopen it. Any existing copy is unchanged.",
      );
    }
  }

  function update(next: ChatActionDraft) {
    setDraft(next);
    try {
      local.current!.save(next);
      setError("");
      return true;
    } catch (reason) {
      setError(
        reason instanceof DOMException
          ? "Your browser couldn’t keep this draft. Keep this window open and allow site storage before continuing."
          : studioErrorMessage(reason),
      );
      return false;
    }
  }

  function edit(fields: Partial<NonNullable<ChatActionDraft["proposal"]>>) {
    if (!draft || !proposal) return;
    update({
      ...draft,
      proposal: { ...proposal, ...fields },
      confirmed: "publishAt" in fields || "channel" in fields ? false : draft.confirmed,
    });
  }

  async function submit() {
    if (!draft || !session || !workspace || busy || saved || !canSubmitChatAction(kind, draft))
      return;
    const request = chatActionRequest(kind, draft);
    // Persist the id before the paid preparation or the atomic save. A lost
    // response must be retried unchanged, even after reopening the browser.
    if (!update({ ...draft, pendingId: request.requestId })) return;
    setBusy(true);
    try {
      const response = await fetch("/api/studio/mobile", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ version: 1, workspaceId: workspace.id, conversationId, ...request }),
        signal: AbortSignal.timeout(180000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        if ([400, 401, 403, 404, 413, 422].includes(response.status))
          update({ ...draft, pendingId: undefined });
        throw new Error(result?.error || "Your action couldn’t be confirmed. Please retry.");
      }
      if (!proposal) {
        window.dispatchEvent(new Event("studio:credits-changed"));
        update(reviewChatAction(kind, draft.question, result?.proposal));
        return;
      }
      setSaved(chatActionReceipt(kind, result));
      try {
        local.current!.save(null);
      } catch {
        setError("Saved. The local draft could not be cleared.");
      }
      if (mounted.current) {
        void (kind === "memory" ? refreshMemory() : refresh()).catch(() =>
          setError("Saved. Reload Studio to refresh the list."),
        );
      }
    } catch (reason) {
      setError(studioErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger asChild>
        <button type="button" disabled={disabled}>
          <Icon size={16} aria-hidden />
          {title}
        </button>
      </DialogTrigger>
      <DialogContent
        closeDisabled={busy}
        className="studio-app studio-tool-dialog studio-action-dialog"
      >
        <DialogTitle className="flex items-center gap-2 pr-7">
          {saved ? <CheckCircle2 size={20} /> : <Icon size={20} />}
          {saved ? "Saved in Studio" : proposal ? "Review before saving" : title}
        </DialogTitle>
        <DialogDescription>{saved ? proposal?.title : description}</DialogDescription>
        {saved ? (
          <>
            {kind === "calendar" ? (
              <>
                <p>
                  {proposal?.channel} · {new Date(proposal!.publishAt).toLocaleString()}. Nothing
                  was published.
                </p>
                <Link className="primary-action" to="/studio/calendar" hash={saved}>
                  Open planned date
                </Link>
              </>
            ) : kind === "memory" ? (
              <Link className="primary-action" to="/studio/settings" hash="memory">
                Open shared memory
              </Link>
            ) : (
              <Link
                className="primary-action"
                to="/studio/campaigns/$campaignId"
                params={{ campaignId: saved }}
              >
                Open campaign
              </Link>
            )}
            <button type="button" className="secondary-action" onClick={() => toggle(false)}>
              Done
            </button>
          </>
        ) : draft ? (
          <>
            <fieldset disabled={locked} className="grid min-w-0 gap-4">
              {proposal ? (
                <>
                  <label>
                    Title
                    <input
                      maxLength={100}
                      value={proposal.title}
                      onChange={(e) => edit({ title: e.target.value })}
                    />
                  </label>
                  <label>
                    {kind === "memory" ? "What to remember" : "The idea"}
                    <textarea
                      rows={4}
                      maxLength={2000}
                      value={proposal.body}
                      onChange={(e) => edit({ body: e.target.value })}
                    />
                  </label>
                  {kind === "campaign" && (
                    <>
                      <label>
                        Goal
                        <textarea
                          rows={2}
                          maxLength={1000}
                          value={proposal.goal}
                          onChange={(e) => edit({ goal: e.target.value })}
                        />
                      </label>
                      <label>
                        Audience
                        <textarea
                          rows={2}
                          maxLength={1000}
                          value={proposal.audience}
                          onChange={(e) => edit({ audience: e.target.value })}
                        />
                      </label>
                    </>
                  )}
                  {kind === "calendar" && (
                    <>
                      <label>
                        Channel
                        <select
                          value={proposal.channel}
                          onChange={(e) => edit({ channel: e.target.value })}
                        >
                          <option value="">Choose a channel</option>
                          {postChannels.map((channel) => (
                            <option key={channel}>{channel}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Planned date and time · {Intl.DateTimeFormat().resolvedOptions().timeZone}
                        <input
                          type="datetime-local"
                          value={localPlanTime(proposal.publishAt)}
                          onChange={(e) =>
                            edit({
                              publishAt: e.target.value
                                ? new Date(e.target.value).toISOString()
                                : "",
                            })
                          }
                        />
                      </label>
                      <label className="studio-action-confirm">
                        <input
                          type="checkbox"
                          checked={draft.confirmed}
                          disabled={!proposal.channel || !proposal.publishAt}
                          onChange={(e) => update({ ...draft, confirmed: e.target.checked })}
                        />
                        Use this channel, date and time
                      </label>
                    </>
                  )}
                </>
              ) : (
                <>
                  <label>
                    What would you like to {kind === "memory" ? "remember" : "make"}?
                    <textarea
                      rows={4}
                      placeholder={placeholder}
                      maxLength={3000}
                      value={draft.question}
                      onChange={(e) => update({ ...draft, question: e.target.value })}
                    />
                  </label>
                  {prompt && (
                    <button
                      type="button"
                      className="secondary-action"
                      onClick={() => update({ ...draft, question: prompt })}
                    >
                      Use our latest discussion
                    </button>
                  )}
                  <p className="text-sm text-muted-foreground">
                    {palName} will use your recent conversation and Brand Identity.
                  </p>
                  <StudioCreditCost operation="chat" />
                </>
              )}
            </fieldset>
            {draft.pendingId && !busy && (
              <p role="status">Retry the same request to check whether it finished.</p>
            )}
            <button
              type="button"
              disabled={busy || !canSubmitChatAction(kind, draft)}
              className="primary-action"
              onClick={() => void submit()}
            >
              {!proposal && <Sparkles size={16} />}
              {busy
                ? proposal
                  ? "Saving…"
                  : "Preparing your draft…"
                : draft.pendingId
                  ? "Retry request"
                  : proposal
                    ? save
                    : `Prepare with ${palName}`}
            </button>
            {proposal && !locked && (
              <button
                type="button"
                className="secondary-action"
                onClick={() => update({ question: draft.question, confirmed: false })}
              >
                Change my direction
              </button>
            )}
          </>
        ) : null}
        {error && (
          <p className="text-sm font-semibold" role="alert">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
