/**
 * End-to-end check of the real desktop app (Electron + renderer + core + SQLite).
 *
 *   pnpm build && pnpm test:e2e
 *
 * Linux CI without a display: xvfb-run -a pnpm test:e2e  (a larger virtual
 * screen, e.g. -s "-screen 0 3000x2000x24", keeps the 1280x800 window intact).
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { _electron: electron } = require("playwright-core");
const electronPath = require("electron");

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(join(appDir, "out", "main", "index.js"))) {
  throw new Error("Build the app first: pnpm build");
}
const dataDir = mkdtempSync(join(tmpdir(), "kos-e2e-"));
const sandboxArgs = typeof process.getuid === "function" && process.getuid() === 0 ? ["--no-sandbox"] : [];
const createTwoPagePdf = () => {
  const pageOne = "BT /F1 18 Tf 50 700 Td (Test PDF Page One) Tj ET";
  const pageTwo = "BT /F1 18 Tf 50 700 Td (Test PDF Page Two) Tj ET";
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(pageOne, "binary")} >>\nstream\n${pageOne}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    `6 0 obj\n<< /Length ${Buffer.byteLength(pageTwo, "binary")} >>\nstream\n${pageTwo}\nendstream\nendobj\n`,
    "7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  let source = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(source, "binary"));
    source += object;
  }
  const xrefOffset = Buffer.byteLength(source, "binary");
  source += "xref\n0 8\n0000000000 65535 f \n";
  source += offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  source += `trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(source, "binary");
};

/** One page of real text where a sentence wraps over lines, one word is hyphenated, and a new paragraph follows. */
const createWrappedSentencePdf = () => {
  const content = [
    "BT /F1 14 Tf 50 700 Td 18 TL",
    "(The quick brown fox jumps over) Tj T*",
    "(the lazy dog while the transla-) Tj T*",
    "(tion tooltip waits. Another one.) Tj",
    "0 -60 Td (A separate paragraph begins here.) Tj ET",
  ].join("\n");
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(content, "binary")} >>\nstream\n${content}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];
  let source = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(source, "binary"));
    source += object;
  }
  const xrefOffset = Buffer.byteLength(source, "binary");
  source += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  source += offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  source += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(source, "binary");
};

const launch = () =>
  electron.launch({
    executablePath: electronPath,
    args: [appDir, ...sandboxArgs],
    env: { ...process.env, KOS_USER_DATA: dataDir },
  });

const steps = [];
const step = async (name, fn) => {
  await fn();
  steps.push(name);
  console.log(`  ok  ${name}`);
};

