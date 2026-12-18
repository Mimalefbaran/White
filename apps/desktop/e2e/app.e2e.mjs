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
    assert.equal(await win.locator(".tab-group").count(), 2);
    assert.equal(await win.locator(".tab-group--collapsed .tab-group__compact").count(), 1);
    assert.equal(await win.locator('[data-group-id="group-work"] .tab-group__tabs .tab').count(), 2);

    const groupedIndicatorColors = await win.evaluate(() => {
      const group = document.querySelector('[data-group-id="group-work"]');
      const activeTab = group?.querySelector('[data-tab-id="note"]');
      const inactiveTab = group?.querySelector('[data-tab-id="calendar"]');
      const groupTitle = group?.querySelector(".tab-group__title");
      if (!activeTab || !inactiveTab || !groupTitle) {
        throw new Error("Initial grouped tabs are missing");
      }
      const probe = document.createElement("span");
      document.body.appendChild(probe);
      probe.style.backgroundColor = "var(--bg)";
      const expectedActiveBackground = getComputedStyle(probe).backgroundColor;
      probe.style.backgroundColor = "var(--tab-bg)";
      const expectedInactiveBackground = getComputedStyle(probe).backgroundColor;
      probe.remove();

      return {
        group: getComputedStyle(groupTitle).backgroundColor,
        activeIndicator: getComputedStyle(activeTab, "::before").backgroundColor,
        inactiveIndicator: getComputedStyle(inactiveTab, "::before").backgroundColor,
        activeBackground: getComputedStyle(activeTab).backgroundColor,
        inactiveBackground: getComputedStyle(inactiveTab).backgroundColor,
        expectedActiveBackground,
        expectedInactiveBackground,
      };
    });
    assert.equal(groupedIndicatorColors.inactiveIndicator, groupedIndicatorColors.group);
    const brightness = (color) =>
      (color.match(/[0-9]+/g) ?? []).slice(0, 3).reduce((sum, channel) => sum + Number(channel), 0);
    assert.ok(
      brightness(groupedIndicatorColors.activeIndicator) >
        brightness(groupedIndicatorColors.group),
      "The active grouped tab should have a subtly lighter one-pixel indicator",
    );
    assert.equal(
      groupedIndicatorColors.activeBackground,
      groupedIndicatorColors.expectedActiveBackground,
      "The active grouped tab keeps the normal active-tab background",
    );
    assert.equal(
      groupedIndicatorColors.inactiveBackground,
      groupedIndicatorColors.expectedInactiveBackground,
      "The inactive grouped tab keeps the normal tab background",
    );

    assert.equal(await win.locator('.tabs > [data-tab-id="canvas"]').count(), 1);
    assert.deepEqual(
      await win.$eval(".tabs > .tab, .tabs > .tab-group", (items) =>
        items.map((item) => item.getAttribute("data-tab-id") ?? item.getAttribute("data-group-id")),
      ),
      ["group-compact", "group-work", "canvas"],
    );
    assert.match(await win.textContent(".note-body"), /^Lorem Ipsum is simply dummy text/);
    assert.equal(await win.locator(".note-body hr").count(), 1);
    assert.equal(await win.locator(".note-body strong").first().textContent(), "Lorem Ipsum");
  });

  await step("tab groups support anchored menus, compact resizing, and tab-to-tab grouping", async () => {
    const group = win.locator('[data-group-id="group-work"]');
    const groupTitle = group.locator(".tab-group__title");

    await group.locator(".tab-group__menu-trigger").click();
    const menuAlignment = await group.locator(".tab-group__menu").evaluate((menu) => {
      const menuRect = menu.getBoundingClientRect();
      const titleRect = menu.parentElement.getBoundingClientRect();
      return {
        left: Math.round(menuRect.left - titleRect.left),
        top: Math.round(menuRect.top - titleRect.bottom),
      };
    });
    assert.deepEqual(menuAlignment, { left: 0, top: 0 });

    const originalColor = await groupTitle.evaluate((element) => getComputedStyle(element).backgroundColor);
    await win.getByRole("menuitem", { name: "Change group color" }).click();
    const changedColor = await groupTitle.evaluate((element) => getComputedStyle(element).backgroundColor);
    assert.notEqual(changedColor, originalColor);

    await group.locator(".tab-group__menu-trigger").click();
    await win.getByRole("menuitem", { name: "Collapse group" }).click();
    assert.equal(await group.getAttribute("data-collapsed"), "true");
    assert.equal(await group.locator(".tab-group__compact").count(), 1);
    const compactColor = await group.locator(".tab-group__compact").evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    assert.equal(
      compactColor,
      changedColor,
      "A collapsed group must retain its selected group color",
    );
    await group.locator(".tab-group__compact").click();
    assert.equal(await group.getAttribute("data-collapsed"), "false");

    await win.dblclick('[data-group-id="group-work"] .tab-group__name');
    await win.keyboard.press("ControlOrMeta+A");
    await win.keyboard.type("Research");
    await win.keyboard.press("Enter");
    assert.equal(await win.textContent('[data-group-id="group-work"] .tab-group__name'), "Research");

    const resizeHandle = group.locator(".tab-group__resize-handle");
    const resizeBox = await resizeHandle.boundingBox();
    assert.ok(resizeBox);
    await win.mouse.move(resizeBox.x + resizeBox.width / 2, resizeBox.y + resizeBox.height / 2);
    await win.mouse.down();
    await win.mouse.move(resizeBox.x - 180, resizeBox.y + resizeBox.height / 2);
    await win.mouse.up();
    assert.equal(await group.getAttribute("data-collapsed"), "true");
    await group.locator(".tab-group__compact").click();
    assert.equal(await group.getAttribute("data-collapsed"), "false");

    await win.locator('[data-tab-id="note"]').click({ button: "right" });
    assert.equal(await win.locator('[data-tab-id="note"]').getAttribute("draggable"), "false");
    const contextMenuPosition = await win.locator(".tabs__context-menu").evaluate((menu) => {
      const menuRect = menu.getBoundingClientRect();
      const tabsRect = menu.parentElement.getBoundingClientRect();
      return {
        left: menuRect.left - tabsRect.left,
        right: menuRect.right - tabsRect.left,
        top: menuRect.top - tabsRect.top,
        tabsWidth: tabsRect.width,
      };
    });
    assert.ok(contextMenuPosition.left >= 0, "Tab context menu stays inside the tab strip");
    assert.ok(
      contextMenuPosition.right <= contextMenuPosition.tabsWidth,
      "Tab context menu does not overflow the tab strip",
    );
    assert.equal(Math.round(contextMenuPosition.top), 46);
    await win.getByRole("menuitem", { name: "Remove from Research" }).click();
    assert.equal(await win.locator('[data-tab-id="note"]').getAttribute("draggable"), "true");
    assert.equal(await win.locator('.tabs > [data-tab-id="note"]').count(), 1);

    // The left and right 24% of a tab are reorder zones, not group zones.
    const noteTab = win.locator('[data-tab-id="note"]');
    const calendarTab = win.locator('[data-tab-id="calendar"]');
    await noteTab.dragTo(calendarTab, { targetPosition: { x: 202, y: 22 } });
    assert.deepEqual(
      await group.locator(".tab-group__tabs .tab").evaluateAll((items) =>
        items.map((item) => item.getAttribute("data-tab-id")),
      ),
      ["calendar", "note"],
    );
    await noteTab.dragTo(calendarTab, { targetPosition: { x: 2, y: 22 } });
    assert.deepEqual(
      await group.locator(".tab-group__tabs .tab").evaluateAll((items) =>
        items.map((item) => item.getAttribute("data-tab-id")),
      ),
      ["note", "calendar"],
    );

    // A middle drop on a loose tab groups the two tabs.
    await win.locator('[data-tab-id="canvas"]').dragTo(noteTab);
    const noteGroupId = await win.locator('[data-tab-id="note"]').evaluate((element) =>
      element.closest(".tab-group")?.getAttribute("data-group-id"),
    );
    const canvasGroupId = await win.locator('[data-tab-id="canvas"]').evaluate((element) =>
      element.closest(".tab-group")?.getAttribute("data-group-id"),
    );
    assert.ok(noteGroupId?.startsWith("group-new-"));
    assert.equal(canvasGroupId, noteGroupId);
    assert.equal(await win.locator(".tab-group").count(), 3);

    await win.locator('[data-tab-id="canvas"]').dragTo(group.locator(".tab-group__title"));
    assert.equal(
      await win.locator('[data-group-id="group-work"] [data-tab-id="canvas"]').count(),
      1,
    );

    // Dropping a grouped tab into unused tab-strip space ungroups it.
    const tabsBounds = await win.locator(".tabs").boundingBox();
    assert.ok(tabsBounds);
    await win.locator('[data-tab-id="canvas"]').dragTo(win.locator(".tabs"), {
      targetPosition: { x: tabsBounds.width - 6, y: 22 },
    });
    assert.equal(await win.locator('.tabs > [data-tab-id="canvas"]').count(), 1);
    assert.equal(
      await win.locator('[data-group-id="group-work"] [data-tab-id="canvas"]').count(),
      0,
    );

    // A grouped tab dropped outside the tab strip also becomes independent.
    await win.locator('[data-tab-id="canvas"]').dragTo(group.locator(".tab-group__title"));
    assert.equal(
      await win.locator('[data-group-id="group-work"] [data-tab-id="canvas"]').count(),
      1,
    );
    await win.locator('[data-tab-id="canvas"]').dragTo(win.locator(".breadcrumb"));
    assert.equal(await win.locator('.tabs > [data-tab-id="canvas"]').count(), 1);
    assert.equal(
      await win.locator('[data-group-id="group-work"] [data-tab-id="canvas"]').count(),
      0,
    );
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
