import test from "node:test";
import assert from "node:assert/strict";
import {
  inspectQuestClip,
  questCaptionKey,
  shareQuestClip,
  questHome,
} from "../src/lib/studio-quest-community.ts";

const workspaceId = crypto.randomUUID();
const clip = {
  sourceID: crypto.randomUUID(),
  file: new File(["example"], "clip.mp4"),
  seconds: 22,
};
const base = {
  workspaceId,
  missionID: "homepage-hero",
  clip,
  caption: "Our work",
  link: "",
  confirmed: true,
};
const signal = new AbortController().signal;

test("Clip publication requires positive confirmation and a valid mission, link, caption and duration before upload", async () => {
  let calls = 0;
  const touch = async () => {
    calls++;
  };
  for (const values of [
    { confirmed: false },
    { missionID: "other" },
    { caption: "  " },
    { clip: { ...clip, seconds: 61 } },
    { link: "javascript:alert(1)" },
    { link: "https://user:pass@example.com" },
  ]) {
    await assert.rejects(shareQuestClip({ ...base, ...values }, touch, touch, signal));
  }
  assert.equal(calls, 0);
});

test("An existing post or an unknown status never triggers another upload", async () => {
  let uploads = 0;
  const upload = async () => {
    uploads++;
  };
  const call = async (input) => {
    assert.deepEqual(input, { action: "questPostStatus", takeID: clip.sourceID });
    return { posted: true };
  };
  assert.equal(await shareQuestClip(base, call, upload, signal), "existing");
  await assert.rejects(shareQuestClip(base, async () => null, upload, signal));
  assert.equal(uploads, 0);
});

test("Private upload precedes a confirmed post using the original take ID and the selected file", async () => {
  const sequence = [];
  const takeID = crypto.randomUUID();
  const link = "https://example.org/full";
  const path = `${workspaceId}/journey/${clip.sourceID}.mp4`;
  const call = async (payload) => {
    sequence.push(payload.action);
    assert.equal(payload.takeID, takeID);
    if (payload.action === "questPublish") {
      assert.equal(payload.fullVideoURL, link);
      assert.equal(payload.path, path);
      assert.equal(payload.caption, base.caption);
      return { posted: true };
    }
    return { posted: false };
  };
  const upload = async (destination, file) => {
    assert.equal(destination, path);
    assert.equal(file, clip.file);
    sequence.push("private upload");
  };
  assert.equal(await shareQuestClip({ ...base, takeID, link }, call, upload, signal), "posted");
  assert.deepEqual(sequence, ["questPostStatus", "private upload", "questPublish"]);
});

test("Interrupted shares, failed uploads and incomplete replies cannot report success", async () => {
  const abort = new AbortController();
  const calls = [];
  const call = async (payload) => {
    calls.push(payload.action);
    return { posted: false };
  };
  await assert.rejects(shareQuestClip(base, call, async () => abort.abort(), abort.signal));
  await assert.rejects(
    shareQuestClip(
      base,
      call,
      async () => {
        throw new Error("failed");
      },
      signal,
    ),
  );
  assert.deepEqual(calls, ["questPostStatus", "questPostStatus"]);
  await assert.rejects(shareQuestClip(base, call, async () => {}, signal));
});

test("Clip inspection keeps identical retries stable while isolating members, workspaces, takes and replacement clips", async () => {
  const scope = ["member", workspaceId, base.missionID, "take"];
  const key = questCaptionKey(...scope);
  for (let i = 0; i < scope.length; i++)
    assert.notEqual(questCaptionKey(...scope.with(i, "other")), key);
  function box(name, ...parts) {
    const content = Buffer.concat(parts),
      header = Buffer.alloc(8);
    header.writeUInt32BE(content.length + 8);
    header.write(name, 4);
    return Buffer.concat([header, content]);
  }
  function video(content) {
    const duration = Buffer.alloc(20),
      track = Buffer.alloc(12);
    duration.writeUInt32BE(1000, 12);
    duration.writeUInt32BE(13000, 16);
    track.write("vide", 8);
    return new File(
      [
        box("ftyp"),
        box("mdat", Buffer.from(content)),
        box("moov", box("mvhd", duration), box("trak", box("mdia", box("hdlr", track)))),
      ],
      "example.mp4",
      { type: "video/mp4" },
    );
  }
  const { sourceID, seconds } = await inspectQuestClip(video("take"), key);
  assert.equal(seconds, 13);
  assert.equal((await inspectQuestClip(video("take"), key)).sourceID, sourceID);
  assert.notEqual((await inspectQuestClip(video("edit"), key)).sourceID, sourceID);
  assert.notEqual((await inspectQuestClip(video("take"), key + "other")).sourceID, sourceID);
  await assert.rejects(
    inspectQuestClip(new File(["invalid"], "bad.mp4", { type: "video/mp4" }), key),
  );
  await assert.rejects(
    inspectQuestClip(new File(["invalid"], "bad.mov", { type: "video/quicktime" }), key),
  );
  assert.equal(
    await shareQuestClip(
      { ...base, clip: { ...clip, sourceID } },
      async () => ({ posted: true }),
      async () => {},
      signal,
    ),
    "existing",
  );
});

test("Community media requires signed HTTPS playback and skips unsafe external links", () => {
  const post = {
    id: crypto.randomUUID(),
    author: "Creator",
    business: "Studio",
    caption: "First post",
    missionID: base.missionID,
    videoURL: "https://example.org/play.mp4",
    fullVideoURL: "javascript:alert(1)",
    likes: 0,
    liked: false,
    saved: false,
    mine: false,
  };
  const home = { challenges: [], leaderboard: [], posts: [post] };
  assert.equal(questHome.parse(home).posts[0].fullVideoURL, null);
  assert.equal(
    questHome.safeParse({ ...home, posts: [{ ...post, videoURL: "data:evil" }] }).success,
    false,
  );
});
