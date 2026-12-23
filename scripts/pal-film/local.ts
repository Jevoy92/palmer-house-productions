/**
 * Local proof render: fixture facts -> planner -> validated plan -> render -> verify.
 * Usage: node scripts/pal-film/local.ts <pal|all> <outDir>
 * Writes nothing to any database or storage.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { filmPals, type FilmPal } from "../../src/lib/pal-film/contract.ts";
import { oatBrand, oatFacts, oatWorkspaceId } from "../../src/lib/pal-film/fixtures/oat-and-co.ts";
import { filmContext, planDay } from "../../src/lib/pal-film/planner.ts";
import { renderFilm } from "./render.ts";

const [who = "clara", outDir = "/tmp/pal-film"] = process.argv.slice(2);
const pals = who === "all" ? filmPals : [who as FilmPal];
for (const pal of pals) {
  const plan = planDay({
    workspaceId: oatWorkspaceId,
    localDate: "2026-06-08",
    timeZone: "America/Los_Angeles",
    brand: oatBrand,
    // Every Pal tells the same fact here, to compare directors. A real edition never repeats a takeaway.
    facts: oatFacts.slice(0, 1),
    history: [],
    pals: [pal],
    takenAt: "2026-06-08T12:00:00.000Z",
  });
  const slot = plan.slots[0];
  if (!slot.manifest) {
    console.log(pal, slot.status, slot.codes.join(","));
    continue;
  }
  const dir = join(outDir, pal);
  const done = await renderFilm(slot.manifest, {
    outDir: dir,
    context: filmContext(oatFacts, "2026-06-08"),
  });
  await writeFile(join(dir, "manifest.json"), JSON.stringify(slot.manifest, null, 2));
  await writeFile(join(dir, "verification.json"), JSON.stringify(done.report, null, 2));
  console.log(pal, "verified", done.videoPath, JSON.stringify(done.report));
}
