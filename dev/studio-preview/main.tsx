/* eslint-disable react-refresh/only-export-components -- Standalone development preview entry. */
import { prepareAssetUpdate } from "@/lib/studio-asset-update";
import React, { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useRouterState,
} from "@tanstack/react-router";
import { Toaster, toast } from "sonner";
import type { Session } from "@supabase/supabase-js";
import type { StudioMemoryEntry } from "@/lib/studio-memory";
import type { StudioView } from "@/lib/studio-model";
import { StudioPage } from "@/components/studio/StudioApp";
import { studioAssetMedia } from "@/components/studio/StudioAssetVisual";
import { StudioContext, useStudio } from "@/components/studio/StudioProvider";
import "@/styles.css";
import "./preview.css";
import * as f from "./fixtures";
import type { StudioPalProfile, StudioFeedReaction } from "@/lib/studio-recovery";
import { palDirectory } from "@/lib/pal-directory";

type ContextValue = ReturnType<typeof useStudio>;
type FixtureState =
  | "populated"
  | "empty"
  | "loading"
  | "error"
  | "onboarding"
  | "signed-out"
  | "conversation-loading";
type Outcome = "success" | "pending" | "error";
const params = new URLSearchParams(window.location.search);
const initialState = (params.get("state") || "populated") as FixtureState;
const screens: Array<{ view: StudioView; label: string; path: string }> = [
  { view: "home", label: "Dashboard", path: "/studio/dashboard" },
  { view: "feed", label: "Feed", path: "/studio/feed" },
  { view: "conversations", label: "Conversations", path: "/studio/conversations" },
  { view: "assistant", label: "Chat", path: `/studio/conversations/${f.conversationId}` },
  { view: "engine", label: "Create", path: "/studio/create" },
  { view: "ideas", label: "Ideas", path: "/studio/ideas" },
  { view: "campaigns", label: "Campaigns", path: "/studio/campaigns" },
  { view: "campaign", label: "Campaign detail", path: `/studio/campaigns/${f.campaignId}` },
  { view: "library", label: "Library", path: "/studio/library" },
  { view: "calendar", label: "Calendar", path: "/studio/calendar" },
  { view: "roadmap", label: "Video roadmap", path: "/studio/roadmap" },
  { view: "brand", label: "Brand", path: "/studio/brand" },
  { view: "settings", label: "Settings", path: "/studio/settings" },
  { view: "billing", label: "Billing", path: "/studio/billing" },
  { view: "work", label: "All work", path: "/studio/work" },
  { view: "success", label: "Member support", path: "/studio/success" },
];
const initialScreen = screens.find((screen) => screen.view === params.get("view")) || screens[0];
const history = createMemoryHistory({
  initialEntries: [params.get("route") || initialScreen.path],
});
const sampleUser = {
  id: f.userId,
  email: f.profile.email,
  aud: "authenticated",
  role: "authenticated",
  created_at: f.now,
  app_metadata: {},
  user_metadata: { full_name: f.profile.full_name },
};
const sampleSession = {
  access_token: "synthetic-preview-no-access",
  refresh_token: "synthetic-preview-no-access",
  token_type: "bearer",
  expires_in: 3600,
  user: sampleUser,
} as Session;

function FixtureScreen() {
  const location = useRouterState({ select: (state) => state.location });
  const match = screens.find((screen) => screen.path === location.pathname);
  const campaign = /^\/studio\/campaigns?\/([^/]+)$/.exec(location.pathname)?.[1];
  const conversation = /^\/studio\/conversations\/([^/]+)$/.exec(location.pathname)?.[1];
  const view = campaign ? "campaign" : conversation ? "assistant" : match?.view || "home";
  const workTab = (
    location.search as {
      tab?: "ideas" | "campaigns" | "library" | "calendar" | "roadmap";
    }
  ).tab;
  return (
    <StudioPage view={view} campaignId={campaign} conversationId={conversation} workTab={workTab} />
  );
}

