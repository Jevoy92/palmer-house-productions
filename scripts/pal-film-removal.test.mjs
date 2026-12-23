import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { filmRolloutChangeAllowed } from "../src/lib/pal-film/export-policy.ts";

test("workspace activation is refused while automatic film export is disconnected", () => {
  assert.equal(filmRolloutChangeAllowed(true), false);
});
test("disabling an existing workspace remains allowed", () => {
  assert.equal(filmRolloutChangeAllowed(false), true);
});
test("the removed export path cannot accept work or queue films", () => {
  assert.equal(existsSync("src/routes/api.public.studio-film-worker.ts"), false);
  assert.equal(existsSync("workers/pal-film/worker.ts"), false);
  const server = readFileSync("src/lib/studio-film.server.ts", "utf8");
  assert.doesNotMatch(server, /studio_film_plan_day|studio_film_claim|handleFilmWorker|diagnostic_upload/);
});