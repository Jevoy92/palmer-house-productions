import type { Tables } from "./supabase/database.types";
import type { WebsiteBrandProfile } from "./studio-server";

type Brand = Tables<"brand_profiles">;
export const setupLabels = {
  business_name: "Business name",
  description: "What you do",
  primary_audience: "Who you help (optional)",
  website: "Website",
  industry: "Industry",
  offers: "Offers",
  voice_traits: "Voice",
  avoid_language: "Language to avoid",
  proof_points: "Proof to check",
  calls_to_action: "Calls to action",
  platforms: "Platforms",
  social_links: "Social links",
  mission: "Mission",
  values: "Values",
  taglines: "Taglines",
  customers: "Customers",
  competitors: "Competitors",
  primaryColor: "Primary color",
  secondaryColor: "Secondary color",
  accentColor: "Accent color",
  primaryFont: "Primary font",
  typography: "Typography",
  photography: "Photography",
  imageStyle: "Image style",
  visual_style: "Visual style",
};
export type SetupField = keyof typeof setupLabels;
export type SetupValues = Partial<Record<SetupField, string>>;
export type SetupDraft = {
  revision: string;
  query: string;
  requestId: string;
  values: SetupValues;
  edited: SetupField[];
  suggested: SetupField[];
  sources: WebsiteBrandProfile["sources"];
  notice: string;
};
export const setupKeys = Object.keys(setupLabels) as SetupField[];
export const setupLists = new Set([
  "offers",
  "voice_traits",
  "avoid_language",
  "proof_points",
  "calls_to_action",
  "platforms",
  "social_links",
]);
export function hasBrandValue(value?: string | null) {
  return Boolean(
    value?.trim() &&
    !/^(not sure yet|not sure|to confirm|tbd|unknown|n\/a|my business)$/i.test(value.trim()),
  );
}
export function brandReady(values: Pick<SetupValues, "business_name" | "description"> | null) {
  return hasBrandValue(values?.business_name) && hasBrandValue(values?.description);
}
// Native confirmation may leave an older web onboarding flag in shared JSON.
export function setupPending(brand: Brand | null) {
  const details = brand?.brand_details as {
    confirmed_at?: string;
    onboarding_research?: { status?: string };
  } | null;
  return (
    details?.onboarding_research?.status === "pending" &&
    !(details.confirmed_at && brandReady(brand))
  );
}
export function setupKey(user: string, workspace: string) {
  return "studio.brand.setup.v1:" + user + ":" + workspace;
}
export function setupInitial(brand: Brand | null, name: string): SetupDraft {
  const details = brand?.brand_details as Record<string, unknown> | undefined;
  const pending = details?.onboarding_research as
    | { query?: string; requestId?: string }
    | undefined;
  const colors = brand?.colors as Record<string, string> | undefined;
  const fields = {
    ...details,
    ...brand,
    primaryColor: colors?.primary,
    secondaryColor: colors?.secondary,
    accentColor: colors?.accent,
    primaryFont: (brand?.fonts as { primary?: string })?.primary,
  };
  const values: SetupValues = {};
  for (const key of setupKeys) {
    const value = (fields as Record<string, unknown>)[key];
    const text = Array.isArray(value)
      ? value
          .map((item) => (typeof item === "string" ? item : item?.url))
          .filter(Boolean)
          .join("\n")
      : typeof value === "string"
        ? value
        : "";
    if (hasBrandValue(text)) values[key] = text;
  }
  const query = pending?.query || brand?.website || name;
  if (!values.business_name && !name.includes(".") && hasBrandValue(name))
    values.business_name = name;
  if (values.business_name === query && /^(?:https?:\/\/)?[^\s]+\.[a-z]{2,}/i.test(query))
    delete values.business_name;
  return {
    revision: brand?.updated_at || "",
    query,
    requestId: pending?.requestId || crypto.randomUUID(),
    values,
    edited: [],
    suggested: [],
    sources: [],
    notice: "",
  };
}
export function editSetup(draft: SetupDraft, key: SetupField, value: string): SetupDraft {
  return {
    ...draft,
    values: { ...draft.values, [key]: value },
    edited: [...new Set([...draft.edited, key])],
  };
}
// Research may return social or directory listings before an official website.
// Only promote the address supplied by the member to their website field.
export function businessWebsite(query: string) {
  const clue = query.trim();
  if (!/^(?:https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(?:[/?#]\S*)?$/i.test(clue)) return "";
  try {
    const url = new URL(/^https?:/i.test(clue) ? clue : "https://" + clue);
    if (
      /(^|\.)(facebook|instagram|linkedin|tiktok|youtube|x|yelp|google)\.com$/i.test(url.hostname)
    )
      return "";
    return url.origin + url.pathname;
  } catch {
    return "";
  }
}
export function mergeResearch(draft: SetupDraft, profile: WebsiteBrandProfile): SetupDraft {
  const values = { ...draft.values };
  for (const key of draft.suggested) if (!draft.edited.includes(key)) delete values[key];
  const incoming: SetupValues = {
    business_name: profile.businessName,
    description: profile.description,
    primary_audience: profile.primaryAudience,
    industry: profile.industry,
    offers: profile.offers.join("\n"),
    voice_traits: profile.voiceTraits.join("\n"),
    avoid_language: profile.avoidLanguage.join("\n"),
    proof_points: profile.proofPoints.join("\n"),
    calls_to_action: profile.callsToAction.join("\n"),
    platforms: profile.platforms.join("\n"),
    social_links: profile.socialLinks.join("\n"),
    mission: profile.mission,
    values: profile.values,
    taglines: profile.taglines,
    customers: profile.customers,
    competitors: profile.competitors,
    ...profile.visual,
    visual_style: profile.visual.visualStyle,
  };
  incoming.website = businessWebsite(draft.query);
  const suggested: SetupField[] = [];
  for (const key of setupKeys) {
    if (
      !draft.edited.includes(key) &&
      !hasBrandValue(values[key]) &&
      hasBrandValue(incoming[key])
    ) {
      values[key] = incoming[key];
      suggested.push(key);
    }
  }
  return { ...draft, values, suggested, sources: profile.sources, notice: profile.notice };
}
export function setupChanges(draft: SetupDraft): Partial<Brand> {
  const detail: Record<string, string> = {};
  const colors: Record<string, string> = {};
  const changes: Partial<Brand> = {};
  for (const key of new Set([
    ...draft.edited,
    ...draft.suggested,
    "business_name",
    "description",
  ] as SetupField[])) {
    const value = draft.values[key]?.trim() || "";
    const lines = value
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    switch (key) {
      case "business_name":
      case "description":
      case "website":
      case "industry":
      case "primary_audience":
      case "visual_style":
        changes[key] = value;
        break;
      case "offers":
      case "voice_traits":
      case "proof_points":
      case "calls_to_action":
      case "avoid_language":
      case "platforms":
        changes[key] = lines;
        break;
      case "social_links":
        changes.social_links = lines.map((url) => ({ url }));
        break;
      case "primaryColor":
      case "secondaryColor":
      case "accentColor":
        colors[key.replace("Color", "")] = value;
        break;
      case "primaryFont":
        changes.fonts = { primary: value };
        break;
      default:
        detail[key] = value;
    }
  }
  if (Object.keys(colors).length) changes.colors = colors;
  changes.brand_details = {
    ...detail,
    onboarding_research: { status: "reviewed" },
    confirmed_at: new Date().toISOString(),
    ...(draft.sources.length
      ? {
          source_references: JSON.stringify(draft.sources),
          research_notice: draft.notice,
        }
      : {}),
  };
  return changes;
}
