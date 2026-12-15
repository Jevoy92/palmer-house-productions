import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useStudio } from "./StudioProvider";
import { StudioResearchProgress } from "./StudioResearchProgress";
import { StudioBrandImport } from "./StudioBrandImport";
import {
  brandReady,
  editSetup,
  mergeResearch,
  setupChanges,
  setupInitial,
  setupKey,
  setupKeys,
  setupPending,
  setupLabels,
  setupLists,
  type SetupDraft,
  type SetupField,
} from "@/lib/studio-brand-setup";

export function StudioOnboardingResearch({ onClose }: { onClose: () => void }) {
  const { brand, session, workspace, saveBrand, refresh } = useStudio();
  const navigate = useNavigate();
  const key = setupKey(session!.user.id, workspace!.id);
  const [draft, setDraft] = useState<SetupDraft>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "null");
      if (
        saved?.values &&
        typeof saved.query === "string" &&
        typeof saved.revision === "string" &&
        Array.isArray(saved.edited) &&
        Array.isArray(saved.sources) &&
        Array.isArray(saved.suggested)
      )
        return saved;
    } catch {
      /* Manual setup remains available when storage is blocked. */
    }
    return setupInitial(brand, workspace!.name);
  });
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [job, setJob] = useState<"research" | "save">();
  const stale = draft.revision !== (brand?.updated_at || "");
  const pending = setupPending(brand);
  function update(next: SetupDraft) {
    setDraft(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setWarning("");
    } catch {
      setWarning("This browser can’t store your draft. Keep this page open until you save.");
    }
  }
  function clue(query: string) {
    if (query !== draft.query) update({ ...draft, query, requestId: crypto.randomUUID() });
    setError("");
  }
  async function research() {
    if (job || !workspace || !session) return;
    setJob("research");
    setError("");
    update(draft);
    try {
      const response = await fetch("/api/studio/mobile", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + session.access_token,
        },
        body: JSON.stringify({
          version: 1,
          action: "analyze",
          workspaceId: workspace.id,
          website: draft.query.trim(),
          requestId: draft.requestId,
        }),
        signal: AbortSignal.timeout(180000),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 422) update({ ...draft, requestId: crypto.randomUUID() });
        throw new Error(result.error || "Research couldn’t finish. Please retry.");
      }
      if (!result.profile?.sources?.length || !result.profile?.description?.trim())
        throw new Error("Try a website or city so we can verify the right business.");
      update(mergeResearch(draft, result.profile));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Check your connection and try again.");
    } finally {
      setJob(undefined);
      window.dispatchEvent(new Event("studio:credits-changed"));
    }
  }
  async function finish(save: boolean) {
    if (job || (save && (!brandReady(draft.values) || stale))) return;
    if (!save && !pending) {
      onClose();
      return;
    }
    setJob("save");
    setError("");
    try {
      const stored = await saveBrand(
        save
          ? setupChanges(draft)
          : { brand_details: { onboarding_research: { status: "skipped" } } },
        save ? draft.revision : brand?.updated_at,
      );
      if (save) {
        try {
          localStorage.removeItem(key);
        } catch {
          /* The confirmed version is saved. */
        }
        onClose();
        await navigate({ to: "/studio/ideas" });
      } else {
        if (!stale) update({ ...draft, revision: stored.updated_at });
        onClose();
      }
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Your draft is still here. Please retry.",
      );
      void refresh();
    } finally {
      setJob(undefined);
    }
  }
  function field(name: SetupField) {
    return (
      <label key={name} className="block text-sm font-semibold">
        {setupLabels[name]}
        {setupLists.has(name) && <small className="ml-2 font-normal">One per line</small>}
        <textarea
          rows={name === "description" ? 4 : setupLists.has(name) ? 3 : 1}
          value={draft.values[name] || ""}
          onChange={(e) => update(editSetup(draft, name, e.target.value))}
          className="mt-1.5 block w-full rounded-xl border border-border bg-background p-3 text-base font-normal"
        />
      </label>
    );
  }
  return (
    <section className="mx-auto max-w-2xl space-y-5 py-6">
      <h1 className="text-3xl font-bold tracking-tight">Brand setup</h1>
      <p>
        Start with a public source or enter the details yourself. Review what your Pals will use
        before saving.
      </p>
      <fieldset disabled={!!job} className="min-w-0 space-y-4 rounded-2xl border border-border p-4">
        <label className="block text-sm font-semibold">
          Website, handle or business and city
          <input
            type="text"
            value={draft.query}
            maxLength={500}
            onChange={(e) => clue(e.target.value)}
            className="mt-2 w-full rounded-xl border border-border bg-background p-3 text-base font-normal"
          />
        </label>
        <button
          className="secondary-action"
          type="button"
          onClick={() => void research()}
          disabled={draft.query.trim().length < 3 || draft.query.length > 500}
        >
          Research public sources · 5 credits
        </button>
        <StudioBrandImport
          onClue={clue}
          onDescription={(value) => update(editSetup(draft, "description", value))}
          disabled={!!job}
        />
      </fieldset>
      {job === "research" && (
        <StudioResearchProgress business={draft.values.business_name || draft.query} />
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-spotlight-soft p-4">
          {error}
        </p>
      )}
      {warning && <p role="alert">{warning}</p>}
      {stale && (
        <div role="alert" className="space-y-3">
          <p>
            Brand DNA changed since you opened this draft. Review the latest version with your edits
            before saving.
          </p>
          <button
            className="secondary-action"
            disabled={!!job}
            onClick={() => {
              let next = setupInitial(brand, workspace!.name);
              for (const field of draft.edited)
                next = editSetup(next, field, draft.values[field] || "");
              update({ ...next, query: draft.query, requestId: draft.requestId });
              setError("");
            }}
          >
            Load latest and keep my edits
          </button>
        </div>
      )}
      {draft.notice && <p className="text-sm">{draft.notice}</p>}
      {!!draft.sources.length && (
        <details>
          <summary className="cursor-pointer font-semibold">
            Sources ({draft.sources.length})
          </summary>
          {draft.sources
            .filter((s) => /^https?:\/\//i.test(s.url))
            .map((source) => (
              <a
                key={source.url}
                className="mt-2 block break-words text-sm underline"
                href={source.url}
                target="_blank"
                rel="noreferrer"
              >
                {source.title || source.url}
              </a>
            ))}
        </details>
      )}
      <fieldset disabled={!!job} className="min-w-0 space-y-4">
        {setupKeys.slice(0, 3).map(field)}
        <details>
          <summary className="cursor-pointer font-semibold">More brand details</summary>
          <div className="mt-3 space-y-3">{setupKeys.slice(3).map(field)}</div>
        </details>
        <p className="text-sm text-muted-foreground">
          Your business name and description unlock ideas. Each idea uses 3 credits, artwork costs
          30 and fresh public research costs 5. You choose what to put on your calendar.
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            className="primary-action"
            disabled={!brandReady(draft.values) || stale}
            onClick={() => void finish(true)}
          >
            {job === "save" ? "Saving…" : "Save and see ideas"}
          </button>
          <button className="secondary-action" onClick={() => void finish(false)}>
            Finish later
          </button>
        </div>
      </fieldset>
    </section>
  );
}
