import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { brandDocumentClue, readBrandFile } from "../src/lib/studio-brand-import.ts";

test("Public research receives only a domain, never private links, credentials or emails", () => {
  assert.equal(
    brandDocumentClue("Visit https://Garden.Example.org/private?token=secret#page"),
    "https://garden.example.org",
  );
  assert.equal(brandDocumentClue("Contact us (Example.org)."), "https://example.org");
  for (const input of [
    "hi@example.org",
    "https://user:pass@example.org",
    "ftp://example.org",
    "http://localhost:3000",
    "127.0.0.1",
    "intranet.local",
    "https://example.org:8443/token",
    "javascript:alert(1)",
  ]) {
    assert.equal(brandDocumentClue(input), "");
  }
});

test("Local document review limits editable text without losing a later public clue", async () => {
  const result = await readBrandFile(
    new File(["a".repeat(1501) + "\nwww.example.org"], "about.md"),
  );
  assert.equal(result.description, "a".repeat(1500));
  assert.equal(result.clue, "https://www.example.org");
  await assert.rejects(readBrandFile(new File(["tiny"], "empty.txt")), /readable text/);
  await assert.rejects(readBrandFile(new File([new Uint8Array([0xff])], "binary.txt")), /UTF-8/);
  await assert.rejects(readBrandFile(new File(["a".repeat(24001)], "about.txt")), /24,000/);
  await assert.rejects(readBrandFile({ size: 12 * 1024 * 1024 + 1 }), /12 MB/);
  await assert.rejects(readBrandFile(new File(["invalid"], "about.pdf")), /unlocked PDF/);
  await assert.rejects(readBrandFile(new File(["invalid"], "about.png")), /browser/);
});

test("Extract local PDF text and reject excessive page counts", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("Sample Studio example.org");
  const result = await readBrandFile(new File([await pdf.save()], "sample.PDF"));
  assert.equal(result.clue, "https://example.org");
  assert.match(result.description, /Sample Studio/);
  for (let i = 0; i < 12; i++) pdf.addPage();
  await assert.rejects(readBrandFile(new File([await pdf.save()], "long.pdf")), /12 pages/);
});
