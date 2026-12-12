import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const { PGlite } = await import(pathToFileURL(process.env.STUDIO_PGLITE_MODULE).href);
const db = new PGlite();
const wid = "11111111-1111-4111-8111-111111111111",
  other = "22222222-2222-4222-8222-222222222222",
  actor = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  second = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const hash = "a".repeat(64);
const claim = async (w = wid, a = actor, h = hash, refresh = false) =>
  (
    await db.query("select public.claim_studio_shared_research($1,$2,$3,$4) as result", [
      w,
      a,
      h,
      refresh,
    ])
  ).rows[0].result;
try {
  await db.exec(
    `create role anon;create role authenticated;create role service_role bypassrls;create table workspaces(id uuid primary key);create table workspace_members(workspace_id uuid,user_id uuid);create table workspace_settings(workspace_id uuid primary key);insert into workspaces values('${wid}'),('${other}');insert into workspace_members values('${wid}','${actor}'),('${wid}','${second}');insert into workspace_settings values('${wid}'),('${other}');`,
  );
  await db.exec(
    await readFile(
      new URL("../supabase/migrations/20261130190000_pal_shared_research.sql", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(
    (await db.query("select bool_and(proactive_web_research) as enabled from workspace_settings"))
      .rows[0].enabled,
    true,
    "existing accounts enabled by default",
  );
  await assert.rejects(claim(other), /Workspace unavailable/);
  const first = await claim();
  assert.equal(first.state, "claimed");
  assert.equal(
    (await claim(wid, second)).state,
    "working",
    "another member cannot duplicate billable work",
  );
  assert.equal(
    (await claim(wid, second, hash, true)).state,
    "working",
    "force refresh cannot steal running work",
  );
  const finish = await db.query("select finish_studio_shared_research($1,$2,$3) as ok", [
    wid,
    first.token,
    JSON.stringify({ status: "used", sources: [], checkedAt: "2026-11-30T12:00:00Z" }),
  ]);
  assert.equal(finish.rows[0].ok, true);
  assert.equal((await claim()).state, "complete");
  assert.equal(
    (await claim(wid, actor, "b".repeat(64))).state,
    "context_changed",
    "old identity research cannot contaminate new identity",
  );
  const fresh = await claim(wid, actor, hash, true);
  assert.equal(fresh.state, "claimed");
  assert.notEqual(fresh.token, first.token, "paid refresh has no daily lockout");
  assert.equal(
    (
      await db.query("select finish_studio_shared_research($1,$2,$3) as ok", [
        wid,
        first.token,
        "{}",
      ])
    ).rows[0].ok,
    false,
    "old workers cannot overwrite fresh research",
  );
  await db.exec(
    `update workspace_settings set proactive_web_research=false where workspace_id='${wid}'`,
  );
  assert.equal((await claim()).state, "disabled");
  await db.exec("set role authenticated");
  await assert.rejects(db.query("select * from studio_shared_research"), /permission denied/);
  await assert.rejects(claim(), /permission denied/);
  await db.exec("reset role");
  console.log(
    "PASS: defaults, membership isolation, shared claim, refresh, stale result protection, pause and service-only access.",
  );
} finally {
  await db.close();
}
