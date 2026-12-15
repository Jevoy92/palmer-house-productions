import { AsyncLocalStorage } from "node:async_hooks";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "./supabase/client";
import {
  studioCreditAllowance,
  studioCreditOperations,
  type StudioCreditOperation,
} from "./studio-credits";
import { authorizedStudioClient } from "./studio-auth.server";

export function studioBillingAdmin() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!key)
    throw new Error(
      "Usage protection is not connected yet. Your workspace owner can finish billing setup; no generation was started.",
    );
  return createClient(process.env.SUPABASE_URL || SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export function studioGlobalBudget() {
  const value = Number(process.env.STUDIO_AI_MONTHLY_BUDGET_USD || "1000");
  if (!Number.isFinite(value) || value <= 0 || value > 1_000_000)
    throw new Error("The provider spending limit needs configuration.");
  return value;
}
export function isStudioOperator(userId: string) {
  return (process.env.STUDIO_BILLING_OPERATOR_IDS || "")
    .split(",")
    .map((v) => v.trim())
    .includes(userId);
}
export type ProviderUsage = {
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  images: number;
  estimatedCostUsd: number;
  audioSeconds?: number;
  costBasis: "reported_tokens" | "reserved_ceiling" | "validated_audio_duration";
};
type Run = {
  id: string;
  operation: StudioCreditOperation | "automatic_feed" | "automatic_idea" | "automatic_visual";
  ceiling: number;
  audioSeconds?: number;
  calls: ProviderUsage[];
};
const context = new AsyncLocalStorage<Run>();
const operationCeilings: Record<
  StudioCreditOperation | "automatic_feed" | "automatic_idea" | "automatic_visual",
  number
> = {
  chat: 0.005,
  directions: 0.015,
  analysis: 0.5,
  campaign: 0.5,
  image: 0.15,
  pdf: 0.05,
  avatar: 0.1,
  feed: 0.025,
  automatic_feed: 0.025,
  automatic_idea: 0.025,
  automatic_visual: 0.15,
  transcription: 0.01,
};
import { studioModelRates } from "./studio-model-rates";
export { studioModelRates } from "./studio-model-rates";
export function studioCallLimits() {
  const run = context.getStore();
  return {
    maxInputTokens: 20000,
    maxOutputTokens: run?.operation === "campaign" ? 12000 : run?.operation === "pdf" ? 7000 : 4000,
    imageSize: run?.operation === "avatar" ? "1K" : "2K",
  } as const;
}
export function beginStudioProviderCall(
  model: string,
  inputTokens: number,
  outputTokens: number,
  images = 0,
) {
  const run = context.getStore();
  if (!run) throw new Error("A prepaid usage reservation is required before contacting AI.");
  const rates = studioModelRates[model];
  if (!rates)
    throw new Error(
      "This AI model has no approved cost profile. Ask Palmer House to configure it before generating.",
    );
  if (
    run.calls.filter((call) => !call.model.startsWith("firecrawl/")).length >=
    (["campaign", "chat"].includes(run.operation) ? 2 : 1)
  )
    throw new Error("The generation reached its reserved call limit. Please retry.");
  const imageRate = run.operation === "avatar" ? rates.image1k : rates.image2k;
  if (images && !imageRate) throw new Error("This image model has no approved image price.");
  const ceiling =
    ((inputTokens * rates.input + outputTokens * rates.output) / 1_000_000 +
      images * (imageRate || 0)) *
    1.25;
  if (
    run.calls.reduce((sum, item) => sum + item.estimatedCostUsd, 0) + ceiling >
    run.ceiling + 0.000001
  )
    throw new Error(
      "This model or request exceeds the reserved generation budget. Ask Palmer House to adjust its cost profile. No request was sent.",
    );
  const call: ProviderUsage = {
    model,
    inputTokens: null,
    outputTokens: null,
    images,
    estimatedCostUsd: ceiling,
    costBasis: "reserved_ceiling",
  };
  run.calls.push(call);
  return (usage?: { prompt_tokens?: number; completion_tokens?: number }) => {
    if (
      Number.isSafeInteger(usage?.prompt_tokens) &&
      Number.isSafeInteger(usage?.completion_tokens) &&
      usage!.prompt_tokens! >= 0 &&
      usage!.completion_tokens! >= 0
    ) {
      call.inputTokens = usage!.prompt_tokens!;
      call.outputTokens = usage!.completion_tokens!;
      // Image output token billing differs by gateway. Retain fixed resolution price
      // plus text tokens as a conservative estimate; never label this an invoice cost.
      call.estimatedCostUsd =
        ((call.inputTokens * rates.input + call.outputTokens * rates.output) / 1_000_000 +
          images * (imageRate || 0)) *
        1.25;
      call.costBasis = "reported_tokens";
    }
  };
}
/** A saved result may exist after a network timeout; leave the debit reserved for reconciliation. */
export class StudioCreditReconciliationError extends Error {
  readonly usageId: string | undefined;
  constructor(message: string, usageId = currentStudioUsageId()) {
    super(message);
    this.usageId = usageId;
  }
}

// The database finalizer locks the usage row and ignores a previously settled
// ID. A lost response can safely retry this exact outcome, never the debit or AI.
async function finishUsage(
  admin: ReturnType<typeof studioBillingAdmin>,
  run: Run,
  outcome: "completed" | "released",
) {
  const args = {
    usage_id: run.id,
    outcome,
    provider_cost: run.calls.reduce((sum, row) => sum + row.estimatedCostUsd, 0),
    provider_calls: run.calls,
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await admin.rpc("finish_studio_credits", args);
      if (!result.error) return true;
      if (result.status !== 0 && !(result.status >= 500)) return false;
    } catch {
      // A network disconnect may have happened after the transaction committed.
    }
  }
  return false;
}

