import { FilmManifest, filmPals, type FilmPal } from "./pal-film/contract.ts";
import {
  FilmFactInput,
  localDateIn,
  type FilmFact,
  type FilmHistory,
} from "./pal-film/planner.ts";
import { filmFileName } from "./pal-film/share.ts";
import { addressesOwner } from "./pal-film/validate.ts";
import { filmRolloutChangeAllowed } from "./pal-film/export-policy.ts";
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
 * Members reach this through /api/studio/films. Private existing films remain
 * readable; automatic export and new queue creation are off pending a supported
 * replacement. No dedicated worker endpoint, shared secret or hosting setup.
 */
const BUCKET = "studio-films";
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
  const rows = await read();
  if (rows.error) throw new Error("Finished films could not load.");
  const all = rows.data as SlotRow[];

  // Do not create jobs for an export path that no longer exists.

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
        if (!filmRolloutChangeAllowed(input.enabled))
          throw new Error("Automatic film export is not connected yet. No workspace was enabled.");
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
