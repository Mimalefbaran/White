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
import { mkdtempSync, rmSync, existsSync } from "node:fs";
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

  await step("closing the last note tab opens New Tab and Recent files reopens the note", async () => {
    await win.click('.tab[data-tab-id="note"] .tab__close');
    await win.waitForSelector(".new-tab-page");
    assert.deepEqual(
      await win.$$eval(".tab .tab__label", (els) => els.map((e) => e.textContent)),
      ["New tab"],
    );
    const sectionTitles = await win.$$eval(".new-tab__title", (els) =>
      els.map((el) => el.textContent),
    );
    assert.deepEqual(sectionTitles, [
      "Recent files",
      "Recent searches",
      "Recent tabs",
      "Recent events",
    ]);

    await win.locator('.new-tab__section[data-section="files"] .new-tab__toggle').click();
    assert.equal(
      await win.locator('.new-tab__section[data-section="files"] .new-tab__toggle').getAttribute("aria-expanded"),
      "true",
    );
    await win.click(".new-tab__recent-file");
    await win.waitForSelector(".note-body");

    const newTabButton = win.locator(".tabs__new");
    assert.equal(await newTabButton.getAttribute("title"), "New tab");
    assert.equal(await newTabButton.getAttribute("data-tooltip"), "New tab");
    await newTabButton.hover();
    assert.equal(
      await newTabButton.evaluate((element) => getComputedStyle(element).backgroundColor),
      "rgb(27, 27, 27)",
    );
    assert.equal(
      await newTabButton.evaluate((element) => element.parentElement?.classList.contains("tabs__new-slot")),
      true,
    );
    assert.equal(
      await newTabButton.evaluate((element) => element.parentElement?.parentElement?.classList.contains("tabs")),
      true,
    );

    await newTabButton.click();
    await newTabButton.click();
    await newTabButton.click();
    await newTabButton.click();
    await newTabButton.click();
    await newTabButton.click();
    await newTabButton.click();
    await win.waitForSelector('.tab[data-tab-id="new-tab-8"]');
    await win.waitForFunction(() => document.querySelector(".tabs")?.scrollLeft > 0);
    assert.equal(await win.locator(".tabs").evaluate((element) => element.scrollLeft > 0), true);
    assert.equal(await newTabButton.isVisible(), true);
    assert.deepEqual(
      await win.$$eval(".tab .tab__label", (els) => els.map((e) => e.textContent)),
      [
        "Untitled",
        "New tab",
        "New tab 2",
        "New tab 3",
        "New tab 4",
        "New tab 5",
        "New tab 6",
        "New tab 7",
      ],
    );

    assert.equal(
      await newTabButton.evaluate((element) => {
        const tabs = element.closest(".tabs");
        const lastTab = tabs?.querySelector(".tab:last-of-type");
        return lastTab && Math.abs(
          element.getBoundingClientRect().left - lastTab.getBoundingClientRect().right,
        ) < 1;
      }),
      true,
      "the New Tab button sits immediately after the last open tab",
    );

    await win.locator('.tab[data-tab-id="new-tab-2"]').click();
    assert.equal(
      await win.locator('.tab[data-tab-id="new-tab-2"]').getAttribute("aria-selected"),
      "true",
    );
    for (let id = 3; id <= 7; id += 1) {
      await win.locator('.tab[data-tab-id="new-tab-' + id + '"] .tab__close').click();
    }
    await win.locator('.tab[data-tab-id="new-tab-2"] .tab__close').click();
    assert.equal(await win.locator('.tab[data-tab-id="new-tab-8"]').count(), 1);

    await win.locator('.tab[data-tab-id="note"] .tab__close').click();
    await win.waitForSelector(".new-tab-page");
    assert.deepEqual(
      await win.$$eval(".tab .tab__label", (els) => els.map((e) => e.textContent)),
      ["New tab"],
    );

    await win.locator('.tab[data-tab-id="new-tab-8"] .tab__close').click();
    await win.waitForSelector('.tab[data-tab-id="new-tab-9"]');
    await win.locator('.new-tab__section[data-section="files"] .new-tab__toggle').click();
    await win.click(".new-tab__recent-file");
    await win.waitForSelector(".note-body");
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
    assert.deepEqual(info.keys, ["flushDone", "onFlushRequest", "openNote", "saveNote"]);
    assert.equal(info.process, "undefined");
    assert.equal(info.require, "undefined");
  });

  await step("nothing can leave the device", async () => {
    const result = await win.evaluate(async () => {
      const out = {};
      for (const url of ["https://example.com/", "http://127.0.0.1:9/"]) {
        try {
          await fetch(url, { mode: "no-cors" });
          out[url] = "reached";
        } catch {
          out[url] = "blocked";
        }
      }
      return out;
    });
    assert.deepEqual(Object.values(result), ["blocked", "blocked"]);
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
