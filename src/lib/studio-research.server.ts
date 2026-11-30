import { collectBusinessResearch } from "./studio-research";
import { beginStudioResearchCall } from "./studio-credit-runtime.server";

/** One search and at most three ordinary scrapes. No crawl, agents, paid proxy, or retry loop. */
async function firecrawl(action: "search" | "scrape", body: Record<string, unknown>) {
  const key = process.env.FIRECRAWL_API_KEY;
  const gatewayKey = process.env.LOVABLE_API_KEY;
  if (!key || !gatewayKey)
    throw new Error(
      "Live business research is not connected yet. You can still enter your brand details.",
    );
  beginStudioResearchCall(action);
  const response = await fetch(`https://connector-gateway.lovable.dev/firecrawl/v2/${action}`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(25000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${gatewayKey}`,
      "X-Connection-Api-Key": key,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    await response.body?.cancel();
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
