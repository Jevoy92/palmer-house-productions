import assert from "node:assert/strict";
import { writeFile, readFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";

// All requests and writes belong to the synthetic preview, never the live Studio.
const origin = process.env.PREVIEW_ORIGIN || "http://127.0.0.1:4175";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin))
  throw new Error("Checks require the isolated loopback preview.");
const out = resolve(process.env.PREVIEW_OUT || "/private/tmp/studio-chat-review");
await mkdir(out, { recursive: true });
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
const report = [],
  external = [],
  errors = [];
let page;
async function go(view, state = "populated", outcome = "success", controls = 0) {
  await page.goto(
    `${origin}/?view=${view}&state=${state}&outcome=${outcome}&controls=${controls}`,
    { waitUntil: "networkidle" },
  );
}
async function shot(name) {
  await page.waitForTimeout(300);
  const { width, height } = page.viewportSize();
  await page.screenshot({ path: `${out}/interaction-${name}-${width}x${height}.png` });
}
async function focusInside(dialog, count = 16) {
  await dialog.waitFor();
  for (let n = 0; n < count; n++) {
    await page.keyboard.press("Tab");
    assert(
      await dialog.evaluate((el) => el.contains(document.activeElement)),
      "Focus escaped dialog",
    );
  }
}
async function focused(locator) {
  assert(
    await locator.evaluate((el) => el === document.activeElement),
    "Focus did not return to opener",
  );
}
async function closeDialog(dialog) {
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.waitForTimeout(250); // Radix restores focus after its closing animation.
}
async function openLibraryEditor() {
  const trigger = page
    .locator(".studio-library-card")
    .first()
    .getByRole("button", { name: /^Open / });
  await trigger.click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByRole("tab", { name: "Edit", exact: true }).click();
  return { trigger, dialog, text: dialog.getByRole("textbox").first() };
}
async function check(name, fn) {
  if (process.env.CASE_PREFIX && !name.startsWith(process.env.CASE_PREFIX)) return;
  page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  page.on("request", (request) => {
    if (!request.url().startsWith(origin) && !/^(data|blob):/.test(request.url()))
      external.push({ case: name, url: request.url() });
  });
  page.on("pageerror", (error) => errors.push({ case: name, message: error.message }));
  try {
    await fn();
    report.push({ name, result: "pass" });
  } catch (error) {
    report.push({ name, result: "fail", error: String(error) });
    await shot(name + "-failure").catch(() => {});
  } finally {
    await page.close();
  }
}
try {
  for (const width of [390, 1440]) {
    await check(`pal-presence-arrival-and-switch-${width}`, async () => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      await go("assistant");
      const welcome = page.locator(".studio-pal-welcome");
      await welcome.waitFor();
      assert.equal(await welcome.locator(".studio-pal-welcome-byline strong").innerText(), "Kiana");
      assert.match(await welcome.locator("p").innerText(), /picking up/);
      assert.equal(await page.locator(".studio-chat-working").count(), 0);
      const welcomeBox = await welcome.boundingBox();
      assert(welcomeBox.width <= 820, "Returning welcome escaped the conversation column");
      assert(
        welcomeBox.height < (width === 390 ? 215 : 240),
        "Returning welcome consumes too much chat space",
      );
      const headlines = new Set([await welcome.locator("h2").innerText()]);
      let previous = "Kiana";
      for (const name of ["Kareem", "Ryder", "Raquel", "Cyrus", "Clara", "Silas", "Samira"]) {
        await page
          .getByRole("button", { name: `Change Pal, currently ${previous}`, exact: true })
          .click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: new RegExp(`^${name} `) })
          .click();
        await page
          .getByRole("button", { name: `Change Pal, currently ${name}`, exact: true })
          .waitFor();
        await page.waitForFunction(
          (expected) =>
            document.querySelector(".studio-pal-welcome-byline strong")?.textContent === expected,
          name,
        );
        headlines.add(await welcome.locator("h2").innerText());
        assert.match(await page.locator(".studio-chat-author").first().innerText(), /Kiana/);
        assert.equal(await page.locator(".studio-chat-working").count(), 0);
        previous = name;
      }
      assert.equal(headlines.size, 8, "Pals reused the same opening voice");
      await shot("pal-returning-welcome");
      await page.getByRole("button", { name: "Dismiss welcome", exact: true }).click();
      assert.equal(await welcome.count(), 0);
      await page
        .getByRole("textbox", { name: "Message Samira", exact: true })
        .fill("Preserve my unsent draft.");
      assert.equal(await welcome.count(), 0, "Typing resurrected a dismissed opening");
      if (width === 390) {
        await page.getByRole("button", { name: "Open conversation history", exact: true }).click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "New conversation", exact: true })
          .click();
      } else await page.getByRole("button", { name: "New conversation", exact: true }).click();
      await welcome.locator("h1").waitFor();
      assert(
        await welcome.getByRole("button", { name: "Create an image", exact: true }).isVisible(),
      );
      assert(await welcome.getByRole("button", { name: "Make a PDF", exact: true }).isVisible());
      assert(
        await welcome.getByRole("button", { name: "Build a campaign", exact: true }).isVisible(),
      );
      await shot("pal-new-welcome");
      const bounds = await page
        .getByRole("textbox", { name: "Message Samira", exact: true })
        .boundingBox();
      assert(
        bounds.y + bounds.height <= page.viewportSize().height,
        "Composer fell below the viewport",
      );
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    });
  }
  await check("pal-presence-real-work-and-reduced-motion", async () => {
    await go("assistant", "populated", "pending", 1);
    await page
      .getByRole("textbox", { name: "Message Kiana", exact: true })
      .fill("Help me make this draft clearer.");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const activity = page.locator(".studio-pal-activity");
    await activity.waitFor();
    assert.match(await activity.innerText(), /Writing a reply/);
    assert.match(await activity.innerText(), /Finding the story in your idea/);
    assert.equal(await activity.getByRole("progressbar").getAttribute("aria-valuenow"), null);
    assert.equal(await page.locator(".studio-pal-welcome").count(), 0);
    assert.notEqual(
      await activity
        .locator(".studio-pal-scene img")
        .evaluate((el) => getComputedStyle(el).animationName),
      "none",
    );
    await shot("pal-actual-work");
    await page.evaluate(() => {
      localStorage.setItem(
        "palmer.studio.appearance.v1",
        JSON.stringify({ theme: "light", reduceMotion: true, largerText: false }),
      );
      window.dispatchEvent(new CustomEvent("studio:appearance"));
    });
    await page.waitForFunction(() => document.documentElement.dataset.studioMotion === "reduce");
    assert.equal(
      await activity
        .locator(".studio-pal-scene img")
        .evaluate((el) => getComputedStyle(el).animationName),
      "none",
    );
    await page.getByText("Local fixtures", { exact: true }).click();
    await page.getByRole("button", { name: "Resolve pending", exact: true }).click();
    await activity.waitFor({ state: "hidden" });
    assert.equal(
      await page.locator(".studio-pal-welcome").count(),
      0,
      "Finished reply resurrected an intro",
    );
  });
  for (const outcome of ["success", "error"]) {
    await check(`pal-custom-portrait-${outcome}`, async () => {
      await go("settings", "populated", outcome);
      await page.getByRole("button", { name: "Create a separate Pal", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Create your Pal", exact: true });
      await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Maya");
      await dialog
        .getByRole("textbox", { name: "Personality", exact: true })
        .fill("Warm and concise, with a thoughtful sense of humor.");
      const appearance = dialog.getByRole("textbox", {
        name: "Describe their appearance",
        exact: true,
      });
      assert(await appearance.isVisible(), "Portrait prompt is hidden");
      await appearance.fill(
        "A cheerful adult with dark curls, round glasses, and a mustard jacket.",
      );
      await dialog.getByRole("button", { name: "Generate portrait", exact: true }).click();
      if (outcome === "error") {
        await dialog.getByRole("alert").waitFor();
        assert.match(await appearance.inputValue(), /mustard jacket/);
        assert(
          await dialog.getByRole("button", { name: "Generate portrait", exact: true }).isEnabled(),
        );
        await shot("pal-portrait-error");
      } else {
        await dialog.getByText("Your custom portrait", { exact: true }).waitFor();
        const generatedSrc = await dialog
          .locator(".studio-custom-pal-portrait img")
          .getAttribute("src");
        await shot("pal-portrait-created");
        await dialog.getByRole("button", { name: "Meet your Pal", exact: true }).click();
        await dialog.waitFor({ state: "hidden" });
        const header = page.getByRole("button", {
          name: "Change Pal, currently Maya",
          exact: true,
        });
        await header.waitFor();
        assert.equal(
          await header.locator("img").getAttribute("src"),
          generatedSrc,
          "Saved portrait changed from the generated result",
        );
        assert.match(await page.locator(".studio-pal-welcome").innerText(), /Maya/);
        assert.equal(
          await page.locator(".studio-chat-author").filter({ hasText: "Kiana" }).count(),
          0,
          "Prior Pal messages leaked into a new custom conversation",
        );
        await shot("pal-custom-arrival");
      }
    });
  }
  for (const view of ["home", "assistant"]) {
    await check(`navigation-focus-${view}`, async () => {
      await go(view);
      const trigger = page.getByRole("button", {
        name: view === "assistant" ? "Open Studio navigation" : "Open navigation",
        exact: true,
      });
      await trigger.click();
      const dialog = page.getByRole("dialog", { name: "Your Studio", exact: true });
      await focusInside(dialog);
      await shot(`navigation-${view}`);
      await closeDialog(dialog);
      await focused(trigger);
    });
  }
  await check("brand-document-local-review", async () => {
    const { PDFDocument } = await import("pdf-lib");
    const sample = await PDFDocument.create();
    sample.addPage().drawText("Sample Studio https://example.org/private?token=discard");
    await go("brand");
    await page.getByRole("button", { name: "Review brand setup" }).click();
    const description = page.getByRole("textbox", { name: "What you do" });
    const clue = page.getByLabel("Website, handle or business and city");
    const original = await description.inputValue();
    const originalClue = await clue.inputValue();
    const posts = [];
    page.on("request", (request) => {
      if (request.method() === "POST") posts.push(request.url());
    });
    await page.getByLabel("Choose a brand document").setInputFiles({
      name: "sample.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await sample.save()),
    });
    const review = page.getByLabel("Review the first 1,500 characters");
    await review.waitFor();
    assert.match(await review.inputValue(), /Sample Studio/);
    assert.equal(await description.inputValue(), original);
    assert.equal(await clue.inputValue(), originalClue);
    await page
      .getByRole("button", { name: "Use https://example.org for research", exact: true })
      .click();
    assert.equal(await clue.inputValue(), "https://example.org");
    await review.fill("Sample Studio creates useful examples.");
    await page.getByRole("button", { name: "Use as description" }).click();
    assert.equal(await description.inputValue(), "Sample Studio creates useful examples.");
    assert.equal(
      await page.evaluate(() => JSON.stringify(localStorage).includes("token=discard")),
      false,
    );
    assert.deepEqual(posts, []);
    await shot("brand-document");
  });
  // The former setup drawer is replaced by the Pal picker and custom Pal drawer.
  for (const width of [390, 1440]) {
    await check(`your-pal-preview-and-save-${width}`, async () => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      const calls = [];
      await page.route("**/api/studio/mobile", async (route) => {
        const body = route.request().postDataJSON();
        if (!["businessPal", "saveBusinessPal"].includes(body.action)) return route.continue();
        calls.push(body);
        if (calls.length === 1)
          return route.fulfill({
            status: 409,
            json: { error: "Preview is still being confirmed." },
          });
        if (body.action === "saveBusinessPal")
          return route.fulfill({
            json: {
              profileId: "00000000-0000-4000-8000-000000000011",
              updatedAt: "2026-09-28T16:00:00Z",
            },
          });
        return route.fulfill({
          json: { storagePath: `${body.workspaceId}/pals/sample-${calls.length}.png`, url: "" },
        });
      });
      await go("settings");
      const open = page.getByRole("button", { name: "Create Your Pal", exact: true });
      await open.click();
      const dialog = page.getByRole("dialog", { name: "Your Pal", exact: true });
      const button = (name) => dialog.getByRole("button", { name, exact: true });
      await button("Scout").click();
      await button("Choose color #62C2AD").click();
      await button("Use my business as inspiration").click();
      await button("Illustrated").click();
      await button("Create a look").click();
      await dialog.getByRole("alert").waitFor();
      await page.reload({ waitUntil: "networkidle" });
      await open.click();
      assert.equal(await dialog.getByLabel("Name", { exact: true }).inputValue(), "Scout");
      await button("Create a look").click();
      await button("Enlarge Pal preview").waitFor();
      assert.equal(calls[1].requestId, calls[0].requestId);
      assert.match(calls[1].palDesign.description, /Illustrated/);
      await dialog.getByLabel("What would you like to change?").fill("Add blue glasses.");
      await button("Update preview").click();
      await button("Choose look 2").click();
      assert.equal(calls[2].palDesign.referencePath, `${calls[0].workspaceId}/pals/sample-2.png`);
      assert.notEqual(calls[2].requestId, calls[1].requestId);
      await dialog.locator(".your-pal-scroll").evaluate((el) => (el.scrollTop = 0));
      assert.equal(
        await dialog.locator(".your-pal-scroll").evaluate((el) => el.scrollWidth > el.clientWidth),
        false,
      );
      await shot("your-pal");
      await dialog.getByLabel("What would you like to change?").fill("Unapplied direction");
      page.once("dialog", (event) => event.dismiss());
      await button("Save").click();
      assert.equal(calls.length, 3);
      page.once("dialog", (event) => event.accept());
      await button("Save").click();
      await dialog.waitFor({ state: "hidden" });
      assert.equal(calls.length, 4);
      assert.equal(calls[3].action, "saveBusinessPal");
      assert.equal(calls[3].palDesign.path, calls[2].palDesign.referencePath);
      assert.equal(calls[3].palDesign.description, calls[1].palDesign.description);
      assert.equal(calls[3].palDesign.mainColor, "#62C2AD");
      assert.equal(
        await page.evaluate(() =>
          Object.keys(localStorage).some((key) => key.startsWith("studio:your-pal:")),
        ),
        false,
      );
    });
  }
  await check("custom-pal-focus", async () => {
    await go("assistant");
    const trigger = page.getByRole("button", { name: "Change Pal, currently Kiana", exact: true });
    await trigger.click();
    const picker = page.getByRole("dialog", { name: "Who do you want on this?", exact: true });
    await focusInside(picker);
    await closeDialog(picker);
    await focused(trigger);
    await trigger.click();
    await picker.getByRole("button", { name: "Your Pal", exact: true }).click();
    const custom = page.getByRole("dialog", { name: "Your Pal", exact: true });
    await focusInside(custom);
    await shot("custom-pal-focus");
    await closeDialog(custom);
    await focused(trigger);
  });
  await check("library-edit-persist", async () => {
    await go("library");
    const { trigger, dialog, text } = await openLibraryEditor();
    const updated = "Synthetic revised Daybreak bakery draft for visual QA.";
    await text.fill(updated);
    await shot("library-edit");
    await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
    await dialog.getByText("Saved to Library", { exact: true }).waitFor();
    await closeDialog(dialog);
    await focused(trigger);
    const reopened = await openLibraryEditor();
    assert.equal(await reopened.text.inputValue(), updated);
    await reopened.dialog.getByRole("tab", { name: "Preview", exact: true }).click();
    assert(await reopened.dialog.getByText(updated, { exact: true }).isVisible());
  });
  await check("library-error-retains-draft", async () => {
    await go("library", "populated", "error");
    const { dialog, text } = await openLibraryEditor();
    await text.fill("Keep this synthetic edit when save fails.");
    await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
    await dialog.getByRole("alert").waitFor();
    assert.equal(await text.inputValue(), "Keep this synthetic edit when save fails.");
    assert(await dialog.getByRole("button", { name: "Save changes", exact: true }).isEnabled());
    await shot("library-error");
  });
  await check("chat-error-retains-draft", async () => {
    await go("conversations", "populated", "error");
    const composer = page.getByRole("textbox", { name: "Message Kiana", exact: true });
    await composer.fill("Keep this synthetic question after failure.");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await page
      .getByText("Preview request failed. Your draft is still available; try again.", {
        exact: true,
      })
      .waitFor();
    assert.equal(await composer.inputValue(), "Keep this synthetic question after failure.");
    assert(await page.getByRole("button", { name: "Send message", exact: true }).isEnabled());
    await shot("chat-error");
  });
  await check("chat-pending-transition", async () => {
    await go("assistant", "populated", "pending", 1);
    const composer = page.getByRole("textbox", { name: "Message Kiana", exact: true });
    const responses = page.locator(".studio-chat-artifact");
    const before = await responses.count();
    await composer.fill("Synthetic pending question.");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    assert(await page.getByRole("button", { name: "Send message", exact: true }).isDisabled());
    await shot("chat-pending");
    await page.getByText("Local fixtures", { exact: true }).click();
    await page.getByRole("button", { name: "Resolve pending", exact: true }).click();
    await page.getByText("Local fixtures", { exact: true }).click();
    await page.waitForFunction(
      () => document.querySelector('[aria-label="Message Kiana"]').value === "",
    );
    assert.equal(await responses.count(), before + 1, "Pending reply was not appended");
    await shot("chat-resolved");
  });
  await check("workspace-error-retry", async () => {
    await go("home", "error");
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await page.getByRole("heading", { name: /Good to see you, Alex\./ }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Try again", exact: true }).count(), 0);
  });
  await check("support-synthetic-request", async () => {
    await go("success");
    await page.getByText("Review a project", { exact: true }).click();
    const project = page.getByRole("radio", { name: "Review a project", exact: true });
    assert(await project.isChecked());
    await project.focus();
    await page.keyboard.press("ArrowLeft");
    assert(await page.getByRole("radio", { name: "Ask a question", exact: true }).isChecked());
    await page.keyboard.press("ArrowRight");
    await page.getByLabel("Attach a Studio campaign").selectOption({ index: 1 });
    await page
      .getByLabel("What should we know?")
      .fill("Please review this synthetic sample campaign.");
    await page.getByRole("button", { name: "Send to Palmer House", exact: true }).click();
    await page.waitForFunction(() => {
      const field = Array.from(document.querySelectorAll("label"))
        .find((label) => label.textContent.includes("What should we know?"))
        ?.querySelector("textarea");
      return field?.value === "";
    });
    await page.getByText("Recent requests", { exact: true }).waitFor();
    assert(await page.getByText(/^project review$/i).isVisible());
    assert.equal(await page.getByLabel("What should we know?").inputValue(), "");
    await shot("support-saved");
    await page.getByText(/Your Studio progress · \d+ of \d+ missions complete/).click();
    assert(await page.getByText("Open the Skill Lab:", { exact: false }).isVisible());
  });
  await check("support-error-retains-draft", async () => {
    await go("success", "populated", "error");
    await page
      .getByLabel("What should we know?")
      .fill("Keep this synthetic support question on failure.");
    await page.getByRole("button", { name: "Send to Palmer House", exact: true }).click();
    await page
      .getByText("Preview request failed. Your draft is still available; try again.", {
        exact: true,
      })
      .waitFor();
    assert.equal(
      await page.getByLabel("What should we know?").inputValue(),
      "Keep this synthetic support question on failure.",
    );
    await shot("support-error");
  });
  await check("chat-custom-pal-authorship", async () => {
    await go("settings");
    await page.getByRole("button", { name: "Create a separate Pal", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Create your Pal", exact: true });
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Maya");
    await dialog
      .getByRole("textbox", { name: "Personality", exact: true })
      .fill("Warm, curious, and concise. Ask one thoughtful question at a time.");
    await dialog.getByRole("button", { name: "Meet your Pal", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("textbox", { name: "Message Maya", exact: true }).waitFor();
    assert.equal(
      await page.locator(".studio-chat-author").filter({ hasText: "Kiana" }).count(),
      0,
      "Prior Pal messages leaked into a new custom conversation",
    );
    await page.getByRole("button", { name: "Change Pal, currently Maya", exact: true }).click();
    assert.equal(
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Maya Your custom Pal", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
  });
  await check("chat-artifact-error-retains-request", async () => {
    await go("assistant", "populated", "error");
    await page.getByRole("button", { name: "Add files or create content", exact: true }).click();
    await page.getByRole("button", { name: "Create PDF", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Title", exact: true }).fill("Retry this guide");
    await dialog
      .getByRole("textbox", { name: "What should we make?", exact: true })
      .fill("Keep this request after generation fails.");
    await dialog.getByRole("button", { name: "Create PDF", exact: true }).click();
    await dialog.getByRole("alert").waitFor();
    assert.equal(
      await dialog.getByRole("textbox", { name: "Title", exact: true }).inputValue(),
      "Retry this guide",
    );
    assert.equal(
      await dialog.getByRole("textbox", { name: "What should we make?", exact: true }).inputValue(),
      "Keep this request after generation fails.",
    );
  });
  for (const [width, height] of [
    [390, 844],
    [1440, 1000],
  ]) {
    await check(`chat-dark-controls-${width}`, async () => {
      await page.setViewportSize({ width, height });
      await go("assistant");
      await page.evaluate(() => {
        localStorage.setItem(
          "palmer.studio.appearance.v1",
          JSON.stringify({ theme: "dark", largerText: false, reduceMotion: true }),
        );
        window.dispatchEvent(new CustomEvent("studio:appearance"));
      });
      await page.waitForFunction(() => document.documentElement.dataset.studioTheme === "dark");
      await page
        .getByRole("textbox", { name: "Message Kiana", exact: true })
        .fill("A draft to enable the send control");
      async function contrast(locator) {
        const ratio = await locator.evaluate((element) => {
          const style = getComputedStyle(element);
          const light = (rgb) => {
            const values = rgb
              .match(/[\d.]+/g)
              .slice(0, 3)
              .map(Number)
              .map((v) => v / 255)
              .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
            return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
          };
          const a = light(style.color),
            b = light(style.backgroundColor);
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        });
        assert(ratio >= 4.5, `Dark action contrast is ${ratio.toFixed(2)}:1`);
      }
      await contrast(page.getByRole("tab", { name: "Facebook", exact: true }));
      await contrast(page.getByRole("button", { name: "Send message", exact: true }));
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      const editor = page.locator(".studio-chat-editor");
      await editor
        .getByRole("textbox")
        .first()
        .fill("Fresh bread, made by hand. A synthetic edit for dark mode checks.");
      await contrast(editor.getByRole("tab", { name: "Edit", exact: true }));
      await contrast(editor.getByRole("button", { name: "Save changes", exact: true }));
      const dimensions = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      }));
      assert.equal(dimensions.width, width, "Horizontal page overflow");
      assert.equal(dimensions.height, height, "Chat escapes the viewport");
      await shot("dark-editor");
    });
  }
  await check("polish-library-keyboard-and-saved", async () => {
    await go("library");
    const filters = page.getByRole("toolbar", { name: "Filter library" });
    await filters.getByRole("button", { name: "All", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    const posts = filters.getByRole("button", { name: "Posts", exact: true });
    assert.equal(await posts.getAttribute("aria-pressed"), "true");
    await focused(posts);
    await page.keyboard.press("Home");
    const card = page.locator(".studio-library-card").first();
    const title = await card.locator("h3").innerText();
    await card.getByRole("button", { name: `Save ${title}`, exact: true }).click();
    await card.getByRole("button", { name: `Unsave ${title}`, exact: true }).waitFor();
    await filters.getByRole("button", { name: "Saved", exact: true }).click();
    await page.waitForTimeout(250);
    assert.equal(await page.locator(".studio-library-card").count(), 1);
    await page.reload({ waitUntil: "networkidle" });
    await filters.getByRole("button", { name: "Saved", exact: true }).click();
    await page.getByRole("button", { name: `Unsave ${title}`, exact: true }).click();
    await focused(filters.getByRole("button", { name: "Saved", exact: true }));
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    await focused(page.getByRole("textbox", { name: "Search library" }));
    await page.waitForFunction(
      () => document.querySelector('[aria-label="Filter library"]').scrollLeft < 2,
    );
    await page.getByRole("textbox", { name: "Search library" }).fill("no-such-synthetic-result");
    await page.getByRole("button", { name: "Clear search", exact: true }).click();
    await focused(page.getByRole("textbox", { name: "Search library" }));
    await page.getByRole("button", { name: "List view", exact: true }).click();
    await page.waitForTimeout(250);
    assert.equal(await page.locator(".studio-library-list").count(), 1);
    await shot("polish-library-list");
  });
  await check("polish-chat-tab-keyboard-and-real-activity", async () => {
    await go("assistant", "populated", "pending", 1);
    const tabs = page.getByRole("tablist", { name: "Campaign drafts" });
    await tabs.getByRole("tab", { name: "Facebook", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(
      await tabs.getByRole("tab", { name: "Instagram", exact: true }).getAttribute("aria-selected"),
      "true",
    );
    await page.keyboard.press("Home");
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const editorTabs = page.getByRole("tablist", { name: "Draft view" });
    await editorTabs.getByRole("tab", { name: "Edit", exact: true }).focus();
    await page.keyboard.press("ArrowLeft");
    assert.equal(
      await editorTabs
        .getByRole("tab", { name: "Preview", exact: true })
        .getAttribute("aria-selected"),
      "true",
    );
    await closeDialog(page.getByRole("dialog"));
    await page.getByRole("button", { name: "Change Pal, currently Kiana", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Clara/ })
      .click();
    await page.waitForTimeout(100);
    assert.equal(
      await page.locator(".studio-chat-working").count(),
      0,
      "Saving a Pal preference was labelled as AI thinking",
    );
    await page.getByText("Local fixtures", { exact: true }).click();
    await page.getByRole("button", { name: "Resolve pending", exact: true }).click();
    await page.getByText("Local fixtures", { exact: true }).click();
    await page.getByRole("textbox", { name: "Message Clara", exact: true }).waitFor();
  });
  await check("polish-feed-feedback-and-comment-focus", async () => {
    await go("feed");
    const thread = page.locator(".studio-feed-thread").first();
    await thread.getByRole("button", { name: "Heart this idea", exact: true }).click();
    await thread.getByRole("button", { name: "Remove heart", exact: true }).waitFor();
    await thread.getByRole("button", { name: "Save idea", exact: true }).click();
    await thread.getByRole("button", { name: "Saved", exact: true }).waitFor();
    assert(await thread.getByRole("button", { name: "Saved", exact: true }).isDisabled());
    await thread.getByRole("button", { name: "Open comments", exact: true }).click();
    const input = thread.getByRole("textbox", { name: /^Comment on / });
    await focused(input);
    await input.fill("A useful synthetic comment.");
    await thread.getByRole("button", { name: "Post comment", exact: true }).click();
    await thread.getByText("A useful synthetic comment.", { exact: true }).waitFor();
    assert.equal(await input.inputValue(), "");
    await input.focus();
    await page.keyboard.press("Escape");
    await focused(thread.getByRole("button", { name: "Open comments", exact: true }));
    assert.equal(await thread.locator(".studio-feed-comments").getAttribute("inert"), "");
    const filters = page.getByRole("toolbar", { name: "Filter feed" });
    await filters.getByRole("button", { name: "For you", exact: true }).focus();
    await page.keyboard.press("End");
    await focused(filters.getByRole("button", { name: "Evergreen", exact: true }));
    await page.waitForTimeout(250);
    for (const lane of await page.locator(".studio-feed-lane").allTextContents())
      assert.equal(lane, "evergreen");
    await shot("polish-feed-filter");
    await filters.getByRole("button", { name: "System", exact: true }).click();
    await page.getByRole("button", { name: "See all ideas", exact: true }).click();
    await focused(filters.getByRole("button", { name: "For you", exact: true }));
  });
  await check("polish-feed-error-retains-comment", async () => {
    await go("feed", "populated", "error");
    const thread = page.locator(".studio-feed-thread").first();
    await thread.getByRole("button", { name: "Open comments", exact: true }).click();
    const input = thread.getByRole("textbox", { name: /^Comment on / });
    await input.fill("Keep this comment when saving fails.");
    await thread.getByRole("button", { name: "Post comment", exact: true }).click();
    await thread.getByRole("alert").waitFor();
    assert.equal(await input.inputValue(), "Keep this comment when saving fails.");
    assert(await input.isEnabled());
  });
  await check("polish-reduced-motion", async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await go("library");
    await page
      .getByRole("toolbar", { name: "Filter library" })
      .getByRole("button", { name: "Images", exact: true })
      .click();
    await page.waitForTimeout(50);
    assert.equal(
      await page
        .locator(".studio-library-card")
        .first()
        .evaluate((el) => getComputedStyle(el).transform),
      "none",
    );
    assert.equal(
      await page
        .locator(".studio-library-card")
        .first()
        .evaluate((el) => getComputedStyle(el).transitionDuration),
      "0s",
    );
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await go("settings");
    await page.getByRole("checkbox", { name: /^Reduce motion/ }).check();
    await page.reload({ waitUntil: "networkidle" });
    assert(await page.getByRole("checkbox", { name: /^Reduce motion/ }).isChecked());
    await go("library");
    await page.waitForFunction(() => document.documentElement.dataset.studioMotion === "reduce");
    await page
      .getByRole("toolbar", { name: "Filter library" })
      .getByRole("button", { name: "All", exact: true })
      .click();
    assert.equal(
      await page
        .locator(".studio-library-card")
        .first()
        .evaluate((el) => getComputedStyle(el).transform),
      "none",
    );
  });
  await check("polish-shared-memory", async () => {
    await go("settings");
    await page.getByRole("button", { name: "Shared memory", exact: true }).click();
    const memory = page.getByRole("region", { name: "Shared memory", exact: true });
    await memory.getByRole("button", { name: "Add memory", exact: true }).click();
    let editor = memory.getByRole("form", { name: "Add shared memory", exact: true });
    await editor
      .getByRole("textbox", { name: "Title", exact: true })
      .fill("Synthetic brand preference");
    await editor
      .getByRole("textbox", { name: "What should every Pal remember?", exact: true })
      .fill("Use warm, plain language for our bakery.");
    await editor.getByRole("button", { name: "Save memory", exact: true }).click();
    await editor.waitFor({ state: "hidden" });
    await memory
      .getByRole("button", { name: "Edit Synthetic brand preference", exact: true })
      .click();
    editor = memory.getByRole("form", { name: "Edit shared memory", exact: true });
    await editor
      .getByRole("textbox", { name: "What should every Pal remember?", exact: true })
      .fill("Use warm, plain language and mention our daily sourdough.");
    await editor.getByRole("button", { name: "Save memory", exact: true }).click();
    await editor.waitFor({ state: "hidden" });
    await memory
      .getByText("Use warm, plain language and mention our daily sourdough.", { exact: true })
      .waitFor();
    const downloading = page.waitForEvent("download");
    await memory.getByRole("button", { name: "Export memory", exact: true }).click();
    const download = await downloading;
    const exportedPath = `${out}/synthetic-memory-export.json`;
    await download.saveAs(exportedPath);
    const exported = JSON.parse(await readFile(exportedPath, "utf8"));
    const entry = exported.entries.find((item) => item.title === "Synthetic brand preference");
    assert.equal(entry?.content, "Use warm, plain language and mention our daily sourdough.");
    assert.equal(entry?.revision, 2);
    await memory
      .getByRole("button", { name: "Forget Synthetic brand preference", exact: true })
      .click();
    await memory.getByRole("button", { name: "Confirm forget", exact: true }).click();
    await memory
      .getByRole("heading", { name: "Synthetic brand preference", exact: true })
      .waitFor({ state: "hidden" });
    await shot("polish-shared-memory");
  });
  for (const theme of ["light", "dark"]) {
    await check(`polish-pal-neutral-surfaces-${theme}`, async () => {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await go("settings");
      await page
        .getByRole("button", { name: theme === "light" ? "Light" : "Dark", exact: true })
        .click();
      await page.getByRole("button", { name: "Account", exact: true }).click();
      let baseline;
      const accents = new Set();
      for (const [name, lane] of [
        ["Kiana", "spotlight"],
        ["Ryder", "reel"],
        ["Silas", "system"],
        ["Clara", "evergreen"],
      ]) {
        await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
        await page.waitForFunction(
          (expected) => document.documentElement.dataset.studioPalLane === expected,
          lane,
        );
        const palette = await page.evaluate(() => {
          const read = (selector) =>
            getComputedStyle(document.querySelector(selector)).backgroundColor;
          const action = document.querySelector(".studio-workspace-content .primary-action");
          const style = getComputedStyle(action);
          const light = (rgb) => {
            const values = rgb
              .match(/[\d.]+/g)
              .slice(0, 3)
              .map(Number)
              .map((v) => v / 255)
              .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
            return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
          };
          const a = light(style.color),
            b = light(style.backgroundColor);
          return {
            surfaces: [
              read(".studio-workspace"),
              read(".studio-sidebar"),
              read(".studio-workspace-content .bg-white"),
            ],
            accent: style.backgroundColor,
            contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
          };
        });
        for (const surface of palette.surfaces) {
          const [r, g, b] = surface.match(/[\d.]+/g).map(Number);
          assert.equal(r, g, `${name} surface is tinted`);
          assert.equal(g, b, `${name} surface is tinted`);
        }
        baseline ||= palette.surfaces;
        assert.deepEqual(palette.surfaces, baseline, `${name} changed the neutral surfaces`);
        assert(
          palette.contrast >= 4.5,
          `${name} ${theme} action contrast ${palette.contrast.toFixed(2)}:1`,
        );
        accents.add(palette.accent);
      }
      assert.equal(accents.size, 4, "Every Pal lane should change the accent");
      await shot(`polish-neutral-${theme}`);
    });
  }
} finally {
  await browser.close();
}
const result = { report, external, errors };
await writeFile(
  `${out}/${process.env.CASE_PREFIX || "interaction"}-report.json`,
  JSON.stringify(result, null, 2),
);
console.log(JSON.stringify(result, null, 2));
if (report.some((item) => item.result === "fail") || external.length || errors.length)
  process.exitCode = 1;
