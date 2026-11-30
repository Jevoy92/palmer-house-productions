export type ResearchSource = { url: string; title: string; text: string };
/** A safe service-level message, never raw provider output or credentials. */
export class ResearchServiceError extends Error {}
export function publicResearchURL(raw: string): string | null {
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
    if (
      !/^https?:$/.test(url.protocol) ||
      url.username ||
      url.password ||
      url.port ||
      !url.hostname.includes(".") ||
      /^[\d.]+$/.test(url.hostname) ||
      url.hostname.includes(":") ||
      /\.(local|localhost|internal|test|invalid)$/.test(url.hostname)
    )
      return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}
export function researchInput(value: string) {
  const input = value.trim();
  if (input.length < 3 || input.length > 500)
    throw new Error("Add a website, handle, or business name and location.");
  const url = /\s/.test(input) ? null : publicResearchURL(input);
  if (!url && (/^\w+:\/\//.test(input) || /^https?:/i.test(input)))
    throw new Error("Use a public website or business name.");
  return {
    input,
    url,
    query: url
      ? `site:${new URL(url).hostname} about services business`
      : `${input} official business website`,
  };
}
export function researchRows(value: unknown): ResearchSource[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((row) => {
      if (!row || typeof row !== "object") return [];
      const item = row as Record<string, unknown>;
      const url = typeof item.url === "string" ? publicResearchURL(item.url) : null;
      if (!url) return [];
      return [
        {
          url,
          title: String(item.title || new URL(url).hostname).slice(0, 180),
          text: String(item.markdown || item.description || "").slice(0, 18000),
        },
      ];
    })
    .slice(0, 3);
}

export async function collectBusinessResearch(
  value: string,
  firecrawl: (action: "search" | "scrape", body: Record<string, unknown>) => Promise<unknown>,
  options?: { query: string; onReading?: (title: string) => Promise<void> },
) {
  const input = researchInput(value);
  const notices: string[] = [];
  const sources: ResearchSource[] = [];
  const scrape = async (url: string, fallbackTitle: string) => {
    const response = await firecrawl("scrape", {
      url,
      formats: ["markdown"],
      onlyMainContent: true,
      timeout: 15000,
      proxy: "basic",
    });
    const data = response as {
      markdown?: string;
      metadata?: { sourceURL?: string; title?: string };
    } | null;
    const finalURL = publicResearchURL(data?.metadata?.sourceURL || url);
    if (!finalURL || typeof data?.markdown !== "string" || data.markdown.trim().length < 40)
      return null;
    return {
      url: finalURL,
      title: String(data.metadata?.title || fallbackTitle).slice(0, 180),
      text: data.markdown.slice(0, 18000),
    };
  };
  // Search snippets are discovery clues, not evidence. Only successfully read pages reach the model.
  let candidates: ResearchSource[] = [];
  try {
    const found = await firecrawl("search", {
      query: options?.query || input.query,
      limit: 3,
      sources: ["web"],
      timeout: 10000,
    });
    candidates = researchRows(
      Array.isArray(found) ? found : (found as { web?: unknown } | null)?.web,
    );
  } catch (error) {
    if (error instanceof ResearchServiceError) throw error;
    notices.push("Web search was unavailable for this lookup.");
  }
  const targets = input.url
    ? [
        { url: input.url, title: new URL(input.url).hostname },
        ...candidates.filter(
          (s) =>
            new URL(s.url).hostname.replace(/^www\./, "") ===
            new URL(input.url!).hostname.replace(/^www\./, ""),
        ),
      ]
    : candidates;
  const seen = new Set<string>();
  for (const target of targets) {
    if (seen.has(target.url)) continue;
    seen.add(target.url);
    if (seen.size > 3) break;
    try {
      await options?.onReading?.(target.title);
      const source = await scrape(target.url, target.title);
      if (source) sources.push(source);
    } catch (error) {
      if (error instanceof ResearchServiceError) throw error;
      notices.push(`Could not read ${new URL(target.url).hostname}.`);
    }
  }
  if (!sources.length)
    throw new Error(
      "We couldn’t verify enough public information. Add your website, business name and city, or enter a short description yourself.",
    );
  return { sources, notices, input };
}
