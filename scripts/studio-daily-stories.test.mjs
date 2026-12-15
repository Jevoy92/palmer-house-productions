import test from "node:test";
import assert from "node:assert/strict";
import {
  dailyStories,
  linkedPosts,
  beatDuration,
  storyQuestion,
  shotListWithNewTask,
} from "../src/lib/studio-daily-stories.ts";
import { InspirationBrief, InspirationRequest } from "../src/lib/studio-inspiration.ts";

const body = {
  title: "The first loaf",
  campaign: "Behind the counter",
  lane: "spotlight",
  goal: "Show our process",
  audience: "Neighbors",
  hook: "Who starts work before the sun?",
  caption: "Meet the team who bakes the first loaf each morning.",
  why: "A peek behind the scenes tells a story a menu cannot.",
  channel: "Instagram",
  format: "Reel",
  minutes: 15,
  shots: ["Turn on the lights", "Dust the counter", "Break the first loaf"],
  followups: ["Meet the baker", "A seasonal loaf"],
  visual: "A warm window overlooking a dark street.",
};
const post = { id: "00000000-0000-4000-8000-000000000001", body, pal: "kiana", checks: [0, 2] };
const next = { ...post, id: "next" };
const snapshot = { slots: [{ pal: "kiana", current_id: "next" }], ideas: [next] };

test("use pinned pitches in crew order even after the current post changes", () => {
  const daily = [{ id: "later", pal: "clara" }, post];
  assert.deepEqual(dailyStories({ ...snapshot, daily }), [post, daily[0]]);
  assert.equal(daily[0].pal, "clara");
  assert.deepEqual(dailyStories({ ...snapshot, daily: [] }), []);
  assert.deepEqual(dailyStories(snapshot), [next]);
  assert.deepEqual(linkedPosts({ ...snapshot, daily: [post, next] }), [next, post]);
});
test("the story reader follows the native word timing and the reply keeps the original context", () => {
  assert.equal(beatDuration(), 5);
  assert.equal(beatDuration("Four words for now"), 3.5);
  assert.equal(beatDuration("word ".repeat(10)), 4.7);
  assert.equal(beatDuration("word ".repeat(40)), 10);
  assert.equal(
    storyQuestion(post, "  Any tips?  "),
    "About your idea “The first loaf” (Who starts work before the sun?):\n\nAny tips?",
  );
});
test("owners can add up to 24 shots without losing checked shots or changing the AI contract", () => {
  const added = shotListWithNewTask(post, "  Film the doorway  ");
  assert.equal(added.body.shots[0], "Film the doorway");
  assert.deepEqual(added.checks, [1, 3]);
  assert.deepEqual(post.checks, [0, 2]);
  assert.equal(InspirationBrief.safeParse(added.body).success, false);
  const valid = (body, checks) =>
    InspirationRequest.safeParse({
      action: "save",
      workspaceId: "00000000-0000-4000-8000-000000000002",
      id: post.id,
      body,
      checks,
      date: "2026-12-15",
      publishAt: "2026-12-15T12:00:00Z",
      planned: false,
      expectedUpdatedAt: "2026-12-12T16:30:00Z",
    }).success;
  assert.ok(valid(added.body, added.checks));
  assert.ok(valid({ ...body, shots: Array(24).fill("Another shot") }, [0, 23]));
  assert.equal(valid({ ...body, shots: Array(25).fill("Another shot") }, []), false);
  assert.equal(valid({ ...body, shots: ["first", "second", "    "] }, []), false);
  assert.equal(valid(body, [1, 1]), false);
  assert.equal(valid(body, [3]), false);
});

test("camera prep keeps the three-second lead-in outside the selected breathing session", async () => {
  const { patterns, breathingStep } = await import("../src/lib/studio-camera-prep.ts");
  const [box, relax, calm] = patterns;
  assert.equal(breathingStep(0, box.phases).left, 3);
  assert.equal(breathingStep(3, box.phases).label, "Breathe in");
  assert.equal(breathingStep(7, box.phases).label, "Hold gently");
  assert.ok(breathingStep(7, box.phases).expanded);
  assert.equal(breathingStep(11, box.phases).label, "Breathe out");
  assert.equal(breathingStep(15, box.phases).expanded, false);
  assert.equal(breathingStep(19, box.phases).cycles, 1);
  assert.equal(breathingStep(14, relax.phases).left, 8);
  assert.equal(breathingStep(8, calm.phases).label, "Breathe out");
});
