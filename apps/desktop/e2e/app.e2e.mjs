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


const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lS8AAAAASUVORK5CYII=",
  "base64",
);

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

const crc32 = (buffer) => {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

const makePngLargerThan20MiB = () => {
  const text = Buffer.concat([Buffer.from("Banner fixture\\0"), Buffer.alloc(20 * 1024 * 1024, 65)]);
  const type = Buffer.from("tEXt");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(text.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([type, text])));
  const textChunk = Buffer.concat([length, type, text, checksum]);

  // PNG signature (8 bytes) + IHDR chunk (25 bytes), then a valid ancillary chunk.
  return Buffer.concat([onePixelPng.subarray(0, 33), textChunk, onePixelPng.subarray(33)]);
};

const openBannerMenu = async (win) => {
  await win.locator(".note-banner-picker button.note-action").click();
};

const addBanner = async (win, layout, name) => {
  const existingBanner = win.locator(".note-banner");
  const currentLayout = (await existingBanner.count()) > 0
    ? await existingBanner.getAttribute("data-banner-layout")
    : null;
  if (currentLayout && currentLayout !== layout) {
    await win.click('button[aria-label="Remove banner"]');
  }
  await openBannerMenu(win);
  if (await win.locator('button[data-banner-layout="' + layout + '"]').count()) {
    await win.click('button[data-banner-layout="' + layout + '"]');
  } else {
    await win.click('button[data-banner-action="change"]');
  }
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
    assert.equal(await win.locator(".note-banner").count(), 0);
    assert.equal(await win.locator(".note-banner-picker button.note-action").textContent(), "Add Banner");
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

  await step("a banner can be added and exposed through Customize Banner", async () => {
    await addBanner(win, "horizontal", "horizontal.png");
    assert.equal(await win.locator(".note-banner").count(), 1);
    assert.equal(await win.locator(".note-banner").getAttribute("data-banner-layout"), "horizontal");
    assert.equal(await win.locator(".note-banner-picker button.note-action").textContent(), "Customize Banner");
    await openBannerMenu(win);
    assert.equal(await win.locator('button[data-banner-action="change"]').textContent(), "Change Banner");
    assert.equal(await win.locator('button[data-banner-action="reposition"]').textContent(), "Reposition Banner");
    await openBannerMenu(win); // close the menu without opening the native file chooser
  });

  await step("the note pane scrolls vertically with horizontal banners", async () => {
    const scrollState = await win.locator(".main").evaluate((main) => {
      const page = main.querySelector(".page");
      const breadcrumb = main.querySelector(".breadcrumb");
      if (!page || !breadcrumb) throw new Error("The note page or breadcrumb is missing");

      const previousMinHeight = page.style.minHeight;
      page.style.minHeight = "1400px";
      main.scrollTop = 0;
      main.scrollTop = 600;

      const mainBounds = main.getBoundingClientRect();
      const breadcrumbBounds = breadcrumb.getBoundingClientRect();
      const state = {
        overflowY: getComputedStyle(main).overflowY,
        scrollHeight: main.scrollHeight,
        clientHeight: main.clientHeight,
        scrollTop: main.scrollTop,
        breadcrumbOffset: Math.round(breadcrumbBounds.top - mainBounds.top),
      };

      page.style.minHeight = previousMinHeight;
      main.scrollTop = 0;
      return state;
    });

    assert.equal(scrollState.overflowY, "auto", "the note pane must expose vertical scrolling");
    assert.ok(scrollState.scrollHeight > scrollState.clientHeight, "long note content should overflow the pane");
    assert.ok(scrollState.scrollTop > 0, "the note pane should accept vertical scroll input");
    assert.equal(scrollState.breadcrumbOffset, 0, "the breadcrumb should remain pinned while scrolling");

    const bannerGeometry = await win.locator(".note-banner--horizontal").evaluate((banner) => {
      const bannerRect = banner.getBoundingClientRect();
      const breadcrumbRect = document.querySelector(".breadcrumb").getBoundingClientRect();
      return {
        position: getComputedStyle(banner).position,
        top: bannerRect.top,
        breadcrumbBottom: breadcrumbRect.bottom,
      };
    });
    assert.equal(bannerGeometry.position, "relative");
    assert.ok(bannerGeometry.top >= bannerGeometry.breadcrumbBottom, "horizontal banner should start below the breadcrumb");

    await win.click('button[aria-label="Remove banner"]');
    await win.waitForSelector(".note-banner", { state: "detached" });
    await addBanner(win, "horizontal", "horizontal-restored.png");
  });

  await step("source images larger than 20 MiB are compressed instead of rejected", async () => {
    await openBannerMenu(win);
    await win.click('button[data-banner-action="change"]');
    const largeImage = makePngLargerThan20MiB();
    assert.ok(largeImage.byteLength > 20 * 1024 * 1024);

    await win.locator(".note-banner-file").setInputFiles({
      name: "large-source.png",
      mimeType: "image/png",
      buffer: largeImage,
    });

    await win.waitForFunction(() => {
      const image = document.querySelector(".note-banner--horizontal img");
      return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
    }, null, { timeout: 20_000 });
    assert.equal(await win.locator(".note-banner-error").count(), 0);

    const storedSourceLength = await win.locator(".note-banner--horizontal img").getAttribute("src").then((src) => src?.length ?? 0);
    assert.ok(storedSourceLength > 0 && storedSourceLength <= 3_800_000);
  });

  await step("Customize Banner resizes a horizontal banner from its lower edge", async () => {
    await win.click(".note-banner-picker button.note-action");
    const banner = win.locator(".note-banner--horizontal");
    const handle = win.locator('.note-banner__resize-handle[data-banner-resize-handle="horizontal"]');
    await handle.waitFor();

    const before = await banner.evaluate((element) => element.getBoundingClientRect().height);
    const bounds = await handle.boundingBox();
    assert.ok(bounds);
    assert.ok(bounds.height >= 20, "the horizontal resize hit target should be easy to acquire");
    assert.ok(Number(await handle.evaluate((element) => getComputedStyle(element, "::before").opacity)) > 0,
      "the horizontal resize grip must be visibly hinted while Customize Banner is active");
    assert.equal(await handle.evaluate((element) => getComputedStyle(element, "::after").opacity), "0");
    await win.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    assert.equal(await handle.evaluate((element) => getComputedStyle(element).cursor), "row-resize");
    assert.equal(await handle.evaluate((element) => getComputedStyle(element, "::after").opacity), "1",
      "the horizontal edge highlight should appear on hover");
    await win.mouse.down();
    await win.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2 + 48, { steps: 6 });
    await win.mouse.up();

    const after = await banner.evaluate((element) => element.getBoundingClientRect().height);
    assert.ok(after >= before + 40, "dragging the lower edge down increases banner height");
    assert.equal(Number(await handle.getAttribute("aria-valuenow")), Math.round(after));
    assert.equal(await handle.getAttribute("aria-orientation"), "horizontal");

    await win.waitForTimeout(900);
    await win.click(".note-banner-picker button.note-action");
    assert.equal(await win.locator(".note-banner__resize-handle").count(), 0, "resize handle is hidden outside Customize Banner");
  });

  await step("reposition tools switch orientation and the vertical banner side", async () => {
    await openBannerMenu(win);
    await win.click('button[data-banner-action="reposition"]');
    const frame = win.locator(".banner-reposition-frame");
    await frame.waitFor();
    assert.equal(await frame.getAttribute("data-banner-layout"), "horizontal");
    assert.equal(await win.locator('.banner-reposition-tools [data-action="toggle-banner-layout"]').count(), 1);
    assert.equal(await win.locator('.banner-reposition-tools [data-action="toggle-banner-side"]').count(), 0);

    await win.click('.banner-reposition-tools [data-action="toggle-banner-layout"]');
    await win.waitForFunction(() => document.querySelector(".banner-reposition-frame")?.getAttribute("data-banner-layout") === "vertical");
    assert.equal(await win.locator('.banner-reposition-tools [data-action="toggle-banner-side"]').count(), 1);

    await win.click('.banner-reposition-tools [data-action="toggle-banner-side"]');
    assert.equal(await frame.getAttribute("data-banner-side"), "right");
    const rightFrame = await frame.boundingBox();
    assert.ok(rightFrame && rightFrame.x > (await win.evaluate(() => innerWidth)) / 2, "right-side vertical frame should align to the right");

    await win.click('.banner-reposition-tools [data-action="toggle-banner-side"]');
    assert.equal(await frame.getAttribute("data-banner-side"), "left");
    const leftFrame = await frame.boundingBox();
    assert.ok(leftFrame && leftFrame.x < (await win.evaluate(() => innerWidth)) / 2, "left-side vertical frame should align to the left");

    await win.click('.banner-reposition-tools [data-action="toggle-banner-layout"]');
    await win.waitForFunction(() => document.querySelector(".banner-reposition-frame")?.getAttribute("data-banner-layout") === "horizontal");
    await frame.press("Escape");
    assert.equal(await win.locator(".banner-reposition-frame").count(), 0);
  });

  await step("Reposition Banner edits directly on the banner frame", async () => {
    await openBannerMenu(win);
    await win.click('button[data-banner-action="reposition"]');
    await win.waitForSelector('.banner-reposition-frame--horizontal[role="dialog"]');

    assert.equal(await win.locator(".banner-reposition-dialog").count(), 0);
    assert.equal(await win.locator(".banner-reposition-control").count(), 0);
    assert.equal(await win.locator(".banner-reposition-tools button").count(), 5);
    assert.equal(await win.locator(".banner-reposition-tools").evaluate((tools) =>
      getComputedStyle(tools).position), "absolute");

    const frame = win.locator(".banner-reposition-frame");
    const bounds = await frame.boundingBox();
    assert.ok(bounds);

    // Zoom first: the frame then has safe pan range in both axes.
    await win.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await win.mouse.wheel(0, -500);
    await win.waitForFunction(
      () => document.querySelector(".banner-reposition-frame img")?.style.transform.includes("scale(1.5)") ?? false,
      null,
      { timeout: 5_000 },
    );

    await win.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await win.mouse.down();
    await win.mouse.move(bounds.x + bounds.width / 2 + 42, bounds.y + bounds.height / 2 + 26);
    await win.mouse.up();

    const previewPan = await frame.locator("img").evaluate((img) => {
      const frameRect = img.parentElement.getBoundingClientRect();
      const imageRect = img.getBoundingClientRect();
      return {
        x: imageRect.left + imageRect.width / 2 - (frameRect.left + frameRect.width / 2),
        y: imageRect.top + imageRect.height / 2 - (frameRect.top + frameRect.height / 2),
      };
    });
    assert.ok(previewPan.x > 30, "dragging right should move the image on the horizontal axis");
    assert.ok(previewPan.y > 15, "dragging down should move the image on the vertical axis");

    await win.click('button[data-action="apply-banner-position"]');
    await win.waitForTimeout(1200);

    const savedPan = await win.locator(".note-banner--horizontal img").evaluate((img) => {
      const frameRect = img.parentElement.getBoundingClientRect();
      const imageRect = img.getBoundingClientRect();
      return {
        x: imageRect.left + imageRect.width / 2 - (frameRect.left + frameRect.width / 2),
        y: imageRect.top + imageRect.height / 2 - (frameRect.top + frameRect.height / 2),
        transform: img.style.transform,
      };
    });
    assert.ok(savedPan.x > 30, "saved image should retain horizontal repositioning");
    assert.ok(savedPan.y > 15, "saved image should retain vertical repositioning");
    assert.equal(savedPan.transform, "translate(-50%, -50%) scale(1.5)");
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


  await step("title, body and repositioned horizontal banner survive an app restart", async () => {
    await win.waitForFunction(
      () => document.querySelector(".note-banner--horizontal img")?.naturalWidth > 0,
      null,
      { timeout: 10_000 },
    );
    assert.equal(await win.inputValue(".note-title"), "Persisted title");
    const body = await win.textContent(".note-body");
    assert.ok(body.includes("EDIT-1") && body.includes("EDIT-2"));
    assert.equal(await win.locator(".note-body hr").count(), 1);
    assert.equal(await win.locator(".note-banner--horizontal").count(), 1);
    const restoredBannerHeight = await win.locator(".note-banner--horizontal").evaluate((element) => element.getBoundingClientRect().height);
    assert.ok(restoredBannerHeight >= 290, "custom horizontal banner height should survive a restart");
    assert.equal(await win.locator(".note-banner-picker button.note-action").textContent(), "Customize Banner");
    const savedPan = await win.locator(".note-banner--horizontal img").evaluate((img) => {
      const frameRect = img.parentElement.getBoundingClientRect();
      const imageRect = img.getBoundingClientRect();
      return {
        x: imageRect.left + imageRect.width / 2 - (frameRect.left + frameRect.width / 2),
        y: imageRect.top + imageRect.height / 2 - (frameRect.top + frameRect.height / 2),
        transform: img.style.transform,
      };
    });
    assert.ok(savedPan.x > 30, "horizontal pan should survive app restart");
    assert.ok(savedPan.y > 15, "vertical pan should survive app restart");
    assert.equal(savedPan.transform, "translate(-50%, -50%) scale(1.5)");
  });

  await step("switching to a vertical banner and moving it right is saved", async () => {
    await openBannerMenu(win);
    await win.click('button[data-banner-action="reposition"]');
    await win.locator(".banner-reposition-frame").waitFor();
    await win.click('.banner-reposition-tools [data-action="toggle-banner-layout"]');
    await win.waitForFunction(() => document.querySelector(".banner-reposition-frame")?.getAttribute("data-banner-layout") === "vertical");
    await win.click('.banner-reposition-tools [data-action="toggle-banner-side"]');
    assert.equal(await win.locator(".banner-reposition-frame").getAttribute("data-banner-side"), "right");
    await win.click('button[data-action="apply-banner-position"]');
    await win.waitForSelector(".note-banner--vertical");
    assert.equal(await win.locator(".note-banner--vertical").getAttribute("data-banner-side"), "right");
    assert.equal(await win.locator(".note-banner--horizontal").count(), 0);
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
    assert.equal(await win.locator(".note-banner-picker button.note-action").textContent(), "Customize Banner");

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
        bannerSide: banner.getAttribute("data-banner-side"),
        bannerRightGap: mainRect.right - bannerRect.right,
        bannerWidth: bannerRect.width,
        bannerHeight: bannerRect.height,
        contentGap: bannerRect.left - contentRect.right,
        breadcrumbRightGap: mainRect.right - breadcrumbRect.right,
      };
    });
    assert.ok(geometry, "vertical banner geometry should be measurable");
    assert.equal(geometry.bannerPosition, "fixed");
    assert.equal(geometry.bannerSide, "right");
    assert.equal(geometry.bannerRightGap, 0);
    assert.equal(geometry.bannerWidth, 233);
    assert.ok(geometry.bannerHeight >= 500, "vertical banner should span the available main pane height");
    assert.ok(geometry.contentGap >= 24, "note text should be separated from the fixed banner");
    assert.equal(geometry.breadcrumbRightGap, 233, "vertical breadcrumb should end before the right-side banner");
  });

  await step("Customize Banner resizes a right-side vertical banner from its inner edge", async () => {
    await win.click(".note-banner-picker button.note-action");
    const banner = win.locator(".note-banner--vertical");
    const handle = win.locator('.note-banner__resize-handle[data-banner-resize-handle="vertical"]');
    await handle.waitFor();

    const before = await banner.evaluate((element) => element.getBoundingClientRect().width);
    const bounds = await handle.boundingBox();
    assert.ok(bounds);
    assert.ok(bounds.width >= 20, "the vertical resize hit target should be easy to acquire");
    assert.ok(Number(await handle.evaluate((element) => getComputedStyle(element, "::before").opacity)) > 0,
      "the vertical resize grip must be visibly hinted while Customize Banner is active");
    assert.equal(await handle.evaluate((element) => getComputedStyle(element, "::after").opacity), "0");
    await win.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    assert.equal(await handle.evaluate((element) => getComputedStyle(element).cursor), "col-resize");
    assert.equal(await handle.evaluate((element) => getComputedStyle(element, "::after").opacity), "1",
      "the vertical note-facing edge highlight should appear on hover");
    await win.mouse.down();
    await win.mouse.move(bounds.x + bounds.width / 2 - 44, bounds.y + bounds.height / 2, { steps: 6 });
    await win.mouse.up();

    const after = await banner.evaluate((element) => element.getBoundingClientRect().width);
    assert.ok(after >= before + 36, "dragging the inner edge left increases a right-side banner width");
    assert.equal(Number(await handle.getAttribute("aria-valuenow")), Math.round(after));
    assert.equal(await handle.getAttribute("aria-orientation"), "vertical");

    await win.waitForTimeout(900);
    await win.click(".note-banner-picker button.note-action");
    assert.equal(await win.locator(".note-banner__resize-handle").count(), 0);
  });

  await step("vertical reposition tools are attached to the fixed image frame", async () => {
    await openBannerMenu(win);
    await win.click('button[data-banner-action="reposition"]');
    const frame = win.locator(".banner-reposition-frame--vertical");
    await frame.waitFor();
    assert.equal(await win.locator(".banner-reposition-dialog").count(), 0);
    assert.equal(await win.locator(".banner-reposition-control").count(), 0);
    const frameStyle = await frame.evaluate((element) => ({
      position: getComputedStyle(element).position,
      width: element.getBoundingClientRect().width,
    }));
    assert.equal(frameStyle.position, "fixed");
    assert.equal(frameStyle.width, 277);
    const frameBounds = await frame.boundingBox();
    assert.ok(frameBounds && frameBounds.x > (await win.evaluate(() => innerWidth)) / 2);
    assert.equal(await frame.locator(".banner-reposition-tools button").count(), 6);
    assert.equal(await frame.locator('[data-action="toggle-banner-side"]').count(), 1);
    await frame.press("Escape");
    assert.equal(await win.locator(".banner-reposition-frame").count(), 0);
  });

  await step("vertical banner can be repositioned on both axes", async () => {
    await openBannerMenu(win);
    await win.click('button[data-banner-action="reposition"]');
    const frame = win.locator(".banner-reposition-frame--vertical");
    await frame.waitFor();
    const bounds = await frame.boundingBox();
    assert.ok(bounds);

    await win.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await win.mouse.wheel(0, -500);
    await win.waitForFunction(
      () => document.querySelector(".banner-reposition-frame img")?.style.transform.includes("scale(1.5)") ?? false,
      null,
      { timeout: 5_000 },
    );

    await win.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await win.mouse.down();
    await win.mouse.move(bounds.x + bounds.width / 2 + 24, bounds.y + bounds.height / 2 + 32);
    await win.mouse.up();

    const pan = await frame.locator("img").evaluate((img) => {
      const frameRect = img.parentElement.getBoundingClientRect();
      const imageRect = img.getBoundingClientRect();
      return {
        x: imageRect.left + imageRect.width / 2 - (frameRect.left + frameRect.width / 2),
        y: imageRect.top + imageRect.height / 2 - (frameRect.top + frameRect.height / 2),
      };
    });
    assert.ok(pan.x > 15, "vertical frame should pan horizontally");
    assert.ok(pan.y > 20, "vertical frame should pan vertically");

    await win.click('button[data-action="apply-banner-position"]');
    await win.waitForTimeout(1000);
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
  console.log(`\n${steps.length} end-to-end checks passed`);
} finally {
  rmSync(dataDir, { recursive: true, force: true });
}
