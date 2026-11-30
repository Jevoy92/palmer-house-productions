import { StudioCreditCost } from "./StudioCredits";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  AtSign,
  CalendarDays,
  Check,
  ChevronDown,
  CircleHelp,
  Clipboard,
  Copy,
  Facebook,
  FileStack,
  Heart,
  Image as ImageIcon,
  Instagram,
  Linkedin,
  LoaderCircle,
  Link2,
  MessageCircle,
  Music2,
  Play,
  RefreshCw,
  Save,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  Type,
  Upload,
  WandSparkles,
  Youtube,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import clara from "@/assets/pal-headshots/clara.png";
import kiana from "@/assets/pal-headshots/kiana.png";
import ryder from "@/assets/pal-headshots/ryder.png";
import samira from "@/assets/pal-headshots/samira.png";
import { AssetIllustration } from "./AssetIllustration";
import {
  contentPlatforms,
  studioGoals,
  type ContentDirection,
  type ContentPlatform,
  type ContentSourceAnalysis,
  type PlatformPost,
} from "@/lib/studio-model";
import { celebrate } from "./Celebrate";
import { useStudio } from "./StudioProvider";
import { CarouselGraphicBuilder } from "./CarouselGraphicBuilder";
import { useStudioMotion } from "./studio-motion";

const CampaignMotionPreview = lazy(() =>
  import("./CampaignMotionPreview").then((module) => ({ default: module.CampaignMotionPreview })),
);

const platformMeta: Record<
  ContentPlatform,
  { label: string; icon: typeof Youtube; color: string; formats: string }
> = {
  youtube: {
    label: "YouTube",
    icon: Youtube,
    color: "#ff0033",
    formats: "Video · Short · Community poll",
  },
  instagram: {
    label: "Instagram",
    icon: Instagram,
    color: "#c13584",
    formats: "Reel · Story · Carousel · Poll · Quiz",
  },
  tiktok: {
    label: "TikTok",
    icon: Music2,
    color: "#111111",
    formats: "Short · Q&A · Reply · Stitch · Duet",
  },
  linkedin: {
    label: "LinkedIn",
    icon: Linkedin,
    color: "#0a66c2",
    formats: "Post · Document · Poll · Newsletter",
  },
  facebook: {
    label: "Facebook",
    icon: Facebook,
    color: "#1877f2",
    formats: "Post · Story · Poll · Live · Event",
  },
  threads: {
    label: "Threads",
    icon: AtSign,
    color: "#111111",
    formats: "Post · Thread · Quote · Question",
  },
};

const laneMeta = {
  spotlight: {
    color: "var(--spotlight)",
    soft: "var(--spotlight-soft)",
    coach: kiana,
    name: "Kiana",
  },
  reel: { color: "var(--reel)", soft: "var(--reel-soft)", coach: ryder, name: "Ryder" },
  evergreen: {
    color: "var(--evergreen)",
    soft: "var(--evergreen-soft)",
    coach: clara,
    name: "Clara",
  },
  system: { color: "var(--system)", soft: "var(--system-soft)", coach: samira, name: "Samira" },
} as const;

const ideaStarters = [
  "Turn the question customers ask before buying into a campaign",
  "Explain why our process is different without sounding salesy",
  "Build a month of content around one customer success story",
  "Turn repeated onboarding questions into reusable videos",
];

function tomorrowAtTen() {
  const date = new Date(Date.now() + 86_400_000);
  date.setHours(10, 0, 0, 0);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("That image could not be read."));
    reader.readAsDataURL(file);
  });
}

