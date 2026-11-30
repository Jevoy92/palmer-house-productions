import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const { PGlite } = await import(pathToFileURL(process.env.STUDIO_PGLITE_MODULE).href);
const db = new PGlite();
const wid = "11111111-1111-4111-8111-111111111111",
  actor = "22222222-2222-4222-8222-222222222222",
  request = "33333333-3333-4333-8333-333333333333";
try {
  await db.exec(
    `create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create table workspaces(id uuid primary key);create table workspace_members(workspace_id uuid,user_id uuid);insert into workspaces values('${wid}');insert into auth.users values('${actor}');insert into workspace_members values('${wid}','${actor}');`,
  );
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261130080000_studio_mobile_operations.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const claim = async (hash = "a", user = actor) =>
    (
      await db.query("select claim_studio_mobile_operation($1,$2,$3,$4) as result", [
        wid,
        user,
        request,
        hash,
      ])
    ).rows[0].result;
  assert.equal((await claim()).state, "claimed");
  assert.equal((await claim()).state, "working");
  assert.equal((await claim("changed")).state, "mismatch");
  await db.query(
    "update studio_mobile_operations set state='complete',result=$1 where request_id=$2",
    [{ reply: "Recovered without another charge" }, request],
  );
  assert.deepEqual(await claim(), {
    state: "complete",
    result: { reply: "Recovered without another charge" },
  });
  await assert.rejects(() => claim("a", "44444444-4444-4444-8444-444444444444"));
  await db.exec("set role authenticated");
  await assert.rejects(() => claim());
  await assert.rejects(() => db.query("select * from studio_mobile_operations"));
  await db.exec("reset role;set role anon");
  await assert.rejects(() => claim());
  console.log(
    "PASS mobile request recovery, input mismatch, workspace isolation, and private result access",
  );
} finally {
  await db.close();
}