try {
  let app = await launch();
  let win = await app.firstWindow();
  await win.waitForSelector(".note-body", { timeout: 30_000 });

  await step("first run opens the designed screen", async () => {
    assert.equal(await win.inputValue(".note-title"), "Untitled");
    assert.equal(await win.textContent(".tab--active .tab__label"), "Untitled");
    const tabs = await win.$$eval(".tab .tab__label", (els) => els.map((e) => e.textContent));
    assert.deepEqual(tabs, ["Untitled", "Calendar", "Canvas"]);
    assert.match(await win.textContent(".note-body"), /^Lorem Ipsum is simply dummy text/);
    assert.equal(await win.locator(".note-body hr").count(), 1);
    assert.equal(await win.locator(".note-body strong").first().textContent(), "Lorem Ipsum");
  });

  await step("PDF reading view opens from the new-tab action and returns to notes", async () => {
    await win.click(".tabs__new");
    await win.waitForSelector(".pdf-app", { timeout: 10_000 });
    assert.equal(await win.locator(".pdf-paper").count(), 1);
    await win.locator('.pdf-toolbar-leading button[aria-label="Back to notes"]').click();
    await win.waitForSelector(".note-body", { timeout: 10_000 });
  });

  await step("dropping a PDF on the note main activates the PDF reader", async () => {
    const fileBytes = Array.from(createTwoPagePdf());
    await win.locator(".main").evaluate((element, bytes) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], "desktop-drop.pdf", { type: "application/pdf" }));
      element.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: transfer }));
      element.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }, fileBytes);

    await win.waitForSelector(".pdf-app", { timeout: 10_000 });
    await win.waitForFunction(() => document.querySelector(".pdf-page-total")?.textContent?.trim() === "of 2");
    await win.waitForFunction(() => document.querySelector(".pdf-page-canvas")?.getAttribute("data-rendered-page") === "1");
    const dropPreview = await win.locator(".pdf-page-canvas").evaluate((canvas) => {
      const element = canvas;
      const context = element.getContext("2d");
      if (!context) return { width: 0, height: 0, darkPixels: 0 };
      const pixels = context.getImageData(0, 0, element.width, element.height).data;
      let darkPixels = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index] < 180 && pixels[index + 1] < 180 && pixels[index + 2] < 180) darkPixels += 1;
      }
      return { width: element.width, height: element.height, darkPixels };
    });
    assert.ok(dropPreview.width > 0 && dropPreview.height > 0);
    assert.ok(dropPreview.darkPixels > 0, "dropped PDF page should contain rendered non-white content");
    assert.equal(
      await win.locator(".pdf-breadcrumb").textContent().then((text) => text?.includes("desktop-drop.pdf")),
      true,
    );
    await win.click('button[aria-label="Back to notes"]');
    await win.waitForSelector(".note-body", { timeout: 10_000 });
  });

  await step("reference-style more menu exposes reader settings and file actions", async () => {
    await win.click(".tabs__new");
    await win.waitForSelector(".pdf-app", { timeout: 10_000 });
    await win.click('button[aria-label="More document actions"]');
    const menu = win.locator(".pdf-more-menu--rail");
    await menu.waitFor();
    const menuLabels = await menu.locator("button").allTextContents();
    assert.match(menuLabels[0], /Open PDF/);
    assert.match(menuLabels[1], /Print/);
    for (const label of [
      "Fit page", "Fit width", "Fit height", "Vertical scroll", "Horizontal scroll",
      "Single page", "Two pages", "Vertical gap", "Horizontal gap", "Blur filter",
      "Read aloud", "Adapt to theme", "Table of contents", "Thumbnails", "Settings",
    ]) {
      assert.ok(menuLabels.some((item) => item.includes(label)), `missing menu item: ${label}`);
    }
    const menuBounds = await menu.boundingBox();
    assert.ok(menuBounds && menuBounds.x > 850 && menuBounds.x + menuBounds.width < 1280, "More menu should open from the right side of the reading area");

    await menu.getByRole("button", { name: "Fit width" }).click();
    assert.equal(await win.locator(".pdf-zoom-select select").inputValue(), "fit-width");
    await win.click('button[aria-label="More document actions"]');
    await win.locator(".pdf-more-menu--rail").getByRole("button", { name: "Two pages" }).click();
    assert.equal(await win.locator(".pdf-pages-strip .pdf-page-frame").count(), 2);

    await win.click('button[aria-label="More document actions"]');
    await win.locator(".pdf-more-menu--rail").getByRole("button", { name: "Horizontal scroll" }).click();
    assert.ok((await win.locator(".pdf-pages-strip").getAttribute("class"))?.includes("is-horizontal"));

    await win.click('button[aria-label="More document actions"]');
    await win.locator(".pdf-more-menu--rail").getByRole("button", { name: "Table of contents" }).click();
    assert.equal(await win.locator(".pdf-outline-panel").count(), 1);

    await win.click('button[aria-label="More document actions"]');
    await win.locator(".pdf-more-menu--rail").getByRole("button", { name: "Thumbnails" }).click();
    assert.equal(await win.locator(".pdf-thumbnail-grid .pdf-thumbnail").count(), 25);

    await win.click('button[aria-label="More document actions"]');
    await win.locator(".pdf-more-menu--rail").getByRole("button", { name: "Settings", exact: true }).click();
    assert.equal(await win.locator(".pdf-settings-panel").count(), 1);
    const liveTranslationToggle = win.getByRole("checkbox", { name: "Live translation on hover" });
    assert.equal(await liveTranslationToggle.isChecked(), false, "hover translation is opt-in by default");
    assert.equal(await win.locator(".pdf-translation-settings select").first().inputValue(), "fa");
    await liveTranslationToggle.check();
    assert.equal(await liveTranslationToggle.isChecked(), true);

    await win.click('button[aria-label="Back to notes"]');
    await win.waitForSelector(".note-body", { timeout: 10_000 });
  });

  await step("open a real PDF, navigate pages, and add reader annotations", async () => {
    await win.click(".tabs__new");
    await win.waitForSelector(".pdf-app", { timeout: 10_000 });
    await win.setInputFiles(".pdf-file-input", {
      name: "two-page-test.pdf",
      mimeType: "application/pdf",
      buffer: createTwoPagePdf(),
    });
    await win.waitForFunction(() => document.querySelector(".pdf-page-total")?.textContent?.trim() === "of 2");
    await win.waitForFunction(() => document.querySelector(".pdf-page-canvas")?.getAttribute("data-rendered-page") === "1");
    await step("the save action is explicitly an annotated PDF copy", async () => {
      await win.click('button[aria-label="More document actions"]');
      const menu = win.locator(".pdf-more-menu--rail");
      await menu.getByRole("button", { name: "Save a copy…" }).waitFor();
      await win.click('button[aria-label="More document actions"]');
    });
    assert.equal(await win.inputValue(".pdf-page-input"), "1");

    await step("advanced PDF search finds every occurrence and honors match options", async () => {
      await win.keyboard.press("ControlOrMeta+f");
      const searchInput = win.locator(".pdf-search-popover input");
      await searchInput.fill("Test PDF");
      await searchInput.press("Enter");
      const status = win.locator(".pdf-search-status");
      await win.waitForFunction(() => document.querySelector(".pdf-search-status")?.textContent?.includes("1 of 2 matches"));
      assert.equal(await win.inputValue(".pdf-page-input"), "1");
      await win.waitForFunction(() => document.querySelectorAll(".pdf-search-hit").length > 0);

      await win.getByRole("button", { name: "Next search result" }).click();
      await win.waitForFunction(() => document.querySelector(".pdf-page-input")?.value === "2");
      await win.waitForFunction(() => document.querySelector(".pdf-search-status")?.textContent?.includes("2 of 2 matches"));
      await win.waitForFunction(() => document.querySelectorAll(".pdf-search-hit.is-active").length > 0);

      await win.getByRole("button", { name: "Previous search result" }).click();
      await win.waitForFunction(() => document.querySelector(".pdf-page-input")?.value === "1");
      await searchInput.fill("test");
      await win.getByRole("button", { name: "Case sensitive search" }).click();
      await searchInput.press("Enter");
      await win.waitForFunction(() => document.querySelector(".pdf-search-status")?.textContent === "No match");

      await win.getByRole("button", { name: "Case sensitive search" }).click();
      await searchInput.press("Enter");
      await win.waitForFunction(() => document.querySelector(".pdf-search-status")?.textContent?.includes("1 of 2 matches"));

      await searchInput.fill("Tes");
      await win.getByRole("button", { name: "Whole word search" }).click();
      await searchInput.press("Enter");
      await win.waitForFunction(() => document.querySelector(".pdf-search-status")?.textContent === "No match");
      await win.getByRole("button", { name: "Whole word search" }).click();
      await searchInput.press("Enter");
      await win.waitForFunction(() => document.querySelector(".pdf-search-status")?.textContent?.includes("1 of 2 matches"));

      await win.keyboard.press("Escape");
      await win.waitForSelector(".pdf-search-popover", { state: "detached" });
    });

    await win.click('button[aria-label="Next page"]');
    assert.equal(await win.inputValue(".pdf-page-input"), "2");
    await win.waitForFunction(() => document.querySelector(".pdf-page-canvas")?.getAttribute("data-rendered-page") === "2");

    await step("PDF keyboard shortcuts navigate without hijacking form input", async () => {
      await win.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
      await win.keyboard.press("PageUp");
      assert.equal(await win.inputValue(".pdf-page-input"), "1");
      await win.keyboard.press("End");
      assert.equal(await win.inputValue(".pdf-page-input"), "2");
      await win.keyboard.press("Home");
      assert.equal(await win.inputValue(".pdf-page-input"), "1");

      await win.keyboard.press("ControlOrMeta+f");
      const searchInput = win.locator(".pdf-search-popover input");
      await searchInput.waitFor();
      await searchInput.fill("Test PDF Page Two");
      await searchInput.press("Enter");
      await win.waitForFunction(() => document.querySelector(".pdf-page-input")?.value === "2");
      await win.keyboard.press("Escape");
      await win.waitForSelector(".pdf-search-popover", { state: "detached" });

      const pageInput = win.locator(".pdf-page-input");
      await pageInput.fill("1");
      await pageInput.focus();
      await win.keyboard.press("ArrowRight");
      assert.equal(await pageInput.inputValue(), "1", "arrow keys in the page field must not navigate the document");
      await pageInput.evaluate((element) => element.blur());
      await win.keyboard.press("PageDown");
      assert.equal(await pageInput.inputValue(), "2");

      await win.keyboard.press("ControlOrMeta+0");
      assert.equal(await win.locator(".pdf-zoom-select select").inputValue(), "fit-page");
    });

    await step("PDF text can be selected and a contextual action menu opens on right click", async () => {
      await win.waitForFunction(() => document.querySelector(".pdf-text-layer")?.getAttribute("data-rendered") === "true");
      await win.locator(".pdf-text-layer").evaluate((layer) => {
        const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
        let textNode = walker.nextNode();
        while (textNode && !textNode.textContent?.trim()) textNode = walker.nextNode();
        if (!textNode) {
          const details = {
            html: layer.innerHTML.slice(0, 320),
            error: layer.getAttribute("data-error"),
          };
          throw new Error(`PDF.js text layer did not render selectable text: ${JSON.stringify(details)}`);
        }
        const range = document.createRange();
        range.selectNodeContents(textNode);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        const frame = layer.closest(".pdf-page-frame");
        if (!frame) throw new Error("PDF page frame is missing");
        const bounds = frame.getBoundingClientRect();
        frame.dispatchEvent(new MouseEvent("contextmenu", {
          bubbles: true, cancelable: true, clientX: bounds.left + 100, clientY: bounds.top + 100,
        }));
      });
      const contextMenu = win.locator(".pdf-context-menu");
      await contextMenu.waitFor({ timeout: 5000 });
      const contextLabels = await contextMenu.locator("button").allTextContents();
      for (const label of [
        "Copy selected text", "Search in this PDF", "Highlight selection",
        "Underline selection", "Strike through selection", "Link to another PDF page",
        "Create Markdown excerpt", "Add sticky note", "Magnify page",
        "Start 5-minute timer", "Preview selected area",
      ]) {
        assert.ok(contextLabels.some((item) => item.includes(label)), `missing context action: ${label}`);
      }
      await contextMenu.getByRole("button", { name: "Highlight selection" }).click();
      assert.equal(await win.locator(".pdf-annotation-highlight").count(), 1);
      await win.click('button[aria-label="More document actions"]');
      const menu = win.locator(".pdf-more-menu--rail");
      await menu.getByRole("button", { name: "Save annotated copy…" }).waitFor();
      await win.click('button[aria-label="More document actions"]');
    });

    await step("hover translation sends only the hovered word after opt-in", async () => {
      await app.evaluate(({ net }) => {
        net.fetch = async (url) => ({
          ok: true,
          status: 200,
          json: async () => ({ src: "en", sentences: [{ trans: "سلام" }] }),
        });
      });
      await win.click('button[aria-label="More document actions"]');
      await win.locator(".pdf-more-menu--rail").getByRole("button", { name: "Settings", exact: true }).click();
      const toggle = win.getByRole("checkbox", { name: "Live translation on hover" });
      await toggle.check();
      await win.click('button[aria-label="More document actions"]');
      await win.locator(".pdf-more-menu--rail").getByRole("button", { name: "Settings", exact: true }).click();

      const textSpan = win.locator(".pdf-text-layer span").first();
      const textBounds = await textSpan.boundingBox();
      assert.ok(textBounds && textBounds.width > 2);
      await win.mouse.move(textBounds.x + Math.min(20, textBounds.width / 2), textBounds.y + textBounds.height / 2);
      const tooltip = win.locator(".pdf-translation-tooltip");
      await tooltip.waitFor({ timeout: 5000 });
      await win.waitForFunction(() => document.querySelector(".pdf-translation-result")?.textContent?.trim() === "سلام");
      assert.equal(await tooltip.locator(".pdf-translation-source").textContent().then((text) => text?.trim().length > 0), true);
      await tooltip.getByRole("button", { name: "Close translation" }).click();
      assert.equal(await win.locator(".pdf-translation-tooltip").count(), 0);
    });

    await win.click('button[aria-label="Highlight"]');
    const overlay = win.locator(".pdf-annotation-overlay");
    const bounds = await overlay.boundingBox();
    assert.ok(bounds);
    await win.mouse.move(bounds.x + 35, bounds.y + 35);
    await win.mouse.down();
    await win.mouse.move(bounds.x + 115, bounds.y + 90);
    await win.mouse.up();
    assert.equal(await overlay.locator(".pdf-annotation-highlight").count(), 2);

    await win.click('button[aria-label="Area selection"]');
    await win.mouse.move(bounds.x + 180, bounds.y + 140);
    await win.mouse.down();
    await win.mouse.move(bounds.x + 245, bounds.y + 195);
    await win.mouse.up();
    assert.equal(await overlay.locator(".pdf-annotation-area").count(), 1);

    await win.click('button[aria-label="Comment"]');
    await overlay.click({ position: { x: 150, y: 120 } });
    await win.getByLabel("Comment text").fill("Check this section");
    await win.getByRole("button", { name: "Add", exact: true }).click();
    assert.equal(await overlay.locator(".pdf-annotation-note").count(), 1);

    await win.click('button[aria-label="Add text"]');
    await overlay.click({ position: { x: 250, y: 250 } });
    await win.getByLabel("Annotation text").fill("Margin note");
    await win.getByRole("button", { name: "Add", exact: true }).click();
    assert.equal(await overlay.locator(".pdf-annotation-text").count(), 1);

    const widthBeforeZoom = await win.locator(".pdf-page-frame").evaluate((element) => element.getBoundingClientRect().width);
    await win.click('button[aria-label="Zoom in"]');
    await win.waitForFunction((width) => document.querySelector(".pdf-page-frame")?.getBoundingClientRect().width > width, widthBeforeZoom);
    assert.equal(await win.locator(".pdf-zoom-select select").inputValue(), "90");

    await step("annotation manager lists saved marks and navigates to their pages", async () => {
      await win.click('button[aria-label="More document actions"]');
      await win.locator(".pdf-more-menu--rail").getByRole("button", { name: /Annotations \(5\)/ }).click();
      const panel = win.locator(".pdf-outline-panel");
      await panel.waitFor({ timeout: 5000 });
      assert.equal(await panel.locator(".pdf-annotation-list-item").count(), 5);
      const firstAnnotation = panel.locator(".pdf-annotation-list-jump").first();
      await firstAnnotation.click();
      assert.equal(await panel.count(), 0);
    });

    await win.click('button[aria-label="Toggle document information"]');
    assert.equal(await win.locator(".pdf-properties-panel").textContent().then((text) => text.includes("5 saved locally")), true);

    const savedPdfPath = join(dataDir, "saved-pdf-copy");
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, savedPdfPath);
    await win.click('button[aria-label="More document actions"]');
    await win.getByRole("button", { name: "Save annotated copy…" }).click();
    await win.getByText("Annotated PDF copy saved (5 annotations).").waitFor({ timeout: 10_000 });
    assert.equal(existsSync(savedPdfPath + ".pdf"), true);
    assert.equal(readFileSync(savedPdfPath + ".pdf").subarray(0, 5).toString("ascii"), "%PDF-");

    await step("two-page layout supports annotations on the second page", async () => {
      // The preceding search/navigation checks end on page two. Reset the spread
      // so page two is the secondary (right/below) page, not the primary page.
      await win.locator(".pdf-page-input").fill("1");
      await win.waitForFunction(() => document.querySelector(".pdf-page-input")?.value === "1");
      await win.click('button[aria-label="More document actions"]');
      await win.getByRole("button", { name: "Two pages", exact: true }).click();
      const firstOverlay = win.locator('.pdf-page-frame[data-page-number="1"] .pdf-annotation-overlay');
      const secondOverlay = win.locator('.pdf-page-frame[data-page-number="2"] .pdf-annotation-overlay');
      await firstOverlay.waitFor();
      await secondOverlay.waitFor();
      await secondOverlay.scrollIntoViewIfNeeded();
      const existingPageTwoAreas = await secondOverlay.locator(".pdf-annotation-area").count();
      const savedPageTwoAreaCount = () => win.evaluate(() => Object.keys(localStorage)
        .filter((key) => key.startsWith("kos:pdf-annotations:v1:"))
        .reduce((count, key) => count + JSON.parse(localStorage.getItem(key) ?? "[]")
          .filter((item) => item.page === 2 && item.kind === "area").length, 0));
      const savedBaseline = await savedPageTwoAreaCount();
      await win.click('button[aria-label="Area selection"]');
      const bounds = await secondOverlay.boundingBox();
      assert.ok(bounds && bounds.width > 100 && bounds.height > 100, "the second page has an annotation surface");
      await win.mouse.move(bounds.x + 120, bounds.y + 140);
      await win.mouse.down();
      await win.mouse.move(bounds.x + 200, bounds.y + 195);
      await win.mouse.up();
      await win.waitForFunction((baseline) => Object.keys(localStorage)
        .filter((key) => key.startsWith("kos:pdf-annotations:v1:"))
        .reduce((count, key) => count + JSON.parse(localStorage.getItem(key) ?? "[]")
          .filter((item) => item.page === 2 && item.kind === "area").length, 0) > baseline, savedBaseline);
      assert.equal(
        await secondOverlay.locator(".pdf-annotation-area").count(),
        existingPageTwoAreas + 1,
        "the new mark is visible on page two",
      );

      await win.click('button[aria-label="More document actions"]');
      await win.getByRole("button", { name: "Single page", exact: true }).click();
      await win.click('button[aria-label="Next page"]');
      await win.waitForFunction(() => document.querySelector('.pdf-page-frame[data-page-number="2"] .pdf-page-canvas')?.getAttribute("data-rendered-page") === "2");
      const pageTwoOverlay = win.locator('.pdf-page-frame[data-page-number="2"] .pdf-annotation-overlay');
      assert.equal(
        await pageTwoOverlay.locator(".pdf-annotation-area").count(),
        existingPageTwoAreas + 1,
        "the page-two mark remains visible in single-page mode",
      );
    });

    await win.click('button[aria-label="Back to notes"]');
    await win.waitForSelector(".note-body", { timeout: 10_000 });
  });

  await step("an invalid selection does not cancel an in-flight valid PDF open or leave loading stuck", async () => {
    await win.click(".tabs__new");
    await win.waitForSelector(".pdf-app", { timeout: 10_000 });

    await win.evaluate(() => {
      const original = window.crypto.subtle.digest.bind(window.crypto.subtle);
      window.__pdfDigestOriginal = original;
      window.__pdfDigestStarted = false;
      window.crypto.subtle.digest = async (...args) => {
        window.__pdfDigestStarted = true;
        await new Promise((resolve) => setTimeout(resolve, 1800));
        return original(...args);
      };
    });

    const validName = "slow-valid-open.pdf";
    await win.setInputFiles(".pdf-file-input", {
      name: validName,
      mimeType: "application/pdf",
      buffer: createTwoPagePdf(),
    });
    await win.waitForFunction(() => window.__pdfDigestStarted === true, null, { timeout: 10_000 });
    await win.getByText("Opening PDF…").waitFor();

    await win.setInputFiles(".pdf-file-input", {
      name: "not-a-pdf.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("This is not a PDF."),
    });
    await win.locator(".pdf-file-error").waitFor();
    assert.match(await win.locator(".pdf-file-error").textContent(), /choose a PDF/i);
    assert.equal(await win.getByText("Opening PDF…").count(), 1, "rejecting the invalid file must not clear the valid request's loading state");

    await win.evaluate(() => {
      window.crypto.subtle.digest = window.__pdfDigestOriginal;
      delete window.__pdfDigestOriginal;
    });
    await win.locator(".pdf-breadcrumb span").filter({ hasText: validName }).waitFor({ timeout: 15_000 });
    await win.waitForFunction(() => document.querySelector(".pdf-page-total")?.textContent?.trim() === "of 2");
    await win.waitForFunction(() => document.querySelector(".pdf-page-canvas")?.getAttribute("data-rendered-page") === "1");
    await win.locator(".pdf-file-status").waitFor({ state: "detached", timeout: 10_000 });
    assert.equal(await win.locator(".pdf-file-error").count(), 0, "the successful PDF open clears the earlier invalid-file error");

    await win.click('button[aria-label="Back to notes"]');
    await win.waitForSelector(".note-body", { timeout: 10_000 });
  });

  await step("a scanned PDF gets an offline OCR text layer: selectable, translatable and searchable", async () => {
    // Record what hover translation would send instead of contacting Google.
    await app.evaluate(({ ipcMain }) => {
      globalThis.__kosTranslations = [];
      ipcMain.removeHandler("kos:translation:translate");
      ipcMain.handle("kos:translation:translate", async (_event, request) => {
        globalThis.__kosTranslations.push(request);
        return { translation: `T(${request.text})`, sourceLang: "en", targetLang: request.targetLang };
      });
    });
    const sentToTranslator = () => app.evaluate(() => globalThis.__kosTranslations.map((request) => request.text));

    await win.click(".tabs__new");
    await win.waitForSelector(".pdf-app", { timeout: 10_000 });
    await win.setInputFiles(".pdf-file-input", {
      name: "scanned.pdf",
      mimeType: "application/pdf",
      buffer: readFileSync(join(appDir, "e2e", "fixtures", "scanned-two-pages.pdf")),
    });
    await win.waitForFunction(() => document.querySelector(".pdf-page-total")?.textContent?.trim() === "of 2");
    await win.waitForFunction(() => document.querySelector(".pdf-page-canvas")?.getAttribute("data-rendered-page") === "1");
    // The page itself carries no text at all: everything below comes from OCR.
    assert.equal(await win.locator(".pdf-text-layer span:not(.pdf-ocr-line)").count(), 0);
    await win.waitForFunction(() => document.querySelector(".pdf-text-layer")?.dataset.ocr === "done", null, { timeout: 90_000 });

    const lines = await win.locator(".pdf-ocr-line").allTextContents();
    assert.deepEqual(lines, [
      "The quick brown fox jumps over the lazy dog.",
      "Scanned documents contain no selectable text.",
      "Hover translation needs a real text layer.",
    ]);

    // The invisible text must sit exactly over the visible glyphs, so selection
    // highlights and hover hit-testing line up. Check real pixels under each line.
    const alignment = await win.evaluate(() => {
      const canvas = document.querySelector(".pdf-page-canvas");
      const box = canvas.getBoundingClientRect();
      const context = canvas.getContext("2d");
      const scaleX = canvas.width / box.width;
      const scaleY = canvas.height / box.height;
      const dark = (rect) => {
        const x = Math.max(0, Math.floor((rect.left - box.left) * scaleX));
        const y = Math.max(0, Math.floor((rect.top - box.top) * scaleY));
        const w = Math.max(1, Math.floor(rect.width * scaleX));
        const h = Math.max(1, Math.floor(rect.height * scaleY));
        const data = context.getImageData(x, y, w, h).data;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i] < 110) count += 1;
        return count / (w * h);
      };
      return [...document.querySelectorAll(".pdf-ocr-line")].map((span) => {
        const rect = span.getBoundingClientRect();
        const above = { left: rect.left, width: rect.width, top: rect.top - rect.height * 1.6, height: rect.height * 0.8 };
        return { onText: dark(rect), above: dark(above), width: rect.width, canvasWidth: box.width };
      });
    });
    for (const line of alignment) {
      assert.ok(line.onText > 0.04, `OCR line should cover dark glyph pixels (got ${line.onText})`);
      assert.ok(line.above < 0.005, `blank margin above a line must stay blank (got ${line.above})`);
      assert.ok(line.width > line.canvasWidth * 0.3 && line.width < line.canvasWidth, "line width should match the scan");
    }

    // Selecting works like on a text PDF.
    await win.locator(".pdf-ocr-line").first().click({ clickCount: 3 });
    assert.match(await win.evaluate(() => window.getSelection().toString()), /quick brown fox/);
    // Hover translation deliberately stays out of the way while text is selected.
    await win.evaluate(() => window.getSelection().removeAllRanges());

    // Hover translation works on recognized text: opt in, then hover one word.
    await win.click('button[aria-label="More document actions"]');
    await win.locator(".pdf-more-menu--rail").getByRole("button", { name: "Settings", exact: true }).click();
    await win.getByRole("checkbox", { name: "Live translation on hover" }).check();
    assert.equal(await win.getByRole("checkbox", { name: "Recognize text in scanned pages" }).isChecked(), true);
    await win.click('button[aria-label="More document actions"]');
    await win.locator(".pdf-more-menu--rail").getByRole("button", { name: "Settings", exact: true }).click();

    const foxPoint = await win.evaluate(() => {
      const node = document.querySelector(".pdf-ocr-line").firstChild;
      const range = document.createRange();
      range.setStart(node, 16);
      range.setEnd(node, 19);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, text: node.textContent.slice(16, 19) };
    });
    assert.equal(foxPoint.text, "fox");
    await win.mouse.move(foxPoint.x, foxPoint.y);
    await win.locator(".pdf-translation-tooltip").waitFor({ timeout: 5000 });
    await win.waitForFunction(() => document.querySelector(".pdf-translation-result")?.textContent?.trim() === "T(fox)");
    assert.deepEqual(await sentToTranslator(), ["fox"], "only the hovered word is sent");
    await win.mouse.move(5, 5);

    // Search finds recognized text, and offers to recognize the scanned pages not done yet.
    await win.keyboard.press("ControlOrMeta+f");
    const searchInput = win.locator(".pdf-search-popover input");
    await searchInput.fill("selectable text");
    await win.keyboard.press("Enter");
    await win.waitForFunction(() => /1 of 1 matches/.test(document.querySelector(".pdf-search-status")?.textContent ?? ""));
    const recognizeButton = win.locator(".pdf-search-ocr");
    await recognizeButton.waitFor();
    assert.match(await recognizeButton.textContent(), /Recognize 1 scanned page/);

    await searchInput.fill("ماوس");
    await win.keyboard.press("Enter");
    await win.getByText("No match yet").waitFor();
    await recognizeButton.click();
    await win.locator(".pdf-ocr-status").waitFor();
    await win.getByText(/Recognized 1 page/).waitFor({ timeout: 90_000 });
    await win.waitForFunction(() => document.querySelector(".pdf-page-input")?.value === "2", null, { timeout: 10_000 });
    await win.waitForFunction(() => {
      const result = document.querySelector(".pdf-search-status")?.textContent ?? "";
      return result.includes("Page 2") && result.includes("1 of 1 matches");
    }, null, { timeout: 10_000 });
    assert.equal(await win.locator(".pdf-search-ocr").count(), 0, "the pending scanned-page count refreshes after OCR");
    await win.waitForFunction(() => document.querySelector(".pdf-text-layer")?.dataset.ocr === "done", null, { timeout: 90_000 });
    const persian = await win.locator(".pdf-ocr-line").evaluateAll((spans) => spans.map((span) => ({ text: span.textContent, dir: span.dir })));
    assert.deepEqual(persian.map((line) => line.text), [
      "این یک سند اسکن شده است.",
      "ترجمه با نگه داشتن ماوس انجام می شود.",
      "نسخه 2 از 10 صفحه",
    ]);
    assert.ok(persian.every((line) => line.dir === "rtl"), "Persian lines are laid out right-to-left");

    await win.keyboard.press("Escape");
    await win.click('button[aria-label="Back to notes"]');
    await win.waitForSelector(".note-body", { timeout: 10_000 });
  });

  await step("sentence hover translation rebuilds sentences across lines and shows RTL results correctly", async () => {
    await app.evaluate(({ ipcMain }) => {
      globalThis.__kosTranslations = [];
      ipcMain.removeHandler("kos:translation:translate");
      ipcMain.handle("kos:translation:translate", async (_event, request) => {
        globalThis.__kosTranslations.push(request);
        if (request.text.includes("Another")) throw new Error("Translation needs an internet connection.");
        return { translation: "ترجمه آزمایشی", sourceLang: "en", targetLang: request.targetLang };
      });
    });
    const sent = () => app.evaluate(() => globalThis.__kosTranslations.map((request) => request.text));
    const hoverWord = async (word, { fromElsewhere = true } = {}) => {
      const point = await win.evaluate((target) => {
        for (const span of document.querySelectorAll(".pdf-text-layer span")) {
          const node = span.firstChild;
          const index = node?.nodeType === 3 ? node.textContent.indexOf(target) : -1;
          if (index === -1) continue;
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + target.length);
          const rect = range.getBoundingClientRect();
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        }
        return null;
      }, word);
      assert.ok(point, `"${word}" should be in the text layer`);
      // Leaving the text closes the tooltip; moving word to word inside it must not.
      if (fromElsewhere) await win.mouse.move(5, 5);
      await win.mouse.move(point.x, point.y);
    };

    await win.click(".tabs__new");
    await win.waitForSelector(".pdf-app", { timeout: 10_000 });
    await win.setInputFiles(".pdf-file-input", { name: "wrapped.pdf", mimeType: "application/pdf", buffer: createWrappedSentencePdf() });
    await win.waitForFunction(() => document.querySelector(".pdf-page-canvas")?.getAttribute("data-rendered-page") === "1");
    await win.waitForFunction(() => document.querySelectorAll(".pdf-text-layer span").length >= 4);

    await win.click('button[aria-label="More document actions"]');
    await win.locator(".pdf-more-menu--rail").getByRole("button", { name: "Settings", exact: true }).click();
    await win.getByRole("checkbox", { name: "Live translation on hover" }).check();
    await win.locator(".pdf-translation-settings select").nth(1).selectOption("sentence");
    await win.click('button[aria-label="More document actions"]');
    await win.locator(".pdf-more-menu--rail").getByRole("button", { name: "Settings", exact: true }).click();

    // The sentence spans two lines and a hyphenated word: it is sent whole, de-hyphenated.
    await hoverWord("fox");
    await win.locator(".pdf-translation-tooltip").waitFor({ timeout: 5000 });
    await win.waitForFunction(() => document.querySelector(".pdf-translation-result")?.textContent?.trim() === "ترجمه آزمایشی");
    assert.deepEqual(await sent(), ["The quick brown fox jumps over the lazy dog while the translation tooltip waits."]);

    // Persian results render right-to-left and the tooltip does not follow the pointer to other words.
    assert.equal(await win.locator(".pdf-translation-result").evaluate((element) => getComputedStyle(element).direction), "rtl");
    const before = await win.locator(".pdf-translation-tooltip").boundingBox();
    await hoverWord("tooltip", { fromElsewhere: false });
    await win.waitForTimeout(700);
    assert.deepEqual(await sent(), ["The quick brown fox jumps over the lazy dog while the translation tooltip waits."], "same sentence is not translated twice");
    assert.deepEqual(await win.locator(".pdf-translation-tooltip").boundingBox(), before);

    // A second sentence is translated on its own, and a failure reads as plain English.
    await hoverWord("Another");
    await win.waitForFunction(() => /internet connection/.test(document.querySelector(".pdf-translation-error")?.textContent ?? ""));
    assert.equal(await win.locator(".pdf-translation-error").textContent(), "Translation needs an internet connection.");
    assert.equal((await sent()).at(-1), "Another one.");

    // A new paragraph never merges into the previous sentence.
    await hoverWord("separate");
    await win.waitForFunction(() => document.querySelector(".pdf-translation-result")?.textContent?.trim() === "ترجمه آزمایشی");
    assert.equal((await sent()).at(-1), "A separate paragraph begins here.");

    // Escape dismisses the tooltip.
    await win.keyboard.press("Escape");
    assert.equal(await win.locator(".pdf-translation-tooltip").count(), 0);

    await win.click('button[aria-label="Back to notes"]');
    await win.waitForSelector(".note-body", { timeout: 10_000 });
  });

  await step("annotations are saved reliably: failures are reported, opening never rewrites, documents never mix", async () => {
    const PREFIX = "kos:pdf-annotations:v1:";
    const keys = () => win.evaluate((prefix) => Object.keys(localStorage).filter((key) => key.startsWith(prefix)).sort(), PREFIX);
    const raw = (key) => win.evaluate((k) => localStorage.getItem(k), key);
    const storedCount = async (key) => JSON.parse(await raw(key)).length;
    const overlay = win.locator(".pdf-annotation-overlay");
    const marks = () => overlay.locator(".pdf-annotation-area").count();
    const warning = win.locator(".pdf-save-warning");
    let opened = 0;
    const openPdf = async (buffer, label) => {
      const name = `${label}-${++opened}.pdf`;
      await win.setInputFiles(".pdf-file-input", { name, mimeType: "application/pdf", buffer });
      await win.locator(".pdf-breadcrumb span").filter({ hasText: name }).waitFor({ timeout: 15_000 });
      await win.waitForFunction(() => document.querySelector(".pdf-page-canvas")?.getAttribute("data-rendered-page") === "1");
    };
    const addArea = async (offset) => {
      await win.click('button[aria-label="Area selection"]');
      const box = await overlay.boundingBox();
      await win.mouse.move(box.x + 60 + offset, box.y + 330);
      await win.mouse.down();
      await win.mouse.move(box.x + 120 + offset, box.y + 390);
      await win.mouse.up();
    };

    await win.click(".tabs__new");
    await win.waitForSelector(".pdf-app", { timeout: 10_000 });
    await win.evaluate((prefix) => { for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key); }, PREFIX);
    await openPdf(createTwoPagePdf(), "doc-a");
    await addArea(0);
    const [keyA] = await keys();
    assert.equal(await storedCount(keyA), 1, "a normal edit is stored");
    assert.equal(await warning.count(), 0);

    // A failed attempt to open a PDF must not detach the visible document from
    // its annotation key. Cover both a bad header and a malformed PDF structure.
    for (const [name, buffer] of [
      ["bad-header.pdf", Buffer.from("this is not a PDF")],
      ["bad-structure.pdf", Buffer.from("%PDF-1.7\\nnot a valid PDF structure")],
    ]) {
      await win.setInputFiles(".pdf-file-input", { name, mimeType: "application/pdf", buffer });
      await win.waitForFunction(() => Boolean(document.querySelector(".pdf-file-error")?.textContent?.trim()));
      assert.equal((await win.locator(".pdf-page-total").textContent()).trim(), "of 2", "the previous PDF stays open");
      assert.equal(await marks(), 1, "the previous annotation stays visible");
      assert.equal(await storedCount(keyA), 1, "the previous annotation data is untouched");
    }
    await addArea(40);
    assert.equal(await marks(), 2);
    assert.equal(await storedCount(keyA), 2, "annotations remain saveable after a failed PDF open");

    // 1) A full storage is reported, nothing is lost on screen, and saving recovers by itself.
    await win.evaluate(() => {
      window.__origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (String(key).startsWith("kos:pdf-annotations:")) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
        return window.__origSetItem.call(this, key, value);
      };
    });
    await addArea(80);
    await warning.waitFor();
    assert.match(await warning.textContent(), /local storage is full/);
    assert.equal(await marks(), 3, "the mark stays visible even though it could not be saved");
    assert.equal(await storedCount(keyA), 2, "storage still holds the last good state");
    await win.evaluate(() => { Storage.prototype.setItem = window.__origSetItem; });
    await addArea(160);
    await warning.waitFor({ state: "detached" });
    assert.equal(await storedCount(keyA), 4, "the next successful save includes both marks that failed earlier");

    // 2) Merely opening a document must not rewrite what is stored for it (here: unreadable-to-us data).
    const corrupt = '[{"id":"future","kind":"hologram"}, "newer-app-data"';
    await win.evaluate(([key, value]) => localStorage.setItem(key, value), [keyA, corrupt]);
    await openPdf(createTwoPagePdf(), "doc-a");
    assert.equal(await raw(keyA), corrupt, "opening leaves stored data untouched");
    assert.equal(await warning.count(), 0);
    assert.equal(await marks(), 0);
    await addArea(0);
    assert.equal(await storedCount(keyA), 1, "the first real edit replaces the unusable entry");
    await addArea(80);
    assert.equal(await storedCount(keyA), 2);

    // 3) If storage cannot be read at all, new marks are not saved over data we could not see.
    const intact = await raw(keyA);
    await win.evaluate(() => {
      window.__origGetItem = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        if (String(key).startsWith("kos:pdf-annotations:")) throw new DOMException("denied", "SecurityError");
        return window.__origGetItem.call(this, key);
      };
    });
    await openPdf(createTwoPagePdf(), "doc-a");
    await warning.waitFor();
    assert.match(await warning.textContent(), /could not be read/);
    await addArea(0);
    await win.evaluate(() => { Storage.prototype.getItem = window.__origGetItem; });
    assert.equal(await raw(keyA), intact, "unreadable data is never overwritten");
    await openPdf(createTwoPagePdf(), "doc-a");
    assert.equal(await warning.count(), 0, "a fresh open with working storage clears the warning");
    assert.equal(await marks(), 2, "and the preserved annotations are all still there");

    // 4) Switching documents is atomic: while the new file is being fingerprinted the old
    //    document and its marks stay put, and afterwards nothing leaks between the two.
    await win.evaluate(() => {
      const original = crypto.subtle.digest.bind(crypto.subtle);
      window.__origDigest = original;
      crypto.subtle.digest = async (...args) => { await new Promise((resolve) => setTimeout(resolve, 2500)); return original(...args); };
    });
    const nameB = "doc-b-switch.pdf";
    await win.setInputFiles(".pdf-file-input", { name: nameB, mimeType: "application/pdf", buffer: createWrappedSentencePdf() });
    await win.waitForTimeout(900);
    assert.equal((await win.locator(".pdf-page-total").textContent()).trim(), "of 2", "the old document stays until the new one is ready");
    assert.equal(await marks(), 2);
    await win.locator(".pdf-breadcrumb span").filter({ hasText: nameB }).waitFor({ timeout: 15_000 });
    await win.evaluate(() => { delete crypto.subtle.digest; });
    await win.waitForFunction(() => document.querySelector(".pdf-page-canvas")?.getAttribute("data-rendered-page") === "1");
    assert.equal((await win.locator(".pdf-page-total").textContent()).trim(), "of 1");
    assert.equal(await marks(), 0, "the first document's marks do not appear on the second");
    assert.equal(await (await keys()).length, 1, "opening the second document created no storage entry");
    await addArea(0);
    const afterB = await keys();
    assert.equal(afterB.length, 2);
    const keyB = afterB.find((key) => key !== keyA);
    assert.equal(await storedCount(keyB), 1);
    assert.equal(await raw(keyA), intact, "the first document's annotations were not touched");

    await win.click('button[aria-label="Back to notes"]');
    await win.waitForSelector(".note-body", { timeout: 10_000 });
  });

  await step("window content is 1280x800", async () => {
    assert.deepEqual(await win.evaluate(() => [innerWidth, innerHeight]), [1280, 800]);
  });

  await step("renderer is sandboxed and only sees the typed bridge", async () => {
    const info = await win.evaluate(() => ({
      keys: Object.keys(window.kos).sort(),
      process: typeof process,
      require: typeof require,
    }));
    assert.deepEqual(info.keys, ["flushDone", "onFlushRequest", "openNote", "recognizeText", "saveNote", "savePdf", "translateText"]);
    assert.equal(info.process, "undefined");
    assert.equal(info.require, "undefined");
  });

  await step("nothing can leave the device", async () => {
    const result = await win.evaluate(async () => {
      const out = {};
      for (const url of ["https://example.com/", "https://translate.googleapis.com/translate_a/single", "http://127.0.0.1:9/"]) {
        try {
          await fetch(url, { mode: "no-cors" });
          out[url] = "reached";
        } catch {
          out[url] = "blocked";
        }
      }
      return out;
    });
    assert.deepEqual(Object.values(result), ["blocked", "blocked", "blocked"]);
  });

  await step("title edits update the note, tab and breadcrumb", async () => {
    await win.click(".note-title", { clickCount: 3 });
    await win.keyboard.type("Persisted title");
    await win.click(".note-body");
    await win.keyboard.press("ControlOrMeta+End");
    await win.keyboard.type(" EDIT-1");
    assert.equal(await win.textContent(".tab--active .tab__label"), "Persisted title");
    const crumbs = await win.$$eval(".breadcrumb__crumb", (els) => els.map((e) => e.textContent));
    assert.deepEqual(crumbs, ["Folder Name", "Persisted title"]);
  });

  await step("autosave, then a final edit is flushed when the window closes", async () => {
    await win.waitForTimeout(1500);
    await win.keyboard.type(" EDIT-2");
    await app.close();
  });

  app = await launch();
  win = await app.firstWindow();
  await win.waitForSelector(".note-body", { timeout: 30_000 });

  await step("everything is still there after a restart", async () => {
    assert.equal(await win.inputValue(".note-title"), "Persisted title");
    const body = await win.textContent(".note-body");
    assert.ok(body.includes("EDIT-1") && body.includes("EDIT-2"));
    assert.equal(await win.locator(".note-body hr").count(), 1);
  });

  await app.close();
  console.log(`\n${steps.length} end-to-end checks passed`);
} finally {
  rmSync(dataDir, { recursive: true, force: true });
}
