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
    assert.equal(await win.locator(".tab-group__tabs .tab").count(), 2);
    assert.equal(await win.locator(".tabs__loose .tab").count(), 1);
    assert.match(await win.textContent(".note-body"), /^Lorem Ipsum is simply dummy text/);
    assert.equal(await win.locator(".note-body hr").count(), 1);
    assert.equal(await win.locator(".note-body strong").first().textContent(), "Lorem Ipsum");
  });

  await step("tab groups can collapse, expand, rename, and regroup tabs", async () => {
    await win.click(".tab-group__collapse");
    assert.equal(await win.locator(".tab-group__tabs .tab").count(), 0);
    await win.click(".tab-group__collapse");
    assert.equal(await win.locator(".tab-group__tabs .tab").count(), 2);

    await win.dblclick(".tab-group__name");
    await win.keyboard.press("ControlOrMeta+A");
    await win.keyboard.type("Research");
    await win.keyboard.press("Enter");
    assert.equal(await win.textContent(".tab-group__name"), "Research");

    const groupTitle = win.locator('[data-group-id="group-work"] .tab-group__title');
    const originalColor = await groupTitle.evaluate((element) => getComputedStyle(element).backgroundColor);
    await win.click('[data-group-id="group-work"] .tab-group__menu-trigger');
    await win.getByRole("menuitem", { name: "Change group color" }).click();
    const changedColor = await groupTitle.evaluate((element) => getComputedStyle(element).backgroundColor);
    assert.notEqual(changedColor, originalColor);

    await win.locator('[data-tab-id="canvas"]').dragTo(
      win.locator('[data-group-id="group-work"] .tab-group__tabs'),
    );
    assert.equal(await win.locator('[data-group-id="group-work"] [data-tab-id="canvas"]').count(), 1);
    await win.locator('[data-tab-id="canvas"]').dragTo(win.locator(".tabs__loose"));
    assert.equal(await win.locator(".tabs__loose [data-tab-id='canvas']").count(), 1);

    await win.locator('[data-tab-id="canvas"]').click({ button: "right" });
    await win.getByRole("menuitem", { name: "Create group from this tab" }).click();
    assert.equal(await win.locator(".tab-group").count(), 2);
    assert.equal(await win.locator('.tab-group [data-tab-id="canvas"]').count(), 1);

    await win.locator('[data-tab-id="canvas"]').click({ button: "right" });
    await win.getByRole("menuitem", { name: "Remove from New group" }).click();
    assert.equal(await win.locator(".tab-group").count(), 1);
    assert.equal(await win.locator(".tabs__loose [data-tab-id='canvas']").count(), 1);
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