export async function withStudioCredits<T>(
  auth: { accessToken: string; workspaceId: string },
  operation: StudioCreditOperation | "automatic_feed" | "automatic_idea" | "automatic_visual",
  work: () => Promise<T>,
  metering?: { audioSeconds: number },
): Promise<T> {
  if (!process.env.LOVABLE_API_KEY)
    throw new Error("AI is not configured for this project. No credits were used.");
  const { user } = await authorizedStudioClient(auth.accessToken, auth.workspaceId);
  const admin = studioBillingAdmin();
  const sub = await admin
    .from("workspace_subscriptions")
    .select("plan,paid_plan,status")
    .eq("workspace_id", auth.workspaceId)
    .single();
  if (sub.error || !sub.data)
    throw new Error("Could not load your membership. No credits were used.");
  const plan = (
    sub.data.status === "active" ? sub.data.paid_plan : sub.data.plan
  ) as keyof typeof studioCreditAllowance;
  const allowance = studioCreditAllowance[plan];
  if (allowance === undefined) throw new Error("Your membership plan is unavailable.");
  // Proactive work uses the same member wallet as requested work. No separate free-work cap.
  const billedOperation =
    operation === "automatic_feed"
      ? "feed"
      : operation === "automatic_idea"
        ? "directions"
        : operation === "automatic_visual"
          ? "image"
          : operation;
  const voice =
    operation === "transcription"
      ? (await import("./studio-transcription")).studioVoiceQuote(metering?.audioSeconds || 0)
      : null;
  const ceiling = voice?.costCeilingUsd ?? operationCeilings[operation];
  const reserved = await admin.rpc("reserve_studio_credits", {
    target_workspace_id: auth.workspaceId,
    actor_id: user.id,
    operation_name: billedOperation,
    credit_count: voice?.credits ?? studioCreditOperations[billedOperation].credits,
    cost_ceiling: ceiling,
    global_monthly_budget: studioGlobalBudget(),
    workspace_monthly_budget: allowance * 0.005 + (plan === "trial" ? 2 : 4),
    automatic_monthly_budget: plan === "trial" ? 2 : 4,
    allowance,
  });
  if (reserved.error || !reserved.data)
    throw new Error(
      reserved.error?.message || "Could not reserve credits. No generation was started.",
    );
  const run: Run = {
    id: reserved.data,
    operation,
    ceiling,
    audioSeconds: voice?.seconds,
    calls: [],
  };
  let result: T;
  try {
    result = await context.run(run, work);
  } catch (error) {
    // A nested research pass has its own reservation. If saving that pass is
    // uncertain, keep its hold and release the unused parent idea or discussion.
    if (
      error instanceof StudioCreditReconciliationError &&
      (!error.usageId || error.usageId === run.id)
    ) {
      console.error("Studio usage needs reconciliation", { usageId: run.id });
      throw error;
    }
    if (!(await finishUsage(admin, run, "released"))) {
      console.error("Studio credit release pending reconciliation", { usageId: run.id });
      throw new StudioCreditReconciliationError(
        operation === "transcription"
          ? "Your recording did not finish and its credit release is still being confirmed. Keep this recording and contact Palmer House before retrying."
          : "This request did not finish and its credit release is still being confirmed. Keep this request and contact Palmer House before starting another one.",
        run.id,
      );
    }
    throw error;
  }
  // If the output is saved but bookkeeping fails, preserve the success and debit.
  // Never refund a completed artifact or invite a second paid generation.
  if (!(await finishUsage(admin, run, "completed")))
    console.error("Studio credit completion pending reconciliation", { usageId: run.id });
  return result;
}

/** Non-secret reference lets operators reconcile a saved file after a DB timeout. */
export function currentStudioUsageId() {
  return context.getStore()?.id;
}

/** Fixed-duration transcription pricing, with the same 25% operating contingency. */
export function beginStudioTranscriptionCall(model: string, seconds: number) {
  const run = context.getStore();
  if (!run || run.operation !== "transcription")
    throw new Error("A voice usage reservation is required before transcription.");
  if (model !== "google/gemini-3.5-transcribe")
    throw new Error("This transcription model has no approved duration price.");
  if (run.calls.length)
    throw new Error("Only one transcription request is allowed per reservation.");
  const cost = (seconds / 60) * 0.0045 * 1.25;
  if (
    !Number.isFinite(seconds) ||
    seconds <= 0 ||
    seconds > 300 ||
    seconds !== run.audioSeconds ||
    cost > run.ceiling
  )
    throw new Error("The audio exceeds its reserved usage budget.");
  run.calls.push({
    model,
    inputTokens: null,
    outputTokens: null,
    images: 0,
    audioSeconds: seconds,
    estimatedCostUsd: cost,
    costBasis: "validated_audio_duration",
  });
}

/** Conservative operating reserve for managed research, not a provider invoice quote. */
export function beginStudioResearchCall(action: "search" | "scrape") {
  const run = context.getStore();
  if (!run || run.operation !== "analysis") throw new Error("Reserve research usage first.");
  const model = `firecrawl/${action}`;
  if (run.calls.filter((call) => call.model === model).length >= (action === "search" ? 1 : 3))
    throw new Error("This lookup reached its research limit.");
  const cost = 0.1;
  if (run.calls.reduce((sum, call) => sum + call.estimatedCostUsd, 0) + cost > run.ceiling)
    throw new Error("This lookup reached its research budget.");
  run.calls.push({
    model,
    inputTokens: null,
    outputTokens: null,
    images: 0,
    estimatedCostUsd: cost,
    costBasis: "reserved_ceiling",
  });
}
