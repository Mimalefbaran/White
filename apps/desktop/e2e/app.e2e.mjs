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
      const lane = document.querySelector(".calendar-day-lane").getBoundingClientRect();
      const scroll = document.querySelector(".calendar-timeline-scroll");
      const body = document.querySelector(".calendar-timeline-body");
      return {
        gridWidth: grid.width,
        gridTop: grid.top,
        gridBottom: grid.bottom,
        dayHeaderHeight: head.height,
        allDayHeight: allDay.height,
        timeHeight: lane.height,
        scrollTop: scroll.scrollTop,
        scrollViewportHeight: scroll.clientHeight,
        timelineHeight: body.getBoundingClientRect().height,
        hourLabels: document.querySelectorAll(".calendar-hour-label").length,
        railTools: document.querySelectorAll(".calendar-rail-tools").length,
        allDayLabelCount: document.querySelectorAll(".calendar-all-day-label").length + document.querySelectorAll(".calendar-all-day-cell span").length,
        allDayTimelineEvents: document.querySelectorAll(".calendar-timeline-body .calendar-event--all-day").length,
      };
    });
    assert.ok(geometry.gridWidth > 1100, `calendar grid should fill the main pane: ${geometry.gridWidth}`);
    assert.ok(geometry.gridTop > 165 && geometry.gridTop < 185, `unexpected grid top: ${geometry.gridTop}`);
    assert.ok(geometry.dayHeaderHeight >= 66 && geometry.dayHeaderHeight <= 70);
    assert.ok(geometry.allDayHeight >= 22 && geometry.allDayHeight <= 26);
    assert.equal(geometry.timelineHeight, 24 * 72);
    assert.equal(geometry.timeHeight, 24 * 72);
    assert.equal(geometry.hourLabels, 24);
    assert.equal(geometry.scrollTop, 9 * 72);
    assert.ok(geometry.scrollViewportHeight < geometry.timelineHeight);
    assert.equal(geometry.railTools, 0);
    assert.equal(geometry.allDayLabelCount, 1);
    assert.equal(geometry.allDayTimelineEvents, 0);
    assert.equal(await win.locator(".calendar-all-day-events").count(), 1);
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
    const scrollBox = await win.locator(".calendar-timeline-scroll").boundingBox();
    const date = await lane.getAttribute("data-date");
    assert.ok(laneBox && scrollBox && date);
    const startX = laneBox.x + laneBox.width / 2;
    const visibleYForHour = (hour, offset = 2) => scrollBox.y + hour * 72 - 9 * 72 + offset;

    // Create a hatched Frame block from the calendar header action.
    await win.getByRole("button", { name: "Add Frame" }).click();
    await win.locator(".calendar-event-form").waitFor();
    assert.equal(await win.locator(".calendar-event-form select[name='kind']").inputValue(), "frame");
    await win.locator(".calendar-event-form input").nth(0).fill("Deep work frame");
    await win.locator(".calendar-event-form input[type=date]").fill(date);
    await win.locator(".calendar-event-form input[type=time]").nth(0).fill("09:00");
    await win.locator(".calendar-event-form input[type=time]").nth(1).fill("11:00");
    await win.locator(".calendar-form-actions button[type='submit']").click();
    const frame = win.locator(".calendar-day-lane").nth(2).locator(".calendar-event--frame").filter({ hasText: "Deep work frame" }).first();
    await frame.waitFor();
    assert.ok(await frame.locator(".calendar-event__label").innerText().then((text) => text.includes("Frame") && text.includes("Deep work frame")));
    await frame.click();
    assert.ok((await win.locator(".calendar-event-detail").innerText()).includes("Frame"));
    await win.getByRole("button", { name: "Close event details" }).click();

    // Double-click an empty slot to open a one-hour event draft at that time.
    await win.mouse.dblclick(startX, visibleYForHour(10));
    await win.locator(".calendar-event-form").waitFor();
    assert.equal(await win.locator(".calendar-event-form input[type=time]").nth(0).inputValue(), "10:00");
    assert.equal(await win.locator(".calendar-event-form input[type=time]").nth(1).inputValue(), "11:00");
    await win.getByRole("button", { name: "Cancel" }).click();

    // Drag from 12:00 to 13:00 to create and persist an event.
    await win.mouse.move(startX, visibleYForHour(12));
    await win.mouse.down();
    await win.mouse.move(startX, visibleYForHour(13, -4), { steps: 8 });
    await win.mouse.up();
    await win.locator(".calendar-event-detail").waitFor();
    await win.getByRole("button", { name: "Edit" }).click();
    await win.locator(".calendar-event-form input").nth(0).fill("Persisted calendar event");
    await win.locator(".calendar-event-form select[name='repeat']").selectOption("weekly");
    await win.locator(".calendar-event-form select[name='alert']").selectOption("15m");
    await win.locator(".calendar-event-form select[name='priority']").selectOption("high");
    await win.locator(".calendar-event-form input[name='tags']").fill("planning, design");
    await win.locator(".calendar-event-form input[name='flagged']").check();
    await win.locator(".calendar-event-form input[name='location']").fill("Studio 4");
    await win.locator(".calendar-event-form input[name='reminderAt']").fill(`${date}T11:30`);
    await win.locator(".calendar-form-actions button[type='submit']").click();
    const persistedEvent = win.locator(".calendar-event").filter({ hasText: "Persisted calendar event" }).first();
    await persistedEvent.waitFor();
    await persistedEvent.click();
    await win.locator(".calendar-event-detail").waitFor();
    const detailText = await win.locator(".calendar-event-detail").innerText();
    for (const expected of ["Repeat: Weekly", "Alert: 15m before", "Flagged", "Priority: High", "Tags: planning, design", "Location: Studio 4", "Reminder:"]) {
      assert.ok(detailText.includes(expected), `event details should show ${expected}`);
    }
    await win.getByRole("button", { name: "Edit" }).click();
    assert.equal(await win.locator(".calendar-event-form select[name='repeat']").inputValue(), "weekly");
    assert.equal(await win.locator(".calendar-event-form select[name='alert']").inputValue(), "15m");
    assert.equal(await win.locator(".calendar-event-form select[name='priority']").inputValue(), "high");
    assert.equal(await win.locator(".calendar-event-form input[name='tags']").inputValue(), "planning, design");
    assert.equal(await win.locator(".calendar-event-form input[name='flagged']").isChecked(), true);
    assert.equal(await win.locator(".calendar-event-form input[name='location']").inputValue(), "Studio 4");
    assert.equal(await win.locator(".calendar-event-form input[name='reminderAt']").inputValue(), `${date}T11:30`);
    await win.getByRole("button", { name: "Cancel" }).click();

    // Alt+M opens Month View; Alt+W returns to the scrollable Week View.
    await win.keyboard.press("Alt+m");
    await win.locator(".calendar-month-view").waitFor();
    await win.keyboard.press("Alt+w");
    await win.locator(".calendar-timeline-scroll").waitFor();

    // Two simultaneous events are laid out in separate horizontal lanes.
    await win.mouse.dblclick(startX, visibleYForHour(13));
    await win.locator(".calendar-event-form").waitFor();
    await win.locator(".calendar-event-form input").nth(0).fill("Overlapping event");
    await win.locator(".calendar-event-form input[type=time]").nth(0).fill("12:30");
    await win.locator(".calendar-event-form input[type=time]").nth(1).fill("13:30");
    await win.locator(".calendar-form-actions button[type='submit']").click();
    const overlapA = await win.locator(".calendar-day-lane").nth(2).locator(".calendar-event").filter({ hasText: "Persisted calendar event" }).first().boundingBox();
    const overlapB = await win.locator(".calendar-day-lane").nth(2).locator(".calendar-event").filter({ hasText: "Overlapping event" }).first().boundingBox();
    assert.ok(overlapA && overlapB);
    assert.ok(overlapA.width < laneBox.width * 0.6 && overlapB.width < laneBox.width * 0.6);

    await win.locator(".calendar-day-lane").nth(2).locator(".calendar-event").filter({ hasText: "Overlapping event" }).focus();
    await win.keyboard.press("Delete");
    await win.locator(".calendar-day-lane").nth(2).locator(".calendar-event").filter({ hasText: "Overlapping event" }).waitFor({ state: "detached" });

    // An all-day event can span several days and remains one continuous bar.
    await win.locator(".calendar-day-heading").filter({ has: win.locator("strong", { hasText: /^\d+$/ }) }).nth(2).click();
    await win.locator(".calendar-event-form").waitFor();
    await win.locator(".calendar-event-form input").nth(0).fill("Multi-day all-day event");
    await win.locator(".calendar-event-form input[type=date]").nth(0).fill(date);
    await win.locator(".calendar-event-form input[type=checkbox]").check();
    const lastDay = new Date(date + "T12:00:00");
    lastDay.setDate(lastDay.getDate() + 2);
    const lastDayKey = lastDay.getFullYear() + "-" + String(lastDay.getMonth()+1).padStart(2,"0") + "-" + String(lastDay.getDate()).padStart(2,"0");
    await win.locator(".calendar-event-form input[type=date]").nth(1).fill(lastDayKey);
    await win.locator(".calendar-form-actions button[type='submit']").click();
    const multiDay = win.locator(".calendar-all-day-events .calendar-event").filter({ hasText: "Multi-day all-day event" }).first();
    await multiDay.waitFor();
    const multiDayBox = await multiDay.boundingBox();
    assert.ok(multiDayBox && multiDayBox.width > laneBox.width * 2.5);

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
    const savedFrame = win.locator(".calendar-event--frame").filter({ hasText: "Deep work frame" }).first();
    await savedFrame.waitFor();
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
