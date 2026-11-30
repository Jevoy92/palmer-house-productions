import { useEffect, useState, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronDown, Upload, ArrowRight } from "lucide-react";
import { useStudio } from "./StudioProvider";
export function useBrandLogo(onlyLogo = false) {
  const { session, workspace, brand } = useStudio();
  const [url, setURL] = useState<string | null>(null);
  const token = session?.access_token;
  const wid = workspace?.id;
  useEffect(() => {
    let live = true;
    setURL(null);
    async function load() {
      if (!wid || !token) return;
      const form = new FormData();
      form.set("workspaceId", wid);
      form.set("action", "read");
      if (onlyLogo) form.set("onlyLogo", "true");
      const r = await fetch("/api/studio/brand-logo", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (r.ok) {
        const value = await r.json();
        if (live) setURL(value.url);
      }
    }
    void load().catch(() => {});
    const timer = setInterval(() => void load().catch(() => {}), 1200000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [wid, token, brand?.updated_at, onlyLogo]);
  return url;
}
export function StudioBrandBadge({ onClick }: { onClick?: () => void }) {
  const { brand, workspace } = useStudio();
  const logo = useBrandLogo();
  const name = brand?.business_name || workspace?.name || "Your Studio";
  const initials = name
    .split(/\s|&/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();
  return (
    <Link
      to="/studio/settings"
      onClick={onClick}
      className="vi-brand-badge"
      aria-label={`Open ${name} workspace settings`}
    >
      <span>{logo ? <img src={logo} alt="" /> : initials}</span>
      <strong>
        {name}
        <small>Workspace settings</small>
      </strong>
      <ChevronDown size={14} />
    </Link>
  );
}
export function StudioBrandIdentity() {
  const { workspace, session, brand, refresh } = useStudio();
  const logo = useBrandLogo(true);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const name = brand?.business_name || workspace?.name || "Your Studio";
  const initials = name
    .split(/\s|&/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();
  async function upload(file?: File) {
    if (!file || !workspace || !session || !brand) return;
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 2 * 1024 * 1024
    ) {
      setMessage("Choose a PNG, JPG or WebP under 2 MB.");
      return;
    }
    setBusy(true);
    setMessage("Uploading your brand logo…");
    try {
      const form = new FormData();
      form.set("workspaceId", workspace.id);
      form.set("expectedUpdatedAt", brand.updated_at);
      form.set("file", file);
      const r = await fetch("/api/studio/brand-logo", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: form,
      });
      const result = await r.json();
      if (!r.ok) throw new Error(result.error || "Your logo could not be uploaded.");
      await refresh();
      setMessage("Your logo is saved for this workspace and available to your Pals.");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <section className="vi-brand-identity">
      <div>
        <small>MAKE IT FEEL LIKE YOU</small>
        <h2>Your brand, coming into focus.</h2>
        <p>A logo. Your voice. Your point of view.</p>
      </div>
      <div className="vi-logo-editor">
        <span className="vi-logo-preview">
          {logo ? <img src={logo} alt={`${name} logo`} /> : initials}
        </span>
        <div>
          <strong>{logo ? "Your brand mark" : "Start with your mark"}</strong>
          <p>We use your initials until you add a logo.</p>
          <button
            disabled={busy || !brand}
            className="secondary-action"
            onClick={() => input.current?.click()}
          >
            <Upload size={15} />
            {logo ? "Replace logo" : "Upload your logo"}
          </button>
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => void upload(e.target.files?.[0])}
          />
        </div>
      </div>
      <p className="vi-logo-note">
        Your logo becomes a visual reference for new image generations. Keep the original for exact
        final placement; AI may alter fine lettering. Existing artwork stays unchanged.
      </p>
      <div className="vi-brand-links">
        <Link to="/studio/brand">
          Colors, voice & references <ArrowRight size={15} />
        </Link>
        <Link to="/studio/settings" hash="memory">
          What your Pals know <ArrowRight size={15} />
        </Link>
      </div>
      <p role="status">{message}</p>
    </section>
  );
}