export function ContentEngine() {
  const navigate = useNavigate();
  const {
    brand,
    campaigns,
    assets,
    campaignOutputs,
    analyzeSource,
    busy,
    createIdea,
    suggestDirections,
    createCampaign,
    updateAsset,
    createCalendarItem,
    uploadIdeaSource,
  } = useStudio();
  const { reduceMotion: reduce, enter, exit, transition, fadeTransition } = useStudioMotion();
  const [stage, setStage] = useState<"idea" | "directions" | "results">("idea");
  const initialIdea = useLocation({
    select: (location) => {
      const value = (location.search as { idea?: unknown }).idea;
      return typeof value === "string" ? value.slice(0, 5000) : "";
    },
  });
  const [idea, setIdea] = useState(initialIdea);
  const [sourceMode, setSourceMode] = useState<"text" | "link" | "image">("text");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceContext, setSourceContext] = useState("");
  const [sourceImage, setSourceImage] = useState<File | null>(null);
  const [sourceImagePreview, setSourceImagePreview] = useState("");
  const [sourceAnalysis, setSourceAnalysis] = useState<ContentSourceAnalysis | null>(null);
  const [goal, setGoal] = useState<(typeof studioGoals)[number]>(studioGoals[0]);
  const [audience, setAudience] = useState(
    brand?.primary_audience || "The people you want to reach",
  );
  const [offer, setOffer] = useState(
    Array.isArray(brand?.offers) && typeof brand.offers[0] === "string" ? brand.offers[0] : "",
  );
  const [directions, setDirections] = useState<ContentDirection[]>([]);
  const [selectedDirection, setSelectedDirection] = useState<ContentDirection | null>(null);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [platform, setPlatform] = useState<ContentPlatform>("youtube");
  const [selectedPostId, setSelectedPostId] = useState("");
  const [drafts, setDrafts] = useState<Record<string, PlatformPost>>({});
  const [mobilePane, setMobilePane] = useState<"edit" | "preview">("edit");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [publishAt, setPublishAt] = useState(tomorrowAtTen);
  const [running, setRunning] = useState<null | "directions" | "campaign" | "source">(null);

  const output = campaignId ? campaignOutputs[campaignId] : null;
  const platformPosts = useMemo(() => output?.platformPosts || [], [output]);
  const matchingPosts = platformPosts.filter((post) => post.platform === platform);
  const selectedPost = drafts[selectedPostId] || matchingPosts[0] || null;
  const coach = laneMeta[selectedDirection?.lane || output?.primaryLane || "evergreen"];
  const activeAsset = assets.find((asset) => {
    if (asset.campaign_id !== campaignId || asset.kind !== "platform_post") return false;
    const metadata = asset.metadata as Record<string, unknown> | null;
    return metadata?.id === selectedPost?.id;
  });

  useEffect(() => {
    if (!platformPosts.length) return;
    const next = Object.fromEntries(platformPosts.map((post) => [post.id, post]));
    setDrafts(next);
    const first = platformPosts[0];
    setPlatform(first.platform);
    setSelectedPostId(first.id);
  }, [platformPosts]);

  useEffect(() => {
    const first = platformPosts.find((post) => post.platform === platform);
    if (first) setSelectedPostId(first.id);
  }, [platform, platformPosts]);

  useEffect(
    () => () => {
      if (sourceImagePreview.startsWith("blob:")) URL.revokeObjectURL(sourceImagePreview);
    },
    [sourceImagePreview],
  );

  async function findDirections() {
    if (idea.trim().length < 8) {
      toast.error("Give the engine one real idea to work with.");
      return;
    }
    if (idea.trim().length > 1200) {
      toast.error("Keep this idea to 1,200 characters before finding directions.");
      return;
    }
    setRunning("directions");
    try {
      const result = await suggestDirections({ idea: idea.trim(), goal, audience });
      setDirections(result);
      setSelectedDirection(result[0]);
      setStage("directions");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The directions could not be created.");
    } finally {
      setRunning(null);
    }
  }

  async function analyzeExternalSource() {
    if (sourceMode === "link") {
      try {
        new URL(sourceUrl);
      } catch {
        toast.error("Add a complete public link, including https://.");
        return;
      }
    }
    if (sourceMode === "image" && !sourceImage) {
      toast.error("Choose a JPEG, PNG, or WebP image first.");
      return;
    }
    try {
      let sourceDataUrl: string | undefined;
      let sourceMediaPath: string | undefined;
      if (sourceImage) {
        if (!/^image\/(jpeg|png|webp)$/.test(sourceImage.type))
          throw new Error("Use a JPEG, PNG, or WebP image.");
        if (sourceImage.size > 5_000_000) throw new Error("Keep the image under 5 MB.");
        sourceDataUrl = await fileToDataUrl(sourceImage);
      }
      const analysis = await analyzeSource({
        sourceType: sourceMode as "link" | "image",
        sourceUrl: sourceMode === "link" ? sourceUrl : undefined,
        sourceDataUrl,
        context: sourceContext,
      });
      if (sourceImage) sourceMediaPath = await uploadIdeaSource(sourceImage);
      setSourceAnalysis(analysis);
      setIdea(
        `${analysis.suggestedIdea}\n\nBusiness problem: ${analysis.businessProblem}\nAudience decision: ${analysis.audienceDecision}`,
      );
      await createIdea({
        body: analysis.suggestedIdea,
        sourceType: sourceMode,
        sourceUrl: sourceMode === "link" ? sourceUrl : undefined,
        sourceMediaPath,
        lane: analysis.lane,
        businessProblem: analysis.businessProblem,
      });
      toast.success("Source read. The useful campaign angle is ready to shape.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That source could not be analyzed.");
    }
  }

  async function buildCampaign() {
    if (!selectedDirection) return;
    setRunning("campaign");
    try {
      const id = await createCampaign({
        title: selectedDirection.title,
        goal,
        topic: `${idea}\n\nStrategic direction: ${selectedDirection.angle}`,
        offer,
        audience,
        anchorFormat: "authority_video",
        depth: "strategic",
      });
      setCampaignId(id);
      setStage("results");
      toast.success("Your platform-native campaign is ready.");
      celebrate({
        title: "Campaign built.",
        detail: `${selectedDirection.title} is ready across every platform.`,
        colors: ["#3d1a66", "#e8720c", "#5b8a2d", "#0a9b8f"],
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The campaign could not be created.");
    } finally {
      setRunning(null);
    }
  }

  function updatePost(values: Partial<PlatformPost>) {
    if (!selectedPost) return;
    setDrafts((current) => ({
      ...current,
      [selectedPost.id]: { ...selectedPost, ...values },
    }));
  }

  async function savePost() {
    if (!selectedPost || !activeAsset) {
      toast.success("Your edits are saved in this working session.");
      return;
    }
    try {
      await updateAsset(activeAsset.id, {
        title: selectedPost.title,
        content: selectedPost.body,
        metadata: selectedPost,
      });
      toast.success(`${platformMeta[selectedPost.platform].label} post saved.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The post could not be saved.");
    }
  }

  async function schedulePost() {
    if (!selectedPost) return;
    try {
      await createCalendarItem({
        campaignId: campaignId || undefined,
        assetId: activeAsset?.id,
        title: selectedPost.title,
        channel: platformMeta[selectedPost.platform].label,
        publishAt: new Date(publishAt).toISOString(),
        notes: `${selectedPost.nativeFeature}\n${selectedPost.publishNotes}`,
      });
      toast.success("Post added to the content calendar.");
      celebrate({
        title: "On the calendar.",
        detail: "The work now has a date.",
        colors: ["#5b8a2d", "#0a9b8f"],
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The post could not be scheduled.");
    }
  }

  function loadCampaign(id: string) {
    if (!campaignOutputs[id]) {
      void navigate({ to: "/studio/campaigns/$campaignId", params: { campaignId: id } });
      return;
    }
    setCampaignId(id);
    setStage("results");
    setHistoryOpen(false);
  }

  return (
    <div className="mx-auto max-w-[96rem]">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-[-.05em] sm:text-4xl">Content Engine</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            Start with the problem. Build one campaign. Shape every post for the platform where it
            will live.
          </p>
        </div>
        <div className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto">
          <Link
            to="/studio/brand"
            className="secondary-action min-w-0 gap-1.5 px-2 text-xs sm:px-3"
          >
            <FileStack className="size-4" /> Brand Vault
          </Link>
          <button
            onClick={() => setHistoryOpen((value) => !value)}
            aria-expanded={historyOpen}
            aria-controls="content-engine-history"
            className="secondary-action min-w-0 gap-1.5 px-2 text-xs sm:px-3"
          >
            <RefreshCw className="size-4" /> History
          </button>
          <Link
            to="/studio/work"
            search={{ tab: "calendar" }}
            className="secondary-action min-w-0 gap-1.5 px-2 text-xs sm:px-3"
          >
            <CalendarDays className="size-4" /> Calendar
          </Link>
        </div>
      </header>

      <AnimatePresence>
        {historyOpen && (
          <motion.section
            id="content-engine-history"
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={fadeTransition}
            className="overflow-hidden border-b border-border"
          >
            <div className="flex gap-3 overflow-x-auto py-4">
              {campaigns.length ? (
                campaigns.slice(0, 12).map((campaign) => (
                  <button
                    key={campaign.id}
                    onClick={() => loadCampaign(campaign.id)}
                    className="min-h-20 min-w-64 rounded-2xl border border-border bg-white p-4 text-left transition hover:border-spotlight"
                  >
                    <span className="font-mono text-[8px] uppercase tracking-[.15em] text-muted-foreground">
                      {campaign.status} · {new Date(campaign.created_at).toLocaleDateString()}
                    </span>
                    <span className="mt-2 block line-clamp-2 text-sm font-bold">
                      {campaign.title}
                    </span>
                  </button>
                ))
              ) : (
                <p className="py-5 text-sm text-muted-foreground">
                  Your completed campaigns will appear here.
                </p>
              )}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <details className="group mt-3 rounded-xl border border-border bg-mist">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-xs font-semibold [&::-webkit-details-marker]:hidden">
          <ShieldCheck className="size-4 shrink-0 text-evergreen" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">
            {!brand?.industry?.trim() || !brand?.description?.trim()
              ? "Add your business context"
              : `Brand DNA connected${brand.business_name ? ` · ${brand.business_name}` : ""}`}
          </span>
          <ChevronDown
            className="size-4 shrink-0 transition-transform motion-reduce:transition-none group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="border-t border-border px-4 pb-4 pt-3">
          {!brand?.industry?.trim() || !brand?.description?.trim() ? (
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
              Add your category and a short description of what you offer, so campaigns sound like
              your business instead of a generic brand. A website is optional.
            </p>
          ) : (
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {[
                brand.business_name,
                brand.industry,
                brand.primary_audience,
                Array.isArray(brand.offers) && typeof brand.offers[0] === "string"
                  ? (brand.offers[0] as string)
                  : "",
              ]
                .filter((value): value is string => Boolean(value && value.trim()))
                .slice(0, 4)
                .map((value) => (
                  <span
                    key={value}
                    className="flex items-center gap-2 text-xs font-semibold text-ink"
                  >
                    <span className="size-1.5 shrink-0 rounded-full bg-evergreen" />
                    {value}
                  </span>
                ))}
            </div>
          )}
          <Link
            to="/studio/brand"
            className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-spotlight underline underline-offset-4"
          >
            <FileStack className="size-4" /> Edit Brand DNA
          </Link>
        </div>
      </details>

      <Progress stage={stage} />

      <AnimatePresence mode="wait">
        {stage === "idea" && (
          <motion.section
            key="idea"
            initial={enter}
            animate={{ opacity: 1, transform: "translateY(0px)" }}
            exit={exit}
            transition={transition}
            className="grid gap-8 py-5 lg:grid-cols-[1fr_.78fr] lg:py-8"
          >
            <div>
              <h2 className="text-2xl font-extrabold leading-tight tracking-[-.04em] sm:text-3xl">
                Start with an idea
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
                Write a thought, add a link, or share an image.
              </p>
              <div className="mt-4 flex gap-2 overflow-x-auto pb-1" aria-label="Idea source">
                {(
                  [
                    ["text", Type, "Write it"],
                    ["link", Link2, "Link"],
                    ["image", ImageIcon, "Image"],
                  ] as const
                ).map(([value, Icon, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={sourceMode === value}
                    onClick={() => {
                      setSourceMode(value);
                      setSourceAnalysis(null);
                    }}
                    className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-bold transition ${sourceMode === value ? "border-system bg-system-soft text-system" : "border-border bg-white text-ink hover:border-system"}`}
                  >
                    <Icon className="size-4" /> {label}
                  </button>
                ))}
              </div>
              <div className="mt-3 rounded-[1.75rem] border border-border bg-white p-3 shadow-soft">
                {sourceMode === "text" ? (
                  <>
                    <label htmlFor="engine-idea" className="sr-only">
                      Campaign idea
                    </label>
                    <textarea
                      id="engine-idea"
                      value={idea}
                      onChange={(event) => setIdea(event.target.value)}
                      rows={4}
                      maxLength={1200}
                      aria-describedby={idea.length > 1000 ? "engine-idea-limit" : undefined}
                      aria-invalid={idea.trim().length > 1200 || undefined}
                      placeholder="Example: Customers keep asking whether they need the premium service or the standard one…"
                      className="w-full resize-none rounded-[1.2rem] border-0 bg-white p-4 text-base leading-relaxed outline-none sm:text-lg"
                    />
                    {idea.length > 1000 && (
                      <p
                        id="engine-idea-limit"
                        className={`px-4 pb-3 text-xs ${idea.trim().length > 1200 ? "font-semibold text-red-700" : "text-muted-foreground"}`}
                        role={idea.trim().length > 1200 ? "alert" : undefined}
                      >
                        {idea.trim().length > 1200
                          ? "Shorten this draft to 1,200 characters to find directions. Your saved idea is unchanged."
                          : `${idea.length.toLocaleString()} / 1,200 characters`}
                      </p>
                    )}
                    <StudioCreditCost operation="directions" />
                    <button
                      onClick={() => void findDirections()}
                      disabled={busy || idea.trim().length > 1200}
                      className="primary-action w-full rounded-2xl bg-spotlight sm:w-auto"
                    >
                      {busy ? (
                        <LoaderCircle className="size-4 animate-spin" />
                      ) : (
                        <WandSparkles className="size-4" />
                      )}
                      Find three angles <ArrowRight className="size-4" />
                    </button>
                    {running === "directions" ? (
                      <GenerationProgress label="Finding three angles for your idea…" />
                    ) : null}
                  </>
                ) : (
                  <div className="p-2">
                    {sourceMode === "link" ? (
                      <label className="block">
                        <span className="text-sm font-bold">Public link</span>
                        <input
                          type="url"
                          value={sourceUrl}
                          onChange={(event) => setSourceUrl(event.target.value)}
                          placeholder="https://example.com/article-or-post"
                          className="mt-2 min-h-12 w-full rounded-xl border border-border bg-white px-4 text-sm outline-none focus:border-system"
                        />
                      </label>
                    ) : (
                      <label className="block cursor-pointer rounded-[1.25rem] border border-dashed border-system bg-system-soft/45 p-4 transition hover:bg-system-soft">
                        <span className="flex min-h-12 items-center gap-3">
                          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white text-system">
                            <Upload className="size-5" />
                          </span>
                          <span>
                            <span className="block text-sm font-black">
                              {sourceImage ? sourceImage.name : "Choose a campaign image"}
                            </span>
                            <span className="mt-1 block text-xs text-muted-foreground">
                              JPEG, PNG, or WebP · up to 5 MB
                            </span>
                          </span>
                        </span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          onChange={(event) => {
                            const file = event.target.files?.[0] || null;
                            setSourceImage(file);
                            setSourceAnalysis(null);
                            setSourceImagePreview(file ? URL.createObjectURL(file) : "");
                          }}
                        />
                      </label>
                    )}
                    <label className="mt-4 block">
                      <span className="text-sm font-bold">What should we notice?</span>
                      <textarea
                        value={sourceContext}
                        onChange={(event) => setSourceContext(event.target.value)}
                        rows={3}
                        placeholder={
                          sourceMode === "image"
                            ? "Example: Before and after a backyard cleanup for a repeat customer."
                            : "Optional: What made you save this?"
                        }
                        className="mt-2 w-full resize-none rounded-xl border border-border bg-white p-4 text-sm leading-relaxed outline-none focus:border-system"
                      />
                    </label>
                    <StudioCreditCost operation="analysis" />
                    <button
                      type="button"
                      onClick={() => void analyzeExternalSource()}
                      disabled={busy || (sourceMode === "link" ? !sourceUrl.trim() : !sourceImage)}
                      className="primary-action mt-3 w-full rounded-2xl bg-system sm:w-auto"
                    >
                      {busy ? (
                        <LoaderCircle className="size-4 animate-spin" />
                      ) : (
                        <Sparkles className="size-4" />
                      )}
                      Read this source
                    </button>
                  </div>
                )}
              </div>
              {sourceAnalysis ? (
                <motion.div
                  initial={enter}
                  animate={{ opacity: 1, transform: "translateY(0px)" }}
                  transition={transition}
                  className="mt-4 rounded-[1.5rem] border border-system bg-system-soft p-5"
                >
                  <p className="studio-eyebrow text-system">Useful angle found</p>
                  <p className="mt-3 text-lg font-black leading-snug">
                    {sourceAnalysis.suggestedIdea}
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-ink-soft">
                    {sourceAnalysis.businessProblem}
                  </p>
                  <button
                    type="button"
                    onClick={() => void findDirections()}
                    disabled={busy}
                    className="primary-action mt-5 w-full rounded-2xl bg-spotlight sm:w-auto"
                  >
                    Find three directions <ArrowRight className="size-4" />
                  </button>
                </motion.div>
              ) : null}
              {sourceMode === "text" ? (
                <div className="mt-6 grid gap-2 sm:grid-cols-2">
                  {ideaStarters.map((starter) => (
                    <button
                      key={starter}
                      onClick={() => setIdea(starter)}
                      className="min-h-14 rounded-2xl border border-border bg-white px-4 text-left text-sm font-semibold transition hover:border-system"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="mt-7 grid gap-3 sm:grid-cols-3">
                <SelectField
                  label="Content goal"
                  value={goal}
                  onChange={setGoal}
                  options={[...studioGoals]}
                />
                <TextField label="Audience" value={audience} onChange={setAudience} />
                <TextField label="Offer or next step" value={offer} onChange={setOffer} />
              </div>
            </div>
            <SourceWorkbench
              mode={sourceMode}
              analysis={sourceAnalysis}
              imagePreview={sourceImagePreview}
            />
          </motion.section>
        )}

        {stage === "directions" && (
          <motion.section
            key="directions"
            initial={enter}
            animate={{ opacity: 1, transform: "translateY(0px)" }}
            exit={exit}
            transition={transition}
            className="py-8 lg:py-12"
          >
            <div className="flex flex-wrap items-end justify-between gap-5">
              <div>
                <h2 className="text-4xl font-extrabold tracking-[-.05em] sm:text-6xl">
                  Find the angle.
                </h2>
                <p className="mt-4 max-w-2xl text-muted-foreground">
                  Same idea. Three different jobs. Choose the direction that best fits the audience
                  decision you need to change.
                </p>
              </div>
              <button onClick={() => setStage("idea")} className="secondary-action">
                Edit the idea
              </button>
            </div>
            <div className="mt-10 grid gap-4 lg:grid-cols-3">
              {directions.map((direction, index) => {
                const lane = laneMeta[direction.lane];
                const selected = selectedDirection?.id === direction.id;
                return (
                  <motion.button
                    key={direction.id}
                    onClick={() => setSelectedDirection(direction)}
                    whileHover={reduce ? undefined : { transform: "translateY(-2px)" }}
                    whileTap={reduce ? undefined : { transform: "translateY(0px) scale(0.99)" }}
                    transition={transition}
                    className={`relative min-h-80 rounded-[1.75rem] border bg-white p-6 text-left ${selected ? "shadow-soft" : "border-border"}`}
                    style={{ borderColor: selected ? lane.color : undefined }}
                  >
                    <span
                      className="font-mono text-[9px] uppercase tracking-[.16em]"
                      style={{ color: lane.color }}
                    >
                      {String(index + 1).padStart(2, "0")} · {direction.lane}
                    </span>
                    <h3 className="mt-8 text-2xl font-extrabold tracking-[-.04em]">
                      {direction.title}
                    </h3>
                    <p className="mt-4 text-sm leading-relaxed text-ink-soft">{direction.angle}</p>
                    <p className="mt-6 border-t border-border pt-5 text-xs leading-relaxed text-muted-foreground">
                      {direction.whyItWorks}
                    </p>
                    <span
                      className="absolute right-5 top-5 grid size-8 place-items-center rounded-full border"
                      style={{
                        background: selected ? lane.color : "var(--studio-surface)",
                        color: selected ? "white" : lane.color,
                      }}
                    >
                      {selected && <Check className="size-4" />}
                    </span>
                  </motion.button>
                );
              })}
            </div>
            {selectedDirection && (
              <>
                <div className="mt-7 flex flex-col gap-4 rounded-[1.75rem] border border-border bg-white p-5 sm:flex-row sm:items-center">
                  <img
                    src={coach.coach}
                    alt={`${coach.name}, your campaign guide`}
                    className="size-16 rounded-2xl object-cover"
                  />
                  <div className="flex-1">
                    <p className="font-bold">{coach.name} will guide this direction.</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      The guide keeps the lens on the problem and helps tailor the production plan.
                      Your work remains the subject.
                    </p>
                  </div>
                  <button
                    onClick={() => void buildCampaign()}
                    disabled={busy}
                    className="primary-action rounded-2xl bg-spotlight"
                  >
                    {busy ? (
                      <LoaderCircle className="size-4 animate-spin" />
                    ) : (
                      <Sparkles className="size-4" />
                    )}
                    Build the campaign <ArrowRight className="size-4" />
                  </button>
                </div>
                <StudioCreditCost operation="campaign" />
                {running === "campaign" ? (
                  <GenerationProgress color={coach.color} label="Building your campaign…" />
                ) : null}
              </>
            )}
          </motion.section>
        )}

        {stage === "results" && output && selectedPost && (
          <motion.section
            key="results"
            initial={enter}
            animate={{ opacity: 1, transform: "translateY(0px)" }}
            transition={transition}
            className="py-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
              <div className="flex items-center gap-3">
                <img src={coach.coach} alt="" className="size-11 rounded-xl object-cover" />
                <div>
                  <p
                    className="font-mono text-[8px] uppercase tracking-[.16em]"
                    style={{ color: coach.color }}
                  >
                    Campaign ready · {output.primaryLane} lane
                  </p>
                  <h2 className="mt-1 text-xl font-extrabold">{output.title}</h2>
                </div>
              </div>
              <button
                onClick={() => {
                  setStage("idea");
                  setIdea("");
                  setDirections([]);
                  setCampaignId(null);
                }}
                className="secondary-action"
              >
                New campaign
              </button>
            </div>

            <div className="mt-4 flex gap-2 overflow-x-auto pb-2" aria-label="Platform outputs">
              {contentPlatforms.map((key) => {
                const meta = platformMeta[key];
                const Icon = meta.icon;
                const available = platformPosts.some((post) => post.platform === key);
                return (
                  <button
                    key={key}
                    onClick={() => available && setPlatform(key)}
                    disabled={!available}
                    className={`flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-3 text-xs font-bold transition ${platform === key ? "border-ink bg-ink text-white" : "border-border bg-white"}`}
                  >
                    <Icon className="size-4" /> {meta.label}
                  </button>
                );
              })}
              <Link
                to="/studio/campaigns/$campaignId"
                params={{ campaignId: campaignId! }}
                className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-white px-3 text-xs font-bold"
              >
                <Clipboard className="size-4" /> Full campaign
              </Link>
            </div>

            <div className="mt-3 flex rounded-xl border border-border bg-white p-1 lg:hidden">
              {(["edit", "preview"] as const).map((pane) => (
                <button
                  key={pane}
                  onClick={() => setMobilePane(pane)}
                  className={`min-h-11 flex-1 rounded-lg text-sm font-bold capitalize ${mobilePane === pane ? "bg-ink text-white" : "text-muted-foreground"}`}
                >
                  {pane}
                </button>
              ))}
            </div>

            <div className="mt-4 grid min-h-[calc(100vh-15rem)] gap-5 lg:grid-cols-[minmax(0,1fr)_25rem]">
              <div className={`${mobilePane === "preview" ? "hidden" : "block"} min-w-0 lg:block`}>
                <div className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
                  <span className="mr-2 text-xs font-bold text-muted-foreground">Format</span>
                  {matchingPosts.map((post) => (
                    <button
                      key={post.id}
                      onClick={() => setSelectedPostId(post.id)}
                      className={`min-h-10 rounded-xl border px-3 text-xs font-bold capitalize ${selectedPost.id === post.id ? "border-spotlight bg-spotlight text-white" : "border-border bg-white"}`}
                    >
                      {post.format}
                    </button>
                  ))}
                  <span className="ml-auto hidden max-w-xs text-right text-xs text-muted-foreground sm:block">
                    {platformMeta[platform].formats}
                  </span>
                </div>

                <div className="py-5">
                  <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-start">
                    <div>
                      <label className="font-mono text-[8px] uppercase tracking-[.15em] text-muted-foreground">
                        Title
                      </label>
                      <input
                        value={selectedPost.title}
                        onChange={(event) => updatePost({ title: event.target.value })}
                        className="mt-2 w-full border-0 border-b border-border bg-white px-0 pb-3 text-2xl font-extrabold tracking-[-.04em] outline-none focus:border-spotlight"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() =>
                          navigator.clipboard
                            .writeText(
                              `${selectedPost.hook}\n\n${selectedPost.body}\n\n${selectedPost.callToAction}`,
                            )
                            .then(() => toast.success("Post copied."))
                        }
                        className="secondary-action px-3"
                        aria-label="Copy post"
                      >
                        <Copy className="size-4" />
                      </button>
                      <button
                        onClick={() => void savePost()}
                        className="secondary-action px-3"
                        aria-label="Save post"
                      >
                        <Save className="size-4" />
                      </button>
                    </div>
                  </div>
                  <EditorField
                    label="Hook"
                    value={selectedPost.hook}
                    onChange={(value) => updatePost({ hook: value })}
                    rows={2}
                  />
                  <EditorField
                    label="Platform-native post"
                    value={selectedPost.body}
                    onChange={(value) => updatePost({ body: value })}
                    rows={10}
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <EditorField
                      label="Call to action"
                      value={selectedPost.callToAction}
                      onChange={(value) => updatePost({ callToAction: value })}
                      rows={3}
                    />
                    <EditorField
                      label="Native feature"
                      value={selectedPost.nativeFeature}
                      onChange={(value) => updatePost({ nativeFeature: value })}
                      rows={3}
                    />
                  </div>
                  {selectedPost.poll && (
                    <section className="mt-5 rounded-2xl border border-border bg-white p-5">
                      <p className="font-mono text-[8px] uppercase tracking-[.15em] text-system">
                        Native poll
                      </p>
                      <p className="mt-3 font-bold">{selectedPost.poll.question}</p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {selectedPost.poll.options.map((option) => (
                          <span
                            key={option}
                            className="rounded-xl border border-border px-4 py-3 text-sm"
                          >
                            {option}
                          </span>
                        ))}
                      </div>
                    </section>
                  )}
                  {selectedPost.quiz && (
                    <section className="mt-5 rounded-2xl border border-border bg-white p-5">
                      <p className="font-mono text-[8px] uppercase tracking-[.15em] text-reel">
                        Native quiz
                      </p>
                      <p className="mt-3 font-bold">{selectedPost.quiz.question}</p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {selectedPost.quiz.options.map((option, index) => (
                          <span
                            key={option}
                            className={`rounded-xl border px-4 py-3 text-sm ${index === selectedPost.quiz?.correctIndex ? "border-evergreen text-evergreen" : "border-border"}`}
                          >
                            {option}
                          </span>
                        ))}
                      </div>
                    </section>
                  )}
                  {!!selectedPost.slides.length && (
                    <section className="mt-5">
                      <p className="font-mono text-[8px] uppercase tracking-[.15em] text-muted-foreground">
                        Slides / frames
                      </p>
                      <div className="mt-3 flex gap-3 overflow-x-auto pb-2">
                        {selectedPost.slides.map((slide, index) => (
                          <div
                            key={`${slide}-${index}`}
                            className="min-h-40 min-w-36 rounded-2xl border border-border bg-white p-4"
                          >
                            <span className="font-mono text-[8px] text-muted-foreground">
                              {String(index + 1).padStart(2, "0")}
                            </span>
                            <p className="mt-8 text-sm font-bold">{slide}</p>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              </div>

              <aside
                className={`${mobilePane === "edit" ? "hidden" : "block"} min-w-0 border-l-0 border-border lg:block lg:border-l lg:pl-5`}
              >
                <div className="sticky top-24">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-extrabold">Preview the post</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        A realistic snippet, not a generic card.
                      </p>
                    </div>
                    <CircleHelp className="size-4 text-muted-foreground" />
                  </div>
                  <PlatformPreview
                    post={selectedPost}
                    business={brand?.business_name || "Your brand"}
                  />
                  <div className="mt-4 rounded-2xl border border-border bg-white p-4">
                    <p className="font-mono text-[8px] uppercase tracking-[.15em] text-system">
                      Platform move
                    </p>
                    <p className="mt-2 text-sm font-bold">{selectedPost.nativeFeature}</p>
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      {selectedPost.publishNotes}
                    </p>
                  </div>
                  <div className="mt-3 grid gap-2">
                    <label className="font-mono text-[8px] uppercase tracking-[.15em] text-muted-foreground">
                      Publish date
                    </label>
                    <input
                      type="datetime-local"
                      value={publishAt}
                      onChange={(event) => setPublishAt(event.target.value)}
                      className="min-h-11 rounded-xl border border-border bg-white px-3 text-sm"
                    />
                    <button
                      onClick={() => void schedulePost()}
                      className="primary-action rounded-xl bg-spotlight"
                    >
                      <CalendarDays className="size-4" /> Schedule post
                    </button>
                  </div>
                </div>
              </aside>
            </div>

            <CarouselGraphicBuilder
              output={output}
              business={brand?.business_name || "Your brand"}
              defaultStyle={brand?.visual_style}
            />

            {output.strategy.research && (
              <aside className="mt-6 rounded-xl bg-muted p-5">
                <h3 className="font-bold">Research behind your campaign</h3>
                {output.strategy.research.status === "used" ? (
                  <>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Public sources checked {output.strategy.research.checkedAt?.slice(0, 10)}.
                      Campaign concepts are creative recommendations.
                    </p>
                    {output.strategy.research.sources.map((source) => (
                      <a
                        key={source.url}
                        href={source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 block text-sm underline"
                      >
                        {source.title}
                      </a>
                    ))}
                  </>
                ) : (
                  <p className="mt-2 text-sm">
                    {output.strategy.research.notice ||
                      "This campaign uses your Brand Identity. No live sources were checked."}
                  </p>
                )}
              </aside>
            )}
            <section className="mt-8 grid gap-5 border-t border-border pt-8 lg:grid-cols-[1fr_.85fr]">
              <div>
                <p className="font-mono text-[8px] uppercase tracking-[.15em] text-evergreen">
                  Production plan
                </p>
                <h3 className="mt-3 text-2xl font-extrabold">
                  The writing is connected to a real shoot.
                </h3>
                <div className="mt-5 divide-y divide-border border-y border-border">
                  {output.productionPlan.shots.slice(0, 4).map((shot, index) => (
                    <div key={shot.shot} className="grid gap-2 py-4 sm:grid-cols-[3rem_1fr_9rem]">
                      <span className="font-mono text-[9px] text-muted-foreground">
                        0{index + 1}
                      </span>
                      <span className="text-sm font-bold">
                        {shot.shot}
                        <span className="mt-1 block font-normal text-muted-foreground">
                          {shot.purpose}
                        </span>
                      </span>
                      <span className="text-xs text-muted-foreground">{shot.framing}</span>
                    </div>
                  ))}
                </div>
              </div>
              <Suspense fallback={<div className="aspect-square rounded-[2rem] bg-system-soft" />}>
                <CampaignMotionPreview
                  business={brand?.business_name || "Your brand"}
                  hook={output.anchor.hook}
                  problem={output.strategy.audienceInsight}
                  promise={output.strategy.promise}
                  callToAction={output.anchor.callToAction}
                  lane={output.primaryLane}
                />
              </Suspense>
            </section>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}

function SourceWorkbench({
  mode,
  analysis,
  imagePreview,
}: {
  mode: "text" | "link" | "image";
  analysis: ContentSourceAnalysis | null;
  imagePreview: string;
}) {
  const { enter, exit, transition } = useStudioMotion();
  const lane = laneMeta[analysis?.lane || "system"];
  const modeLabel =
    mode === "text" ? "A thought" : mode === "link" ? "A useful link" : "A real image";
  const ModeIcon = mode === "text" ? Type : mode === "link" ? Link2 : ImageIcon;
  return (
    <aside
      className="relative min-h-[28rem] overflow-hidden rounded-[2rem] border border-border p-6 sm:p-8"
      style={{ background: lane.soft }}
      aria-label="Source becoming a campaign-ready brief"
    >
      <div className="relative z-10 flex h-full flex-col">
        <p className="studio-eyebrow" style={{ color: lane.color }}>
          Source → useful brief
        </p>
        <h3 className="mt-4 max-w-[12ch] text-3xl font-black tracking-[-.045em] sm:text-4xl">
          Don’t start from a blank page.
        </h3>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-ink-soft">
          Give the Studio something real. It will separate visible evidence from assumptions before
          it recommends a campaign.
        </p>

        <div className="mt-8 grid flex-1 items-center gap-4 sm:grid-cols-[1fr_3rem_1.15fr]">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${mode}-${imagePreview ? "ready" : "empty"}`}
              initial={enter}
              animate={{ opacity: 1, transform: "translateY(0px)" }}
              exit={exit}
              transition={transition}
              className="overflow-hidden rounded-[1.4rem] border border-white/80 bg-white p-4 shadow-soft"
            >
              {mode === "image" && imagePreview ? (
                <img
                  src={imagePreview}
                  alt="Selected campaign source"
                  className="aspect-[4/3] w-full rounded-xl bg-mist object-cover"
                />
              ) : (
                <span
                  className="grid aspect-[4/3] w-full place-items-center rounded-xl"
                  style={{ background: lane.soft, color: lane.color }}
                >
                  <ModeIcon className="size-10" strokeWidth={1.5} />
                </span>
              )}
              <p className="mt-4 text-sm font-black">{modeLabel}</p>
              <p className="mt-1 text-xs text-muted-foreground">The evidence you already have</p>
            </motion.div>
          </AnimatePresence>

          <div className="flex items-center justify-center" aria-hidden="true">
            <span
              className="hidden h-px w-full origin-left sm:block"
              style={{ background: lane.color }}
            />
            <ArrowRight className="size-5 rotate-90 sm:rotate-0" style={{ color: lane.color }} />
          </div>

          <motion.div
            key={analysis?.suggestedIdea || "brief-empty"}
            initial={enter}
            animate={{ opacity: 1, transform: "translateY(0px)" }}
            transition={transition}
            className="rounded-[1.4rem] border bg-white p-5 shadow-soft"
            style={{ borderColor: analysis ? lane.color : "var(--line)" }}
          >
            <span
              className="font-mono text-[9px] uppercase tracking-[.18em]"
              style={{ color: lane.color }}
            >
              {analysis ? `${analysis.lane} brief` : "Campaign brief"}
            </span>
            <p className="mt-4 text-lg font-black leading-snug">
              {analysis?.suggestedIdea ||
                "The problem, audience decision, and safest useful angle."}
            </p>
            <div className="mt-5 space-y-2">
              {(
                analysis?.observedEvidence || [
                  "Visible evidence",
                  "Business problem",
                  "Next decision",
                ]
              )
                .slice(0, 3)
                .map((item) => (
                  <div
                    key={item}
                    className="flex items-start gap-2 text-xs leading-relaxed text-ink-soft"
                  >
                    <Check className="mt-0.5 size-3.5 shrink-0" style={{ color: lane.color }} />
                    <span>{item}</span>
                  </div>
                ))}
            </div>
          </motion.div>
        </div>
      </div>
    </aside>
  );
}

export function GenerationProgress({
  label,
  color = "var(--spotlight)",
}: {
  label: string;
  color?: string;
}) {
  const { reduceMotion } = useStudioMotion();
  return (
    <div
      className="mt-4 flex items-start gap-3 rounded-[1.25rem] border bg-white p-5"
      style={{ borderColor: color }}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <LoaderCircle
        className={`mt-0.5 size-5 shrink-0 ${reduceMotion ? "" : "animate-spin"}`}
        style={{ color }}
        aria-hidden="true"
      />
      <div>
        <p className="text-sm font-bold">{label}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Your results will appear here when they are ready.
        </p>
      </div>
    </div>
  );
}

function Progress({ stage }: { stage: "idea" | "directions" | "results" }) {
  const steps = [
    { key: "idea", label: "Idea" },
    { key: "directions", label: "Angle" },
    { key: "results", label: "Campaign" },
  ] as const;
  const active = steps.findIndex((step) => step.key === stage);
  return (
    <ol
      aria-label="Campaign steps"
      className="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-border bg-white p-1"
    >
      {steps.map((step, index) => (
        <li
          key={step.key}
          aria-current={index === active ? "step" : undefined}
          className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-1 sm:gap-3 sm:px-3 ${index === active ? "bg-spotlight-soft text-spotlight" : "text-muted-foreground"}`}
        >
          <span
            className={`grid size-6 shrink-0 place-items-center rounded-full border font-mono text-[9px] ${index < active ? "border-spotlight bg-spotlight text-white" : "border-current"}`}
          >
            {index < active ? <Check className="size-3.5" aria-label="Complete" /> : index + 1}
          </span>
          <span className="text-xs font-bold">{step.label}</span>
        </li>
      ))}
    </ol>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: never) => void;
  options: string[];
}) {
  return (
    <label className="block">
      <span className="font-mono text-[8px] uppercase tracking-[.15em] text-muted-foreground">
        {label}
      </span>
      <span className="relative mt-2 block">
        <select
          value={value}
          onChange={(event) => onChange(event.target.value as never)}
          className="min-h-12 w-full appearance-none rounded-xl border border-border bg-white px-3 pr-9 text-sm font-semibold"
        >
          {options.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2" />
      </span>
    </label>
  );
}

function TextField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="font-mono text-[8px] uppercase tracking-[.15em] text-muted-foreground">
        {label}
      </span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-2 min-h-12 w-full rounded-xl border border-border bg-white px-3 text-sm"
      />
    </label>
  );
}

function EditorField({
  label,
  value,
  onChange,
  rows,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows: number;
}) {
  return (
    <label className="mt-5 block">
      <span className="font-mono text-[8px] uppercase tracking-[.15em] text-muted-foreground">
        {label}
      </span>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        className="mt-2 w-full resize-y rounded-2xl border border-border bg-white p-4 text-sm leading-relaxed outline-none focus:border-spotlight"
      />
    </label>
  );
}

function PlatformPreview({ post, business }: { post: PlatformPost; business: string }) {
  const common = { post, business };
  if (post.platform === "youtube") return <YouTubePreview {...common} />;
  if (post.platform === "instagram") return <InstagramPreview {...common} />;
  if (post.platform === "tiktok") return <TikTokPreview {...common} />;
  if (post.platform === "linkedin") return <LinkedInPreview {...common} />;
  if (post.platform === "facebook") return <FacebookPreview {...common} />;
  return <ThreadsPreview {...common} />;
}

function PreviewFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-4 overflow-hidden rounded-[1.75rem] border border-border bg-white shadow-soft">
      {children}
    </div>
  );
}

function BrandAvatar({ business, dark = false }: { business: string; dark?: boolean }) {
  return (
    <span
      className={`grid size-9 shrink-0 place-items-center rounded-full font-mono text-[9px] font-bold ${dark ? "bg-white text-ink" : "bg-spotlight text-white"}`}
    >
      {business.slice(0, 2).toUpperCase()}
    </span>
  );
}

function Poll({ post }: { post: PlatformPost }) {
  if (!post.poll) return null;
  return (
    <div className="mt-3 space-y-2">
      {post.poll.options.map((option) => (
        <div
          key={option}
          className="rounded-full border border-current/25 px-3 py-2 text-xs font-semibold"
        >
          {option}
        </div>
      ))}
    </div>
  );
}

function YouTubePreview({ post, business }: { post: PlatformPost; business: string }) {
  if (post.format === "poll")
    return (
      <PreviewFrame>
        <div className="p-4">
          <div className="flex items-center gap-3">
            <BrandAvatar business={business} />
            <div>
              <p className="text-xs font-bold">{business}</p>
              <p className="text-[10px] text-muted-foreground">Community · now</p>
            </div>
          </div>
          <p className="mt-4 text-sm font-semibold">{post.poll?.question || post.hook}</p>
          <Poll post={post} />
          <div className="mt-4 flex gap-5 text-xs text-muted-foreground">
            <span>
              <ThumbsUp className="mr-1 inline size-3" />
              Like
            </span>
            <span>
              <MessageCircle className="mr-1 inline size-3" />
              Comment
            </span>
          </div>
        </div>
      </PreviewFrame>
    );
  return (
    <PreviewFrame>
      <div className="relative aspect-video bg-ink">
        <AssetIllustration kind="anchor_script" title={post.title} className="size-full" />
        <span className="absolute inset-0 grid place-items-center">
          <span className="grid size-12 place-items-center rounded-full bg-white/90 text-ink">
            <Play className="size-5 fill-current" />
          </span>
        </span>
      </div>
      <div className="p-4">
        <p className="line-clamp-2 text-sm font-extrabold">{post.title}</p>
        <div className="mt-3 flex items-center gap-3">
          <BrandAvatar business={business} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold">{business}</p>
            <p className="text-[10px] text-muted-foreground">Channel preview</p>
          </div>
          <button className="rounded-full bg-ink px-3 py-2 text-[10px] font-bold text-white">
            Subscribe
          </button>
        </div>
        <p className="mt-4 line-clamp-3 rounded-xl bg-white p-3 text-xs leading-relaxed">
          {post.body}
        </p>
      </div>
    </PreviewFrame>
  );
}

function InstagramPreview({ post, business }: { post: PlatformPost; business: string }) {
  return (
    <PreviewFrame>
      <div className="flex items-center gap-3 p-3">
        <BrandAvatar business={business} />
        <p className="text-xs font-bold">{business.toLowerCase().replace(/\s/g, "")}</p>
        <span className="ml-auto text-lg">•••</span>
      </div>
      <div
        className={`${post.format === "story" ? "aspect-[9/12]" : "aspect-square"} relative grid overflow-hidden bg-mist p-8 text-center`}
      >
        <div className="m-auto max-w-[18rem]">
          <p className="font-mono text-[8px] uppercase tracking-[.16em] text-muted-foreground">
            {post.format}
          </p>
          <p className="mt-4 text-3xl font-black leading-[.98] tracking-[-.05em]">
            {post.hook || post.title}
          </p>
        </div>
        {post.format === "reel" && (
          <Play className="absolute inset-0 m-auto size-12 rounded-full bg-white/85 p-3" />
        )}
        {post.format === "story" && (
          <div className="absolute inset-x-4 bottom-5 rounded-2xl bg-white/90 p-4 text-center text-sm font-bold">
            {post.hook}
          </div>
        )}
      </div>
      <div className="p-4">
        <div className="flex gap-4">
          <Heart className="size-5" />
          <MessageCircle className="size-5" />
          <Send className="size-5" />
          <Save className="ml-auto size-5" />
        </div>
        <p className="mt-3 line-clamp-4 text-xs leading-relaxed">
          <strong>{business.toLowerCase().replace(/\s/g, "")}</strong> {post.body}
        </p>
        <Poll post={post} />
      </div>
    </PreviewFrame>
  );
}

function TikTokPreview({ post, business }: { post: PlatformPost; business: string }) {
  return (
    <PreviewFrame>
      <div className="relative mx-auto aspect-[9/14] max-h-[32rem] overflow-hidden bg-ink text-white">
        <AssetIllustration
          kind="short_script"
          title={post.title}
          className="absolute inset-0 size-full opacity-75"
        />
        <div className="absolute inset-x-4 top-4 flex justify-center gap-5 text-xs font-bold">
          <span className="text-white/65">Following</span>
          <span>For You</span>
        </div>
        <div className="absolute bottom-5 left-4 right-16">
          <p className="text-xs font-bold">@{business.toLowerCase().replace(/\s/g, "")}</p>
          <p className="mt-2 line-clamp-4 text-xs leading-relaxed">{post.body}</p>
          <p className="mt-2 text-xs">♫ Original sound · {business}</p>
        </div>
        <div className="absolute bottom-5 right-3 grid gap-4 text-center">
          <BrandAvatar business={business} dark />
          <Heart className="mx-auto size-6 fill-white" />
          <MessageCircle className="mx-auto size-6" />
          <Share2 className="mx-auto size-6" />
        </div>
      </div>
    </PreviewFrame>
  );
}

function LinkedInPreview({ post, business }: { post: PlatformPost; business: string }) {
  return (
    <PreviewFrame>
      <div className="p-4">
        <div className="flex gap-3">
          <BrandAvatar business={business} />
          <div>
            <p className="text-xs font-bold">{business}</p>
            <p className="text-[10px] text-muted-foreground">
              Video systems for people building something · 1h
            </p>
          </div>
          <span className="ml-auto">•••</span>
        </div>
        <p className="mt-4 line-clamp-6 whitespace-pre-line text-xs leading-relaxed">{post.body}</p>
        {post.format === "document" && (
          <div className="mt-4 aspect-[4/3] rounded-xl border border-border bg-white p-5">
            <p className="font-mono text-[8px] uppercase tracking-[.15em] text-system">
              Document · 1 of {Math.max(post.slides.length, 1)}
            </p>
            <p className="mt-12 text-xl font-extrabold tracking-[-.04em]">
              {post.slides[0] || post.hook}
            </p>
          </div>
        )}
        <Poll post={post} />
        <div className="mt-4 flex justify-between border-t border-border pt-3 text-[10px] text-muted-foreground">
          <span>
            <ThumbsUp className="mr-1 inline size-3" />
            Like
          </span>
          <span>
            <MessageCircle className="mr-1 inline size-3" />
            Comment
          </span>
          <span>
            <RefreshCw className="mr-1 inline size-3" />
            Repost
          </span>
          <span>
            <Send className="mr-1 inline size-3" />
            Send
          </span>
        </div>
      </div>
    </PreviewFrame>
  );
}

function FacebookPreview({ post, business }: { post: PlatformPost; business: string }) {
  return (
    <PreviewFrame>
      <div className="p-4">
        <div className="flex gap-3">
          <BrandAvatar business={business} />
          <div>
            <p className="text-xs font-bold">{business}</p>
            <p className="text-[10px] text-muted-foreground">Sponsored · Public</p>
          </div>
          <span className="ml-auto">•••</span>
        </div>
        <p className="mt-4 line-clamp-5 text-xs leading-relaxed">{post.body}</p>
        <Poll post={post} />
      </div>
      {post.format !== "poll" && (
        <div className="grid aspect-[4/3] place-items-center bg-mist p-8 text-center">
          <p className="max-w-md text-3xl font-black leading-[.98] tracking-[-.05em]">
            {post.hook || post.title}
          </p>
        </div>
      )}
      <div className="flex justify-around border-t border-border p-3 text-[10px] text-muted-foreground">
        <span>
          <ThumbsUp className="mr-1 inline size-3" />
          Like
        </span>
        <span>
          <MessageCircle className="mr-1 inline size-3" />
          Comment
        </span>
        <span>
          <Share2 className="mr-1 inline size-3" />
          Share
        </span>
      </div>
    </PreviewFrame>
  );
}

function ThreadsPreview({ post, business }: { post: PlatformPost; business: string }) {
  return (
    <PreviewFrame>
      <div className="p-4">
        <div className="flex items-start gap-3">
          <BrandAvatar business={business} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center">
              <p className="text-xs font-bold">{business.toLowerCase().replace(/\s/g, "")}</p>
              <span className="ml-2 text-[10px] text-muted-foreground">2h</span>
              <span className="ml-auto">•••</span>
            </div>
            <div className="mt-2 whitespace-pre-line text-xs leading-relaxed">{post.body}</div>
            <div className="mt-4 flex gap-5 text-muted-foreground">
              <Heart className="size-4" />
              <MessageCircle className="size-4" />
              <RefreshCw className="size-4" />
              <Send className="size-4" />
            </div>
          </div>
        </div>
        {post.format === "thread" && <div className="ml-4 mt-3 h-10 border-l border-border" />}
      </div>
    </PreviewFrame>
  );
}
