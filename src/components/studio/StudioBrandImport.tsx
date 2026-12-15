import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { readBrandFile, supportsBrandPhoto } from "@/lib/studio-brand-import";

type Props = {
  onClue: (text: string) => void;
  onDescription: (text: string) => void;
  disabled?: boolean;
};

export function StudioBrandImport({ onClue, onDescription, disabled }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [review, setReview] = useState<Awaited<ReturnType<typeof readBrandFile>>>();
  useEffect(() => {
    setPhotos(supportsBrandPhoto());
  }, []);
  async function read(file: File) {
    setError("");
    setNotice("");
    setReview(undefined);
    setBusy(true);
    try {
      setReview(await readBrandFile(file));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Try a different file.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={disabled || busy} className="min-w-0 space-y-3 text-sm">
      <input
        type="file"
        hidden
        ref={picker}
        aria-label="Choose a brand document"
        accept={photos ? ".pdf,.txt,.md,.jpg,.jpeg,.png,.webp" : ".pdf,.txt,.md"}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void read(file);
        }}
      />
      <button type="button" className="secondary-action" onClick={() => picker.current?.click()}>
        <FileText size={16} />
        {busy ? "Reading on this device…" : photos ? "Read a document or photo" : "Read a document"}
      </button>
      <p className="text-xs text-muted-foreground">
        PDF (up to 12 pages), TXT{photos ? ", Markdown or photo" : " or Markdown"} up to 12 MB. Your
        file stays on this device. Choose what to add to your draft.
      </p>
      {error && <p role="alert">{error}</p>}
      {review && (
        <div className="space-y-3 rounded-xl border border-border bg-background p-4">
          {review.clue && (
            <button
              type="button"
              className="secondary-action max-w-full break-all"
              onClick={() => {
                onClue(review.clue);
                setNotice("Website added to your draft.");
              }}
            >
              Use {review.clue} for research
            </button>
          )}
          <label className="block font-semibold">
            Review the first 1,500 characters
            <textarea
              className="mt-2 w-full rounded-lg border border-border bg-background p-3 font-normal"
              rows={5}
              maxLength={1500}
              value={review.description}
              onChange={(event) => setReview({ ...review, description: event.target.value })}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Remove any private details before adding this text.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="secondary-action"
              disabled={!review.description.trim()}
              onClick={() => {
                onDescription(review.description.trim());
                setNotice("Description added to your draft.");
              }}
            >
              Use as description
            </button>
            <button type="button" className="px-2 underline" onClick={() => setReview(undefined)}>
              Dismiss
            </button>
          </div>
          {notice && <p role="status">{notice}</p>}
        </div>
      )}
    </fieldset>
  );
}
