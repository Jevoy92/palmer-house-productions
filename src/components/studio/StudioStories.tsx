import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Heart,
  Pause,
  Play,
  RotateCcw,
  Send,
  Share2,
  ThumbsDown,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { palDirectory } from "@/lib/pal-directory";
import type { Inspiration } from "@/lib/studio-inspiration";
import { beatDuration, storyQuestion } from "@/lib/studio-daily-stories";
import { studioErrorMessage } from "@/lib/studio-error-message";
import { useStudio } from "./StudioProvider";
import { useStudioMotion } from "./studio-motion";
import "./studio-stories.css";

type Props = {
  posts: Inspiration[];
  vote: (id: string, value: number) => Promise<void>;
  renderPost: (post: Inspiration) => ReactNode;
};

function readSeen(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(ids)) return ids.filter((id) => typeof id === "string");
  } catch {
    /* Seen markers are optional. */
  }
  return [];
}

export function StudioStories({ posts, vote, renderPost }: Props) {
  const { session, workspace } = useStudio();
  if (!session || !workspace) return null;
  const scope = `${session.user.id}:${workspace.id}`;
  return <StoryStrip key={scope} scope={scope} posts={posts} vote={vote} renderPost={renderPost} />;
}

function StoryStrip({ posts, scope, vote, renderPost }: Props & { scope: string }) {
  const seenKey = `studio.story.seen:${scope}`;
  const [seen, setSeen] = useState(() => readSeen(seenKey));
  // Fix the sequence for this viewing, even if more Pals finish during playback.
  const [deck, setDeck] = useState<Inspiration[]>([]);
  const [position, setPosition] = useState(0);
  const [paused, setPaused] = useState(false);
  const original = deck[Math.floor(position / 3)];
  const post = posts.find((idea) => idea.id === original?.id) ?? original;
  const id = post?.id;
  useEffect(() => {
    if (!id) return;
    const ids = [...new Set([...readSeen(seenKey), id])].slice(-64);
    setSeen(ids);
    try {
      localStorage.setItem(seenKey, JSON.stringify(ids));
    } catch {
      /* Keep in memory. */
    }
  }, [id, seenKey]);
  if (!posts.length && !deck.length) return null;

  return (
    <section aria-label="Today’s Pal pitches" className="vi-stories">
      <h2>Today’s Pal pitches</h2>
      <div className="vi-story-strip">
        {posts.map((idea, index) => {
          const pal = palDirectory[idea.pal];
          const viewed = seen.includes(idea.id);
          return (
            <button
              key={idea.id}
              onClick={() => {
                setDeck(posts);
                setPaused(false);
                setPosition(index * 3);
              }}
              aria-label={`View ${pal.name}’s story: ${idea.body.title}`}
            >
              <span
                className="vi-story-ring"
                data-seen={viewed}
                style={{ "--pal": pal.color } as CSSProperties}
              >
                <img src={pal.headshot} alt="" />
              </span>
              <strong>{pal.name}</strong>
              <small>{viewed ? "Seen" : "New idea"}</small>
            </button>
          );
        })}
      </div>
      <Dialog
        open={!!deck.length}
        onOpenChange={(open) => {
          if (!open) setDeck([]);
        }}
      >
        <DialogContent className="studio-tool-dialog vi-story-modal" aria-describedby={undefined}>
          <DialogTitle className="sr-only">Today’s Pal pitches</DialogTitle>
          {post ? (
            <StoryPage
              key={post.id}
              post={post}
              scope={scope}
              position={position}
              paused={paused}
              setPaused={setPaused}
              move={setPosition}
              vote={vote}
              renderPost={renderPost}
            />
          ) : (
            <div className="vi-story-end">
              <h2>You’re all caught up</h2>
              <button onClick={() => setPosition(0)}>
                <RotateCcw size={18} /> Watch again
              </button>
              <button onClick={() => setDeck([])}>Back to Studio</button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

type StoryPageProps = Omit<Props, "posts"> & {
  post: Inspiration;
  scope: string;
  position: number;
  paused: boolean;
  setPaused: (value: boolean) => void;
  move: (position: number) => void;
};

function readDraft(key: string) {
  try {
    return sessionStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function StoryPage({
  post,
  scope,
  position,
  move,
  vote,
  renderPost,
  paused,
  setPaused,
}: StoryPageProps) {
  const { startConversation, askPal, conversationDrafts, setConversationDrafts, activeReply } =
    useStudio();
  const { reduceMotion } = useStudioMotion();
  const pal = palDirectory[post.pal];
  const frame = position % 3;
  const beat = post.body.story?.beats[frame];
  const draftKey = `studio.story.reply:${scope}:${post.id}`;
  const [text, setText] = useState(() => readDraft(draftKey));
  const [held, setHeld] = useState(false);
  const [typing, setTyping] = useState(false);
  const [detail, setDetail] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [thread, setThread] = useState("");
  const drag = useRef<{ x: number; t: number } | null>(null);
  const active = useRef(true);
  const speech = useRef<SpeechSynthesisUtterance | null>(null);
  const running = !(
    reduceMotion ||
    held ||
    paused ||
    typing ||
    detail ||
    busy ||
    speaking ||
    error ||
    text
  );
  const line = beat?.line ?? [post.body.hook, post.body.title, post.body.shots.join(". ")][frame];

  function stopReading() {
    if (speech.current) {
      speech.current = null;
      window.speechSynthesis.cancel();
      setSpeaking(false);
    }
  }
  useEffect(() => {
    active.current = true;
    const hide = () => {
      if (document.hidden) {
        setPaused(true);
        setHeld(false);
        stopReading();
      }
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      active.current = false;
      document.removeEventListener("visibilitychange", hide);
      stopReading();
    };
  }, [setPaused]);
  function go(index: number) {
    if (busy) return;
    stopReading();
    setNotice("");
    setError("");
    move(Math.max(0, index));
  }
  function read() {
    if (speaking) return stopReading();
    const utterance = new SpeechSynthesisUtterance(line);
    speech.current = utterance;
    utterance.onend = utterance.onerror = () => {
      if (speech.current === utterance) {
        speech.current = null;
        setSpeaking(false);
      }
    };
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }
  async function feedback(value: number, glyph = "") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await vote(post.id, value);
      setNotice(
        value === 1
          ? `${glyph} Saved to My Ideas.`
          : value === 0
            ? "Like removed."
            : "Feedback saved.",
      );
    } catch (e) {
      setError(studioErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function share() {
    setError("");
    setPaused(true);
    const content = `${post.body.title}\n\n${post.body.caption}`;
    try {
      if (navigator.share) await navigator.share({ text: content });
      else {
        await navigator.clipboard.writeText(content);
        setNotice("Post text copied.");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError("Open Edit post to copy the caption.");
    }
  }
  function updateDraft(next: string) {
    setText(next);
    try {
      if (next) sessionStorage.setItem(draftKey, next);
      else sessionStorage.removeItem(draftKey);
    } catch {
      setError("This browser can’t keep a draft. Copy your reply before leaving.");
    }
  }
  async function reply() {
    if (busy || activeReply || !text.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const question = storyQuestion(post, text);
      const id = await startConversation(post.pal);
      if (!active.current) return;
      setThread(id);
      const existing = conversationDrafts[id];
      if (existing?.files.length || (existing?.text.trim() && existing.text !== question)) {
        throw new Error(
          `Finish your unsent draft with ${pal.name} in Pals first. Your story reply is still here.`,
        );
      }
      setConversationDrafts((all) => ({ ...all, [id]: { text: question, files: [] } }));
      await askPal(question, post.pal, id, { webResearch: true });
      setConversationDrafts((all) =>
        all[id]?.text === question && !all[id].files.length
          ? { ...all, [id]: { text: "", files: [] } }
          : all,
      );
      try {
        if (readDraft(draftKey) === text) sessionStorage.removeItem(draftKey);
      } catch {
        /* A confirmed exchange shouldn't be sent again. */
      }
      if (active.current) {
        setText("");
        setPaused(true);
        setNotice(`${pal.name}’s reply is saved in Pals.`);
      }
    } catch (e) {
      setError(studioErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (detail)
    return (
      <div className="vi-story-detail">
        <button className="vi-back" onClick={() => setDetail(false)}>
          <ChevronLeft size={18} /> Back to story
        </button>
        {renderPost(post)}
      </div>
    );
  return (
    <div
      className="vi-story"
      onKeyDown={(event) => {
        if (event.target instanceof HTMLInputElement) return;
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
          event.preventDefault();
          go(position + (event.key === "ArrowRight" ? 1 : -1));
        }
      }}
    >
      <div className="vi-story-progress" aria-hidden="true">
        {[0, 1, 2].map((n) => (
          <div key={n}>
            <span
              key={position}
              className={n === frame && !reduceMotion ? "is-current" : ""}
              onAnimationEnd={() => {
                if (running && n === frame) go(position + 1);
              }}
              style={{
                transform: n < frame || (reduceMotion && n === frame) ? "scaleX(1)" : "scaleX(0)",
                animationDuration: `${beatDuration(beat?.line)}s`,
                animationPlayState: running ? "running" : "paused",
              }}
            />
          </div>
        ))}
      </div>
      <div className="vi-story-head">
        <img src={pal.headshot} alt="" />
        <strong>{pal.name}</strong>
        <small>Beat {frame + 1} of 3</small>
        {!reduceMotion && (
          <button
            aria-label={paused ? "Play story" : "Pause story"}
            onClick={() => setPaused(!paused)}
          >
            {paused ? <Play size={18} /> : <Pause size={18} />}
          </button>
        )}
        {"speechSynthesis" in window && "SpeechSynthesisUtterance" in window && (
          <button aria-label={speaking ? "Stop reading" : "Read this beat"} onClick={read}>
            {speaking ? <VolumeX size={20} /> : <Volume2 size={20} />}
          </button>
        )}
      </div>
      <div
        className="vi-story-page"
        data-pal={post.pal}
        style={{ "--pal": pal.color } as CSSProperties}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button || busy) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, t: performance.now() };
          setHeld(true);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setHeld(false);
        }}
        onPointerUp={(event) => {
          if (!drag.current) return;
          const { x, t } = drag.current;
          drag.current = null;
          setHeld(false);
          const delta = event.clientX - x;
          const { left, width } = event.currentTarget.getBoundingClientRect();
          if (Math.abs(delta) > width * 0.22) go(position - frame + (delta < 0 ? 3 : -3));
          else if (Math.abs(delta) < 8 && performance.now() - t < 240)
            go(position + (x - left < width * 0.3 ? -1 : 1));
        }}
      >
        {beat ? (
          <svg viewBox="0 0 100 100" role="img" aria-label={beat.alt}>
            {post.pal === "silas" &&
              Array.from({ length: 11 }, (_, n) => (
                <path
                  key={n}
                  d={`M${n * 10} 0v100M0 ${n * 10}h100`}
                  stroke="var(--pal)"
                  strokeWidth=".2"
                  opacity=".4"
                />
              ))}
            {beat.shapes.map((shape, n) => (
              <polygon
                key={n}
                fill={
                  {
                    paper: "var(--paper)",
                    accent: "var(--pal)",
                    shadow: "#384a5c",
                    highlight: "#fff",
                  }[shape.ink]
                }
                points={shape.points.map(({ x, y }) => `${x},${y}`).join(" ")}
              />
            ))}
          </svg>
        ) : (
          <img draggable={false} src={post.image_url || pal.headshot} alt="" />
        )}
        <p aria-live="polite">{line}</p>
      </div>
      <div className="vi-story-links">
        <button
          aria-label="Previous beat"
          disabled={busy || position === 0}
          onClick={() => go(position - 1)}
        >
          <ChevronLeft size={20} />
        </button>
        <button
          onClick={() => {
            stopReading();
            setDetail(true);
          }}
          disabled={busy}
        >
          Edit post
        </button>
        <Link
          to="/studio/campaigns/$campaignId"
          params={{ campaignId: post.campaign_id }}
          hash={post.id}
        >
          Open campaign <ArrowUpRight size={16} />
        </Link>
        <button aria-label="Next beat" disabled={busy} onClick={() => go(position + 1)}>
          <ChevronRight size={20} />
        </button>
      </div>
      <div className="vi-story-actions">
        <button
          aria-label={post.vote === 1 ? "Unlike story" : "Like story"}
          aria-pressed={post.vote === 1}
          disabled={busy}
          onClick={() => void feedback(post.vote === 1 ? 0 : 1)}
        >
          <Heart size={20} fill={post.vote === 1 ? "currentColor" : "none"} />
        </button>
        <button
          aria-label="Less like this"
          aria-pressed={post.vote === -1}
          disabled={busy}
          onClick={() => void feedback(post.vote === -1 ? 0 : -1)}
        >
          <ThumbsDown size={19} />
        </button>
        <button aria-label="Share post text" disabled={busy} onClick={() => void share()}>
          <Share2 size={19} />
        </button>
        {thread && (
          <Link to="/studio/conversations/$conversationId" params={{ conversationId: thread }}>
            View chat <ArrowUpRight size={16} />
          </Link>
        )}
      </div>
      {(typing || text) && (
        <div className="vi-story-reactions">
          {["😂", "😮", "😍", "😢", "👏", "🔥"].map((glyph) => (
            <button
              key={glyph}
              disabled={busy}
              aria-label={`Like story with ${glyph}`}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => void feedback(1, glyph)}
            >
              {glyph}
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void reply();
        }}
      >
        <input
          aria-label={`Reply to ${pal.name}`}
          placeholder={`Reply to ${pal.name}…`}
          value={text}
          maxLength={2000}
          disabled={busy}
          onChange={(event) => updateDraft(event.target.value)}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
        />
        <button disabled={busy || !!activeReply || !text.trim()} aria-label="Send reply">
          <Send size={18} />
        </button>
      </form>
      <small>Replies use 1 credit, plus 5 if fresh research is needed.</small>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <p role="status">{busy ? activeReply?.progress || "Saving…" : notice}</p>
      )}
    </div>
  );
}