function PreviewFrame() {
  const [state, setState] = useState<FixtureState>(initialState);
  const [reset, setReset] = useState(0);
  const [outcome, setOutcome] = useState<Outcome>((params.get("outcome") as Outcome) || "success");
  const location = useRouterState({ select: (router) => router.location });
  const resolver = useRef<(() => void) | null>(null);
  return (
    <>
      <FixtureProvider
        key={`${state}:${reset}`}
        state={state}
        outcome={outcome}
        resolver={resolver}
        onState={setState}
      >
        <Outlet />
        <Toaster position="top-right" richColors />
      </FixtureProvider>
      {params.get("controls") === "0" ? (
        <div className="preview-badge">Synthetic preview · {state}</div>
      ) : (
        <details className="preview-controls" aria-label="Synthetic preview controls">
          <summary>Local fixtures</summary>
          <div className="preview-control-fields">
            <label>
              Page{" "}
              <select
                aria-label="Preview page"
                value={screens.find((s) => s.path === location.pathname)?.path || ""}
                onChange={(event) => history.push(event.target.value)}
              >
                {screens.map((screen) => (
                  <option key={screen.view} value={screen.path}>
                    {screen.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              State{" "}
              <select
                aria-label="Fixture state"
                value={state}
                onChange={(event) => setState(event.target.value as FixtureState)}
              >
                {[
                  "populated",
                  "empty",
                  "loading",
                  "error",
                  "onboarding",
                  "signed-out",
                  "conversation-loading",
                ].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Requests{" "}
              <select
                aria-label="Mock request outcome"
                value={outcome}
                onChange={(event) => setOutcome(event.target.value as Outcome)}
              >
                {["success", "pending", "error"].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <button
              onClick={() => {
                resolver.current?.();
                resolver.current = null;
              }}
            >
              Resolve pending
            </button>
            <button onClick={() => setReset((value) => value + 1)}>Reset fixture</button>
            <span>No real accounts or network actions</span>
          </div>
        </details>
      )}
    </>
  );
}

function FixtureProvider({
  children,
  state,
  outcome,
  resolver,
  onState,
}: {
  children: ReactNode;
  state: FixtureState;
  outcome: Outcome;
  resolver: React.MutableRefObject<(() => void) | null>;
  onState: (state: FixtureState) => void;
}) {
  const empty = state === "empty";
  const [created, setCreated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [brand, setBrand] = useState(f.brand);
  const [profile, setProfile] = useState(f.profile);
  const [settings, setSettings] = useState(f.settings);
  const [campaigns, setCampaigns] = useState(empty ? [] : f.campaigns);
  const [assets, setAssets] = useState(empty ? [] : f.assets);
  const [calendar, setCalendar] = useState(empty ? [] : f.calendar);
  const [videoProgress, setVideoProgress] = useState<ContextValue["videoProgress"]>([]);
  const [ideas, setIdeas] = useState(empty ? [] : f.ideas);
  const [conversations, setConversations] = useState(empty ? [] : f.conversations);
  const [messages, setMessages] = useState(empty ? [] : f.messages);
  const [conversationDrafts, setConversationDrafts] = useState<ContextValue["conversationDrafts"]>(
    {},
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hasOlderMessages, setHasOlderMessages] = useState(!empty);
  const [customPals, setCustomPals] = useState<StudioPalProfile[]>([]);
  const [activeCustomPalId, setActiveCustomPalId] = useState<string | null>(null);
  const [feedPosts, setFeedPosts] = useState(empty ? [] : f.feedPosts);
  const [feedComments, setFeedComments] = useState(empty ? [] : f.feedComments);
  const [feedGenerating, setFeedGenerating] = useState(false);
  const [feedGenerationError, setFeedGenerationError] = useState<string | null>(null);
  const [feedReactions, setFeedReactions] = useState<StudioFeedReaction[]>([]);
  const artifactUrls = useRef(new Map<string, string>());
  const avatarUrls = useRef(new Map<string, string>());
  const previewProactiveStarted = useRef(false);
  const artifactAssets = useRef(assets);
  artifactAssets.current = assets;
  const getArtifactUrl = useCallback(async (id: string) => {
    const generated = artifactUrls.current.get(id);
    if (generated) return generated;
    const asset = artifactAssets.current.find((item) => item.id === id);
    const media = asset ? studioAssetMedia(asset) : "";
    if (media) return media;
    throw new Error("This preview asset has no downloadable file.");
  }, []);
  const [serviceRequests, setServiceRequests] = useState<ContextValue["serviceRequests"]>([]);
  const stamp = () => new Date().toISOString();
  const localId = () => `synthetic-${crypto.randomUUID()}`;
  const complete = useCallback(async () => {
    setBusy(true);
    try {
      if (outcome === "pending")
        await new Promise<void>((resolve) => {
          resolver.current = resolve;
        });
      else await new Promise((resolve) => setTimeout(resolve, 500));
      if (outcome === "error")
        throw new Error("Preview request failed. Your draft is still available; try again.");
    } finally {
      setBusy(false);
    }
  }, [outcome, resolver]);
  const openConversation = useCallback(async (id: string) => setActiveId(id), []);
  const clearConversation = useCallback(() => setActiveId(null), []);
  useEffect(
    () => () => {
      resolver.current?.();
      resolver.current = null;
    },
    [resolver],
  );

  const [workspaceMemories, setWorkspaceMemories] = useState<StudioMemoryEntry[]>(
    state === "empty"
      ? []
      : [
          {
            id: "10000000-0000-4000-8000-000000000001",
            workspace_id: f.workspaceId,
            title: "Morning audience",
            content: "Regular customers stop in before work. Keep weekday offers useful and brief.",
            revision: 1,
            created_by: f.userId,
            created_at: f.now,
            updated_at: f.now,
          },
        ],
  );
  const value: ContextValue = {
    businesses:
      state === "onboarding" && !created ? [] : [{ id: f.workspaceId, name: f.workspace.name }],
    switchBusiness: async () => {},
    workspaceMemories,
    legacyMemory: {},
    memoryLoading: false,
    memoryError: null,
    memoryAvailable: true,
    refreshMemory: async () => {
      await complete();
    },
    saveMemory: async (input) => {
      await complete();
      const current = workspaceMemories.find((entry) => entry.id === input.id);
      if (input.id && (!current || current.revision !== input.expectedRevision))
        throw new Error("Memory changed. Reload before saving.");
      const saved = {
        id: input.id || crypto.randomUUID(),
        workspace_id: f.workspaceId,
        title: input.title,
        content: input.content,
        revision: (current?.revision || 0) + 1,
        created_by: f.userId,
        created_at: current?.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      setWorkspaceMemories((entries) => [
        ...entries.filter((entry) => entry.id !== saved.id),
        saved,
      ]);
      return saved;
    },
    forgetMemory: async (id, revision) => {
      await complete();
      if (workspaceMemories.find((entry) => entry.id === id)?.revision !== revision)
        throw new Error("Memory changed. Reload before forgetting.");
      setWorkspaceMemories((entries) => entries.filter((entry) => entry.id !== id));
    },
    forgetLegacyMemory: async () => {
      await complete();
    },
    exportMemory: async () => ({
      format: "palmer-house-workspace-memory",
      version: 1,
      exportedAt: new Date().toISOString(),
      workspaceId: f.workspaceId,
      entries: workspaceMemories,
      legacyUnreviewedNotes: {},
    }),
    loading: state === "loading",
    loadError:
      state === "error"
        ? "We could not load your studio. Your saved work is safe. Please try again."
        : null,
    retryWorkspace: async () => {
      await complete();
      onState("populated");
    },
    busy,
    session: state === "signed-out" ? null : sampleSession,
    user: state === "signed-out" ? null : sampleUser,
    workspace: state === "onboarding" && !created ? null : f.workspace,
    profile,
    brand,
    settings,
    subscription: f.subscription,
    brandReferences: [
      {
        id: "sample-brand-reference",
        workspace_id: f.workspaceId,
        kind: "image",
        label: "Morning craft",
        source_url: f.bakeryImage,
        storage_path: null,
        metadata: { type: "image/png" },
        created_at: f.now,
      },
    ],
    campaigns,
    assets,
    calendar,
    ideas,
    assistantMessages: messages,
    conversations,
    activeConversation: conversations.find((item) => item.id === activeId) || null,
    conversationMessages: messages.filter((item) => item.conversation_id === activeId),
    conversationLoading: state === "conversation-loading",
    conversationDrafts,
    setConversationDrafts,
    hasOlderMessages,
    videoProgress,
    serviceRequests,
    campaignOutputs: Object.fromEntries(
      campaigns.map((c) => [c.id, { ...f.output, title: c.title }]),
    ),
    customPals,
    activeCustomPalId,
    feedPosts,
    feedComments,
    feedReactions,
    recoveryError: null,
    feedGenerating,
    feedGenerationError,
    generatePalAvatar: async (input) => {
      await complete();
      const selected = input.basePal || "kiana";
      const storagePath = `${f.workspaceId}/pals/preview-${selected}.png`;
      avatarUrls.current.set(storagePath, palDirectory[selected].avatar);
      return {
        storagePath,
        url: palDirectory[selected].avatar,
        mimeType: "image/png",
        styleVersion: "palmer-sculpted-portrait-v1",
      };
    },
    getAssetImageUrl: async (id) => {
      const source = assets.find((asset) => asset.id === id);
      const metadata = source?.metadata as Record<string, unknown> | undefined;
      const mediaId = typeof metadata?.mediaAssetId === "string" ? metadata.mediaAssetId : id;
      const media = assets.find((asset) => asset.id === mediaId);
      const url = artifactUrls.current.get(mediaId) || (media ? studioAssetMedia(media) : "");
      if (!url) throw new Error("This output has no saved preview image.");
      return url;
    },
    refreshRecovery: async () => {
      await complete();
    },
    linkCampaignToConversation: async (input) => {
      await complete();
      setCampaigns((current) =>
        current.map((c) =>
          c.id === input.campaignId ? { ...c, conversation_id: input.conversationId } : c,
        ),
      );
      setMessages((current) => [
        ...current,
        {
          ...f.messages[1],
          id: crypto.randomUUID(),
          conversation_id: input.conversationId || null,
          pal: input.pal,
          body: `Your campaign is saved to the Library.`,
          metadata: {
            campaignId: input.campaignId,
            originatingPal: {
              pal: input.pal,
              name:
                customPals.find((p) => p.id === input.palProfileId)?.name ||
                palDirectory[input.pal].name,
              profileId: input.palProfileId,
            },
          },
          created_at: stamp(),
        },
      ]);
    },
    saveCustomPal: async (input) => {
      await complete();
      const p: StudioPalProfile = {
        id: input.id || crypto.randomUUID(),
        workspace_id: f.workspaceId,
        name: input.name,
        base_pal: input.basePal,
        personality: input.personality,
        avatar_path: input.avatarPath || null,
        avatar_url: input.avatarPath
          ? avatarUrls.current.get(input.avatarPath) || palDirectory[input.basePal].avatar
          : null,
        created_by: f.userId,
        created_at: stamp(),
        updated_at: stamp(),
      };
      setCustomPals((current) => [p, ...current.filter((x) => x.id !== p.id)]);
      return p;
    },
    selectCustomPal: async (id) => {
      await complete();
      setActiveCustomPalId(id);
    },
    uploadPalAvatar: async () => {
      await complete();
      const path = `${f.workspaceId}/pals/sample-avatar.png`;
      avatarUrls.current.set(path, palDirectory.kiana.avatar);
      return path;
    },
    resolvePalAvatar: async (path) => avatarUrls.current.get(path) || palDirectory.kiana.avatar,
    getArtifactUrl,
    generateArtifact: async (input) => {
      await complete();
      const id = crypto.randomUUID();
      // Fixed local sample output; this harness never calls an image model.
      const target = assets.find((asset) => asset.id === input.targetAssetId);
      const choices = f.assets.map(studioAssetMedia).filter(Boolean);
      const seed = [...(input.targetAssetId || input.prompt)].reduce(
        (sum, letter) => sum + letter.charCodeAt(0),
        0,
      );
      let url =
        (target && studioAssetMedia(target)) ||
        choices[seed % choices.length] ||
        studioAssetMedia(f.assets.find((asset) => asset.kind === "image")!);
      const storagePath = `${f.workspaceId}/generated/${id}.${input.kind === "pdf" ? "pdf" : "png"}`;
      if (input.kind === "pdf") {
        const { PDFDocument, StandardFonts } = await import("pdf-lib");
        const doc = await PDFDocument.create();
        const page = doc.addPage();
        const font = await doc.embedFont(StandardFonts.Helvetica);
        page.drawText(input.title.replace(/[^\x20-\x7e]/g, ""), { x: 50, y: 780, size: 22, font });
        const lines =
          (input.content || input.prompt)
            .replace(/[^\x20-\x7e\n]/g, "")
            .match(/.{1,80}(?:\s|$)|.{1,80}/g) || [];
        lines
          .slice(0, 34)
          .forEach((line, i) =>
            page.drawText(line.trim(), { x: 50, y: 740 - i * 18, size: 11, font }),
          );
        url = URL.createObjectURL(
          new Blob([new Uint8Array(await doc.save())], { type: "application/pdf" }),
        );
      }
      artifactUrls.current.set(id, url);
      setAssets((current) => [
        {
          ...f.assets[0],
          id,
          campaign_id: input.campaignId || target?.campaign_id || null,
          kind: input.kind === "pdf" ? "document" : "image",
          title: input.title,
          content: input.content || input.prompt,
          metadata: {
            storagePath,
            mimeType: input.kind === "pdf" ? "application/pdf" : "image/png",
            generated: true,
            syntheticPreview: true,
            ...(input.targetAssetId ? { targetAssetId: input.targetAssetId } : {}),
            ...(input.kind === "image" ? { imageUrl: url } : {}),
          },
          created_at: stamp(),
          updated_at: stamp(),
        },
        ...current.map((asset) =>
          asset.id === input.targetAssetId
            ? {
                ...asset,
                metadata: {
                  ...(asset.metadata as Record<string, unknown>),
                  mediaAssetId: id,
                  imageAlt: `Image for ${asset.title}`,
                  imageUrl: undefined,
                  thumbnailUrl: undefined,
                },
                updated_at: stamp(),
              }
            : asset,
        ),
      ]);
      if (input.conversationId)
        setMessages((current) => [
          ...current,
          {
            ...f.messages[1],
            id: crypto.randomUUID(),
            conversation_id: input.conversationId || null,
            pal: input.pal || "kiana",
            body: `Your ${input.kind === "pdf" ? "document" : "image"} is saved to the Library.`,
            metadata: {
              artifactId: id,
              assetIds: [id],
              assetId: id,
              artifactKind: input.kind,
              originatingPal: {
                name:
                  customPals.find((p) => p.id === input.palProfileId)?.name ||
                  palDirectory[input.pal || "kiana"].name,
                pal: input.pal || "kiana",
                profileId: input.palProfileId || null,
              },
            },
            created_at: stamp(),
          },
        ]);
      return {
        assetId: id,
        storagePath,
        mimeType: input.kind === "pdf" ? "application/pdf" : "image/png",
        url,
        title: input.title,
        kind: input.kind,
      };
    },
    createFeedPost: async (input) => {
      await complete();
      const id = crypto.randomUUID();
      setFeedPosts((current) => [
        {
          ...f.feedPosts[0],
          id,
          title: input.title || "",
          body: input.body,
          lane: input.lane || "reel",
          author: { kind: "member", name: f.profile.full_name || "Alex", userId: f.userId },
          generated: false,
          asset_id: input.assetId || null,
          created_at: stamp(),
        },
        ...current,
      ]);
      return id;
    },
    addFeedComment: async (postId, body) => {
      await complete();
      setFeedComments((current) => [
        ...current,
        {
          ...f.feedComments[0],
          id: crypto.randomUUID(),
          post_id: postId,
          body,
          author: { kind: "member", name: f.profile.full_name || "Alex", userId: f.userId },
          created_at: stamp(),
        },
      ]);
    },
    setFeedReaction: async (postId, reaction, active) => {
      await complete();
      setFeedReactions((current) => [
        ...current.filter(
          (r) => !(r.post_id === postId && r.reaction === reaction && r.user_id === f.userId),
        ),
        ...(active
          ? [
              {
                workspace_id: f.workspaceId,
                post_id: postId,
                user_id: f.userId,
                reaction,
                created_at: stamp(),
              },
            ]
          : []),
      ]);
    },
    refreshPalFeed: async () => {
      if (feedGenerating) return;
      setFeedGenerating(true);
      setFeedGenerationError(null);
      try {
        await complete();
        const id = "synthetic-proactive-discussion";
        setFeedPosts((current) =>
          current.some((post) => post.id === id)
            ? current
            : [
                {
                  ...f.feedPosts[1],
                  id,
                  title: "A fresh angle on the morning story",
                  created_at: stamp(),
                },
                ...current,
              ],
        );
        setFeedComments((current) =>
          current.some((comment) => comment.post_id === id)
            ? current
            : [
                ...current,
                ...f.feedComments.slice(0, 2).map((comment, index) => ({
                  ...comment,
                  id: `synthetic-proactive-reply-${index}`,
                  post_id: id,
                })),
              ],
        );
      } catch (error) {
        setFeedGenerationError(
          error instanceof Error ? error.message : "Preview generation failed.",
        );
        throw error;
      } finally {
        setFeedGenerating(false);
      }
    },
    signIn: async () => {
      await complete();
      onState("populated");
    },
    signUp: async () => {
      await complete();
      onState("onboarding");
      return "Synthetic account created locally.";
    },
    sendMagicLink: async () => {
      await complete();
      toast.info("Preview only: no email was sent.");
    },
    resetPassword: async () => {
      await complete();
      toast.info("Preview only: no email was sent.");
    },
    signOut: async () => onState("signed-out"),
    createWorkspace: async (name) => {
      await complete();
      setBrand({
        ...f.brand,
        business_name: name,
        description: "",
        website: "",
        primary_audience: "",
        brand_details: {
          onboarding_research: { query: name, status: "pending", requestId: crypto.randomUUID() },
        },
      });
      setCreated(true);
    },
    saveProfile: async (update) => {
      await complete();
      setProfile((current) => ({ ...current, ...update }));
    },
    saveBrand: async (update) => {
      await complete();
      const next = { ...brand, ...update, updated_at: new Date().toISOString() };
      setBrand(next);
      return next;
    },
    saveSettings: async (update) => {
      await complete();
      setSettings((current) => ({ ...current, ...update }));
    },
    createIdea: async (input) => {
      await complete();
      const id = localId();
      setIdeas((current) => [
        {
          ...f.ideas[0],
          id,
          body: input.body,
          primary_lane: input.lane,
          business_problem: input.businessProblem,
          source_type: input.sourceType,
          source_url: input.sourceUrl || null,
          source_media_path: input.sourceMediaPath || null,
          created_at: stamp(),
          conversation_id: activeId,
        },
        ...current,
      ]);
      return id;
    },
    updateIdea: async (id, update) => {
      await complete();
      setIdeas((current) =>
        current.map((item) => (item.id === id ? { ...item, ...update } : item)),
      );
    },
    uploadIdeaSource: async () => {
      await complete();
      return "synthetic/no-upload";
    },
    uploadConversationFile: async (file, options) => {
      await complete();
      if (options?.kind === "voice") {
        const attempts = JSON.parse(
          sessionStorage.getItem("studio-preview-voice-attempts") || "[]",
        ) as string[];
        attempts.push(options.requestId || "missing");
        sessionStorage.setItem("studio-preview-voice-attempts", JSON.stringify(attempts));
        const result = new URLSearchParams(location.search).get("voiceResult");
        if (result === "empty")
          throw new Error("Not enough Studio credits. Your recording is kept here.");
        if (result === "fail-once" && attempts.length === 1)
          throw new Error("Transcription is busy. Your recording is kept here; try again shortly.");
      }
      return {
        attachment: {
          id: localId(),
          kind: "file",
          label: file.name,
          summary: "Synthetic attachment preview. File contents were not uploaded or read.",
          byte_size: file.size,
        },
        text: "Sample attachment context for local visual testing.",
      };
    },
    askPal: async (question, pal, id) => {
      const conversation = id || activeId;
      setMessages((current) => [
        ...current,
        {
          ...f.messages[0],
          id: localId(),
          conversation_id: conversation,
          body: question,
          pal,
          created_at: stamp(),
        },
      ]);
      await complete();
      setMessages((current) => [
        ...current,
        {
          ...f.messages[1],
          id: localId(),
          conversation_id: conversation,
          pal,
          created_at: stamp(),
        },
      ]);
      setConversations((current) =>
        current.map((item) =>
          item.id === conversation
            ? { ...item, last_message_at: stamp(), message_count: item.message_count + 2 }
            : item,
        ),
      );
      return f.reply;
    },
    startConversation: async (pal, title, profileId) => {
      const existing = conversations.find(
        (row) =>
          !row.archived && row.pal === pal && (row.pal_profile_id || undefined) === profileId,
      );
      if (existing) return existing.id;
      const id = localId();
      setConversations((current) => [
        {
          ...f.conversations[0],
          id,
          pal_profile_id: profileId || null,
          title: title || "New conversation",
          pal,
          message_count: 0,
        },
        ...current,
      ]);
      setActiveId(id);
      return id;
    },
    openConversation,
    clearConversation,
    loadOlderMessages: async () => {
      await complete();
      setHasOlderMessages(false);
      setMessages((current) => [
        {
          ...f.messages[0],
          id: localId(),
          conversation_id: activeId,
          body: "Earlier sample note: help customers prepare before their first visit.",
          created_at: "2026-09-12T16:00:00Z",
        },
        ...current,
      ]);
    },
    renameConversation: async (id, title) =>
      setConversations((current) =>
        current.map((item) => (item.id === id ? { ...item, title } : item)),
      ),
    archiveConversation: async (id, archived = true) =>
      setConversations((current) =>
        current.map((item) => (item.id === id ? { ...item, archived } : item)),
      ),
    updateVideoProgress: async (itemKey, status, campaignId) => {
      await complete();
      setVideoProgress((current) => [
        {
          workspace_id: f.workspaceId,
          item_key: itemKey,
          status,
          campaign_id: campaignId || null,
          notes: "",
          updated_at: stamp(),
        },
        ...current.filter((item) => item.item_key !== itemKey),
      ]);
    },
    createCampaign: async (input) => {
      await complete();
      const id = localId();
      setCampaigns((current) => [
        {
          ...f.campaigns[0],
          ...input,
          id,
          conversation_id: activeId,
          anchor_format: input.anchorFormat,
          created_at: stamp(),
        },
        ...current,
      ]);
      setAssets((current) => [
        ...f.assets.map((a) => ({ ...a, id: crypto.randomUUID(), campaign_id: id })),
        ...current,
      ]);
      return id;
    },
    suggestDirections: async () => {
      await complete();
      return ["business", "personal", "playful"].map((flavor, index) => ({
        id: `sample-direction-${index}`,
        title: ["Start with the room", "A day at the workbench", "The chair-space test"][index],
        angle: "Show one useful decision with a real example from the workshop.",
        whyItWorks: "It helps customers arrive with a concrete question.",
        lane: "spotlight" as const,
        flavor: flavor as "business" | "personal" | "playful",
      }));
    },
    analyzeSource: async () => {
      await complete();
      return {
        suggestedIdea: "Explain one visible step from the workshop.",
        businessProblem: "Customers need a clear example.",
        audienceDecision: "Prepare a useful question.",
        observedEvidence: ["Synthetic preview source"],
        lane: "spotlight",
      };
    },
    updateAsset: async (id, update) => {
      await complete();
      setAssets((current) =>
        current.map((item) =>
          item.id === id ? { ...item, ...prepareAssetUpdate(item, update) } : item,
        ),
      );
    },
    updateCalendarItem: async (id, update) => {
      await complete();
      setCalendar((current) =>
        current.map((item) => (item.id === id ? { ...item, ...update } : item)),
      );
    },
    createCalendarItem: async (input) => {
      await complete();
      const id = localId();
      setCalendar((current) => [
        ...current,
        {
          ...f.calendar[0],
          id,
          title: input.title,
          channel: input.channel,
          publish_at: input.publishAt,
          notes: input.notes || "",
          asset_id: input.assetId || null,
          campaign_id: input.campaignId || null,
        },
      ]);
      return id;
    },
    requestService: async (requestType, notes, campaignId) => {
      await complete();
      setServiceRequests((current) => [
        {
          id: localId(),
          request_type: requestType,
          notes,
          campaign_id: campaignId || null,
          workspace_id: f.workspace.id,
          user_id: sampleUser.id,
          status: "requested",
          created_at: stamp(),
          updated_at: stamp(),
        },
        ...current,
      ]);
      toast.success("Preview only: request saved locally, not sent.");
    },
    uploadBrandAsset: async () => {
      await complete();
      toast.info("Preview only: no file uploaded.");
    },
    addBrandReference: async () => {
      await complete();
      toast.info("Preview reference saved locally.");
    },
    deleteCampaign: async (id) => {
      await complete();
      setCampaigns((current) => current.filter((item) => item.id !== id));
    },
    analyzeWebsite: async () => {
      await complete();
      throw new Error("Website analysis is disabled in this offline fixture.");
    },
    refresh: async () => {
      await complete();
    },
  };
  const initialPreviewFeed = useRef(value.refreshPalFeed);
  useEffect(() => {
    if (params.get("proactive") !== "1" || previewProactiveStarted.current) return;
    previewProactiveStarted.current = true;
    void initialPreviewFeed.current().catch(() => {});
  }, []);
  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

const rootRoute = createRootRoute({ component: PreviewFrame });
const fixtureRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "$",
  component: FixtureScreen,
});
const router = createRouter({ routeTree: rootRoute.addChildren([fixtureRoute]), history });
createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
