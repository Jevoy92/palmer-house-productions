import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { webcrypto } from "node:crypto";
import { questMissionIDs } from "../src/lib/studio-quest-catalog.ts";
import { QuestRequest, questMP4Seconds } from "../src/lib/studio-quest.ts";
const workspace = "11111111-1111-4111-8111-111111111111",
  user = "22222222-2222-4222-8222-222222222222",
  take = "33333333-3333-4333-8333-333333333333";
const publish = {
  version: 1,
  workspaceId: workspace,
  action: "questPublish",
  takeID: take,
  missionID: "homepage-hero",
  caption: "Made this today",
  path: `${workspace}/journey/${take}.mp4`,
  seconds: 30,
};
const box = (type, ...parts) => {
  const body = Buffer.concat(parts),
    head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8);
  head.write(type, 4);
  return Buffer.concat([head, body]);
};
function video(seconds = 30, type = "vide") {
  const duration = Buffer.alloc(20);
  duration.writeUInt32BE(1000, 12);
  duration.writeUInt32BE(seconds * 1000, 16);
  const handler = Buffer.alloc(12);
  handler.write(type, 8);
  return box("ftyp", Buffer.from("isom0000"))
    .subarray(0)
    .constructor.concat([
      box("ftyp", Buffer.from("isom0000")),
      box("moov", box("mvhd", duration), box("trak", box("mdia", box("hdlr", handler)))),
      box("mdat", Buffer.alloc(8)),
    ]);
}
test("All shared challenge IDs exist in the untouched catalog", () => {
  assert.equal(questMissionIDs.length, 52);
  assert.equal(new Set(questMissionIDs).size, 52);
  const sql = fs.readFileSync("drizzle/migrations/0008_studio_quest_community.sql", "utf8");
  const pool = sql
    .match(/pool text\[\] := ARRAY\[([^\]]+)\]/)[1]
    .match(/'([^']+)'/g)
    .map((x) => x.slice(1, -1));
  for (const id of pool) assert.ok(questMissionIDs.includes(id));
});
test("Publish rejects arbitrary missions, insecure links and invalid excerpts", () => {
  assert.ok(QuestRequest.safeParse(publish).success);
  for (const patch of [
    { missionID: "made-up" },
    { seconds: 61 },
    { caption: "" },
    { fullVideoURL: "javascript:alert(1)" },
    { fullVideoURL: "https://secret@host.com" },
    { path: "other/private.mp4" },
  ])
    assert.equal(QuestRequest.safeParse({ ...publish, ...patch }).success, false);
});
test("MP4 verifies duration and video track from bytes, not client claim", () => {
  assert.equal(questMP4Seconds(video()), 30);
  assert.throws(() => questMP4Seconds(video(90)));
  assert.throws(() => questMP4Seconds(video(30, "soun")));
  assert.throws(() => questMP4Seconds(Buffer.from("not a video")));
  const invalid = video();
  invalid.writeUInt32BE(0xffffffff);
  assert.throws(() => questMP4Seconds(invalid));
});
function fixture({
  authorized = true,
  posted = false,
  owner = user,
  bytes = video(),
  rpcError = null,
  uploadError = null,
} = {}) {
  const calls = [];
  const admin = {
    rpc: async (name, args) => {
      if (name === "studio_quest_source")
        return { data: owner === user ? { bytes: bytes.length } : null };
      calls.push([args.operation, args]);
      return {
        error: rpcError,
        data: args.operation === "questPostStatus" ? { posted } : { posted: true },
      };
    },
    schema: () => ({
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { owner_id: owner, metadata: { size: bytes.length } },
              }),
            }),
          }),
        }),
      }),
    }),
    storage: {
      from: (bucket) => ({
        download: async (path) => {
          calls.push(["download", bucket, path]);
          return { data: new Blob([bytes]) };
        },
        upload: async (path, data, options) => {
          calls.push(["upload", bucket, path, options]);
          return { error: uploadError };
        },
      }),
    },
  };
  const source = fs.readFileSync("src/lib/studio-quest.server.ts", "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, {
    exports,
    require: (name) =>
      name.includes("studio-quest")
        ? { QuestRequest, questMP4Seconds }
        : name.includes("studio-auth")
          ? {
              authorizedStudioClient: async () => {
                if (!authorized) throw Error("No workspace access");
                return { user: { id: user } };
              },
            }
          : { studioBillingAdmin: () => admin },
    Response,
    crypto: webcrypto,
    Uint8Array,
    Error,
    JSON,
    Number,
    String,
    Array,
  });
  return { run: (input) => exports.handleStudioQuest(input, "session"), calls };
}
test("Missing membership fails before storage or database access", async () => {
  const f = fixture({ authorized: false });
  assert.equal((await f.run(publish)).status, 400);
  assert.equal(f.calls.length, 0);
});
test("A committed retry does not reupload or republish", async () => {
  const f = fixture({ posted: true });
  assert.equal((await f.run(publish)).status, 200);
  assert.deepEqual(
    f.calls.map((x) => x[0]),
    ["questPostStatus"],
  );
});
test("Another uploader’s private recording cannot be published", async () => {
  const f = fixture({ owner: "another-user" });
  assert.equal((await f.run(publish)).status, 400);
  assert.equal(
    f.calls.some((x) => x[0] === "download"),
    false,
  );
});
test("A spoofed duration cannot publish an overlong clip", async () => {
  const f = fixture({ bytes: video(90) });
  assert.equal((await f.run(publish)).status, 400);
  assert.equal(
    f.calls.some((x) => x[0] === "upload"),
    false,
  );
});
test("A valid clip is copied privately, immutably, with measured duration", async () => {
  const f = fixture();
  assert.equal((await f.run({ ...publish, seconds: 1 })).status, 200);
  const upload = f.calls.find((x) => x[0] === "upload");
  assert.equal(upload[1], "studio-quest-clips");
  assert.equal(upload[3].upsert, false);
  const payload = f.calls.find((x) => x[0] === "questPublish")[1].payload;
  assert.equal(payload.seconds, 30);
  assert.ok(payload.path.startsWith(`${workspace}/${user}/${take}-`));
});
test("Upload failures do not create posts", async () => {
  const f = fixture({ uploadError: { statusCode: 500 } });
  assert.equal((await f.run(publish)).status, 400);
  assert.equal(
    f.calls.some((x) => x[0] === "questPublish"),
    false,
  );
});
test("Database failures are surfaced as recoverable errors", async () => {
  const f = fixture({ rpcError: { code: "P0001", message: "Please retry" } });
  const result = await f.run(publish);
  assert.equal(result.status, 400);
  assert.equal((await result.json()).error, "Please retry");
});
