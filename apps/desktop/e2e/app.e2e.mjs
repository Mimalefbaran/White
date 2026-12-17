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
  console.log("  ok  " + name);
};

const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lS8AAAAASUVORK5CYII=",
  "base64",
);

const addBanner = async (win, layout, name) => {
  await win.locator(".note-banner-picker button.note-action").click();
  await win.click('button[data-banner-layout="' + layout + '"]');
  await win.locator(".note-banner-file").setInputFiles({
    name,
    mimeType: "image/png",
    buffer: onePixelPng,
  });
  await win.waitForSelector(".note-banner--" + layout + " img", { timeout: 10_000 });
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
    assert.equal(await win.locator(".note-banner").count(), 0);
  });

  await step("each note can display a horizontal banner", async () => {
    await addBanner(win, "horizontal", "horizontal.png");
    assert.equal(await win.locator(".note-banner").count(), 1);
    assert.equal(await win.locator(".note-banner").getAttribute("data-banner-layout"), "horizontal");
    assert.equal(await win.locator(".note-banner-picker button.note-action").textContent(), "Change Banner");
    const layout = await win.evaluate(() => {
      const main = document.querySelector(".main--banner-horizontal");
      const banner = main?.querySelector(".note-banner--horizontal");
      const breadcrumb = main?.querySelector(".breadcrumb");
      if (!main || !banner || !breadcrumb) return null;
      const mainRect = main.getBoundingClientRect();
      const bannerRect = banner.getBoundingClientRect();
      const breadcrumbRect = breadcrumb.getBoundingClientRect();
      return {
        position: getComputedStyle(banner).position,
        bannerTop: bannerRect.top - mainRect.top,
        bannerHeight: bannerRect.height,
        breadcrumbTop: breadcrumbRect.top - mainRect.top,
      };
    });
    assert.ok(layout);
    assert.equal(layout.position, "fixed");
    assert.equal(layout.bannerTop, 0);
    assert.equal(layout.bannerHeight, 250);
    assert.equal(layout.breadcrumbTop, 0);
    assert.equal(await win.locator(".note-banner img").evaluate((img) => getComputedStyle(img).objectFit), "cover");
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

  await step("title, body and horizontal banner survive an app restart", async () => {
    assert.equal(await win.inputValue(".note-title"), "Persisted title");
    const body = await win.textContent(".note-body");
    assert.ok(body.includes("EDIT-1") && body.includes("EDIT-2"));
    assert.equal(await win.locator(".note-body hr").count(), 1);
    assert.equal(await win.locator(".note-banner--horizontal").count(), 1);
    assert.equal(await win.locator(".note-banner-picker button.note-action").textContent(), "Change Banner");
  });

  await step("changing to a vertical banner replaces the previous banner", async () => {
    await addBanner(win, "vertical", "vertical.png");
    assert.equal(await win.locator(".note-banner").count(), 1);
    assert.equal(await win.locator(".note-banner--horizontal").count(), 0);
    assert.equal(await win.locator(".note-banner--vertical").count(), 1);
    await win.waitForTimeout(1200);
    await app.close();
  });

  app = await launch();
  win = await app.firstWindow();
  await win.waitForSelector(".note-body", { timeout: 30_000 });

  await step("vertical banner stays fixed and aligns the breadcrumb and note column", async () => {
    assert.equal(await win.locator(".note-banner").count(), 1);
    assert.equal(await win.locator(".note-banner--vertical").count(), 1);
    assert.equal(await win.locator(".note-banner--horizontal").count(), 0);
    assert.equal(await win.locator(".note-banner-picker button.note-action").textContent(), "Change Banner");

    const geometry = await win.evaluate(() => {
      const main = document.querySelector(".main--banner-vertical");
      const banner = main?.querySelector(".note-banner--vertical");
      const content = main?.querySelector(".note--banner-vertical .note-content");
      const breadcrumb = main?.querySelector(".breadcrumb");
      if (!main || !banner || !content || !breadcrumb) return null;
      const mainRect = main.getBoundingClientRect();
      const bannerRect = banner.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      const breadcrumbRect = breadcrumb.getBoundingClientRect();
      return {
        bannerPosition: getComputedStyle(banner).position,
        bannerLeft: bannerRect.left - mainRect.left,
        bannerWidth: bannerRect.width,
        bannerHeight: bannerRect.height,
        contentGap: contentRect.left - bannerRect.right,
        breadcrumbLeft: breadcrumbRect.left - mainRect.left,
      };
    });
    assert.ok(geometry, "vertical banner geometry should be measurable");
    assert.equal(geometry.bannerPosition, "fixed");
    assert.equal(geometry.bannerLeft, 0);
    assert.equal(geometry.bannerWidth, 233);
    assert.ok(geometry.bannerHeight >= 500, "vertical banner should span the available main pane height");
    assert.ok(geometry.contentGap >= 24, "note text should be separated from the fixed banner");
    assert.equal(geometry.breadcrumbLeft, 233, "vertical breadcrumb should start after the banner");
  });

  await step("removing a banner is persisted", async () => {
    await win.click('button[aria-label="Remove banner"]');
    await win.waitForTimeout(1200);
    await app.close();
  });

  app = await launch();
  win = await app.firstWindow();
  await win.waitForSelector(".note-body", { timeout: 30_000 });
  await step("a removed banner stays removed after restart", async () => {
    assert.equal(await win.locator(".note-banner").count(), 0);
    assert.equal(await win.locator(".note-banner-picker button.note-action").textContent(), "Add Banner");
  });

  await app.close();
  console.log("\n" + steps.length + " end-to-end checks passed");
} finally {
  rmSync(dataDir, { recursive: true, force: true });
}
