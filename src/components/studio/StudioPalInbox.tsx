import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronRight, Menu, Search, UserRoundPlus } from "lucide-react";
import { palDirectory, palList, resolvePalName, profileGuide } from "@/lib/pal-directory";
import { palIdentity, palInbox } from "@/lib/studio-pal-inbox";
import type { PalName } from "@/lib/studio-model";
import { useStudio } from "./StudioProvider";
import { StudioCustomPal } from "./StudioCustomPal";
import { PalAvatar } from "./PalAvatar";
import "./studio-pal-inbox.css";

export function StudioPalInbox() {
  const {
    customPals,
    conversations,
    conversationDrafts,
    assistantMessages,
    startConversation,
    recoveryError,
    clearConversation,
  } = useStudio();
  const navigate = useNavigate();
  const [lane, setLane] = useState("all");
  const [query, setQuery] = useState("");
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    clearConversation();
    return () => {
      mounted.current = false;
    };
  }, [clearConversation]);
  const crew = [
    ...customPals.map((profile) => ({ guide: profileGuide(profile), id: profile.id })),
    ...palList.map((guide) => ({ guide, id: undefined })),
  ];
  const keys = new Map(conversations.filter((c) => !c.archived).map((c) => [c.id, palIdentity(c)]));
  const latest = new Map<string, string>();
  for (const item of assistantMessages) {
    const key = keys.get(item.conversation_id || "");
    if (key) latest.set(key, item.body.replace(/\*\*|__|^#+\s+/g, ""));
  }
  const chats = palInbox(conversations)
    .map((thread) => {
      const custom = customPals.find((item) => item.id === thread.pal_profile_id);
      const guide = custom ? profileGuide(custom) : palDirectory[resolvePalName(thread.pal)];
      const name = thread.pal_profile_id && !custom ? "Your Pal" : guide.name;
      const draft = conversationDrafts[thread.id];
      const preview = draft?.text
        ? "Draft · " + draft.text
        : latest.get(palIdentity(thread)) || thread.title;
      return { thread, guide, name, preview };
    })
    .filter(
      ({ guide, name, thread, preview }) =>
        (lane === "all" || guide.lane === lane) &&
        [name, thread.title, preview].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
    );
  async function open(pal: PalName, profileId?: string) {
    setOpening(true);
    setError("");
    try {
      const conversationId = await startConversation(pal, undefined, profileId);
      if (mounted.current)
        await navigate({ to: "/studio/conversations/$conversationId", params: { conversationId } });
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Please try opening this conversation again.",
      );
    } finally {
      setOpening(false);
    }
  }
  return (
    <section className="studio-inbox" aria-label="Pal conversations">
      <div>
        <header>
          <button
            className="studio-chat-icon studio-inbox-menu"
            aria-label="Open Studio navigation"
            onClick={() => window.dispatchEvent(new CustomEvent("studio:open-navigation"))}
          >
            <Menu size={19} />
          </button>
          <h1>Conversations</h1>
        </header>
        <p>One ongoing chat with each Pal. Pick up where you left off.</p>
        <label className="studio-inbox-search">
          <Search size={18} />
          <input
            aria-label="Search conversations"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Pals and conversations"
          />
        </label>
        <div className="studio-inbox-crew">
          <button ref={editRef} type="button" onClick={() => setEditing(true)}>
            <span>
              <UserRoundPlus size={23} />
            </span>
            Your Pal
          </button>
          {crew.map(({ guide, id }) => (
            <button
              key={id || guide.key}
              disabled={opening}
              type="button"
              aria-label={`Open chat with ${guide.name}`}
              onClick={() => void open(guide.key, id)}
            >
              <PalAvatar pal={guide} size="md" />
              <span>{guide.name}</span>
            </button>
          ))}
        </div>
        <div className="studio-inbox-filters" aria-label="Filter by lane">
          {["all", "spotlight", "reel", "evergreen", "system"].map((value) => (
            <button key={value} onClick={() => setLane(value)} aria-pressed={lane === value}>
              {value}
            </button>
          ))}
        </div>
        {opening && <p role="status">Opening your conversation…</p>}
        {(error || recoveryError) && <p role="alert">{error || recoveryError}</p>}
        {chats.map(({ thread, guide, name, preview }) => (
          <Link
            className="studio-inbox-row"
            key={thread.id}
            to="/studio/conversations/$conversationId"
            params={{ conversationId: thread.id }}
          >
            <PalAvatar pal={guide} size="md" />
            <span>
              <strong>{name}</strong>
              <small>{preview}</small>
            </span>
            <time dateTime={thread.last_message_at}>
              {thread.last_message_at &&
                new Date(thread.last_message_at).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                })}
            </time>
            <ChevronRight size={17} />
          </Link>
        ))}
        {!chats.length && (
          <p className="studio-inbox-empty">
            {query || lane !== "all"
              ? "No matching chats. Try a different name or lane."
              : "Choose a Pal above to start your first conversation."}
          </p>
        )}
        <StudioCustomPal open={editing} onClose={() => setEditing(false)} returnFocusTo={editRef} />
      </div>
    </section>
  );
}
