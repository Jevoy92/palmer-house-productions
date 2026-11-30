import { useEffect, useRef, useState } from "react";
import { useStudio } from "./StudioProvider";
import { StudioResearchProgress } from "./StudioResearchProgress";
import type { WebsiteBrandProfile } from "@/lib/studio-server";

export function StudioOnboardingResearch() {
  const { brand, session, workspace, saveBrand } = useStudio();
  const details = brand?.brand_details as Record<string, unknown> | undefined;
  const pending = details?.onboarding_research as
    | { query: string; requestId: string; status: string }
    | undefined;
  const [profile, setProfile] = useState<WebsiteBrandProfile>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const revision = useRef(brand?.updated_at);
  const request = useRef<Promise<WebsiteBrandProfile> | null>(null);
  useEffect(() => {
    if (!pending || !workspace || !session) return;
    let active = true;
    // Same server-side request key survives refresh, repeated effects, and lost responses.
    request.current ??= fetch("/api/studio/mobile", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        version: 1,
        action: "analyze",
        workspaceId: workspace.id,
        website: pending.query,
        requestId: pending.requestId,
      }),
    }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Your research could not finish.");
      return result.profile;
    });
    request.current
      .then((value) => {
        if (active) setProfile(value);
      })
      .catch((failure) => {
        if (active) setError(failure.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pending, workspace, session]);
  async function finish(useProfile: boolean) {
    setSaving(true);
    setError("");
    try {
      const patch =
        useProfile && profile
          ? {
              business_name: profile.businessName || brand?.business_name,
              description: profile.description,
              primary_audience: profile.primaryAudience,
              industry: profile.industry,
              offers: profile.offers,
              voice_traits: profile.voiceTraits,
              avoid_language: profile.avoidLanguage,
              calls_to_action: profile.callsToAction,
              proof_points: profile.proofPoints,
              platforms: profile.platforms,
              social_links: profile.socialLinks.map((url) => ({ url })),
              website: brand?.website || profile.sources[0]?.url || "",
              colors: {
                primary: profile.visual.primaryColor,
                secondary: profile.visual.secondaryColor,
                accent: profile.visual.accentColor,
              },
              fonts: { primary: profile.visual.primaryFont },
            }
          : {};
      await saveBrand(
        {
          ...patch,
          brand_details: {
            onboarding_research: { ...pending, status: useProfile ? "reviewed" : "skipped" },
            ...(useProfile && profile
              ? {
                  mission: profile.mission,
                  values: profile.values,
                  taglines: profile.taglines,
                  customers: profile.customers,
                  typography: profile.visual.typography,
                  source_references: JSON.stringify(profile.sources),
                  research_notice: profile.notice,
                  research_reviewed_at: new Date().toISOString(),
                }
              : {}),
          },
        },
        revision.current,
      );
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Your draft is still here. Please retry.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="mx-auto max-w-2xl space-y-5 py-6">
      <p className="studio-eyebrow">Kiana is getting to know you</p>
      <h1 className="text-3xl font-bold">Your brand. Coming into focus.</h1>
      {loading && <StudioResearchProgress business={brand?.business_name || "your business"} />}
      {error && (
        <div role="alert" className="rounded-xl bg-spotlight-soft p-4">
          <p>{error}</p>
          <p className="mt-2 text-sm">
            You can continue with the details you entered and finish your kit from Brand Identity
            later.
          </p>
          <button
            className="secondary-action mt-3"
            disabled={saving}
            onClick={() => void finish(false)}
          >
            Continue to my Studio
          </button>
        </div>
      )}
      {profile && (
        <>
          <StudioResearchProgress
            business={profile.businessName}
            complete
            count={
              Object.values(profile).filter((value) => typeof value === "string" && value.trim())
                .length
            }
          />
          <p className="text-sm text-muted-foreground">
            This is your editable first draft. Check it before your Pals use it.
          </p>
          {profile.notice && <p className="text-sm">{profile.notice}</p>}
          {(
            [
              ["businessName", "Business name"],
              ["description", "What you do"],
              ["primaryAudience", "Who you help"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="block text-sm font-semibold">
              {label}
              <textarea
                value={profile[key]}
                onChange={(event) => setProfile({ ...profile, [key]: event.target.value })}
                className="mt-2 block min-h-20 w-full rounded-xl border border-border bg-background p-3"
              />
            </label>
          ))}
          <details>
            <summary className="cursor-pointer font-semibold">
              More of your Brand Identity Kit
            </summary>
            {(
              [
                ["industry", "Industry"],
                ["mission", "Mission"],
                ["values", "Values"],
                ["taglines", "Taglines"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="mt-3 block text-sm">
                {label}
                <textarea
                  value={profile[key]}
                  onChange={(event) => setProfile({ ...profile, [key]: event.target.value })}
                  className="mt-1 block w-full rounded-xl border border-border bg-background p-3"
                />
              </label>
            ))}
            {(
              [
                ["offers", "Offers"],
                ["voiceTraits", "Voice"],
                ["proofPoints", "Proof to check"],
                ["callsToAction", "Calls to action"],
                ["platforms", "Platforms"],
                ["socialLinks", "Social links"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="mt-3 block text-sm">
                {label}
                <textarea
                  value={profile[key].join("\n")}
                  onChange={(event) =>
                    setProfile({
                      ...profile,
                      [key]: event.target.value.split("\n").filter(Boolean),
                    })
                  }
                  className="mt-1 block w-full rounded-xl border border-border bg-background p-3"
                />
              </label>
            ))}
          </details>
          <div>
            <p className="mb-2 text-sm font-semibold">Sources read</p>
            {profile.sources.map((source) => (
              <a
                key={source.url}
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className="mb-2 block text-sm underline"
              >
                {source.title}
              </a>
            ))}
          </div>
          <button
            className="primary-action w-full"
            disabled={saving}
            onClick={() => void finish(true)}
          >
            {saving ? "Saving your kit…" : "Use this Brand Identity Kit"}
          </button>
        </>
      )}
      <button className="secondary-action" disabled={saving} onClick={() => void finish(false)}>
        {loading ? "Continue with the details I entered" : "I’ll finish my kit myself"}
      </button>
    </div>
  );
}
