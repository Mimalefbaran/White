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

  await step("first run opens the designed screen without test-only groups", async () => {
    assert.equal(await win.inputValue(".note-title"), "Untitled");
    assert.equal(await win.textContent(".tab--active .tab__label"), "Untitled");

    const tabs = await win.$$eval(".tab .tab__label", (els) => els.map((e) => e.textContent));
    assert.deepEqual(tabs, ["Untitled", "Calendar", "Canvas"]);
    assert.equal(await win.locator(".tab-group").count(), 0);
    assert.equal(await win.locator(".tab--grouped").count(), 0);
    assert.equal(await win.locator(".tabs > .tab").count(), 3);
    assert.deepEqual(
      await win.$eval(".tabs > .tab", (first) => {
        const tabs = Array.from(first.parentElement?.querySelectorAll(":scope > .tab") ?? []);
        return tabs.map((tab) => tab.getAttribute("data-tab-id"));
      }),
      ["note", "calendar", "canvas"],
    );

    assert.match(await win.textContent(".note-body"), /^Lorem Ipsum is simply dummy text/);
    assert.equal(await win.locator(".note-body hr").count(), 1);
    assert.equal(await win.locator(".note-body strong").first().textContent(), "Lorem Ipsum");
  });

  await step("slash command palette switches to full-screen text search with Scan", async () => {
    await win.locator(".note-body").click();
    await win.locator(".note-body").press("/");
    await win.waitForSelector(".command-palette");
    assert.equal(await win.locator(".command-palette__item").count(), 5);
    assert.equal(await win.locator('.command-palette__mode[aria-label="Command mode"]').count(), 1);

    await win.fill(".command-palette__input", "printing typesetting");
    assert.equal(await win.locator(".command-palette__item").count(), 0);
    assert.equal(await win.locator('.command-palette__mode[aria-label="Search all notes"]').count(), 1);
    await win.click(".command-palette__mode--search");
    await win.waitForSelector(".search-fullscreen");
    assert.equal(await win.inputValue(".search-fullscreen__input"), "printing typesetting");
    await win.locator(".search-fullscreen .search-result").first().waitFor();
    assert.equal(await win.locator(".search-fullscreen .search-result").count(), 1);
    await win.locator(".search-fullscreen__input").press("Escape");
    await win.waitForSelector(".search-fullscreen", { state: "detached" });
    await win.waitForSelector(".search-panel", { state: "detached" });
  });

  await step("slash command palette runs available commands", async () => {
    await win.locator(".note-body").click();
    await win.locator(".note-body").press("/");
    await win.waitForSelector(".command-palette");
    await win.fill(".command-palette__input", "search notes");
    assert.equal(await win.locator(".command-palette__item").count(), 1);
    await win.click('[data-command="search"]');
    await win.waitForSelector(".search-panel");
    assert.equal(await win.locator(".topbar__search-input").getAttribute("type"), "text");
    await win.locator(".topbar__search-input").press("Escape");
    await win.waitForSelector(".search-panel", { state: "detached" });
  });

  await step("search input has no native blue clear control", async () => {
    await win.click(".topbar__search");
    assert.equal(await win.locator('.topbar__search-input[type="search"]').count(), 0);
    assert.equal(await win.locator('.topbar__search-input[type="text"]').count(), 1);
    await win.locator(".topbar__search-input").press("Escape");
    await win.waitForSelector(".search-panel", { state: "detached" });
  });

  await step("search reads real note titles and body text and filters Pages / Canvases", async () => {
    await win.click(".topbar__search");
    await win.locator(".search-result").first().waitFor();
    assert.equal(await win.locator(".search-result").count(), 1);
    assert.equal(await win.locator(".search-result__title").first().textContent(), "Untitled");

    await win.fill(".topbar__search-input", "printing typesetting");
    await win.waitForFunction(() => {
      const excerpt = document.querySelector(".search-result__section")?.textContent?.toLowerCase() ?? "";
      return excerpt.includes("printing") && excerpt.includes("typesetting");
    });

    await win.fill(".topbar__search-input", "not-in-this-note");
    await win.waitForSelector(".search-panel__empty");
    assert.match(await win.textContent(".search-panel__empty"), /No results/);

    await win.fill(".topbar__search-input", "");
    await win.click('.search-filter[data-filter="pages"]');
    await win.locator(".search-result").first().waitFor();
    assert.equal(await win.locator(".search-result").count(), 1);

    await win.click('.search-filter[data-filter="canvases"]');
    assert.equal(await win.locator(".search-result").count(), 0);
    assert.match(await win.textContent(".search-panel__empty"), /No canvases/);

    await win.click('.search-filter[data-filter="pages"]');
    await win.locator(".search-result").first().click();
    await win.waitForSelector(".search-panel", { state: "detached" });
  });

  await step("search panel border resizes the panel and top search field together", async () => {
    await win.click(".topbar__search");
    await win.waitForSelector(".search-panel");
    const panel = win.locator(".search-panel");
    const field = win.locator(".topbar__search-field");
    const handle = win.locator(".line--v-search");

    const before = await panel.evaluate((element) => element.getBoundingClientRect().width);
    const fieldBefore = await field.evaluate((element) => element.getBoundingClientRect().width);
    assert.ok(Math.abs(before - fieldBefore) < 1);

    const bounds = await handle.boundingBox();
    assert.ok(bounds);
    await win.mouse.move(bounds.x + bounds.width / 2, bounds.y + 120);
    await win.mouse.down();
    await win.mouse.move(bounds.x + bounds.width / 2 + 72, bounds.y + 120, { steps: 6 });
    await win.mouse.up();

    const after = await panel.evaluate((element) => element.getBoundingClientRect().width);
    const fieldAfter = await field.evaluate((element) => element.getBoundingClientRect().width);
    assert.ok(after > before + 50, "Dragging the divider right widens the search pane");
    assert.ok(Math.abs(after - fieldAfter) < 1, "The top search field tracks the search pane width");

    await handle.focus();
    await handle.press("ArrowLeft");
    const keyboardAfter = await panel.evaluate((element) => element.getBoundingClientRect().width);
    const keyboardFieldAfter = await field.evaluate((element) => element.getBoundingClientRect().width);
    assert.ok(keyboardAfter < after, "ArrowLeft narrows the search pane");
    assert.ok(Math.abs(keyboardAfter - keyboardFieldAfter) < 1);

    await field.locator("input").press("Escape");
    await win.waitForSelector(".search-panel", { state: "detached" });
  });

  await step("tab groups can be created, styled, resized, reordered and ungrouped", async () => {
    const noteTab = win.locator('[data-tab-id="note"]');
    const calendarTab = win.locator('[data-tab-id="calendar"]');
    const canvasTab = win.locator('[data-tab-id="canvas"]');

    // Dropping one independent tab in the middle of another creates a group.
    await canvasTab.dragTo(noteTab);
    const groupId = await noteTab.evaluate((element) =>
      element.closest(".tab-group")?.getAttribute("data-group-id"),
    );
    assert.ok(groupId?.startsWith("group-new-"));
    assert.equal(
      await canvasTab.evaluate((element) =>
        element.closest(".tab-group")?.getAttribute("data-group-id"),
      ),
      groupId,
    );

    const group = win.locator(`[data-group-id="${groupId}"]`);
    const renameInput = group.locator(".tab-group__rename-input");
    await renameInput.fill("Research");
    await renameInput.press("Enter");
    const groupTitle = group.locator(".tab-group__title");
    assert.equal(await group.locator(".tab-group__name").textContent(), "Research");

    const groupedIndicatorColors = await group.evaluate((groupElement) => {
      const activeTab = groupElement.querySelector('[data-tab-id="note"]');
      const inactiveTab = groupElement.querySelector('[data-tab-id="canvas"]');
      const title = groupElement.querySelector(".tab-group__title");
      if (!activeTab || !inactiveTab || !title) throw new Error("New group tabs are missing");

      const probe = document.createElement("span");
      document.body.appendChild(probe);
      probe.style.backgroundColor = "var(--bg)";
      const activeBackground = getComputedStyle(probe).backgroundColor;
      probe.style.backgroundColor = "var(--tab-bg)";
      const inactiveBackground = getComputedStyle(probe).backgroundColor;
      probe.remove();

      return {
        group: getComputedStyle(title).backgroundColor,
        activeIndicator: getComputedStyle(activeTab, "::before").backgroundColor,
        inactiveIndicator: getComputedStyle(inactiveTab, "::before").backgroundColor,
        activeBackground: getComputedStyle(activeTab).backgroundColor,
        inactiveBackground: getComputedStyle(inactiveTab).backgroundColor,
        expectedActiveBackground: activeBackground,
        expectedInactiveBackground: inactiveBackground,
      };
    });
    assert.equal(groupedIndicatorColors.inactiveIndicator, groupedIndicatorColors.group);
    const brightness = (color) =>
      (color.match(/[0-9]+/g) ?? []).slice(0, 3).reduce((sum, channel) => sum + Number(channel), 0);
    assert.ok(
      brightness(groupedIndicatorColors.activeIndicator) > brightness(groupedIndicatorColors.group),
      "The active grouped tab has a slightly brighter one-pixel indicator",
    );
    assert.equal(groupedIndicatorColors.activeBackground, groupedIndicatorColors.expectedActiveBackground);
    assert.equal(groupedIndicatorColors.inactiveBackground, groupedIndicatorColors.expectedInactiveBackground);

    // Group menu remains anchored to the coloured header.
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
    const compactColor = await group.locator(".tab-group__compact").evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    );
    assert.equal(compactColor, changedColor, "Compact mode retains the selected group color");
    await group.locator(".tab-group__compact").click();
    assert.equal(await group.getAttribute("data-collapsed"), "false");

    // Resizing narrower than the threshold collapses the group.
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

    // Right-click menus are positioned inside the tab strip and can ungroup a tab.
    await noteTab.click({ button: "right" });
    assert.equal(await noteTab.getAttribute("draggable"), "false");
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
    assert.ok(contextMenuPosition.left >= 0);
    assert.ok(contextMenuPosition.right <= contextMenuPosition.tabsWidth);
    assert.equal(Math.round(contextMenuPosition.top), 46);
    await win.getByRole("menuitem", { name: "Remove from Research" }).click();
    assert.equal(await noteTab.getAttribute("draggable"), "true");
    assert.equal(await win.locator('.tabs > [data-tab-id="note"]').count(), 1);

    // The first and last 24% reorder before/after the target and use its group membership.
    await noteTab.dragTo(canvasTab, { targetPosition: { x: 202, y: 22 } });
    assert.deepEqual(
      await group.locator(".tab-group__tabs .tab").evaluateAll((items) =>
        items.map((item) => item.getAttribute("data-tab-id")),
      ),
      ["canvas", "note"],
    );
    await noteTab.dragTo(canvasTab, { targetPosition: { x: 2, y: 22 } });
    assert.deepEqual(
      await group.locator(".tab-group__tabs .tab").evaluateAll((items) =>
        items.map((item) => item.getAttribute("data-tab-id")),
      ),
      ["note", "canvas"],
    );

    // A loose tab can join a group by dropping it on the coloured group header.
    await calendarTab.dragTo(groupTitle);
    assert.equal(await group.locator('[data-tab-id="calendar"]').count(), 1);

    // Dropping a grouped tab into unused tab-strip space ungroups it.
    const tabsBounds = await win.locator(".tabs").boundingBox();
    assert.ok(tabsBounds);
    await calendarTab.dragTo(win.locator(".tabs"), {
      targetPosition: { x: tabsBounds.width - 6, y: 22 },
    });
    assert.equal(await win.locator('.tabs > [data-tab-id="calendar"]').count(), 1);
    assert.equal(await group.locator('[data-tab-id="calendar"]').count(), 0);

    // A grouped tab dropped outside the tab strip also becomes independent.
    await canvasTab.dragTo(win.locator(".breadcrumb"));
    assert.equal(await win.locator('.tabs > [data-tab-id="canvas"]').count(), 1);
    assert.equal(await group.locator('[data-tab-id="canvas"]').count(), 0);

    // Removing the final group membership removes the now-empty group.
    await group.locator(".tab-group__menu-trigger").click();
    await win.getByRole("menuitem", { name: "Ungroup tabs" }).click();
    assert.equal(await win.locator(".tab-group").count(), 0);
    assert.equal(await win.locator(".tabs > .tab").count(), 3);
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
    assert.deepEqual(info.keys, ["flushDone", "onFlushRequest", "openNote", "saveNote", "searchNotes"]);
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
