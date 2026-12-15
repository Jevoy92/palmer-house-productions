import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Sparkles, Plus } from "lucide-react";
import { useStudio } from "./StudioProvider";
import { StudioCreditPanel } from "./StudioCredits";
import { StudioAdditionalPal, StudioCustomPal } from "./StudioCustomPal";
import { savedPal } from "@/lib/studio-pal-editor";
import { useBrandLogo } from "./StudioBrandIdentity";

export function StudioBusinessPal() {
  const { brand, workspace, customPals, user } = useStudio();
  const [editor, setEditor] = useState<"your" | "additional" | null>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const saved = savedPal(workspace?.id || "", brand?.updated_at || "", brand?.brand_details);
  const profile = customPals.find((item) => item.id === saved.profileId);
  const logo = useBrandLogo();
  const portrait = profile?.avatar_url || (saved.draft.path && logo);
  return (
    <section className="vi-business-pal your-pal-summary">
      <div className="vi-business-pal-copy">
        <small>YOUR PAL</small>
        <h2>{saved.draft.path ? saved.draft.name : "Create your own Pal"}</h2>
        <p>
          Choose a look, color and personality. Your Pal can use your Brand Identity, saved memories
          and relevant conversations in this workspace.
        </p>
        <button
          type="button"
          ref={edit}
          className="primary-action"
          onClick={() => setEditor("your")}
        >
          <Sparkles size={16} />
          {saved.draft.path ? "Edit Your Pal" : "Create Your Pal"}
        </button>
        <button
          type="button"
          ref={add}
          className="secondary-action"
          onClick={() => setEditor("additional")}
        >
          <Plus size={16} /> Create a separate Pal
        </button>
      </div>
      <div className="vi-business-pal-preview" style={{ borderColor: saved.draft.color }}>
        {portrait ? (
          <img src={portrait} alt={saved.draft.name} />
        ) : (
          <Sparkles size={48} aria-hidden />
        )}
      </div>
      <StudioCustomPal
        open={editor === "your"}
        onClose={() => setEditor(null)}
        returnFocusTo={edit}
      />
      <StudioAdditionalPal
        key={`${user?.id}:${workspace?.id}`}
        open={editor === "additional"}
        onClose={() => setEditor(null)}
        returnFocusTo={add}
      />
    </section>
  );
}
export function StudioSettingsOverview() {
  return (
    <>
      <div className="vi-settings-intro">
        <h1>Your workspace</h1>
        <p>Your identity, your creative crew and everything that keeps your Studio running.</p>
        <div className="vi-settings-links">
          <Link to="/studio/brand">Brand Identity</Link>
          <Link to="/studio/settings" hash="memory">
            Shared memory
          </Link>
          <Link to="/studio/billing">Membership & billing</Link>
          <Link to="/studio/calendar">Content rhythm</Link>
        </div>
      </div>
      <StudioCreditPanel compact />
      <StudioBusinessPal />
    </>
  );
}
