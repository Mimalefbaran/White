/**
 * End-to-end checks for the real Electron renderer, typed bridge, core and SQLite.
 *
 *   pnpm build && pnpm test:e2e
 * Linux CI without a display: xvfb-run -a pnpm test:e2e.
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
if (!existsSync(join(appDir, "out", "main", "index.js"))) throw new Error("Build the app first: pnpm build");
const dataDir = mkdtempSync(join(tmpdir(), "kos-e2e-"));
const sandboxArgs = typeof process.getuid === "function" && process.getuid() === 0 ? ["--no-sandbox"] : [];
const launch = () => electron.launch({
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

  await step("first run opens the designed note screen", async () => {
    assert.equal(await win.inputValue(".note-title"), "Untitled");
    assert.equal(await win.textContent(".tab--active .tab__label"), "Untitled");
    const tabs = await win.$$eval(".tab .tab__label", (els) => els.map((e) => e.textContent));
    assert.deepEqual(tabs, ["Untitled", "Calendar", "Canvas"]);
    assert.match(await win.textContent(".note-body"), /^Lorem Ipsum is simply dummy text/);
    assert.equal(await win.locator(".note-body hr").count(), 1);
    assert.equal(await win.locator(".note-body strong").first().textContent(), "Lorem Ipsum");
  });

  await step("calendar navigates weeks and supports event create and edit", async () => {
    await win.locator(".tab").nth(1).click();
    await win.waitForSelector(".calendar-view");
    const geometry = await win.evaluate(() => {
      const grid = document.querySelector(".calendar-week-grid").getBoundingClientRect();
      const head = document.querySelector(".calendar-day-heading").getBoundingClientRect();
      const allDay = document.querySelector(".calendar-all-day-cell").getBoundingClientRect();
      const time = document.querySelector(".calendar-day-lane").getBoundingClientRect();
      return {
        gridWidth: grid.width,
        gridTop: grid.top,
        gridBottom: grid.bottom,
        dayHeaderHeight: head.height,
        allDayHeight: allDay.height,
        timeHeight: time.height,
        railTools: document.querySelectorAll(".calendar-rail-tools .rail__btn").length,
      };
    });
    assert.ok(geometry.gridWidth > 1100, `calendar grid should fill the main pane: ${geometry.gridWidth}`);
    assert.ok(geometry.gridTop > 165 && geometry.gridTop < 185, `unexpected grid top: ${geometry.gridTop}`);
    assert.ok(geometry.dayHeaderHeight >= 66 && geometry.dayHeaderHeight <= 70);
    assert.ok(geometry.allDayHeight >= 22 && geometry.allDayHeight <= 26);
    assert.ok(geometry.timeHeight > 450);
    assert.equal(geometry.railTools, 7);
    const currentFirstDay = await win.locator(".calendar-day-heading strong").first().textContent();
    await win.getByRole("button", { name: "Next week" }).click();
    const nextFirstDay = await win.locator(".calendar-day-heading strong").first().textContent();
    assert.notEqual(nextFirstDay, currentFirstDay);
    await win.getByRole("button", { name: "Today" }).click();
    assert.equal(await win.locator(".calendar-day-heading strong").first().textContent(), currentFirstDay);

    assert.equal(await win.locator(".calendar-empty-state").count(), 0);
    await win.getByRole("button", { name: "Add Calendar" }).click();
    await win.getByRole("menuitem", { name: "Use work calendar" }).click();
    await win.locator(".calendar-add-menu").waitFor({ state: "detached" });

    const lane = win.locator(".calendar-day-lane").nth(2);
    const laneBox = await lane.boundingBox();
    assert.ok(laneBox);
    const startX = laneBox.x + laneBox.width / 2;
    await win.mouse.move(startX, laneBox.y + laneBox.height * 0.167);
    await win.mouse.down();
    await win.mouse.move(startX, laneBox.y + laneBox.height * 0.333, { steps: 8 });
    await win.mouse.up();

    await win.locator(".calendar-event-detail").waitFor();
    await win.getByRole("button", { name: "Edit" }).click();
    await win.locator(".calendar-event-form input").nth(0).fill("Persisted calendar event");
    await win.locator(".calendar-form-actions button[type='submit']").click();
    await win.locator(".calendar-event").filter({ hasText: "Persisted calendar event" }).first().waitFor();
    await win.locator(".tab").first().click();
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
    assert.deepEqual(info.keys, [
      "createCalendarEvent",
      "deleteCalendarEvent",
      "flushDone",
      "listCalendarEvents",
      "onFlushRequest",
      "openNote",
      "saveNote",
      "updateCalendarEvent",
    ]);
    assert.equal(info.process, "undefined");
    assert.equal(info.require, "undefined");
  });

  await step("nothing can leave the device", async () => {
    const result = await win.evaluate(async () => {
      const out = {};
      for (const url of ["https://example.com/", "http://127.0.0.1:9/"]) {
        try { await fetch(url, { mode: "no-cors" }); out[url] = "reached"; }
        catch { out[url] = "blocked"; }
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

  await step("note and calendar events survive an application restart", async () => {
    assert.equal(await win.inputValue(".note-title"), "Persisted title");
    const body = await win.textContent(".note-body");
    assert.ok(body.includes("EDIT-1") && body.includes("EDIT-2"));
    assert.equal(await win.locator(".note-body hr").count(), 1);

    await win.locator(".tab").nth(1).click();
    const persisted = win.locator(".calendar-event").filter({ hasText: "Persisted calendar event" }).first();
    await persisted.waitFor();
    await persisted.click();
    await win.getByRole("button", { name: "Delete" }).click();
    await win.locator(".calendar-event").filter({ hasText: "Persisted calendar event" }).waitFor({ state: "detached" });
    await win.locator(".tab").first().click();
  });

  await app.close();
  console.log(`\n${steps.length} end-to-end checks passed`);
} finally {
  rmSync(dataDir, { recursive: true, force: true });
}
