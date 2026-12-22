import { z } from "zod";
import { FilmManifest, filmPals, filmWorkerStages, type FilmPal } from "./pal-film/contract.ts";
import {
  FilmFactInput,
  filmContext,
  localDateIn,
  planDay,
  type FilmFact,
  type FilmHistory,
} from "./pal-film/planner.ts";
import { filmFileName } from "./pal-film/share.ts";
import { verifyWorkerSignature } from "./pal-film/worker-auth.ts";
import {
  addressesOwner,
  planFingerprint,
  validateFilm,
  verificationIssues,
  type FilmVerification,
} from "./pal-film/validate.ts";
import { authorizedStudioClient } from "./studio-auth.server";
import { isStudioOperator, studioBillingAdmin } from "./studio-credit-runtime.server";
import { studioErrorMessage } from "./studio-error-message";
import { storyCandidate } from "./pal-film/story-context.ts";
import {
  FilmRequest,
  type FilmFactView,
  type FilmSlotView,
  type FilmSnapshot,
} from "./studio-film";

/**
 * Daily Pal Stories: finished films.
 * Members reach this through /api/studio/films; the render worker through the
 * signed /api/public/studio-film-worker. Reading the feed, retrying and
 * re-planning never touch the credit ledger. During the pilot no film debits credits.
 */
const BUCKET = "studio-films";
const LEASE_SECONDS = 300;
type Admin = ReturnType<typeof studioBillingAdmin>;
type SlotRow = {
  workspace_id: string;
  local_date: string;
  pal: FilmPal;
  status: FilmSlotView["status"];
  generation: number;
  fact_id: string | null;
  manifest: unknown;
  fingerprint: string | null;
  variety: FilmHistory | null;
  block_code: string | null;
  lease_token: string | null;
  video_path: string | null;
  cover_path: string | null;
  bytes: number | null;
};
type FactRow = { id: string; workspace_id: string; status: FilmFact["status"]; body: unknown };

