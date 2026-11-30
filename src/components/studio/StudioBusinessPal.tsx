import { useRef, useState } from "react";
import { useStudio } from "./StudioProvider";
import { StudioCreditCost, StudioCreditPanel } from "./StudioCredits";
import { Link } from "@tanstack/react-router";
import { Sparkles, Check, RefreshCw } from "lucide-react";
import { useStudioMotion } from "./studio-motion";
import { useBrandLogo } from "./StudioBrandIdentity";
type Candidate = { storagePath: string; url: string; name: string; description: string };
export function StudioBusinessPal() {
  const { brand, workspace, session, refresh, assets } = useStudio();
  const details = brand?.brand_details as Record<string, unknown> | undefined;
  const existing = details?.business_pal as { name?: string; description?: string } | undefined;
  const [name, setName] = useState(
    existing?.name || `${(brand?.business_name || "My business").slice(0, 45)} Pal`,
  );
  const [description, setDescription] = useState("");
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const version = useRef(brand?.updated_at);
  const request = useRef<{ key: string; id: string } | null>(null);
  const logo = useBrandLogo();
  const { reduceMotion } = useStudioMotion();
  async function api(action: string, extra: Record<string, unknown>) {
    const response = await fetch("/api/studio/mobile", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session?.access_token}`,
      },
      body: JSON.stringify({ version: 1, workspaceId: workspace?.id, action, ...extra }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Your Pal could not be updated.");
    return result;
  }
  async function generate() {
    if (busy) return;
    setBusy(true);
    setMessage("Kiana is shaping your business Pal…");
    try {
      const text =
        description.trim() ||
        `Create a friendly business mascot inspired by ${brand?.business_name}. Dress them for the work described in our Brand Identity, with relevant small accessories.`;
      const key = JSON.stringify([name, text]);
      if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
      const value = await api("businessPal", {
        requestId: request.current.id,
        palDesign: { name, description: text },
      });
      setCandidate(value);
      version.current = brand?.updated_at;
      setMessage("Your new look is ready. Choose it to use it across your Studio.");
      window.dispatchEvent(new Event("studio:credits-changed"));
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!candidate || busy) return;
    setBusy(true);
    try {
      await api("saveBusinessPal", {
        palDesign: {
          name: candidate.name,
          description: candidate.description,
          path: candidate.storagePath,
          expectedUpdatedAt: version.current,
        },
      });
      await refresh();
      setMessage("Your business Pal is saved across your Studio.");
      setCandidate(null);
      request.current = null;
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="vi-business-pal" data-reduced-motion={reduceMotion}>
      <div className="vi-business-pal-copy">
        <small>YOUR OWN CREATIVE COMPANION</small>
        <h2>{existing ? "Give your Pal a new look." : "Meet your business, with personality."}</h2>
        <p>
          {!details?.logo_reference_id && assets.length >= 3
            ? "You have started building your library. Let’s give your business a recognizable face."
            : "Describe your Pal in your own words. Kiana will help shape their look."}
        </p>
        <label>
          Pal name
          <input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {existing ? "What would you like to change?" : "What should your Pal look like?"}
          <textarea
            maxLength={1200}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="A warm renovation expert in a charcoal work apron, with cedar swatches and a small pencil behind one ear…"
          />
        </label>
        <div className="vi-pal-prompts">
          {[
            "Dress them for my business",
            "Add an accessory from my work",
            "Make their colors match my brand",
          ].map((text) => (
            <button key={text} onClick={() => setDescription(text)}>
              {text}
            </button>
          ))}
        </div>
        <StudioCreditCost operation="avatar" />
        <button
          className="vi-primary"
          disabled={busy || !name.trim() || !brand}
          onClick={() => void generate()}
        >
          {busy ? <RefreshCw size={16} /> : <Sparkles size={16} />}{" "}
          {busy ? "Creating your Pal…" : candidate ? "Try this direction" : "Generate a preview"}
        </button>
        <p role="status">{message}</p>
      </div>
      <div className="vi-business-pal-preview">
        {candidate?.url || logo ? (
          <img
            className="vi-living-portrait"
            src={candidate?.url || logo || ""}
            alt={candidate?.name || existing?.name || "Your current identity"}
          />
        ) : (
          <div className="vi-pal-silhouette">
            <Sparkles size={46} />
            <span>Your Pal starts here</span>
          </div>
        )}
        <strong>{candidate?.name || existing?.name || "Your business Pal"}</strong>
        <p>
          {candidate
            ? "New look · not selected yet"
            : "Your selected identity stays until you change it."}
        </p>
        {candidate && (
          <button className="vi-primary" disabled={busy} onClick={() => void save()}>
            <Check size={16} />
            Use this Pal
          </button>
        )}
      </div>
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
