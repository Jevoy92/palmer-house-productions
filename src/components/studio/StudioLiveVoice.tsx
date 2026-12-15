import { studioVoiceTurnDecision } from "@/lib/studio-creative-tools";
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Mic, MicOff, PhoneOff, Volume2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { startRecording, type Recorder } from "@/lib/audio-wav";
import { palDirectory, type PalProfile } from "@/lib/pal-directory";
import type { PalName } from "@/lib/studio-model";
import { studioErrorMessage } from "@/lib/studio-error-message";
import { useStudio, type ConversationIntake } from "./StudioProvider";

type Pending = { file: File; id: string; intake?: ConversationIntake };
type VoiceProps = { pal: PalName; disabled?: boolean; profileId?: string; guide?: PalProfile };
export function StudioLiveVoice(props: VoiceProps) {
  const { workspace } = useStudio();
  return <VoiceConversation key={`${workspace?.id}:${props.profileId || props.pal}`} {...props} />;
}
function VoiceConversation({ pal, disabled, profileId, guide }: VoiceProps) {
  const { startConversation, askPal, uploadConversationFile, setConversationDrafts } = useStudio();
  const [open, setOpen] = useState(false);
  const [thread, setThread] = useState<string | null>(null);
  const threadRef = useRef<string | null>(null);
  const [phase, setPhase] = useState("Ready when you are");
  const [status, setStatus] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [download, setDownload] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const running = useRef(false);
  const mounted = useRef(true);
  const working = useRef(false);
  const recorder = useRef<Recorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const waiting = useRef<Pending | null>(null);
  const person = guide || palDirectory[pal];
  function clearRecorder() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    recorder.current?.cancel();
    recorder.current = null;
    setListening(false);
    setLevel(0);
  }
  function silence() {
    if (utterance.current) {
      utterance.current.onend = null;
      utterance.current.onerror = null;
      utterance.current = null;
      window.speechSynthesis?.cancel();
    }
    setSpeaking(false);
  }
  function end() {
    running.current = false;
    clearRecorder();
    silence();
    setPhase("Conversation ended");
    setStatus(
      working.current
        ? "The request already sent will finish saving. No new turn will start."
        : "Completed exchanges stay in your Pal conversation. Unsent microphone audio was discarded.",
    );
  }
  useEffect(() => {
    mounted.current = true;
    const hidden = () => {
      if (document.hidden) end();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      mounted.current = false;
      running.current = false;
      if (timer.current) clearInterval(timer.current);
      recorder.current?.cancel();
      if (utterance.current) {
        utterance.current.onend = null;
        utterance.current.onerror = null;
        window.speechSynthesis?.cancel();
      }
      document.removeEventListener("visibilitychange", hidden);
    };
    // The component is keyed by workspace and Pal; no recording survives either changing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!pending) {
      setDownload(null);
      return;
    }
    const url = URL.createObjectURL(pending.file);
    setDownload(url);
    return () => URL.revokeObjectURL(url);
  }, [pending]);
  async function listen() {
    if (!mounted.current || !running.current || working.current) return;
    setError("");
    setPhase("Opening microphone…");
    try {
      const audio = await startRecording();
      if (!running.current || !mounted.current) {
        audio.cancel();
        return;
      }
      recorder.current = audio;
      setListening(true);
      setPhase("Listening");
      setStatus("Speak naturally. I’ll reply after a short pause.");
      let heard = false;
      let lastSpeech = Date.now();
      timer.current = setInterval(() => {
        const volume = audio.level();
        setLevel(volume);
        if (volume > 0.045) {
          heard = true;
          lastSpeech = Date.now();
        }
        const decision = studioVoiceTurnDecision(
          audio.duration(),
          heard,
          (Date.now() - lastSpeech) / 1000,
        );
        if (decision === "send") void submit();
        else if (decision === "pause") {
          clearRecorder();
          setPhase("Microphone paused");
          setStatus("No speech detected. No transcription requested. Resume when you’re ready.");
        }
      }, 100);
    } catch (error) {
      if (mounted.current) {
        setError(
          studioErrorMessage(
            error,
            "Microphone access is unavailable. Allow it in browser settings, or use text chat.",
          ),
        );
        setPhase("Microphone paused");
      }
    }
  }
  async function begin() {
    if (working.current) return;
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setError("This browser can’t speak replies. Use text chat or the iPhone app.");
      return;
    }
    running.current = true;
    setError("");
    try {
      if (!threadRef.current) {
        working.current = true;
        setBusy(true);
        const id = await startConversation(pal, undefined, profileId);
        if (!mounted.current) return;
        threadRef.current = id;
        setThread(id);
      }
      working.current = false;
      setBusy(false);
      if (waiting.current) await process(waiting.current);
      else await listen();
    } catch (error) {
      if (mounted.current) setError(studioErrorMessage(error));
      running.current = false;
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function submit() {
    const audio = recorder.current;
    if (!audio || working.current || audio.duration() < 1) return;
    recorder.current = null;
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setListening(false);
    setLevel(0);
    const value = {
      file: new File([await audio.stop()], "voice.wav", { type: "audio/wav" }),
      id: crypto.randomUUID(),
    };
    if (!mounted.current) return;
    waiting.current = value;
    setPending(value);
    await process(value);
  }
  async function process(value: Pending) {
    const id = threadRef.current;
    if (!id || working.current) return;
    working.current = true;
    setBusy(true);
    setPhase("Your Pal is working");
    setError("");
    try {
      setStatus("Transcribing your words…");
      const intake =
        value.intake ||
        (await uploadConversationFile(value.file, {
          conversationId: id,
          kind: "voice",
          requestId: value.id,
        }));
      if (!mounted.current) return;
      value = { ...value, intake };
      waiting.current = value;
      setPending(value);
      setQuestion(intake.text);
      setConversationDrafts((all) =>
        all[id]?.files.includes(intake)
          ? all
          : {
              ...all,
              [id]: {
                text: [all[id]?.text, intake.text].filter(Boolean).join("\n\n"),
                files: [...(all[id]?.files || []), intake],
              },
            },
      );
      if (!intake.text.trim())
        throw new Error(
          "No clear speech was found. Keep your recording and try again in a quieter spot.",
        );
      if (!running.current) {
        setStatus("Your transcript is saved as a draft. Open the conversation to continue.");
        return;
      }
      setStatus("Thinking it through and checking the web when useful…");
      const result = await askPal(intake.text, pal, id, {
        webResearch: true,
        voicePath: intake.attachment.storage_path,
        onProgress: (text) => {
          if (mounted.current) setStatus(text);
        },
      });
      if (!mounted.current) return;
      setAnswer(result.reply);
      setConversationDrafts((all) => {
        const draft = all[id];
        if (!draft || !draft.files.includes(intake)) return all;
        const text = draft.text.endsWith(intake.text)
          ? draft.text.slice(0, -intake.text.length).trimEnd()
          : draft.text;
        return { ...all, [id]: { text, files: draft.files.filter((file) => file !== intake) } };
      });
      waiting.current = null;
      setPending(null);
      if (running.current) {
        const spoken = new SpeechSynthesisUtterance(result.reply);
        utterance.current = spoken;
        spoken.lang = navigator.language;
        setSpeaking(true);
        setPhase("Speaking");
        setStatus("Interrupt whenever you want to add a thought.");
        spoken.onend = () => {
          utterance.current = null;
          setSpeaking(false);
          if (running.current && mounted.current) void listen();
        };
        spoken.onerror = () => {
          utterance.current = null;
          if (mounted.current) {
            setSpeaking(false);
            setPhase("Microphone paused");
            setError(
              "Your reply is saved, but browser speech didn’t play. Read it below, then resume.",
            );
          }
        };
        window.speechSynthesis.speak(spoken);
      } else {
        setPhase("Conversation ended");
        setStatus("Saved in your Pal conversation.");
      }
    } catch (error) {
      if (mounted.current) {
        setError(studioErrorMessage(error));
        setPhase("Microphone paused");
      }
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="studio-chat-icon"
        aria-label={`Talk out loud with ${person.name}`}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Mic size={18} />
      </button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!value) end();
          setOpen(value);
        }}
      >
        <DialogContent className="studio-tool-dialog max-h-[90dvh] max-w-lg overflow-y-auto">
          <DialogTitle>Talk with {person.name}</DialogTitle>
          <p className="text-xs font-semibold uppercase tracking-widest text-primary">
            AI voice conversation
          </p>
          <div className="my-6 flex flex-col items-center gap-5">
            <div
              className="flex h-56 w-56 items-center justify-center rounded-full bg-primary/10"
              style={{ boxShadow: `0 0 0 ${Math.min(level * 30, 12)}px ${person.color}20` }}
            >
              <img src={person.headshot} alt={person.name} className="h-40 w-40 rounded-full" />
            </div>
            <h3 className="text-xl font-semibold">{phase}</h3>
            <p role="status" className="text-center text-sm text-muted-foreground">
              {status || "A little room to think out loud."}
            </p>
          </div>
          <p className="rounded-xl bg-muted p-4 text-sm">
            2 credits per started minute of each recorded turn + 1 per reply. Useful web research
            adds 5 when used. Replies use your browser’s voice; audio and transcripts save to this
            business’s conversation.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            {listening ? (
              <>
                <Button onClick={() => void submit()} disabled={busy}>
                  I’m done speaking
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    clearRecorder();
                    setPhase("Microphone paused");
                  }}
                >
                  <MicOff size={16} /> Pause mic
                </Button>
              </>
            ) : speaking ? (
              <Button
                onClick={() => {
                  silence();
                  void listen();
                }}
              >
                <Volume2 size={16} /> Interrupt
              </Button>
            ) : (
              <Button onClick={() => void begin()} disabled={busy}>
                {busy
                  ? "Working…"
                  : pending
                    ? "Retry saved turn"
                    : thread
                      ? "Resume"
                      : "Start talking"}
              </Button>
            )}
            {thread && (
              <Button variant="destructive" onClick={end}>
                <PhoneOff size={16} /> End
              </Button>
            )}
          </div>
          {question && (
            <div className="rounded-2xl bg-muted p-4">
              <p className="mb-2 text-xs font-bold text-muted-foreground">YOU</p>
              <p>{question}</p>
            </div>
          )}
          {answer && (
            <div className="rounded-2xl bg-primary/10 p-4">
              <p className="mb-2 text-xs font-bold text-primary">{person.name.toUpperCase()}</p>
              <p className="whitespace-pre-wrap">{answer}</p>
            </div>
          )}
          {error && (
            <div role="alert" className="rounded-xl bg-destructive/10 p-4 text-sm">
              {error}
              <p className="mt-2">
                Retry this saved turn, or return to your conversation. No new turn starts
                automatically after a failure.
              </p>
            </div>
          )}
          {download && (
            <a
              href={download}
              download="studio-voice-draft.wav"
              className="text-sm text-primary underline"
            >
              Keep a copy of this unfinished recording
            </a>
          )}
          {thread && (
            <Link
              to="/studio/conversations/$conversationId"
              params={{ conversationId: thread }}
              onClick={() => {
                end();
                setOpen(false);
              }}
              className="text-center text-sm text-primary"
            >
              Open conversation & create a brief
            </Link>
          )}
          <p className="text-xs text-muted-foreground">
            End stops the microphone and speech. A request already sent finishes saving; no new paid
            turn starts. Opening another tab pauses the conversation.
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