/** A deployment-wide stop, independent of each workspace's flag. */
function filmsPaused() {
  return process.env.STUDIO_DAILY_FILMS === "off";
}
function toFact(row: FactRow, today = new Date().toISOString().slice(0, 10)): FilmFact | null {
  if (row.status === "approved" && row.body && typeof row.body === "object" && "contextVersion" in row.body) {
    const candidate = storyCandidate(row.body, row.workspace_id, today);
    return candidate?.id === row.id ? candidate : null;
  }
  const body = FilmFactInput.safeParse(row.body);
  return body.success
    ? { ...body.data, id: row.id, workspaceId: row.workspace_id, status: row.status }
    : null;
}
async function loadFacts(admin: Admin, workspaceId: string, today: string) {
  const result = await admin
    .from("studio_film_facts")
    .select("id,workspace_id,status,body")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: true })
    .limit(200);
  if (result.error) throw new Error("Your approved facts could not load.");
  return (result.data as FactRow[]).map(row => toFact(row, today)).filter((fact): fact is FilmFact => !!fact);
}
function shiftDate(date: string, days: number) {
  const value = new Date(date + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
function objectPaths(job: {
  workspaceId: string;
  localDate: string;
  pal: string;
  generation: number;
  token: string;
}) {
  // The lease is part of the name, so an older attempt can never overwrite a newer file.
  const base = `${job.workspaceId}/${job.localDate}/${job.pal}-g${job.generation}-${job.token.slice(0, 8)}`;
  return { video: `${base}.mp4`, cover: `${base}.jpg` };
}

async function snapshot(
  admin: Admin,
  workspaceId: string,
  userId: string,
  role: string,
): Promise<FilmSnapshot> {
  const operator = isStudioOperator(userId);
  const settings = await admin
    .from("studio_film_settings")
    .select("enabled,time_zone")
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (settings.error) throw new Error("Finished films could not load.");
  const timeZone = settings.data?.time_zone || "UTC";
  const localDate = localDateIn(timeZone);
  const base = { operator, canApprove: role === "owner" || role === "admin", timeZone, localDate };
  if (!settings.data?.enabled || filmsPaused())
    return { ...base, enabled: false, slots: [], earlier: [], facts: [] };

  const facts = await loadFacts(admin, workspaceId, localDate);
  const read = () =>
    admin
      .from("studio_film_slots")
      .select(
        "workspace_id,local_date,pal,status,generation,fact_id,manifest,fingerprint,variety,block_code,lease_token,video_path,cover_path,bytes",
      )
      .eq("workspace_id", workspaceId)
      .gte("local_date", shiftDate(localDate, -45))
      .lte("local_date", localDate)
      .order("local_date", { ascending: false })
      .limit(400);
  let rows = await read();
  if (rows.error) throw new Error("Finished films could not load.");
  let all = rows.data as SlotRow[];

  // Plan every open slot of today together. Idempotent: an existing slot is never replaced.
  const open = filmPals.filter(
    (pal) => !all.some((row) => row.local_date === localDate && row.pal === pal),
  );
  if (open.length && facts.some((fact) => fact.status === "approved" || fact.status === "verified")) {
    const brand = await admin
      .from("brand_profiles")
      .select("business_name,colors")
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    const name = brand.data?.business_name?.trim();
    if (name) {
      const history = all
        .filter((row) => row.variety && row.status !== "insufficient_material")
        .map((row) => ({
          ...row.variety!,
          pal: row.pal,
          localDate: row.local_date,
          factId: row.fact_id,
        }));
      const plan = planDay({
        workspaceId,
        localDate,
        timeZone,
        brand: { name, colors: brand.data?.colors as Record<string, string> | null },
        facts,
        history,
        pals: open,
      });
      const slots = await Promise.all(
        plan.slots.map(async (slot) => ({
          pal: slot.pal,
          status: slot.status,
          factId: slot.factId ?? "",
          manifest: slot.manifest,
          fingerprint: slot.manifest ? await planFingerprint(slot.manifest) : null,
          variety: slot.variety,
          codes: slot.codes,
        })),
      );
      const saved = await admin.rpc("studio_film_plan_day", {
        wid: workspaceId,
        actor: userId,
        day: localDate,
        tz: timeZone,
        slots,
      });
      if (saved.error) console.error("Daily film plan was not saved", saved.error.message);
      rows = await read();
      if (!rows.error) all = rows.data as SlotRow[];
    }
  }

  // Only a verified export receives a private, short-lived address.
  const ready = all.filter(
    (row) =>
      row.status === "ready" &&
      row.local_date >= shiftDate(localDate, -6) &&
      row.video_path?.startsWith(workspaceId + "/") &&
      row.cover_path?.startsWith(workspaceId + "/"),
  );
  const urls = new Map<string, string>();
  if (ready.length) {
    const signed = await admin.storage.from(BUCKET).createSignedUrls(
      ready.flatMap((row) => [row.video_path!, row.cover_path!]),
      1800,
    );
    for (const item of signed.data || [])
      if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  }
  const view = (row: SlotRow): FilmSlotView => {
    const basic = {
      pal: row.pal,
      localDate: row.local_date,
      status: row.status,
      code: row.block_code,
    };
    const film = row.status === "ready" ? FilmManifest.safeParse(row.manifest) : null;
    const videoUrl = urls.get(row.video_path || "");
    const coverUrl = urls.get(row.cover_path || "");
    if (!film?.success || !videoUrl || !coverUrl)
      return row.status === "ready"
        ? { ...basic, status: "blocked", code: "file_unavailable" }
        : basic;
    const fact = facts.find((item) => item.id === row.fact_id);
    return {
      ...basic,
      film: {
        videoUrl,
        coverUrl,
        caption: film.data.share.caption,
        description: film.data.share.description,
        takeaway: film.data.angle.takeaway,
        durationMs: film.data.render.durationMs,
        bytes: Number(row.bytes),
        fileName: filmFileName(film.data.brandSnapshot.name, row.pal, row.local_date),
        evidence: fact?.storyContext
          ? fact.storyContext.sources.map(source => ({ source: source.locator, date: source.retrievedOn }))
          : fact ? [{ source: fact.sourceNote, date: fact.sourceDate }] : [],
      },
    };
  };
  const today = all.filter((row) => row.local_date === localDate);
  return {
    ...base,
    enabled: true,
    slots: filmPals.flatMap((pal) => today.filter((row) => row.pal === pal).map(view)),
    earlier: ready.filter((row) => row.local_date !== localDate).map(view),
    // The legacy fact editor remains available; researched contexts are not flattened into it.
    facts: facts.filter(fact => !fact.storyContext).map(({ workspaceId: _workspace, storyContext: _context, ...fact }): FilmFactView => ({ ...fact, status: fact.status === "verified" ? "approved" : fact.status })),
  };
}

export async function handleStudioFilms(request: Request): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  try {
    const token = request.headers.get("authorization")?.replace(/^Bearer /i, "");
    if (!token)
      return Response.json({ error: "Sign in to your Studio." }, { status: 401, headers });
    const text = await request.text();
    if (text.length > 12000)
      return Response.json({ error: "This request is too large." }, { status: 413, headers });
    const input = FilmRequest.parse(JSON.parse(text));
    // Membership is verified with the member's own session before any privileged read.
    const { user, role } = await authorizedStudioClient(token, input.workspaceId);
    const admin = studioBillingAdmin();
    const wid = input.workspaceId;
    const manager = role === "owner" || role === "admin";
    switch (input.action) {
      case "snapshot":
        break;
      case "flag": {
        if (!isStudioOperator(user.id))
          throw new Error("Only Palmer House can change this rollout.");
        try {
          new Intl.DateTimeFormat("en", { timeZone: input.timeZone });
        } catch {
          throw new Error("Choose a valid time zone.");
        }
        const saved = await admin.from("studio_film_settings").upsert({
          workspace_id: wid,
          enabled: input.enabled,
          time_zone: input.timeZone,
          updated_by: user.id,
          updated_at: new Date().toISOString(),
        });
        if (saved.error) throw new Error("The rollout setting was not saved.");
        break;
      }
      case "fact_save": {
        const words = [
          input.fact.question,
          input.fact.statement,
          input.fact.reason,
          input.fact.payoff,
          input.fact.offer,
          input.fact.caption,
        ];
        if (words.some(addressesOwner))
          throw new Error("Write these lines for your audience, not as filming notes.");
        const count = await admin
          .from("studio_film_facts")
          .select("id", { count: "exact", head: true })
          .eq("workspace_id", wid);
        if ((count.count ?? 0) >= 200) throw new Error("This workspace has reached 200 facts.");
        const saved = await admin
          .from("studio_film_facts")
          .insert({ workspace_id: wid, status: "pending", body: input.fact, created_by: user.id });
        if (saved.error) throw new Error("This fact was not saved.");
        break;
      }
      case "fact_approve": {
        if (!manager) throw new Error("Only an owner or admin can approve a fact.");
        const saved = await admin
          .from("studio_film_facts")
          .update({
            status: "approved",
            approved_by: user.id,
            approved_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("workspace_id", wid)
          .eq("id", input.id)
          .eq("status", "pending")
          .select("id");
        if (saved.error || !saved.data?.length)
          throw new Error("This fact is no longer waiting for approval.");
        break;
      }
      case "fact_revoke": {
        const result = await admin.rpc("studio_film_revoke_fact", {
          wid,
          actor: user.id,
          fact: input.id,
        });
        if (result.error) throw new Error(result.error.message);
        const paths = ((result.data as string[]) || []).filter((path) =>
          path.startsWith(wid + "/"),
        );
        if (paths.length) await admin.storage.from(BUCKET).remove(paths);
        break;
      }
      case "event": {
        const slot = await admin
          .from("studio_film_slots")
          .select("generation,status")
          .eq("workspace_id", wid)
          .eq("local_date", input.localDate)
          .eq("pal", input.pal)
          .maybeSingle();
        if (slot.error || slot.data?.status !== "ready")
          throw new Error("This film is no longer available.");
        const saved = await admin.from("studio_film_events").insert({
          workspace_id: wid,
          local_date: input.localDate,
          pal: input.pal,
          generation: slot.data.generation,
          user_id: user.id,
          kind: input.kind,
        });
        if (saved.error) throw new Error("Your feedback was not saved.");
        return Response.json({ ok: true }, { headers });
      }
    }
    return Response.json(await snapshot(admin, wid, user.id, role), { headers });
  } catch (error) {
    return Response.json(
      { error: studioErrorMessage(error) },
      {
        status: error instanceof Error && error.message.includes("session has expired") ? 401 : 400,
        headers,
      },
    );
  }
}

const jobKey = {
  workspaceId: z.string().uuid(),
  localDate: z.iso.date(),
  pal: z.enum(filmPals),
  generation: z.number().int().min(1),
  token: z.string().uuid(),
};
const WorkerRequest = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claim"), worker: z.string().min(1).max(80) }),
  z.object({ action: z.literal("stage"), ...jobKey, stage: z.enum(filmWorkerStages) }),
  z.object({ action: z.literal("upload"), ...jobKey }),
  z.object({
    action: z.literal("fail"),
    ...jobKey,
    code: z.string().min(2).max(60),
    transient: z.boolean(),
  }),
  z.object({
    action: z.literal("complete"),
    ...jobKey,
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    report: z.record(z.string(), z.unknown()),
  }),
]);

export async function handleFilmWorker(request: Request): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  const body = await request.text();
  if (!process.env.STUDIO_FILM_WORKER_SECRET)
    return Response.json(
      { error: "The render worker is not connected." },
      { status: 503, headers },
    );
  if (
    body.length > 40000 ||
    !verifyWorkerSignature(
      process.env.STUDIO_FILM_WORKER_SECRET,
      request.headers.get("x-film-timestamp") ?? "",
      request.headers.get("x-film-signature") ?? "",
      body,
    )
  )
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  try {
    const raw: unknown = JSON.parse(body);
    if (raw && typeof raw === "object" && "action" in raw && typeof raw.action === "string" && raw.action.startsWith("diagnostic_")) {
      const { handleFilmDiagnostic } = await import("./studio-film-diagnostic.server");
      const result = await handleFilmDiagnostic(raw);
      result.headers.set("Cache-Control", "no-store");
      return result;
    }
    const input = WorkerRequest.parse(raw);
    const admin = studioBillingAdmin();
    if (input.action === "claim") {
      if (filmsPaused()) return Response.json({ job: null }, { headers });
      const max = Math.min(8, Math.max(1, Number(process.env.STUDIO_FILMS_MAX_ACTIVE || "2") || 2));
      const claimed = await admin.rpc("studio_film_claim", {
        worker_name: input.worker,
        max_active: max,
        lease_seconds: LEASE_SECONDS,
      });
      if (claimed.error) throw new Error(claimed.error.message);
      const job = claimed.data as null | {
        workspaceId: string;
        localDate: string;
        factId: string;
        fact: unknown;
        [key: string]: unknown;
      };
      if (!job) return Response.json({ job: null }, { headers });
      const fact = toFact({
        id: job.factId,
        workspace_id: job.workspaceId,
        status: "approved",
        body: job.fact,
      }, job.localDate);
      // The worker receives only this job's plan and the one claim it rests on.
      return Response.json(
        {
          job: { ...job, fact: undefined, context: filmContext(fact ? [fact] : [], job.localDate) },
        },
        { headers },
      );
    }
    const key = {
      wid: input.workspaceId,
      day: input.localDate,
      p: input.pal,
      token: input.token,
      gen: input.generation,
    };
    const paths = objectPaths(input);
    const discard = () => admin.storage.from(BUCKET).remove([paths.video, paths.cover]);
    if (input.action === "stage") {
      const result = await admin.rpc("studio_film_stage", {
        ...key,
        stage: input.stage,
        lease_seconds: LEASE_SECONDS,
      });
      if (result.error) throw new Error(result.error.message);
      return Response.json({ ok: result.data === true }, { headers });
    }
    if (input.action === "fail") {
      const result = await admin.rpc("studio_film_fail", {
        ...key,
        code: input.code,
        transient: input.transient,
      });
      if (result.error) throw new Error(result.error.message);
      // A late duplicate from a finished attempt must never remove a delivered film.
      if (result.data !== "stale") await discard();
      return Response.json({ status: result.data }, { headers });
    }
    const current = await admin
      .from("studio_film_slots")
      .select("status,generation,lease_token,manifest,fingerprint")
      .eq("workspace_id", input.workspaceId)
      .eq("local_date", input.localDate)
      .eq("pal", input.pal)
      .maybeSingle();
    const slot = current.data as Pick<
      SlotRow,
      "status" | "generation" | "lease_token" | "manifest" | "fingerprint"
    > | null;
    if (
      current.error ||
      !slot ||
      slot.lease_token !== input.token ||
      slot.generation !== input.generation ||
      !(filmWorkerStages as readonly string[]).includes(slot.status)
    )
      return Response.json({ status: "stale" }, { headers });
    if (input.action === "upload") {
      const [video, cover] = await Promise.all(
        [paths.video, paths.cover].map((path) =>
          admin.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: true }),
        ),
      );
      if (video.error || cover.error) throw new Error("Upload could not be prepared.");
      return Response.json(
        { video: video.data.signedUrl, cover: cover.data.signedUrl },
        { headers },
      );
    }

    // complete: re-check everything the server can see before the atomic promote.
    const fail = async (code: string, transient = false) => {
      const result = await admin.rpc("studio_film_fail", { ...key, code, transient });
      if (result.error) throw new Error(result.error.message);
      if (result.data !== "stale") await discard();
      return Response.json({ status: result.data, code }, { headers });
    };
    const film = FilmManifest.safeParse(slot.manifest);
    if (!film.success) return fail("schema_invalid");
    const print = await planFingerprint(film.data);
    if (print !== slot.fingerprint || print !== input.fingerprint) return fail("plan_changed");
    const report = input.report as unknown as FilmVerification;
    let failed: string[];
    try {
      failed = verificationIssues(report, film.data);
    } catch {
      failed = ["verification_missing"];
    }
    if (failed.length) return fail(failed[0]);
    // Rights and truth are re-checked at release against the live inventory.
    const facts = await loadFacts(admin, input.workspaceId, input.localDate);
    const recheck = validateFilm(film.data, filmContext(facts, input.localDate));
    if (!recheck.ok) return fail(recheck.issues[0].code);
    const folder = paths.video.slice(0, paths.video.lastIndexOf("/"));
    const listed = await admin.storage
      .from(BUCKET)
      .list(folder, { limit: 100, search: paths.video.slice(folder.length + 1, -4) });
    const sizeOf = (path: string) =>
      Number(
        (listed.data || []).find((item) => `${folder}/${item.name}` === path)?.metadata?.size ?? -1,
      );
    if (
      listed.error ||
      sizeOf(paths.video) !== report.bytes ||
      sizeOf(paths.cover) !== report.cover.bytes
    )
      return fail("upload_incomplete", true);
    const promoted = await admin.rpc("studio_film_promote", {
      ...key,
      print,
      video: paths.video,
      cover: paths.cover,
      size: report.bytes,
      digest: report.sha256,
      report,
      ms: Math.round(report.renderMs),
    });
    if (promoted.error) throw new Error(promoted.error.message);
    if (String(promoted.data).startsWith("blocked")) await discard();
    return Response.json({ status: promoted.data }, { headers });
  } catch (error) {
    console.error("Film worker request failed", error instanceof Error ? error.message : error);
    return Response.json({ error: "Request failed" }, { status: 400, headers });
  }
}
