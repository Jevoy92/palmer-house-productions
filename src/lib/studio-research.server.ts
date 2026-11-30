import { collectBusinessResearch, ResearchServiceError } from "./studio-research";
import { beginStudioResearchCall } from "./studio-credit-runtime.server";

/** One search and at most three ordinary scrapes. No crawl, agents, paid proxy, or retry loop. */
async function firecrawl(action: "search" | "scrape", body: Record<string, unknown>) {
  const key = process.env.FIRECRAWL_API_KEY;
  const gatewayKey = process.env.LOVABLE_API_KEY;
  if (!key || !gatewayKey) {
    console.error("Studio research unavailable", {
      code: "configuration",
      researchKeyPresent: Boolean(key),
      gatewayKeyPresent: Boolean(gatewayKey),
    });
    throw new ResearchServiceError(
      "Live research is temporarily unavailable because its connection needs attention. Your details are safe; you can enter them yourself for now.",
    );
  }
  try {
    beginStudioResearchCall(action);
  } catch {
    console.error("Studio research unavailable", { code: "usage_reservation", action });
    throw new ResearchServiceError(
      "We couldn’t start this research within its usage allowance. No further sources were requested. You can enter your details or try again later.",
    );
  }
  let response: Response;
  try {
    response = await fetch(`https://connector-gateway.lovable.dev/firecrawl/v2/${action}`, {
      method: "POST",
      // Older Workers runtimes reject "error" before sending the request. Manual
      // keeps credentials at this fixed gateway; all 3xx responses fail below.
      redirect: "manual",
      signal: AbortSignal.timeout(25000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${gatewayKey}`,
        "X-Connection-Api-Key": key,
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    const timedOut = error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name);
    console.error("Studio research unavailable", {
      code: timedOut ? "timeout" : "transport",
      action,
    });
    throw new ResearchServiceError(
      timedOut
        ? "The research service took too long to respond. Your details are safe. Please try again or enter them yourself."
        : "We couldn’t connect to the research service. Your details are safe. Please try later or enter them yourself.",
    );
  }
  if (!response.ok) {
    await response.body?.cancel();
    console.error("Studio research provider failure", { action, status: response.status });
    // A site may deny one page even when the search and other reads succeeded.
    // Skip this source; do not discard usable evidence or retry around the block.
    if (action === "scrape" && response.status === 403)
      throw new Error("This page does not allow automated reading. Choose another public source.");
    if (
      (response.status >= 300 && response.status < 400) ||
      [401, 402, 403, 429].includes(response.status) ||
      response.status >= 500
    )
      throw new ResearchServiceError(
        "The research service is temporarily unavailable. Your brand details are safe. Please try later or enter them yourself.",
      );
    throw new Error(
      "That source could not be reached. Try a different link or add a short description.",
    );
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The research service returned no results.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.length;
    if (size > 1500000) {
      await reader.cancel();
      throw new Error("That source is too large. Try its About page.");
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of chunks) {
    bytes.set(part, offset);
    offset += part.length;
  }
  const value = JSON.parse(new TextDecoder().decode(bytes));
  if (value.success === false) throw new Error("The research service could not read that source.");
  return value.data;
}
export const researchBusiness = (value: string) => collectBusinessResearch(value, firecrawl);

export const researchPublicTopic = (query: string, onReading?: (title: string) => Promise<void>) =>
  collectBusinessResearch(query, firecrawl, { query, onReading });
