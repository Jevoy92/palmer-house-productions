import test from "node:test";
import assert from "node:assert/strict";
import { filmFileName, shareFilm } from "../src/lib/pal-film/share.ts";

const file = new File([new Uint8Array(2048)], "oat-co-clara-2026-06-08.mp4", { type: "video/mp4" });
function device({ files = true, text = true, fail } = {}) {
  const calls = [];
  return {
    calls,
    canShare: (data) => (data.files ? files && (data.text === undefined || text) : true),
    share: async (data) => {
      calls.push(data);
      if (fail) throw Object.assign(new Error(fail), { name: fail });
    },
  };
}
const downloads = () => {
  let count = 0;
  return {
    run: () => count++,
    get count() {
      return count;
    },
  };
};

test("a phone that shares files receives the real MP4 with the caption", async () => {
  const phone = device();
  const saved = downloads();
  assert.equal(
    await shareFilm(phone, file, "The little cup has a job.", saved.run),
    "sheet_completed",
  );
  assert.equal(phone.calls.length, 1);
  assert.equal(phone.calls[0].files[0], file);
  assert.equal(phone.calls[0].files[0].type, "video/mp4");
  assert.equal(phone.calls[0].text, "The little cup has a job.");
  assert.equal(saved.count, 0);
});

test("a destination that takes files but not text gets the file alone", async () => {
  const phone = device({ text: false });
  assert.equal(await shareFilm(phone, file, "Caption", () => {}), "sheet_completed");
  assert.deepEqual(Object.keys(phone.calls[0]), ["files"]);
});

test("cancelling the sheet is not a share and never downloads", async () => {
  const saved = downloads();
  assert.equal(
    await shareFilm(device({ fail: "AbortError" }), file, "Caption", saved.run),
    "cancelled",
  );
  assert.equal(saved.count, 0);
});

test("a destination that rejects file plus text asks for a file-only retry", async () => {
  const saved = downloads();
  assert.equal(
    await shareFilm(device({ fail: "NotAllowedError" }), file, "Caption", saved.run),
    "file_only_needed",
  );
  assert.equal(saved.count, 0);
  const retry = device();
  assert.equal(await shareFilm(retry, file, null, saved.run), "sheet_completed");
  assert.deepEqual(Object.keys(retry.calls[0]), ["files"]);
});

test("a browser without file sharing falls back to Download MP4", async () => {
  for (const browser of [{}, { share: async () => {} }, device({ files: false })]) {
    const saved = downloads();
    assert.equal(await shareFilm(browser, file, "Caption", saved.run), "downloaded");
    assert.equal(saved.count, 1);
  }
});

test("the shared file has a readable name", () => {
  assert.equal(filmFileName("Oat & Co.", "clara", "2026-06-08"), "Oat-Co-clara-2026-06-08.mp4");
  assert.equal(filmFileName("///", "ryder", "2026-06-08"), "film-ryder-2026-06-08.mp4");
});
