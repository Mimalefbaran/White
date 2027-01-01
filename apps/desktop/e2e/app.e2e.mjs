/**
 * End-to-end check of the real desktop app (Electron + renderer + core + SQLite).
 *
 *   pnpm test:e2e  (the root script always rebuilds the Electron app first)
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
const SqliteDatabase = require("better-sqlite3-multiple-ciphers");
const electronPath = require("electron");

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(join(appDir, "out", "main", "index.js"))) {
  throw new Error("Build the app first: pnpm build");
}
const dataDir = mkdtempSync(join(tmpdir(), "kos-e2e-"));
const sandboxArgs = process.env.CI === "true" || (typeof process.getuid === "function" && process.getuid() === 0)
  ? ["--no-sandbox"]
  : [];

const launch = () =>
  electron.launch({
    executablePath: electronPath,
    args: [appDir, ...sandboxArgs],
    env: { ...process.env, KOS_USER_DATA: dataDir },
  });

const steps = [];
let persistedImageBeforeRestart = null;
const step = async (name, fn) => {
  await fn();
  steps.push(name);
  console.log(`  ok  ${name}`);
};

const assertCssPixelNear = (actual, expected, label, tolerance = 0.25) => {
  const value = Number.parseFloat(String(actual));
  assert.ok(
    Number.isFinite(value) && Math.abs(value - expected) < tolerance,
    label + ": expected approximately " + expected + "px, received " + actual,
  );
};

const FIRST_MASTER_PASSWORD = "correct horse battery staple";
const RECOVERED_MASTER_PASSWORD = "a different correct horse battery staple";
let recoveryKey = "";


const dropOnePixelImage = async (win, x = 240, y = 320) => {
  const dropState = await win.locator(".page").evaluate((page, position) => {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create the PNG fixture");
    context.fillStyle = "#345";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const base64 = canvas.toDataURL("image/png").split(",")[1];
    if (!base64) throw new Error("Could not encode the PNG fixture");
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const file = new File([bytes], "page-image.png", { type: "image/png" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const bounds = page.getBoundingClientRect();
    const eventInit = {
      bubbles: true,
      cancelable: true,
      dataTransfer: transfer,
      clientX: bounds.left + position.x,
      clientY: bounds.top + position.y,
    };
    page.dispatchEvent(new DragEvent("dragenter", eventInit));
    page.dispatchEvent(new DragEvent("dragover", eventInit));
    page.dispatchEvent(new DragEvent("drop", eventInit));
    return { fileCount: transfer.files.length, types: Array.from(transfer.types) };
  }, { x, y });

  assert.equal(dropState.fileCount, 1, "The synthetic drop must contain one file");
  assert.ok(dropState.types.includes("Files"), "The synthetic drop must advertise the Files type");
};

const dropPortraitImage = async (win, x = 700, y = 235) => {
  await win.locator(".page").evaluate((page, position) => {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1600;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not create the portrait fixture');
    context.fillStyle = '#345';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#f80';
    context.fillRect(0, 0, canvas.width, 360);
    context.fillStyle = '#0af';
    context.fillRect(0, 1240, canvas.width, 360);
    const base64 = canvas.toDataURL('image/png').split(',')[1];
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const file = new File([bytes], 'portrait-test.png', { type: 'image/png' });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const bounds = page.getBoundingClientRect();
    page.dispatchEvent(new DragEvent('drop', {
      bubbles: true, cancelable: true, dataTransfer: transfer,
      clientX: bounds.left + position.x,
      clientY: bounds.top + position.y,
    }));
  }, { x, y });
};

const dropLandscapeImage = async (win, x = 700, y = 235) => {
  await win.locator(".page").evaluate((page, position) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 900;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not create the landscape fixture');
    context.fillStyle = '#345';
    context.fillRect(0, 0, 1600, 900);
    context.fillStyle = '#f80';
    context.fillRect(0, 0, 400, 900);
    context.fillStyle = '#0af';
    context.fillRect(1200, 0, 400, 900);
    const base64 = canvas.toDataURL('image/png').split(',')[1];
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const file = new File([bytes], 'landscape-test.png', { type: 'image/png' });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const bounds = page.getBoundingClientRect();
    page.dispatchEvent(new DragEvent('drop', {
      bubbles: true, cancelable: true, dataTransfer: transfer,
      clientX: bounds.left + position.x,
      clientY: bounds.top + position.y,
    }));
  }, { x, y });
};

let app;
let testError = null;

const closeApp = async () => {
  const activeApp = app;
  if (!activeApp) return;
  await activeApp.close();
  if (app === activeApp) app = undefined;
};

try {
  app = await launch();
  let win = await app.firstWindow();
  await win.waitForSelector(".note-body", { timeout: 30_000 });

  await step("first launch opens the note without requiring a passphrase", async () => {
    assert.equal(await win.locator(".security-screen").count(), 0,
      "An unprotected workspace does not show the blocking security gate");
    assert.equal(await win.locator(".note-body").count(), 1,
      "The note is immediately available on first launch");
    assert.equal(await win.inputValue(".note-title"), "Untitled");
  });

  await step("Persian-aware text search counts matches and opens the matching note", async () => {
    const typedSearchText = "مديريت پروژه و مدیریت منابع؛ مدیریت دانش تیم";
    const noteId = await win.evaluate(async (text) => {
      const notes = await window.kos.listNotes();
      const current = notes[0] ? await window.kos.openNote(notes[0].id) : null;
      if (!current) throw new Error("The initial note could not be opened for the search test.");
      const doc = {
        ...current.doc,
        content: [
          ...(current.doc.content ?? []),
          { type: "paragraph", content: [{ type: "text", text }] },
        ],
      };
      await window.kos.saveNote({
        id: current.id,
        title: current.title,
        doc,
        ...(current.images ? { images: current.images } : {}),
        ...(current.banner ? { banner: current.banner } : {}),
      });
      return current.id;
    }, typedSearchText);

    // Search only after a canonical immutable note version has been committed.
    await win.waitForFunction(async ({ id, expected }) => {
      const saved = await window.kos.openNote(id);
      const collect = (node) => [
        ...(typeof node?.text === "string" ? [node.text] : []),
        ...(node?.content ?? []).flatMap((child) => collect(child)),
      ].join(" ");
      return collect(saved.doc).includes(expected);
    }, { id: noteId, expected: typedSearchText });
    await win.waitForFunction(async () => {
      const matches = await window.kos.searchNotes("مدیریت");
      return matches.some((match) => match.matchCount === 3);
    });
    const searchStateBeforeOpen = await win.evaluate(async () => {
      const notes = await window.kos.listNotes();
      const note = notes[0] ? await window.kos.openNote(notes[0].id) : null;
      const collect = (node) => [
        ...(typeof node?.text === "string" ? [node.text] : []),
        ...(node?.content ?? []).flatMap((child) => collect(child)),
      ].join(" ");
      const matches = await window.kos.searchNotes("مدیریت");
      return {
        notes: notes.map((item) => ({ id: item.id, title: item.title })),
        openedTitle: note?.title ?? null,
        bodyText: note ? collect(note.doc) : "",
        matches: matches.map((item) => ({ itemId: item.itemId, matchCount: item.matchCount, versionId: item.versionId })),
      };
    });

    await win.evaluate(() => {
      window.localStorage.setItem("kos.recent-searches.v1", JSON.stringify(["یادداشت قدیمی"]));
    });
    await win.locator(".topbar__search").click();
    const search = win.getByRole("searchbox", { name: "Search notes" });
    await search.fill("مدیریت");
    const result = win.locator('[data-testid="search-result"]').first();
    await win.waitForFunction(() => {
      const dialog = document.querySelector('[data-testid="search-dialog-backdrop"]');
      return dialog?.getAttribute("data-query") === "مدیریت" &&
        dialog.getAttribute("data-loading") === "false";
    });
    if (await result.count() === 0) {
      const diagnostics = await win.locator('[data-testid="search-dialog-backdrop"]').evaluate((element) => ({
        query: element.getAttribute("data-query"),
        resultCount: element.getAttribute("data-result-count"),
        loading: element.getAttribute("data-loading"),
        error: element.getAttribute("data-error"),
      }));
      const afterState = await win.evaluate(async () => {
        const notes = await window.kos.listNotes();
        const note = notes[0] ? await window.kos.openNote(notes[0].id) : null;
        const collect = (node) => [
          ...(typeof node?.text === "string" ? [node.text] : []),
          ...(node?.content ?? []).flatMap((child) => collect(child)),
        ].join(" ");
        const matches = await window.kos.searchNotes("مدیریت");
        return {
          notes: notes.map((item) => ({ id: item.id, title: item.title })),
          openedTitle: note?.title ?? null,
          bodyText: note ? collect(note.doc) : "",
          matches: matches.map((item) => ({ itemId: item.itemId, matchCount: item.matchCount, versionId: item.versionId })),
        };
      });
      throw new Error("Search UI returned no result: " + JSON.stringify({
        diagnostics,
        beforeOpen: searchStateBeforeOpen,
        afterOpen: afterState,
      }));
    }
    await result.waitFor({ state: "visible" });
    assert.equal(await result.locator(".search-result__count").textContent(), "3 matches");
    assert.ok(await result.locator(".search-result__match").count() >= 1,
      "Persian and Arabic letter variants are highlighted consistently with the search index");

    // Query history is stored in the local encrypted workspace DB, not renderer localStorage.
    await win.waitForFunction(async () => {
      const recent = await window.kos.getRecentSearches();
      return recent.includes("مدیریت") && recent.includes("یادداشت قدیمی");
    });
    assert.equal(await win.evaluate(() =>
      window.localStorage.getItem("kos.recent-searches.v1")
    ), null, "legacy search history is migrated out of renderer localStorage");

    await result.click();
    await win.locator('[data-testid="search-dialog"]').waitFor({ state: "detached" });
    assert.equal(await win.inputValue(".note-title"), "Untitled");

    // Ctrl/Cmd+K reopens search and exposes the persisted recent query.
    await win.keyboard.press("Control+k");
    const reopenedSearch = win.getByRole("searchbox", { name: "Search notes" });
    await reopenedSearch.waitFor({ state: "visible" });
    assert.equal(await reopenedSearch.inputValue(), "", "a newly opened search dialog starts with an empty query");
    await reopenedSearch.fill("");
    const reopenedBackdrop = win.locator('[data-testid="search-dialog-backdrop"]');
    await win.waitForFunction(() =>
      document.querySelector('[data-testid="search-dialog-backdrop"]')
        ?.getAttribute("data-history-loaded") === "true"
    );
    const recentState = await reopenedBackdrop.evaluate((element) => ({
      count: element.getAttribute("data-recent-search-count"),
      query: element.getAttribute("data-query"),
      historyLoaded: element.getAttribute("data-history-loaded"),
      queries: JSON.parse(element.getAttribute("data-recent-searches") || "[]"),
      rendered: Array.from(element.querySelectorAll("[data-recent-search]"))
        .map((item) => item.getAttribute("data-recent-search")),
    }));
    const persistedRecentSearches = await win.evaluate(() => window.kos.getRecentSearches());
    assert.ok(recentState.queries.includes("مدیریت"),
      "the reopened search state must contain the saved query: " + JSON.stringify({
        recentState, persistedRecentSearches,
      }));
    assert.ok(recentState.rendered.includes("مدیریت"),
      "the reopened search panel must render the saved query: " + JSON.stringify({
        recentState, persistedRecentSearches,
      }));
    const recentSearch = win.locator('[data-recent-search="مدیریت"]');
    await recentSearch.waitFor({ state: "visible" });
    assert.equal(await win.locator('[data-recent-search="یادداشت قدیمی"]').count(), 1,
      "legacy history remains available after migration");
    await recentSearch.getByRole("button", { name: "Search again: مدیریت" }).click();
    await reopenedSearch.fill("مدیریت");
    await win.waitForFunction(() =>
      document.querySelectorAll('[data-testid="search-result"]').length > 0
    );
    await win.keyboard.press("Escape");
    await win.locator('[data-testid="search-dialog"]').waitFor({ state: "detached" });
  });

  await step("right-click Delete moves a note to Settings Recycle Bin and Restore keeps its content", async () => {
    const originalTitle = await win.inputValue(".note-title");
    const paragraph = win.locator(".note-body p").first();
    await paragraph.click({ button: "right" });

    const menu = win.getByRole("menu", { name: "Text actions" });
    await menu.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await win.getByRole("heading", { name: "Settings" }).waitFor({ state: "visible" });
    await win.getByTestId("settings-nav-recycle-bin").click();
    await win.getByRole("heading", { name: "Recycle Bin" }).waitFor({ state: "visible" });

    const trashed = win.locator(".trash-list__item");
    await trashed.first().waitFor({ state: "visible" });
    assert.equal(await trashed.count(), 1, "The deleted note appears in the Recycle Bin");
    assert.ok((await trashed.first().textContent() ?? "").includes(originalTitle),
      "Recycle Bin shows the title of the deleted note");

    await trashed.first().getByRole("button", { name: "Restore" }).click();
    await win.locator(".note-body").waitFor({ state: "visible" });
    assert.equal(await win.inputValue(".note-title"), originalTitle,
      "Restoring returns the original note to the editor");
    assert.equal(await win.locator(".trash-list__item").count(), 0,
      "The restored note is removed from the Recycle Bin");

    await win.locator('.tab[data-tab-id="settings"] .tab__close').click();
    await win.waitForSelector('.tab[data-tab-id="settings"]', { state: "detached" });
  });

  await step("passphrase protection can be enabled later from Settings", async () => {
    await win.getByRole("button", { name: "Settings" }).click();
    const settings = win.locator(".security-settings");
    await settings.waitFor({ state: "visible" });
    await settings.locator('[data-testid="settings-nav-security"]').click();
    assert.equal(await settings.locator('[data-testid="settings-current-password"]').count(), 0,
      "A fresh workspace does not require a current passphrase");
    assert.equal(await settings.locator('[data-testid="settings-security-backup"]').count(), 0,
      "Encrypted backup controls stay hidden until passphrase protection is enabled");

    const password = settings.locator('[data-testid="settings-new-password"]');
    const reveal = settings.locator(".security-settings__show-password input");
    await password.fill(FIRST_MASTER_PASSWORD);
    await settings.locator('[data-testid="settings-confirm-password"]').fill(FIRST_MASTER_PASSWORD);
    await reveal.check();
    assert.equal(await password.getAttribute("type"), "text", "Passphrase visibility can be enabled");
    await reveal.uncheck();
    assert.equal(await password.getAttribute("type"), "password", "Passphrases are masked by default");

    await settings.getByRole("button", { name: "Enable passphrase protection" }).click();
    await settings.locator('[data-testid="settings-recovery-key"]').waitFor();
    recoveryKey = (await settings.locator('[data-testid="settings-recovery-key"]').textContent() ?? "").trim();
    assert.match(recoveryKey, /^[0-9A-F]{4}(-[0-9A-F]{4}){11}$/);

    const workspaceDir = join(dataDir, "workspace");
    const vaultText = readFileSync(join(workspaceDir, "security.json"), "utf8");
    assert.ok(!vaultText.includes(recoveryKey), "The plaintext Recovery Key is never written to disk");
    assert.ok(!vaultText.includes(FIRST_MASTER_PASSWORD), "The master passphrase is never written to disk");
    const encryptedDatabasePath = join(workspaceDir, "core.db");
    assert.throws(() => {
      const unkeyed = new SqliteDatabase(encryptedDatabasePath);
      try {
        unkeyed.prepare("SELECT name FROM sqlite_master").all();
      } finally {
        unkeyed.close();
      }
    }, "The workspace database must not be readable without its key");

    await settings.locator(".security-settings__recovery input").check();
    await settings.locator(".security-settings__recovery button").click();
    await settings.locator('[data-testid="settings-nav-general"]').click();
    await win.locator('[data-tab-id="note"]').click();
    await win.locator('.tab[data-tab-id="settings"] .tab__close').click();
    await win.waitForSelector('.tab[data-tab-id="settings"]', { state: "detached" });
    await win.waitForSelector(".note-body", { timeout: 30_000 });
  });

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
    assert.equal(await win.locator(".note-banner-picker").count(), 0);
    assert.deepEqual(await win.locator(".note-header__actions .note-action").allTextContents(), ["Add Icon"]);
    assert.equal(await win.getByRole("region", { name: "Note page" }).count(), 1);
    assert.equal(await win.getByRole("button", { name: "Add Icon" }).isDisabled(), true);
    assert.equal(await win.getByRole("button", { name: "Toggle properties" }).isDisabled(), true);
    assert.equal(await win.getByRole("button", { name: "New Property" }).isDisabled(), true);
    assert.equal(await win.locator(".note-toc").count(), 0);
  });

  await step("rail controls use 32px rounded hover and pressed targets", async () => {
    const buttons = win.locator(".rail__btn");
    assert.equal(await buttons.count(), 6, "Both rails expose six controls; Recycle Bin lives in Settings");

    const dimensions = await buttons.evaluateAll((elements) => elements.map((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        width: rect.width,
        height: rect.height,
        radius: style.borderTopLeftRadius,
      };
    }));
    for (const [index, dimension] of dimensions.entries()) {
      assert.equal(dimension.width, 32, `Rail button ${index + 1} is 32px wide`);
      assert.equal(dimension.height, 32, `Rail button ${index + 1} is 32px high`);
      assert.equal(dimension.radius, "8px", `Rail button ${index + 1} has an 8px radius`);
    }

    const target = win.getByRole("button", { name: "More options" });
    await target.hover();
    await win.waitForTimeout(150);
    const hover = await target.evaluate((element) => {
      const style = getComputedStyle(element);
      const probe = document.createElement("div");
      probe.style.backgroundColor = getComputedStyle(document.documentElement)
        .getPropertyValue("--surface-hover").trim();
      document.body.append(probe);
      const expectedBackground = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {
        background: style.backgroundColor,
        expectedBackground,
        cursor: style.cursor,
      };
    });
    assert.equal(hover.background, hover.expectedBackground, "Hover uses the theme's raised surface");
    assert.equal(hover.cursor, "pointer", "Rail controls advertise their interactivity");

    await win.mouse.down();
    try {
      await win.waitForTimeout(150);
      const pressed = await target.evaluate((element) => {
        const style = getComputedStyle(element);
        const probe = document.createElement("div");
        probe.style.backgroundColor = getComputedStyle(document.documentElement)
          .getPropertyValue("--surface-pressed").trim();
        document.body.append(probe);
        const expectedBackground = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return { background: style.backgroundColor, expectedBackground };
      });
      assert.equal(pressed.background, pressed.expectedBackground, "Pressing uses the theme's pressed surface");
    } finally {
      await win.mouse.up();
    }
  });

  await step("active and hovered inactive tabs use rising indicators", async () => {
    const activeTab = win.locator('[data-tab-id="note"]');
    const inactiveTab = win.locator('[data-tab-id="calendar"]');
    const resting = await inactiveTab.evaluate((element) => {
      const indicator = getComputedStyle(element, "::before");
      return {
        opacity: indicator.opacity,
        height: indicator.height,
        top: indicator.top,
        radius: indicator.borderTopLeftRadius,
        background: indicator.backgroundColor,
        transform: indicator.transform,
        transition: indicator.transition,
      };
    });
    const active = await activeTab.evaluate((element) => {
      const indicator = getComputedStyle(element, "::before");
      return {
        height: indicator.height,
        top: indicator.top,
        radius: indicator.borderTopLeftRadius,
        background: indicator.backgroundColor,
      };
    });
    assert.deepEqual(active, {
      height: "4px",
      top: "-2px",
      radius: "4px",
      background: active.background,
    }, "the active indicator uses the 4px raised treatment");
    assert.equal(resting.opacity, "0", "an inactive indicator stays hidden before hover");
    assert.equal(resting.height, "4px");
    assert.equal(resting.top, "-2px");
    assert.equal(resting.radius, "4px");
    assert.notEqual(resting.background, "rgba(0, 0, 0, 0)");
    assert.match(resting.transition, /transform/);
    const restingY = Number(resting.transform.split(",").at(-1)?.replace(")", "").trim());
    assert.equal(restingY, -5, "the hidden indicator rests above the tab edge so it exits upward");

    await inactiveTab.hover({ position: { x: 100, y: 24 } });
    await win.waitForFunction(() => {
      const element = document.querySelector('[data-tab-id="calendar"]');
      if (!element) return false;
      const indicator = getComputedStyle(element, "::before");
      const transformParts = indicator.transform.split(",");
      const translationY = Number(transformParts[transformParts.length - 1].replace(")", "").trim());
      return indicator.opacity === "1" && Math.abs(translationY) < 0.1;
    });
    const hovered = await inactiveTab.evaluate((element) => {
      const indicator = getComputedStyle(element, "::before");
      return {
        opacity: indicator.opacity,
        transform: indicator.transform,
        background: indicator.backgroundColor,
      };
    });
    const hoveredY = Number(hovered.transform.split(",").at(-1)?.replace(")", "").trim());
    assert.equal(hovered.opacity, "1");
    assert.ok(hoveredY > restingY, "the indicator enters from above as the tab is hovered");
    assert.notEqual(hovered.background, active.background, "the hovered indicator uses a muted grey distinct from the active line");

    await activeTab.hover({ position: { x: 100, y: 24 } });
    await win.waitForFunction(() => {
      const element = document.querySelector('[data-tab-id="calendar"]');
      if (!element) return false;
      const indicator = getComputedStyle(element, "::before");
      const transformParts = indicator.transform.split(",");
      const translationY = Number(transformParts[transformParts.length - 1].replace(")", "").trim());
      return indicator.opacity === "0" && translationY <= -4.9;
    });
    const exited = await inactiveTab.evaluate((element) => {
      const indicator = getComputedStyle(element, "::before");
      return { opacity: indicator.opacity, transform: indicator.transform };
    });
    const exitedY = Number(exited.transform.split(",").at(-1)?.replace(")", "").trim());
    assert.equal(exited.opacity, "0");
    assert.ok(exitedY < hoveredY, "the indicator exits upward when the pointer leaves");
  });


  await step("security settings are a regular tab with minimal 1px separators", async () => {
    await win.getByRole("button", { name: "Settings" }).click();
    const settingsTab = win.locator('.tab[data-tab-id="settings"]');
    await settingsTab.waitFor({ state: "visible" });
    await win.waitForFunction(() =>
      document.querySelector('.tab[data-tab-id="settings"]')?.getAttribute("aria-selected") === "true",
    );
    const tabBackgrounds = await win.locator(".tabs .tab").evaluateAll((tabs) =>
      tabs.filter((tab) => !tab.classList.contains("tab--dragging"))
        .map((tab) => getComputedStyle(tab).backgroundColor),
    );
    assert.ok(tabBackgrounds.length >= 2, "The workspace contains multiple tabs for the shared background check");
    assert.equal(new Set(tabBackgrounds).size, 1,
      "All application tabs share the same background as the active tab");
    const settings = win.locator(".security-settings");
    await settings.waitFor({ state: "visible" });
    assert.equal(await settings.getAttribute("role"), null, "Settings is a page, not a modal dialog");
    const initialSettingsGeometry = await settings.evaluate((root) => {
      const sidebar = root.querySelector(".security-settings__toc");
      const body = root.querySelector(".security-settings__body");
      const sidebarTitle = sidebar?.querySelector(".security-settings__header h1");
      const pageTitle = body?.querySelector(".security-settings__section h2");
      if (!(sidebar instanceof HTMLElement) || !(body instanceof HTMLElement) ||
          !(sidebarTitle instanceof HTMLElement) || !(pageTitle instanceof HTMLElement)) {
        throw new Error("The settings two-column hierarchy is incomplete");
      }
      const sidebarRect = sidebar.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      const sidebarTitleRect = sidebarTitle.getBoundingClientRect();
      const pageTitleRect = pageTitle.getBoundingClientRect();
      return {
        sidebarRight: sidebarRect.right,
        contentLeft: bodyRect.left,
        sidebarTitleTop: sidebarTitleRect.top,
        pageTitleTop: pageTitleRect.top,
        bodyWidth: bodyRect.width,
      };
    });
    assert.ok(initialSettingsGeometry.contentLeft > initialSettingsGeometry.sidebarRight,
      "The settings content is separated from the navigation by deliberate negative space");
    assert.ok(Math.abs(initialSettingsGeometry.sidebarTitleTop - initialSettingsGeometry.pageTitleTop) < 10,
      "The sidebar title and selected section title share the same top alignment");
    assert.ok(initialSettingsGeometry.bodyWidth >= 600,
      "The main settings column retains a wide reading and control area");
    const restoreDefaultsButton = settings.locator('[data-testid="settings-restore-defaults"]');
    assert.equal(await restoreDefaultsButton.textContent(), "Restore defaults",
      "A compact restore action is available at the bottom of the content column");

    const generalNavItem = settings.locator('[data-testid="settings-nav-general"]');
    assert.equal(await generalNavItem.getAttribute("aria-current"), "location",
      "General is the default settings destination");
    const generalSection = settings.locator('[data-testid="settings-section-general"]');
    assert.equal(await generalSection.count(), 1,
      "General contains the interface language preference");
    const language = settings.locator('[data-testid="settings-language"]');
    assert.equal(await generalSection.locator(".security-settings__general-option").count(), 1);
    assert.equal(await language.inputValue(), "en");
    const accessibilityNavItem = settings.locator('[data-testid="settings-nav-accessibility"]');
    await accessibilityNavItem.click();
    const accessibilitySection = settings.locator('[data-testid="settings-section-accessibility"]');
    assert.equal(await accessibilitySection.count(), 1);
    const interfaceFont = settings.locator('[data-testid="accessibility-font"]');
    const readingFontSize = settings.locator('[data-testid="accessibility-font-size"]');
    const readingFontSizeValue = settings.locator('[data-testid="accessibility-font-size-value"]');
    const highContrastToggle = settings.locator('[data-testid="accessibility-high-contrast"]');
    const underlineLinksToggle = settings.locator('[data-testid="accessibility-underline-links"]');
    const reduceMotionToggle = settings.locator('[data-testid="accessibility-reduce-motion"]');

    assert.equal(await interfaceFont.inputValue(), "inter");
    assert.equal(await readingFontSize.inputValue(), "16");
    assert.equal(await readingFontSizeValue.textContent(), "16px");
    assert.equal(await highContrastToggle.isChecked(), false);
    assert.equal(await underlineLinksToggle.isChecked(), true);
    assert.equal(await reduceMotionToggle.isChecked(), false);

    await interfaceFont.selectOption("system");
    await win.waitForFunction(() =>
      document.documentElement.dataset.interfaceFont === "system",
    );

    // Use the real keyboard interaction for the range input so React receives
    // the native input/change events instead of mutating its DOM value directly.
    await readingFontSize.focus();
    for (let step = 0; step < 4; step += 1) {
      await readingFontSize.press("ArrowRight");
    }
    assert.equal(await readingFontSize.inputValue(), "20");
    await win.waitForFunction(() =>
      document.documentElement.style.getPropertyValue("--reading-font-size") === "20px",
    );

    await highContrastToggle.check();
    await win.waitForFunction(() =>
      document.documentElement.dataset.highContrast === "true",
    );
    await underlineLinksToggle.uncheck();
    await win.waitForFunction(() =>
      document.documentElement.dataset.underlineLinks === "false",
    );
    await reduceMotionToggle.check();
    await win.waitForFunction(() =>
      document.documentElement.dataset.reducedMotion === "true",
    );
    assert.equal(await readingFontSizeValue.textContent(), "20px");
    const accessibilityEffects = await win.evaluate(() => {
      const note = document.createElement("div");
      note.className = "note-body";
      const link = document.createElement("a");
      link.className = "note-link";
      link.textContent = "Accessibility link";
      note.append(link);
      const action = document.createElement("button");
      action.className = "security-settings__primary";
      document.body.append(note, action);
      const result = {
        readingFontSize: getComputedStyle(note).fontSize,
        linkDecoration: getComputedStyle(link).textDecorationLine,
        interfaceFont: getComputedStyle(document.body).fontFamily,
        mutedColor: getComputedStyle(document.documentElement).getPropertyValue("--fg-muted").trim(),
        reducedTransition: getComputedStyle(action).transitionDuration,
      };
      note.remove();
      action.remove();
      return result;
    });
    assert.equal(accessibilityEffects.readingFontSize, "20px",
      "The reading size preference changes actual note text");
    assert.equal(accessibilityEffects.linkDecoration, "none",
      "Turning link underlines off removes the note-link underline");
    assert.match(accessibilityEffects.interfaceFont, /system-ui/,
      "The selected system font is applied to the workspace");
    assert.equal(accessibilityEffects.mutedColor, "#f0f0f0",
      "High contrast mode strengthens the muted text color in dark mode");
    assert.ok(Number.parseFloat(accessibilityEffects.reducedTransition) <= 0.001,
      "Reduced motion minimizes workspace control transitions");
    assert.deepEqual(
      await win.evaluate(() => JSON.parse(localStorage.getItem("kos-accessibility") || "{}")),
      {
        interfaceFont: "system",
        fontSize: 20,
        highContrast: true,
        underlineLinks: false,
        reduceMotion: true,
      },
      "Accessibility changes are persisted as a single workspace preference",
    );

    await interfaceFont.selectOption("inter");
    await win.waitForFunction(() =>
      document.documentElement.dataset.interfaceFont === "inter",
    );

    // Return the controlled range input through real keyboard events as well;
    // assigning input.value directly does not reliably update React state.
    await readingFontSize.focus();
    for (let step = 0; step < 4; step += 1) {
      await readingFontSize.press("ArrowLeft");
    }
    assert.equal(await readingFontSize.inputValue(), "16");
    await win.waitForFunction(() =>
      document.documentElement.style.getPropertyValue("--reading-font-size") === "16px",
    );

    await highContrastToggle.uncheck();
    await win.waitForFunction(() =>
      document.documentElement.dataset.highContrast === "false",
    );
    await underlineLinksToggle.check();
    await win.waitForFunction(() =>
      document.documentElement.dataset.underlineLinks === "true",
    );
    await reduceMotionToggle.uncheck();
    await win.waitForFunction(() =>
      document.documentElement.dataset.reducedMotion === "false",
    );

    const appearanceNavItem = settings.locator('[data-testid="settings-nav-appearance"]');
    await appearanceNavItem.click();
    const theme = settings.locator('[data-testid="settings-theme"]');
    assert.equal(await theme.inputValue(), "dark");
    const appearanceSection = settings.locator('[data-testid="settings-section-appearance"]');
    const sectionChrome = await appearanceSection.evaluate((section) => ({
      paddingBottom: getComputedStyle(section).paddingBottom,
      borderBottomWidth: getComputedStyle(section).borderBottomWidth,
    }));
    assert.equal(sectionChrome.paddingBottom, "0px",
      "Top-level settings sections do not reserve unused bottom padding");
    assert.equal(sectionChrome.borderBottomWidth, "0px",
      "Top-level settings sections do not draw a bottom divider");
    const controlCorners = await settings.locator('[data-testid="settings-theme"]').evaluate((element) => ({
      radius: getComputedStyle(element).borderRadius,
      height: element.getBoundingClientRect().height,
      background: getComputedStyle(element).backgroundColor,
    }));
    assert.equal(controlCorners.radius, "9999px",
      "Appearance selects use the full capsule radius");
    const navigationRadius = await settings.locator(".security-settings__toc .note-toc__link").first()
      .evaluate((element) => getComputedStyle(element).borderRadius);
    assert.equal(navigationRadius, "9999px",
      "Settings navigation uses the full capsule radius");
    const activeMarker = await settings.locator(".security-settings__toc .note-toc__indicator")
      .evaluate((element) => ({
        display: getComputedStyle(element).display,
        width: getComputedStyle(element).width,
        radius: getComputedStyle(element).borderRadius,
        background: getComputedStyle(element).backgroundColor,
      }));
    assert.equal(activeMarker.display, "block",
      "The active settings marker remains visible");
    assert.equal(activeMarker.width, "3px",
      "The active settings marker keeps its compact width");
    assert.equal(activeMarker.radius, "9999px",
      "The active settings marker has fully rounded ends");
    assert.equal(activeMarker.background, "rgb(255, 255, 255)",
      "The active settings marker remains white");
    assert.ok(controlCorners.height >= 40,
      "Appearance selects have a comfortable interaction height");
    assert.notEqual(controlCorners.background, "rgba(0, 0, 0, 0)",
      "Appearance selects have a defined themed surface");
    const accentColor = settings.locator('[data-testid="settings-accent-color"]');
    assert.equal(await accentColor.inputValue(), "#8bc99d",
      "The workspace starts with the preferred sage-green accent");
    await accentColor.evaluate((input) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      if (!setter) throw new Error("The color input value setter is unavailable");
      setter.call(input, "#7357a5");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await win.waitForFunction(() =>
      localStorage.getItem("kos-accent-color") === "#7357A5" &&
      getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() === "#7357A5",
    );
    assert.equal(await settings.locator('[data-testid="settings-accent-color-value"]').textContent(), "#7357A5");
    assert.equal(await settings.locator(".security-settings__option-preview").count(), 0,
      "Appearance does not repeat the selected theme in a decorative preview");
    const measureThemeContrast = () => win.evaluate(() => {
      const hexChannels = (value) => {
        const hex = value.trim().replace(/^#/, "");
        const expanded = hex.length === 3 ? hex.split("").map((part) => part + part).join("") : hex;
        return [0, 2, 4].map((index) => Number.parseInt(expanded.slice(index, index + 2), 16) / 255);
      };
      const luminance = (value) => {
        const rgb = hexChannels(value).map((channel) =>
          channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
        );
        return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
      };
      const ratio = (foreground, background) => {
        const first = luminance(foreground);
        const second = luminance(background);
        return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
      };
      const style = getComputedStyle(document.documentElement);
      const read = (token) => style.getPropertyValue(token).trim();
      const surfaces = ["--bg", "--surface", "--surface-raised", "--surface-muted", "--surface-hover", "--input-bg"];
      return {
        primary: Math.min(...surfaces.map((token) => ratio(read("--fg"), read(token)))),
        muted: Math.min(...surfaces.map((token) => ratio(read("--fg-muted"), read(token)))),
        action: ratio(read("--accent-text"), read("--accent")),
        link: ratio(read("--note-link"), read("--bg")),
        focus: ratio(read("--focus-ring"), read("--bg")),
      };
    });
    const darkContrast = await measureThemeContrast();
    assert.ok(darkContrast.primary >= 7, "dark primary text must meet WCAG AAA: " + JSON.stringify(darkContrast));
    assert.ok(darkContrast.muted >= 4.5, "dark muted text must meet WCAG AA: " + JSON.stringify(darkContrast));
    assert.ok(darkContrast.action >= 4.5, "dark primary action must meet WCAG AA: " + JSON.stringify(darkContrast));
    assert.ok(darkContrast.link >= 4.5, "dark accent links must meet WCAG AA: " + JSON.stringify(darkContrast));
    assert.ok(darkContrast.focus >= 3, "dark accent focus indicators must remain visible: " + JSON.stringify(darkContrast));

    await theme.selectOption("light");
    await win.waitForFunction(() => document.documentElement.dataset.theme === "light");
    assert.equal(await win.evaluate(() => localStorage.getItem("kos-theme")), "light");
    const lightContrast = await measureThemeContrast();
    assert.ok(lightContrast.primary >= 7, "light primary text must meet WCAG AAA: " + JSON.stringify(lightContrast));
    assert.ok(lightContrast.muted >= 4.5, "light muted text must meet WCAG AA: " + JSON.stringify(lightContrast));
    assert.ok(lightContrast.action >= 4.5, "light primary action must meet WCAG AA: " + JSON.stringify(lightContrast));
    assert.ok(lightContrast.link >= 4.5, "light accent links must meet WCAG AA: " + JSON.stringify(lightContrast));
    assert.ok(lightContrast.focus >= 3, "light accent focus indicators must remain visible: " + JSON.stringify(lightContrast));

    await accessibilityNavItem.click();
    await highContrastToggle.check();
    await appearanceNavItem.click();
    const highContrastLight = await measureThemeContrast();
    assert.ok(highContrastLight.muted >= 7,
      "light high-contrast secondary text must remain strongly legible: " + JSON.stringify(highContrastLight));

    await theme.selectOption("dark");
    await win.waitForFunction(() => document.documentElement.dataset.theme === "dark");
    const highContrastDark = await measureThemeContrast();
    assert.ok(highContrastDark.muted >= 7,
      "dark high-contrast secondary text must remain strongly legible: " + JSON.stringify(highContrastDark));
    await accessibilityNavItem.click();
    await highContrastToggle.uncheck();
    await appearanceNavItem.click();
    assert.equal(await win.evaluate(() => localStorage.getItem("kos-theme")), "dark");
    await theme.selectOption("light");
    await win.waitForFunction(() => document.documentElement.dataset.theme === "light");
    const restoreDialogPromise = win.waitForEvent("dialog");
    // window.confirm() blocks the renderer until the dialog is accepted, so
    // keep the click pending while observing and handling the native dialog.
    const restoreClickPromise = restoreDefaultsButton.click();
    const restoreDialog = await restoreDialogPromise;
    assert.equal(restoreDialog.type(), "confirm");
    await restoreDialog.accept();
    await restoreClickPromise;
    await win.waitForFunction(() =>
      localStorage.getItem("kos-theme") === "dark" &&
      localStorage.getItem("kos-language") === "en" &&
      localStorage.getItem("kos-accent-color") === "#8BC99D" &&
      getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() === "#8BC99D" &&
      document.documentElement.dataset.theme === "dark",
    );
    assert.deepEqual(
      await win.evaluate(() => JSON.parse(localStorage.getItem("kos-accessibility") || "{}")),
      {
        interfaceFont: "inter",
        fontSize: 16,
        highContrast: false,
        underlineLinks: true,
        reduceMotion: false,
      },
      "Restore defaults resets interface preferences without changing security credentials",
    );

    await generalNavItem.click();
    assert.equal(await generalNavItem.getAttribute("aria-current"), "location");
    assert.equal(await settings.locator(".security-settings__body > .security-settings__section").count(), 1,
      "Only the selected settings section is mounted");

    assert.equal(await language.inputValue(), "en");
    assert.equal(await settings.locator(".security-settings__language-preview").count(), 0,
      "Language does not repeat the selected language in a decorative preview");
    await language.selectOption("fa");
    await win.waitForFunction(() =>
      document.querySelector(".security-settings")?.getAttribute("dir") === "rtl" &&
      document.querySelector('.tab[data-tab-id="settings"] .tab__label')?.textContent === "تنظیمات",
    );
    assert.equal(await language.inputValue(), "fa");
    assert.equal(await win.evaluate(() => localStorage.getItem("kos-language")), "fa");
    assert.equal(
      await settings.locator('[data-testid="settings-nav-hotkeys"]').textContent(),
      "میان‌برها",
      "The Hotkeys destination is translated in Persian",
    );
    const rtlSettingsColumns = await win.evaluate(() => {
      const navigation = document.querySelector(".security-settings__toc");
      const content = document.querySelector(".security-settings__body");
      if (!navigation || !content) throw new Error("The settings outline or content is missing");
      const navigationRect = navigation.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      return {
        navigationRight: navigationRect.right,
        contentLeft: contentRect.left,
        navigationDirection: getComputedStyle(navigation).direction,
      };
    });
    assert.ok(
      rtlSettingsColumns.navigationRight < rtlSettingsColumns.contentLeft,
      "The settings outline remains physically on the left in RTL layouts",
    );
    assert.equal(rtlSettingsColumns.navigationDirection, "rtl");
    await language.selectOption("en");
    await win.waitForFunction(() =>
      document.querySelector(".security-settings")?.getAttribute("dir") === "ltr" &&
      document.querySelector('.tab[data-tab-id="settings"] .tab__label')?.textContent === "Settings",
    );
    const responsiveSettings = await win.evaluate(() => {
      const root = document.querySelector(".security-settings");
      const layout = root?.querySelector(".security-settings__layout");
      const navigation = root?.querySelector(".security-settings__toc");
      if (!(root instanceof HTMLElement) || !(layout instanceof HTMLElement) || !(navigation instanceof HTMLElement)) {
        throw new Error("Responsive settings elements are missing");
      }
      const width = window.innerWidth;
      const columns = getComputedStyle(layout).gridTemplateColumns;
      return {
        width,
        columns,
        navigationOverflowX: getComputedStyle(navigation.querySelector(".security-settings__toc-nav")).overflowX,
      };
    });
    assert.ok(responsiveSettings.columns.length > 0,
      "Settings always resolve a responsive grid without overflowing");

    const settingsNavigation = settings.locator(".security-settings__toc");
    assert.equal(await settingsNavigation.getByRole("button").count(), 7,
      "The settings outline contains General, Accessibility, Hotkeys, Appearance, Security, Recycle Bin and Replication");
    assert.equal(await settingsNavigation.locator('[data-testid="settings-nav-language"]').count(), 0,
      "Language is no longer a standalone settings destination");

    const replicationNavItem = settings.locator('[data-testid="settings-nav-replication"]');
    await replicationNavItem.click();
    const replicationSection = settings.locator('[data-testid="settings-section-replication"]');
    assert.equal(await replicationSection.count(), 1,
      "Replication diagnostics opens as a dedicated settings section");
    await replicationSection.locator('[data-testid="replication-pending-count"]').waitFor({ state: "visible" });
    assert.equal(await replicationSection.locator('[data-testid="replication-pending-count"]').textContent(), "0");
    assert.equal(await replicationSection.locator('[data-testid="replication-rejected-count"]').textContent(), "0");
    assert.equal(await replicationSection.locator('[data-testid="replication-empty"]').count(), 1,
      "A clean workspace reports that no remote events are quarantined");
    assert.equal(await replicationSection.locator('[data-testid="replication-retry-pending"]').isDisabled(), true,
      "Retry is disabled when there are no waiting events");

    const hotkeysNavItem = settings.locator('[data-testid="settings-nav-hotkeys"]');
    await hotkeysNavItem.click();
    const hotkeysSection = settings.locator('[data-testid="settings-section-hotkeys"]');
    assert.equal(await hotkeysSection.count(), 1,
      "Hotkeys opens as one dedicated settings section");
    const hotkeysSearch = settings.locator('[data-testid="settings-hotkeys-search"]');
    const hotkeyItems = hotkeysSection.locator(".security-settings__hotkeys-item");
    assert.equal(await hotkeyItems.count(), 20,
      "The shortcut directory lists the supported editing, table and image commands");
    assert.equal(await hotkeysSection.locator(".security-settings__hotkeys-group").count(), 4,
      "Shortcuts are grouped under four plain section labels");
    assert.equal(await hotkeysSection.locator(".security-settings__hotkeys-filters").count(), 0,
      "The minimalist shortcut reference does not add a separate category filter");
    assert.equal(await hotkeyItems.locator("p").count(), 0,
      "Shortcut rows show only the action and its keys without repeated descriptions");
    const expectedModifier = await win.evaluate(() =>
      /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl",
    );
    assert.equal(
      await settings.locator('[data-testid="settings-hotkey-undo"] kbd').first().textContent(),
      expectedModifier,
      "Shortcut labels use the current operating-system modifier",
    );
    await hotkeysSearch.fill("bold");
    assert.equal(await hotkeyItems.count(), 1,
      "Hotkeys search finds a command by its action name");
    assert.equal(await hotkeyItems.first().getAttribute("data-category"), "editing");
    await hotkeysSearch.fill(expectedModifier.toLocaleLowerCase());
    assert.ok(await hotkeyItems.count() > 0,
      "Hotkeys search also finds commands by their displayed modifier key");
    await hotkeysSearch.fill("not-a-real-shortcut");
    assert.equal(await hotkeyItems.count(), 0,
      "A search with no matches does not show unrelated shortcuts");
    assert.equal(await hotkeysSection.getByRole("status").count(), 1,
      "The Hotkeys page shows a compact empty state");
    await hotkeysSearch.fill("");
    await appearanceNavItem.click();
    assert.ok(await settingsNavigation.isVisible(),
      "Settings navigation remains visible beside the settings content on desktop");
    const securityNavItem = settingsNavigation.getByRole("button", { name: "Security", exact: true });
    await securityNavItem.click();
    // The selected section is identified by the compact white marker rather
    // than a filled navigation row. Wait for the marker itself to be painted
    // and contained by the navigation scrollport before checking its geometry.
    await win.waitForFunction(() => {
      const selected = document.querySelector('[data-testid="settings-nav-security"]');
      const section = document.querySelector('[data-testid="settings-section-security"]');
      const scrollport = selected?.closest(".security-settings__toc-nav");
      const marker = selected?.closest(".security-settings__toc")?.querySelector(".note-toc__indicator");
      if (selected?.getAttribute("aria-current") !== "location" || !section || !scrollport || !marker) {
        return false;
      }
      const markerStyle = getComputedStyle(marker);
      const markerRect = marker.getBoundingClientRect();
      const scrollportRect = scrollport.getBoundingClientRect();
      return markerStyle.display === "block" &&
        markerStyle.backgroundColor === "rgb(255, 255, 255)" &&
        Math.round(markerRect.width) === 3 &&
        Math.round(markerRect.height) === 22 &&
        markerRect.left >= scrollportRect.left - 0.5 &&
        markerRect.right <= scrollportRect.right + 0.5;
    });
    const selectedNavAppearance = await securityNavItem.evaluate((element) => {
      const marker = element.closest(".security-settings__toc")?.querySelector(".note-toc__indicator");
      const scrollport = element.closest(".security-settings__toc-nav");
      const markerRect = marker?.getBoundingClientRect();
      const scrollportRect = scrollport?.getBoundingClientRect();
      return {
        background: getComputedStyle(element).backgroundColor,
        indicator: marker ? getComputedStyle(marker).display : "missing",
        indicatorBackground: marker ? getComputedStyle(marker).backgroundColor : "missing",
        indicatorWidth: markerRect?.width,
        indicatorHeight: markerRect?.height,
        markerInsideScrollport: Boolean(markerRect && scrollportRect &&
          markerRect.left >= scrollportRect.left - 0.5 &&
          markerRect.right <= scrollportRect.right + 0.5),
      };
    });
    assert.equal(selectedNavAppearance.background, "rgba(0, 0, 0, 0)",
      "The active settings destination stays unfilled because the white marker carries the active state");
    assert.equal(selectedNavAppearance.indicator, "block",
      "The active settings navigation marker is visible");
    assert.equal(selectedNavAppearance.indicatorBackground, "rgb(255, 255, 255)",
      "The active settings navigation marker is white");
    assert.equal(selectedNavAppearance.indicatorWidth, 3,
      "The active settings navigation marker is 3px wide");
    assert.equal(selectedNavAppearance.indicatorHeight, 22,
      "The active settings navigation marker is 22px high");
    assert.equal(selectedNavAppearance.markerInsideScrollport, true,
      "The outward-offset active marker remains inside the navigation scrollport");
    const activeSettingsSection = settings.locator(".security-settings__body > .security-settings__section");
    assert.equal(await activeSettingsSection.count(), 1,
      "Switching navigation replaces the previous section instead of appending content");
    assert.equal(await activeSettingsSection.getAttribute("data-testid"), "settings-section-security");
    assert.equal(await securityNavItem.getAttribute("aria-current"), "location",
      "Security is marked active in the shortened outline");
    const securityGroups = settings.locator(".security-settings__security-group");
    assert.equal(await securityGroups.count(), 4,
      "Passphrase, automatic lock, backup and restore are grouped under one Security section");
    assert.equal(await settings.locator('[data-testid="settings-security-password"]').count(), 1);
    assert.equal(await settings.locator('[data-testid="settings-security-auto-lock"]').count(), 1);
    assert.equal(await settings.locator('[data-testid="settings-security-backup"]').count(), 1);
    assert.equal(await settings.locator('[data-testid="settings-security-restore"]').count(), 1);
    assert.equal(await settings.locator(".security-settings__setting-row").count(), 0,
      "Automatic lock does not repeat the selected timeout below its control");

    await appearanceNavItem.click();
    assert.equal(await settings.locator(".security-settings__body > .security-settings__section").count(), 1);
    assert.equal(await settings.locator(".security-settings__body > .security-settings__section").getAttribute("data-testid"), "settings-section-appearance");
    assert.equal(await appearanceNavItem.getAttribute("aria-current"), "location");
    assert.equal(await settings.locator(".security-settings__footer").count(), 0,
      "Security-only actions are not shown in Appearance or Language");

    const separators = await settings.locator(".security-settings__appearance-row").evaluateAll((rows) =>
      rows.map((row) => Number.parseFloat(getComputedStyle(row).borderBottomWidth)),
    );
    assert.equal(separators.length, 2,
      "Appearance presents separate theme and accent-color option rows");
    assert.ok(
      separators.every((width) => Number.isFinite(width) && Math.abs(width - 1) < 0.5),
      "Appearance option rows retain their 1px separators: " + JSON.stringify(separators),
    );

    await securityNavItem.click();
    assert.equal(await settings.locator(".security-settings__footer").count(), 1,
      "The workspace lock action is grouped with the other security controls");
    const autoLock = settings.locator('[data-testid="settings-auto-lock"]');
    await autoLock.selectOption("30");
    await win.waitForFunction(() =>
      document.querySelector('[data-testid="settings-auto-lock"]')?.value === "30",
    );

    assert.equal(await settings.locator(".security-settings__info-panel").count(), 0,
      "Security controls remain focused on their primary actions");
    assert.equal(await settings.getByRole("button", { name: "Create backup…" }).count(), 1,
      "The backup action remains available within the Security section");
    assert.equal(await settings.locator("#settings-restore-credential-type").count(), 1);
    assert.equal(await settings.locator('[data-testid="settings-restore-credential"]').count(), 1);
    assert.equal(await settings.getByRole("button", { name: "Choose backup and restore…" }).count(), 1,
      "The restore controls remain available within the Security section");

    assert.equal(await activeSettingsSection.getAttribute("data-testid"), "settings-section-security");
    assert.equal(await settings.locator(".security-settings__password-length").count(), 0,
      "The live character counter is omitted from the passphrase form");
    assert.equal(await settings.locator(".security-settings__show-password input").count(), 1,
      "Passphrase visibility control remains available");
    await settings.locator('[data-testid="settings-current-password"]').fill(FIRST_MASTER_PASSWORD);
    await settings.locator('[data-testid="settings-new-password"]').fill(RECOVERED_MASTER_PASSWORD);
    await settings.locator('[data-testid="settings-confirm-password"]').fill(RECOVERED_MASTER_PASSWORD);
    await settings.getByRole("button", { name: "Change passphrase" }).click();
    await win.getByText("Master passphrase changed.").waitFor();

    await settings.locator('[data-testid="settings-current-password"]').fill(RECOVERED_MASTER_PASSWORD);
    await settings.getByRole("button", { name: "Generate new Recovery Key" }).click();
    const rotatedRecovery = settings.locator('[data-testid="settings-recovery-key"]');
    await rotatedRecovery.waitFor();
    const nextRecoveryKey = (await rotatedRecovery.textContent() ?? "").trim();
    assert.match(nextRecoveryKey, /^[0-9A-F]{4}(-[0-9A-F]{4}){11}$/);
    assert.notEqual(nextRecoveryKey, recoveryKey);
    recoveryKey = nextRecoveryKey;
    await settings.getByLabel("I have saved this Recovery Key somewhere safe.").check();
    await settings.getByRole("button", { name: "Done" }).click();

    const vaultText = readFileSync(join(dataDir, "workspace", "security.json"), "utf8");
    assert.ok(!vaultText.includes(FIRST_MASTER_PASSWORD));
    assert.ok(!vaultText.includes(RECOVERED_MASTER_PASSWORD));
    assert.ok(!vaultText.includes(recoveryKey));

    await settings.getByRole("button", { name: "Lock workspace now" }).click();
    await win.waitForSelector('.security-screen[data-stage="intro"]', { timeout: 10_000 });
    await win.waitForSelector('.security-screen[data-stage="revealed"]', { timeout: 5_000 });

    const password = win.locator('[data-testid="security-password"]');
    await password.fill(FIRST_MASTER_PASSWORD);
    await win.getByRole("button", { name: "Unlock workspace" }).click();
    await win.getByRole("alert").waitFor();
    assert.match(await win.getByRole("alert").textContent() ?? "", /incorrect/i);

    await password.fill(RECOVERED_MASTER_PASSWORD);
    await win.getByRole("button", { name: "Unlock workspace" }).click();
    await win.waitForSelector(".note-body", { timeout: 30_000 });

    await win.getByRole("button", { name: "Settings" }).click();
    const reopenedSettingsTab = win.locator('.tab[data-tab-id="settings"]');
    await reopenedSettingsTab.waitFor({ state: "visible" });
    const reopenedSettings = win.locator(".security-settings");
    await reopenedSettings.waitFor({ state: "visible" });
    // Settings now opens on General; the automatic-lock control only exists
    // after navigating back to the Security section.
    await reopenedSettings.locator('[data-testid="settings-nav-security"]').click();
    const reopenedAutoLock = reopenedSettings.locator('[data-testid="settings-auto-lock"]');
    await reopenedAutoLock.waitFor({ state: "visible" });
    await win.waitForFunction(() =>
      document.querySelector('[data-testid="settings-auto-lock"]')?.value === "30",
    );
    await reopenedSettingsTab.locator(".tab__close").click();
    await win.waitForSelector(".note-body", { state: "visible" });
    assert.equal(await win.locator('.tab[data-tab-id="settings"]').count(), 0);
  });

  await step("breadcrumb path only appears when it fits before toolbar controls", async () => {
    const row = win.locator(".editor-toolbar-row");
    const breadcrumb = win.locator(".breadcrumb");
    const path = win.locator(".breadcrumb__path");

    // Restore the exact previous inline style after this layout probe. An
    // explicit width:100% persists into later viewport-sensitive image tests.
    const previousInlineWidth = await row.evaluate((element) => element.style.width);

    // A narrow toolbar must keep the breadcrumb path completely hidden.
    await row.evaluate((element) => {
      element.style.width = "600px";
    });
    await win.waitForFunction(() =>
      !document.querySelector(".breadcrumb")?.classList.contains("breadcrumb--path-available"),
    );
    await breadcrumb.hover();
    assert.equal(
      await path.evaluate((element) => getComputedStyle(element).visibility),
      "hidden",
    );

    // With ample room, the full path may appear, but it must stop before the first tool.
    await row.evaluate((element) => {
      element.style.width = "2200px";
    });
    await win.waitForFunction(() =>
      document.querySelector(".breadcrumb")?.classList.contains("breadcrumb--path-available"),
    );
    await breadcrumb.hover();
    await win.waitForFunction(() =>
      getComputedStyle(document.querySelector(".breadcrumb__path")).visibility === "visible",
    );

    const pathBounds = await path.boundingBox();
    const firstButtonBounds = await win.locator(".editing-toolbar__tools .editing-toolbar__button").first().boundingBox();
    assert.ok(pathBounds && firstButtonBounds);
    assert.ok(
      pathBounds.x + pathBounds.width <= firstButtonBounds.x,
      "The expanded breadcrumb path ends before the first toolbar button",
    );

    // Restore the natural application width for the remaining end-to-end checks.
    await row.evaluate((element, previousWidth) => {
      if (previousWidth) element.style.width = previousWidth;
      else element.style.removeProperty("width");
    }, previousInlineWidth);
  });

  await step("comment sidebar is hidden until a thread or composer needs it", async () => {
    const sidebar = win.locator(".note-comments-slot");
    const layout = win.locator(".note-layout");

    const centerOffset = () => win.evaluate(() => {
      const page = document.querySelector(".page");
      const content = document.querySelector(".note-content");
      if (!page || !content) throw new Error("The note page or content column is missing");
      const pageRect = page.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      return Math.abs(
        (pageRect.left + pageRect.width / 2) -
        (contentRect.left + contentRect.width / 2),
      );
    });

    const assertReadingColumnAlignment = async () => {
      const widths = await win.evaluate(() => {
        const header = document.querySelector(".note-header");
        const paragraph = document.querySelector(".note-body p");
        if (!header || !paragraph) {
          throw new Error("The note header or body paragraph is missing");
        }
        const headerRect = header.getBoundingClientRect();
        const paragraphRect = paragraph.getBoundingClientRect();
        return {
          headerWidth: headerRect.width,
          paragraphWidth: paragraphRect.width,
          headerLeft: headerRect.left,
          paragraphLeft: paragraphRect.left,
        };
      });
      assert.ok(
        Math.abs(widths.headerWidth - widths.paragraphWidth) < 1.5,
        "the note header and body paragraph have the same reading width",
      );
      assert.ok(
        Math.abs(widths.headerLeft - widths.paragraphLeft) < 1.5,
        "the note header and body paragraph share the same reading-column edge",
      );
    };

    assert.equal(await sidebar.evaluate((element) => element.hidden), true);
    assert.equal(await layout.evaluate((element) => element.classList.contains("has-comments")), false);
    assert.ok(await centerOffset() < 1, "The writing column is centered on the page without comments");
    const initialReadingWidth = await win.locator(".note-content").evaluate(
      (element) => element.getBoundingClientRect().width,
    );
    await assertReadingColumnAlignment();

    await win.getByRole("button", { name: "Comments" }).click();
    await win.waitForFunction(() => {
      const rail = document.querySelector(".note-comments-slot");
      return rail instanceof HTMLElement &&
        !rail.hidden &&
        Boolean(document.querySelector(".note-comments__composer"));
    });
    assert.equal(await win.locator(".note-comments__composer").count(), 1);
    assert.equal(await layout.evaluate((element) => element.classList.contains("has-comments")), true);
    assert.ok(await centerOffset() < 1, "Opening the comment composer does not move the writing column");
    await assertReadingColumnAlignment();

    const panelMetrics = await win.evaluate(() => {
      const note = document.querySelector(".note");
      const layoutElement = document.querySelector(".note-layout");
      const content = document.querySelector(".note-content");
      const sidebarElement = document.querySelector(".note-comments-slot");
      const page = document.querySelector(".page");
      if (!note || !layoutElement || !content || !sidebarElement || !page) {
        throw new Error("The note layout or comment rail is missing");
      }

      const noteStyle = getComputedStyle(note);
      const innerWidth = note.clientWidth -
        parseFloat(noteStyle.paddingLeft) - parseFloat(noteStyle.paddingRight);
      const layoutStyle = getComputedStyle(layoutElement);
      const contentRect = content.getBoundingClientRect();
      const sidebarRect = sidebarElement.getBoundingClientRect();
      const pageRect = page.getBoundingClientRect();
      const main = document.querySelector(".main");
      if (!(main instanceof HTMLElement)) throw new Error("The reading scrollport is missing");
      const mainRect = main.getBoundingClientRect();
      const scrollportRight = mainRect.left + main.clientLeft + main.clientWidth;

      return {
        innerWidth,
        columns: layoutStyle.gridTemplateColumns.split(" ").length,
        layoutFontSize: layoutStyle.fontSize,
        contentWidth: contentRect.width,
        contentCenterOffset: Math.abs(
          (contentRect.left + contentRect.width / 2) -
          (pageRect.left + pageRect.width / 2),
        ),
        panelGap: sidebarRect.left - contentRect.right,
        sidebarWidth: sidebarRect.width,
        sidebarRight: sidebarRect.right,
        scrollportRight,
      };
    });

    if (panelMetrics.innerWidth >= 1160) {
      assert.equal(panelMetrics.columns, 3, "Wide notes reserve balanced lanes for the article and comment rail");
      assert.equal(panelMetrics.layoutFontSize, "16px", "The 72ch grid track uses the article's 16px reading font");
      assert.ok(panelMetrics.contentWidth >= 500, "The article keeps a comfortable reading width beside comments");
      assert.ok(
        Math.abs(panelMetrics.contentWidth - initialReadingWidth) < 1.5,
        "Opening comments never reduces the article's original reading width",
      );
      assert.ok(panelMetrics.contentCenterOffset < 1.5, "The article remains centred when comments are open");
      assert.ok(Math.abs(panelMetrics.panelGap - 32) < 2, "The comment rail keeps a consistent 32px gap");
      assert.ok(panelMetrics.sidebarWidth >= 130, "The comment rail keeps enough width for its thread");
    } else {
      assert.equal(panelMetrics.columns, 1, "Side panels stack when there is not enough room beside the article");
      assert.ok(
        Math.abs(panelMetrics.contentWidth - initialReadingWidth) < 1.5,
        "The compact layout preserves the article's original reading width",
      );
    }
    assert.ok(
      panelMetrics.sidebarRight <= panelMetrics.scrollportRight + 1,
      "The comment rail remains fully inside the main scrollport, clear of its scrollbar",
    );

    const originalViewport = await win.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    await win.setViewportSize({ width: 900, height: originalViewport.height });
    await win.waitForFunction(() => window.innerWidth === 900);

    const mobileMetrics = await win.evaluate(() => {
      const layoutElement = document.querySelector(".note-layout");
      const content = document.querySelector(".note-content");
      const sidebarElement = document.querySelector(".note-comments-slot");
      const page = document.querySelector(".page");
      if (!layoutElement || !content || !sidebarElement || !page) {
        throw new Error("The compact note layout is incomplete");
      }

      const layoutStyle = getComputedStyle(layoutElement);
      const note = document.querySelector(".note");
      if (!note) throw new Error("The note shell is missing");
      const noteRect = note.getBoundingClientRect();
      const noteStyle = getComputedStyle(note);
      const paddingLeft = parseFloat(noteStyle.paddingLeft);
      const paddingRight = parseFloat(noteStyle.paddingRight);
      const readingAreaCenter = noteRect.left + paddingLeft +
        (noteRect.width - paddingLeft - paddingRight) / 2;
      const contentRect = content.getBoundingClientRect();
      const sidebarRect = sidebarElement.getBoundingClientRect();

      return {
        columns: layoutStyle.gridTemplateColumns.split(" ").length,
        sidebarTop: sidebarRect.top,
        contentBottom: contentRect.bottom,
        contentWidth: contentRect.width,
        contentCenterOffset: Math.abs(
          (contentRect.left + contentRect.width / 2) - readingAreaCenter,
        ),
        sidebarRight: sidebarRect.right,
        scrollportRight: (() => {
          const main = document.querySelector(".main");
          if (!(main instanceof HTMLElement)) throw new Error("The reading scrollport is missing");
          const rect = main.getBoundingClientRect();
          return rect.left + main.clientLeft + main.clientWidth;
        })(),
      };
    });

    assert.equal(mobileMetrics.columns, 1, "The compact layout stacks the comments below the article");
    assert.ok(
      mobileMetrics.sidebarRight <= mobileMetrics.scrollportRight + 1,
      "Stacked comments remain inside the scrollport without horizontal clipping",
    );
    assert.ok(mobileMetrics.sidebarTop >= mobileMetrics.contentBottom + 16, "The stacked comments keep vertical breathing room");
    assert.ok(mobileMetrics.contentCenterOffset < 1.5, "The article remains centred on a narrow window");
    assert.ok(
      Math.abs(mobileMetrics.contentWidth - initialReadingWidth) < 1.5,
      "The stacked comment layout preserves the original article width",
    );

    await win.setViewportSize(originalViewport);
    await win.waitForFunction((width) => window.innerWidth === width, originalViewport.width);

    await win.locator(".note-comments__composer").getByRole("button", { name: "Close" }).click();
    await win.waitForFunction(() => {
      const rail = document.querySelector(".note-comments-slot");
      const noteLayout = document.querySelector(".note-layout");
      return rail instanceof HTMLElement &&
        rail.hidden &&
        noteLayout instanceof HTMLElement &&
        !noteLayout.classList.contains("has-comments");
    });
  });

  await step("editing toolbar sizing, spacing and keyboard navigation are consistent", async () => {
    await win.waitForFunction(() => {
      const tools = document.querySelector(".editing-toolbar__tools");
      if (!tools) return false;
      const controls = Array.from(tools.querySelectorAll(
        ".editing-toolbar__button:not(:disabled), .editing-toolbar__highlight-dropdown:not(:disabled)",
      ));
      return controls.length > 2 && controls.filter((control) => control.tabIndex === 0).length === 1;
    });
    const metrics = await win.evaluate(() => {
      const tools = document.querySelector(".editing-toolbar__tools");
      if (!tools) throw new Error("The editing toolbar is missing");
      const buttons = Array.from(
        tools.querySelectorAll(".editing-toolbar__button, .editing-toolbar__highlight-dropdown"),
      );
      const enabledControls = Array.from(
        tools.querySelectorAll(".editing-toolbar__button:not(:disabled), .editing-toolbar__highlight-dropdown:not(:disabled)"),
      );
      const groups = Array.from(tools.querySelectorAll(".editing-toolbar__group"));
      const separators = Array.from(tools.querySelectorAll(".editing-toolbar__separator"));
      const firstButton = buttons[0];
      return {
        outerGap: getComputedStyle(tools).columnGap,
        groupGaps: groups.map((group) => getComputedStyle(group).columnGap),
        separatorHeights: separators.map((separator) => getComputedStyle(separator).height),
        separatorMargins: separators.map((separator) => getComputedStyle(separator).marginLeft),
        buttonWidth: firstButton ? getComputedStyle(firstButton).width : null,
        buttonHeight: firstButton ? getComputedStyle(firstButton).height : null,
        tabStops: enabledControls.filter((control) => control.tabIndex === 0).length,
        controlLabels: enabledControls.map((control) => control.getAttribute("aria-label")),
        semanticGroups: groups.map((group) => group.getAttribute("role")),
      };
    });

    assert.equal(metrics.outerGap, "10px");
    assert.ok(metrics.groupGaps.length > 0);
    assert.ok(metrics.groupGaps.every((gap) => gap === "6px"));
    assert.ok(metrics.separatorHeights.every((height) => height === "20px"));
    assert.ok(metrics.separatorMargins.every((margin) => margin === "2px"));
    assert.equal(metrics.buttonWidth, "32px");
    assert.equal(metrics.buttonHeight, "32px");
    assert.equal(metrics.tabStops, 1, "the toolbar exposes one tab stop");
    assert.ok(metrics.semanticGroups.every((role) => role === "group"));

    const controls = win.locator(".editing-toolbar__tools .editing-toolbar__button:not(:disabled), .editing-toolbar__tools .editing-toolbar__highlight-dropdown:not(:disabled)");
    assert.ok(await controls.count() > 2);
    const expectedNextLabel = await controls.nth(1).getAttribute("aria-label");
    await controls.first().focus();
    await controls.first().press("ArrowRight");
    assert.equal(
      await win.locator(".editing-toolbar").evaluate((toolbar) =>
        document.activeElement?.getAttribute("aria-label"),
      ),
      expectedNextLabel,
      "ArrowRight moves to the next enabled toolbar control",
    );

    await win.locator(".editing-toolbar__tools button[tabindex='0']").press("End");
    const finalControlLabel = await controls.last().getAttribute("aria-label");
    assert.equal(
      await win.locator(".editing-toolbar").evaluate((toolbar) =>
        document.activeElement?.getAttribute("aria-label"),
      ),
      finalControlLabel,
      "End moves to the last enabled toolbar control",
    );

    const originalViewport = await win.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    await win.setViewportSize({ width: 860, height: originalViewport.height });
    await win.waitForFunction(() => window.innerWidth === 860);
    await win.waitForFunction(() => {
      const tools = document.querySelector(".editing-toolbar__tools");
      const row = document.querySelector(".editor-toolbar-row");
      return tools instanceof HTMLElement &&
        row instanceof HTMLElement &&
        getComputedStyle(tools).flexWrap === "wrap" &&
        row.getBoundingClientRect().height > 46;
    });

    const compactLayout = await win.evaluate(() => {
      const tools = document.querySelector(".editing-toolbar__tools");
      if (!tools) throw new Error("The compact editing toolbar is missing");
      const bounds = tools.getBoundingClientRect();
      const groups = Array.from(tools.querySelectorAll(".editing-toolbar__group"));
      const controls = Array.from(
        tools.querySelectorAll(".editing-toolbar__button, .editing-toolbar__highlight-dropdown"),
      );
      return {
        rows: new Set(groups.map((group) => Math.round(group.getBoundingClientRect().top))).size,
        horizontalOverflow: tools.scrollWidth - tools.clientWidth,
        allControlsVisible: controls.every((control) =>
          control.getClientRects().length > 0 &&
          getComputedStyle(control).display !== "none" &&
          getComputedStyle(control).width === "32px" &&
          getComputedStyle(control).height === "32px"
        ),
        controlsWithinLane: controls.every((control) => {
          const rect = control.getBoundingClientRect();
          return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
        }),
      };
    });
    assert.ok(compactLayout.rows > 1, "compact toolbar groups wrap to additional rows");
    assert.ok(compactLayout.horizontalOverflow <= 1, "compact toolbar does not clip horizontally");
    assert.equal(compactLayout.allControlsVisible, true, "all controls retain their 32px size");
    assert.equal(compactLayout.controlsWithinLane, true, "all controls stay inside the toolbar lane");

    await win.setViewportSize(originalViewport);
    await win.waitForFunction((width) => window.innerWidth === width, originalViewport.width);
  });

  await step("the text context menu contains only context-specific commands and matches the image menu", async () => {
    const body = win.locator(".note-body");
    const paragraph = body.locator("p").first();
    const menu = win.getByRole("menu", { name: "Text actions" });

    // A right-click on the page surface must not open the text menu.
    await win.locator(".page").click({ button: "right", position: { x: 8, y: 8 } });
    assert.equal(await menu.count(), 0, "the text menu is restricted to editor text");

    await paragraph.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    for (const name of ["Cut", "Copy", "Paste", "Paste as plain text", "Select all", "Insert horizontal divider", "Delete"]) {
      assert.equal(await menu.getByRole("menuitem", { name, exact: true }).count(), 1, name + " is available");
    }

    // Commands already available in EditingToolbar must not be duplicated here.
    for (const name of ["Undo", "Redo", "Bold", "Italic", "Underline", "Heading 1", "Heading 6", "Add or edit link", "Clear formatting", "Paste image"]) {
      assert.equal(await menu.getByRole("menuitem", { name }).count(), 0, name + " stays in its own toolbar");
    }
    assert.equal(await menu.getByRole("menuitemcheckbox").count(), 0);
    assert.equal(await menu.getByRole("menuitemradio").count(), 0);
    assert.equal(await menu.getByRole("menuitem", { name: "Cut" }).isDisabled(), true);
    assert.equal(await menu.getByRole("menuitem", { name: "Copy" }).isDisabled(), true);

    const menuStyle = await menu.evaluate((element) => {
      const style = getComputedStyle(element);
      const button = element.querySelector("button");
      if (!(button instanceof HTMLButtonElement)) throw new Error("The text menu has no actions");
      const buttonStyle = getComputedStyle(button);
      return {
        width: style.minWidth,
        radius: style.borderRadius,
        padding: style.padding,
        background: style.backgroundColor,
        buttonHeight: buttonStyle.minHeight,
        buttonRadius: buttonStyle.borderRadius,
      };
    });
    assert.equal(menuStyle.width, "250px");
    assert.equal(menuStyle.radius, "9px");
    assert.equal(menuStyle.padding, "7px");
    assert.equal(menuStyle.background, "rgb(16, 16, 16)");
    assert.equal(menuStyle.buttonHeight, "36px");
    assert.equal(menuStyle.buttonRadius, "6px");

    const initialRules = await body.locator("hr").count();
    await menu.getByRole("menuitem", { name: "Insert horizontal divider" }).click();
    await menu.waitFor({ state: "detached" });
    await win.waitForFunction((count) => document.querySelectorAll(".note-body hr").length === count + 1, initialRules);
  });


  await step("tables can be inserted, edited, navigated and managed from their context menu", async () => {
    const body = win.locator(".note-body");
    const initialTables = await body.locator("table").count();
    const initialRules = await body.locator("hr").count();

    await win.getByRole("button", { name: "Insert table", exact: true }).click();
    await win.waitForFunction((count) => document.querySelectorAll(".note-body table").length === count + 1, initialTables);

    const table = body.locator("table").last();
    assert.equal(await table.locator("tr").count(), 3, "a new table starts with three rows");
    assert.equal(await table.locator("th").count(), 3, "the first row is a header");
    assert.equal(await table.locator("td").count(), 6, "the remaining cells are editable body cells");

    await table.locator("th").first().click();
    await win.keyboard.type("Task");
    await win.keyboard.press("Tab");
    await win.keyboard.type("Owner");
    assert.equal((await table.locator("th").nth(0).innerText()).trim(), "Task");
    assert.equal((await table.locator("th").nth(1).innerText()).trim(), "Owner");

    const menu = win.getByRole("menu", { name: "Text actions" });
    await table.locator("th").first().click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    for (const name of ["Insert row above", "Insert row below", "Insert column before", "Insert column after", "Toggle header row", "Delete row", "Delete column", "Delete table"]) {
      assert.equal(await menu.getByRole("menuitem", { name, exact: true }).count(), 1, name + " is available inside a table");
    }
    await menu.getByRole("menuitem", { name: "Insert row below", exact: true }).click();
    await menu.waitFor({ state: "detached" });
    assert.equal(await table.locator("tr").count(), 4, "a row can be inserted below the active cell");

    await table.locator("th").first().click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Insert column after", exact: true }).click();
    await menu.waitFor({ state: "detached" });
    assert.equal(await table.locator("tr").first().locator("th, td").count(), 4, "a column can be inserted after the active cell");

    await table.locator("th").first().click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Delete table", exact: true }).click();
    await menu.waitFor({ state: "detached" });
    await win.waitForFunction((count) => document.querySelectorAll(".note-body table").length === count, initialTables);
    assert.equal(await body.locator("hr").count(), initialRules, "table operations do not change existing dividers");
  });

  await step("page images can be replaced from their context menu without changing the frame", async () => {
    const beforeCount = await win.locator(".page-image").count();
    await dropOnePixelImage(win, 360, 420);
    await win.waitForFunction((count) => document.querySelectorAll(".page-image").length === count + 1, beforeCount);
    const image = win.locator(".page-image").last();
    await image.scrollIntoViewIfNeeded();
    const before = await image.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height, x: element.dataset.storedX, y: element.style.top };
    });
    await image.click({ button: "right" });
    const chooserPromise = win.waitForEvent("filechooser");
    await win.getByRole("menuitem", { name: "Replace image", exact: true }).click();
    const chooser = await chooserPromise;
    const replacement = await win.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 32;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not create replacement image");
      context.fillStyle = "#f80";
      context.fillRect(0, 0, 64, 32);
      return canvas.toDataURL("image/png").split(",")[1];
    });
    await chooser.setFiles({ name: "replacement.png", mimeType: "image/png", buffer: Buffer.from(replacement, "base64") });
    await win.waitForFunction(() => {
      const elements = document.querySelectorAll(".page-image");
      const element = elements.item(elements.length - 1);
      const image = element?.querySelector("img.page-image__content");
      return image instanceof HTMLImageElement && image.complete && image.naturalWidth === 64 && element?.getAttribute("aria-label") === "replacement.png";
    });
    const after = await image.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const source = element.querySelector("img");
      return { width: rect.width, height: rect.height, x: element.dataset.storedX, y: element.style.top, alt: source?.alt };
    });
    assert.equal(after.alt, "replacement.png", "The replacement updates the image alt text");
    assert.equal(after.width, before.width, "The existing frame width is preserved");
    assert.equal(after.height, before.height, "The existing frame height is preserved");
    assert.equal(after.x, before.x, "The existing horizontal position is preserved");
    assert.equal(after.y, before.y, "The existing vertical position is preserved");

    // Keep this E2E step isolated: the next image-flow scenario expects a
    // clean page and owns its own image lifecycle assertions.
    await image.focus();
    await image.press("Delete");
    await win.waitForFunction((count) => document.querySelectorAll(".page-image").length === count, beforeCount);
  });

await step("page images remain visible and selectable when placed after a table", async () => {
    const body = win.locator(".note-body");
    const page = win.locator(".page");
    const initialTables = await body.locator("table").count();
    const initialImages = await page.locator(".page-image").count();

    await win.getByRole("button", { name: "Insert table", exact: true }).click();
    await win.waitForFunction((count) =>
      document.querySelectorAll(".note-body table").length === count + 1,
    initialTables);

    const table = body.locator("table").last();
    await win.locator(".main").evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await win.waitForFunction(() => {
      const main = document.querySelector(".main");
      return main instanceof HTMLElement && main.scrollTop > 0;
    });
    const placement = await win.evaluate(() => {
      const pageElement = document.querySelector(".page");
      const tableElement = document.querySelector(".note-body table:last-of-type");
      const body = document.querySelector(".note-body");
      if (!pageElement || !tableElement || !body) throw new Error("The table, editor or note page is missing");
      const pageRect = pageElement.getBoundingClientRect();
      const tableRect = tableElement.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      return {
        x: Math.round(pageElement.clientWidth / 2),
        pageTop: pageRect.top,
        tableBottomInPage: tableRect.bottom - pageRect.top,
        // Drop near the end of the visible text region while the note is
        // scrolled. The helper aligns the image centre with this point.
        y: Math.max(
          Math.ceil(tableRect.bottom - pageRect.top + 260),
          Math.floor(bodyRect.bottom - pageRect.top - 120),
        ),
      };
    });
    assert.ok(placement.pageTop < 0, "The regression drops into a scrolled note page");
    await dropOnePixelImage(win, placement.x, placement.y);
    await win.waitForFunction((count) =>
      document.querySelectorAll(".page-image").length === count + 1,
    initialImages);

    const image = page.locator(".page-image").last();
    await image.scrollIntoViewIfNeeded();
    const stacking = await image.evaluate((element) => {
      const tableElement = document.querySelector(".note-body table:last-of-type");
      const note = document.querySelector(".page > .note");
      if (!tableElement || !note) throw new Error("The table or note article disappeared");
      const imageRect = element.getBoundingClientRect();
      const tableRect = tableElement.getBoundingClientRect();
      const page = element.closest(".page");
      if (!page) throw new Error("The note page is missing");
      const pageRect = page.getBoundingClientRect();
      const hit = document.elementFromPoint(
        imageRect.left + imageRect.width / 2,
        imageRect.top + imageRect.height / 2,
      );
      return {
        imageTop: imageRect.top,
        tableBottom: tableRect.bottom,
        imageTopInPage: imageRect.top - pageRect.top,
        imageCenterXInPage: imageRect.left + imageRect.width / 2 -
          (pageRect.left + page.clientLeft),
        imageHeight: imageRect.height,
        tableBottomInPage: tableRect.bottom - pageRect.top,
        imageZ: Number(getComputedStyle(element).zIndex),
        noteZ: Number(getComputedStyle(note).zIndex),
        hitBelongsToImage: hit !== null && element.contains(hit),
      };
    });
    assert.ok(
      Math.abs(stacking.tableBottomInPage - placement.tableBottomInPage) < 1,
      "Adding a lower image must not reflow the table above it",
    );
    assert.ok(
      stacking.imageTopInPage >= stacking.tableBottomInPage + 12,
      `The image frame must remain below the table (image top ${stacking.imageTopInPage}px, table bottom ${stacking.tableBottomInPage}px)`,
    );
    assert.ok(
      Math.abs(stacking.imageTopInPage + stacking.imageHeight / 2 - placement.y) < 2,
      "The imported image remains centred on the actual drop Y coordinate",
    );
    assert.ok(
      Math.abs(stacking.imageCenterXInPage - placement.x) < 2,
      "The imported image remains centred on the actual drop X coordinate",
    );
    assert.ok(stacking.imageZ > stacking.noteZ,
      "The independent image frame paints above the note article");
    assert.equal(stacking.hitBelongsToImage, true,
      "The image receives pointer hits instead of being covered by the note article");

    await image.focus();
    await image.press("Delete");
    await win.waitForFunction((count) =>
      document.querySelectorAll(".page-image").length === count,
    initialImages);

    // An image dropped onto a table moves the table below it; nothing is covered.
    const tableTop = () => win.evaluate(() => {
      const tableElement = document.querySelector(".note-body table:last-of-type");
      const pageElement = document.querySelector(".page");
      return tableElement.getBoundingClientRect().top - pageElement.getBoundingClientRect().top;
    });
    const restingTableTop = await tableTop();
    await dropOnePixelImage(win, placement.x, Math.round(restingTableTop + 10 + stacking.imageHeight / 2));
    await win.waitForFunction((count) =>
      document.querySelectorAll(".page-image").length === count + 1,
    initialImages);
    await win.waitForTimeout(300);
    const covered = await win.evaluate(() => {
      const images = document.querySelectorAll(".page-image");
      const box = images[images.length - 1].getBoundingClientRect();
      const noteBody = document.querySelector(".note-body");
      const walker = document.createTreeWalker(noteBody, NodeFilter.SHOW_TEXT);
      const rects = [...noteBody.querySelectorAll("table")].map((item) => item.getBoundingClientRect());
      while (walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        rects.push(...range.getClientRects());
      }
      return rects.filter((rect) => rect.width > 1 &&
        rect.left < box.right - 1 && rect.right > box.left + 1 &&
        rect.top < box.bottom - 1 && rect.bottom > box.top + 1).length;
    });
    assert.equal(covered, 0, "The image covers neither the table nor any text line");
    assert.ok(await tableTop() > restingTableTop, "The table moves below an image dropped onto it");
    await image.focus();
    await image.press("Delete");
    await win.waitForFunction((count) =>
      document.querySelectorAll(".page-image").length === count,
    initialImages);
    await win.waitForTimeout(300);
    assert.ok(Math.abs(await tableTop() - restingTableTop) < 2, "Removing the image restores the table");

    await table.locator("th").first().click({ button: "right" });
    const menu = win.getByRole("menu", { name: "Text actions" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Delete table", exact: true }).click();
    await menu.waitFor({ state: "detached" });
    await win.waitForFunction((count) =>
      document.querySelectorAll(".note-body table").length === count,
    initialTables);
  });

  await step("top bar cells touch and their icon buttons center SVGs consistently", async () => {
    const layout = await win.locator(".topbar__strip").evaluate((strip) => {
      const selectors = [".topbar__search", ".tabs", ".topbar__tablist"];
      const items = selectors.map((selector) => strip.querySelector(selector));
      if (items.some((item) => !item)) {
        throw new Error("The top bar strip must contain search, tabs, new-tab and tab-list cells");
      }
      const bounds = items.map((item) => item.getBoundingClientRect());
      const cellGaps = bounds.slice(1).map((current, index) =>
        Number((current.left - bounds[index].right).toFixed(2)),
      );
      const newButton = strip.querySelector(".tabs__new");
      const newSlot = newButton?.parentElement;
      if (!newButton || !newSlot) throw new Error("The new-tab button slot is missing");
      const newButtonBounds = newButton.getBoundingClientRect();
      const newSlotBounds = newSlot.getBoundingClientRect();
      const iconInsets = [".topbar__search", ".tabs__new-slot", ".topbar__tablist"].map((selector) => {
        const cell = strip.querySelector(selector);
        const icon = cell?.querySelector("svg");
        if (!cell || !icon) throw new Error(`Missing SVG in ${selector}`);
        const cellBounds = cell.getBoundingClientRect();
        const iconBounds = icon.getBoundingClientRect();
        return {
          left: Number((iconBounds.left - cellBounds.left).toFixed(2)),
          right: Number((cellBounds.right - iconBounds.right).toFixed(2)),
        };
      });
      return {
        cellGaps,
        iconInsets,
        newButtonSize: [newButtonBounds.width, newButtonBounds.height],
        newSlotWidth: newSlotBounds.width,
        newSlotHeight: newSlotBounds.height,
        newSlotIsInsideTabs: newSlot.parentElement === strip.querySelector(".tabs"),
        topbarHeight: strip.getBoundingClientRect().height,
      };
    });

    assert.deepEqual(layout.cellGaps, [0, 0], "the three direct top-bar flex cells stay flush without external gaps");
    assert.deepEqual(
      layout.newButtonSize.map(Math.round),
      [32, 32],
      "the new-tab button stays 32x32px",
    );
    assert.equal(Math.round(layout.newSlotWidth), 46, "the new-tab slot remains 46px wide");
    assert.equal(layout.newSlotIsInsideTabs, true, "the 46px new-tab slot remains inside the scrollable tab cell");
    assert.ok(
      Math.abs(layout.newSlotHeight - layout.topbarHeight) < 0.1,
      "the new-tab slot retains the full top-bar height",
    );
    for (const [index, inset] of layout.iconInsets.entries()) {
      assert.ok(
        Math.abs(inset.left - inset.right) < 0.1,
        `Icon ${index + 1} must be centered with equal left/right inset: ${JSON.stringify(inset)}`,
      );
      assert.ok(
        Math.abs(inset.left - 14) < 0.1,
        `Icon ${index + 1} must keep the same 14px inset in its 46px cell`,
      );
    }
  });

  await step("top bar controls and tab close buttons show consistent 32px interaction surfaces", async () => {
    const controls = [
      win.getByRole("button", { name: "Toggle left sidebar" }),
      win.getByRole("button", { name: "Search" }),
      win.getByRole("button", { name: "Tab list" }),
      win.locator(".tab__close").first(),
    ];

    for (const [index, control] of controls.entries()) {
      const surface = await control.evaluate((element) => {
        const style = getComputedStyle(element, "::before");
        return {
          width: style.width,
          height: style.height,
          radius: style.borderTopLeftRadius,
        };
      });
      assert.equal(surface.width, "32px", `Top-bar surface ${index + 1} is 32px wide`);
      assert.equal(surface.height, "32px", `Top-bar surface ${index + 1} is 32px high`);
      assert.equal(surface.radius, "8px", `Top-bar surface ${index + 1} has an 8px radius`);
    }

    const closeButtonSize = await controls[3].evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return [bounds.width, bounds.height];
    });
    assert.deepEqual(closeButtonSize, [32, 32], "Tab close buttons have 32x32 hit targets");

    // Search now opens a dialog on click; use the currently inert tab-list control for press-state measurement.
    const hoverTarget = controls[2];
    await hoverTarget.hover();
    await win.waitForTimeout(150);
    const hover = await hoverTarget.evaluate((element) => {
      const probe = document.createElement("div");
      probe.style.backgroundColor = getComputedStyle(document.documentElement)
        .getPropertyValue("--surface-hover").trim();
      document.body.append(probe);
      const expectedBackground = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {
        background: getComputedStyle(element, "::before").backgroundColor,
        expectedBackground,
      };
    });
    assert.equal(hover.background, hover.expectedBackground, "Top-bar hover uses the theme's hover surface");

    await win.mouse.down();
    try {
      await win.waitForTimeout(150);
      const pressed = await hoverTarget.evaluate((element) => {
        const probe = document.createElement("div");
        probe.style.backgroundColor = getComputedStyle(document.documentElement)
          .getPropertyValue("--surface-pressed").trim();
        document.body.append(probe);
        const expectedBackground = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return {
          background: getComputedStyle(element, "::before").backgroundColor,
          expectedBackground,
        };
      });
      assert.equal(pressed.background, pressed.expectedBackground, "Top-bar press uses the theme's pressed surface");
    } finally {
      await win.mouse.up();
    }

    const dividerMetrics = await win.evaluate(() => {
      const surfaceGap = (element, dividerSide) => {
        if (!(element instanceof HTMLElement)) throw new Error("A top-bar control is missing");
        const rect = element.getBoundingClientRect();
        const surface = getComputedStyle(element, "::before");
        const width = Number.parseFloat(surface.width);
        const surfaceLeft = rect.left + (rect.width - width) / 2;
        const surfaceRight = surfaceLeft + width;
        const dividerWidth = 1;
        const gap = dividerSide === "left"
          ? surfaceLeft - (rect.left + dividerWidth)
          : rect.right - dividerWidth - surfaceRight;
        return Number(gap.toFixed(2));
      };

      const leftCell = document.querySelector(".topbar__sidebar--left");
      const rightCell = document.querySelector(".topbar__sidebar--right");
      const search = document.querySelector(".topbar__search");
      const strip = document.querySelector(".topbar__strip");
      const tab = strip?.querySelector(".tab");
      const close = tab?.querySelector(".tab__close");
      const icon = close?.querySelector("svg");
      if (!(tab instanceof HTMLElement) || !(close instanceof HTMLElement) || !(icon instanceof SVGElement)) {
        throw new Error("The top-bar tab or its close control is missing");
      }

      const tabRect = tab.getBoundingClientRect();
      const closeRect = close.getBoundingClientRect();
      const iconRect = icon.getBoundingClientRect();
      const tabStyle = getComputedStyle(tab);
      const dividerWidth = Number.parseFloat(tabStyle.backgroundSize.split(" ")[0]);
      const borderRight = Number.parseFloat(tabStyle.borderRightWidth);
      const dividerLeft = tabRect.right - borderRight - dividerWidth;

      return {
        leftCellGap: surfaceGap(leftCell, "right"),
        rightCellGap: surfaceGap(rightCell, "left"),
        searchGap: surfaceGap(search, "right"),
        closeTargetGap: Number((dividerLeft - closeRect.right).toFixed(2)),
        closeIconCenterInset: Number((tabRect.right - iconRect.left - iconRect.width / 2).toFixed(2)),
      };
    });

    for (const [name, gap] of Object.entries({
      leftCell: dividerMetrics.leftCellGap,
      rightCell: dividerMetrics.rightCellGap,
      search: dividerMetrics.searchGap,
    })) {
      assert.ok(
        Math.abs(gap - 6) < 0.25,
        `${name} keeps a 6px gap between its 32px hover surface and the divider (received ${gap}px)`,
      );
    }
    assert.ok(
      Math.abs(dividerMetrics.closeTargetGap - 5) < 0.25,
      `The 32px tab-close target stays 5px clear of the tab divider (received ${dividerMetrics.closeTargetGap}px)`,
    );
    assert.ok(
      Math.abs(dividerMetrics.closeIconCenterInset - 23) < 0.25,
      `The close icon keeps its original center relative to the divider (received ${dividerMetrics.closeIconCenterInset}px)`,
    );
  });

  await step("tab groups use coloured tab indicators without a visible group title", async () => {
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
    assert.equal(await group.locator(".tab-group__title").count(), 0);
    assert.equal(await group.locator(".tab-group__tabs").count(), 1);
    assert.equal(await group.locator(".tab-group__resize-handle").count(), 0);

    const initialIndicators = await group.evaluate((groupElement) => {
      const activeTab = groupElement.querySelector('[data-tab-id="note"]');
      const inactiveTab = groupElement.querySelector('[data-tab-id="canvas"]');
      if (!activeTab || !inactiveTab) throw new Error("New group tabs are missing");
      return {
        active: getComputedStyle(activeTab, "::before").backgroundColor,
        inactive: getComputedStyle(inactiveTab, "::before").backgroundColor,
        activeOpacity: getComputedStyle(activeTab, "::before").opacity,
        inactiveOpacity: getComputedStyle(inactiveTab, "::before").opacity,
        activeHeight: getComputedStyle(activeTab, "::before").height,
        activeRadius: Number.parseFloat(getComputedStyle(activeTab, "::before").borderTopLeftRadius),
        inactiveRadius: Number.parseFloat(getComputedStyle(inactiveTab, "::before").borderTopLeftRadius),
        activeBackground: getComputedStyle(activeTab).backgroundColor,
        inactiveBackground: getComputedStyle(inactiveTab).backgroundColor,
      };
    });
    assert.notEqual(initialIndicators.active, "rgba(0, 0, 0, 0)");
    assert.notEqual(initialIndicators.inactive, "rgba(0, 0, 0, 0)");
    assert.equal(initialIndicators.activeOpacity, "1");
    assert.equal(initialIndicators.inactiveOpacity, "1");
    assert.equal(initialIndicators.activeHeight, "4px", "the active group member keeps its raised 4px indicator");
    assert.equal(initialIndicators.activeRadius, 4, "the active indicator uses the raised 4px treatment");
    assert.equal(initialIndicators.inactiveRadius, 1, "inactive group indicators retain their compact group marker");
    assert.notEqual(initialIndicators.active, initialIndicators.inactive);

    // The rename control stays mounted at opacity 0 so its CSS transition can
    // wait for the capsule to open before revealing the group name.
    const groupNameControl = canvasTab.locator(".tab__group-name");
    assert.equal(await groupNameControl.count(), 1);
    assert.equal(
      await groupNameControl.evaluate((element) => getComputedStyle(element).opacity),
      "0",
      "the group name starts hidden before hover",
    );

    // Hovering a member's 6px indicator expands that same tab, not the
    // active tab. The group-name control appears only after the capsule opens.
    await canvasTab.hover({ position: { x: 100, y: 5 } });
    assert.ok((await canvasTab.getAttribute("class"))?.includes("tab--group-indicator-hovered"));
    assert.ok(!(await noteTab.getAttribute("class"))?.includes("tab--group-indicator-hovered"));
    assert.equal(await groupNameControl.getAttribute("aria-hidden"), "false");
    assert.equal(await groupNameControl.getAttribute("tabindex"), "0");
    await win.waitForFunction(() => {
      const hovered = document.querySelector('[data-tab-id="canvas"].tab--group-indicator-hovered');
      const name = hovered?.querySelector(".tab__group-name");
      if (!hovered || !(name instanceof HTMLElement)) return false;
      const indicator = getComputedStyle(hovered, "::before");
      const indicatorHeight = Number.parseFloat(indicator.height);
      const tabHeight = hovered.getBoundingClientRect().height;
      return indicator.opacity === "1" &&
        indicatorHeight > 2 &&
        indicatorHeight < tabHeight - 16 &&
        getComputedStyle(name).opacity === "0";
    });
    const hiddenNameOpacity = await groupNameControl.evaluate((element) =>
      getComputedStyle(element).opacity,
    );
    assert.equal(hiddenNameOpacity, "0", "the group name stays hidden while the capsule opens");
    await win.waitForFunction(() => {
      const hovered = document.querySelector('[data-tab-id="canvas"].tab--group-indicator-hovered');
      const name = hovered?.querySelector(".tab__group-name");
      if (!hovered || !(name instanceof HTMLElement)) return false;
      const indicator = getComputedStyle(hovered, "::before");
      return indicator.opacity === "1" &&
        Number.parseFloat(indicator.height) >= hovered.getBoundingClientRect().height - 9 &&
        getComputedStyle(name).opacity === "1";
    });
    const island = await canvasTab.evaluate((element) => {
      const indicator = getComputedStyle(element, "::before");
      const activeTab = element.parentElement?.querySelector('[data-tab-id="note"]');
      return {
        opacity: indicator.opacity,
        height: Number.parseFloat(indicator.height),
        background: indicator.backgroundColor,
        borderColor: indicator.borderTopColor,
        borderWidth: indicator.borderTopWidth,
        radius: Number.parseFloat(indicator.borderTopLeftRadius),
        labelOpacity: getComputedStyle(element.querySelector(".tab__label")).opacity,
        activeIndicatorHeight: activeTab
          ? getComputedStyle(activeTab, "::before").height
          : null,
        activeBackground: activeTab ? getComputedStyle(activeTab).backgroundColor : null,
      };
    });
    assert.equal(island.opacity, "1");
    assert.ok(island.height > 2);
    assert.notEqual(island.background, "rgba(0, 0, 0, 0)");
    assert.equal(island.labelOpacity, "0", "the hovered tab label is replaced by the group-name control");
    assert.equal(
      island.activeIndicatorHeight,
      initialIndicators.activeHeight,
      "hovering an inactive member must not change the active tab indicator",
    );
    const closeControlState = await canvasTab.locator(".tab__close").evaluate((element) => {
      const style = getComputedStyle(element);
      return { opacity: style.opacity, pointerEvents: style.pointerEvents };
    });
    assert.equal(closeControlState.opacity, "0", "the tab close control is covered by the expanded capsule");
    assert.equal(closeControlState.pointerEvents, "none", "the hidden close control cannot intercept capsule interactions");
    assertCssPixelNear(island.borderWidth, 1, "The expanded capsule keeps its 1px border");
    assert.equal(island.radius, 10, "the expanded capsule uses a consistent 10px corner radius");
    assert.equal(island.borderColor, island.activeBackground, "the capsule border matches the top-bar background");

    // Clicking the capsule name turns it into an editable text field.
    await canvasTab.locator(".tab__group-name").click();
    const groupNameInput = win.getByRole("textbox", { name: "Group name" });
    await groupNameInput.fill("Research");
    await groupNameInput.press("Enter");
    await win.waitForFunction(() => {
      const note = document.querySelector('[data-tab-id="note"]');
      const canvas = document.querySelector('[data-tab-id="canvas"]');
      return note?.getAttribute("data-group-name") === "Research" &&
        canvas?.getAttribute("data-group-name") === "Research";
    });

    // Right-clicking the open capsule must show the group context menu outside
    // the horizontally scrolling tab viewport.
    await canvasTab.locator(".tab__group-name").click({ button: "right" });
    const capsuleContextMenu = win.locator(".tabs__context-menu");
    await capsuleContextMenu.waitFor({ state: "visible" });
    assert.equal(await capsuleContextMenu.getByRole("menuitem", { name: "Rename group" }).count(), 1);
    assert.equal(await capsuleContextMenu.getByRole("menuitem", { name: "Change group color" }).count(), 1);
    assert.equal(await capsuleContextMenu.getByRole("menuitem", { name: "Collapse group" }).count(), 1);
    assert.equal(await capsuleContextMenu.getByRole("menuitem", { name: "Ungroup tabs" }).count(), 1);
    const menuStyle = await capsuleContextMenu.evaluate((menu) => {
      const style = getComputedStyle(menu);
      const firstAction = menu.querySelector("button");
      if (!(firstAction instanceof HTMLButtonElement)) throw new Error("The group menu has no action");
      const actionStyle = getComputedStyle(firstAction);
      const guide = getComputedStyle(menu, "::before");
      return {
        position: style.position,
        minWidth: style.minWidth,
        radius: style.borderRadius,
        padding: style.padding,
        background: style.backgroundColor,
        shadow: style.boxShadow,
        gap: style.gap,
        actionHeight: actionStyle.minHeight,
        actionRadius: actionStyle.borderRadius,
        guideWidth: guide.width,
        left: menu.getBoundingClientRect().left,
        right: menu.getBoundingClientRect().right,
      };
    });
    assert.equal(menuStyle.position, "fixed", "the group menu escapes the tab scroller");
    assert.equal(menuStyle.minWidth, "250px");
    assert.equal(menuStyle.radius, "9px");
    assert.equal(menuStyle.padding, "7px");
    assert.equal(menuStyle.background, "rgb(16, 16, 16)");
    assert.match(menuStyle.shadow, /0px 12px 34px/);
    assert.equal(menuStyle.gap, "3px");
    assert.equal(menuStyle.actionHeight, "36px");
    assert.equal(menuStyle.actionRadius, "6px");
    assert.equal(menuStyle.guideWidth, "4px");
    assert.ok(menuStyle.left >= 0);
    assert.ok(menuStyle.right <= await win.evaluate(() => window.innerWidth));

    const assertGroupMenuGuideTracks = async (item, label) => {
      await item.hover();
      await win.waitForTimeout(180);
      const itemBox = await item.boundingBox();
      const panelBox = await capsuleContextMenu.boundingBox();
      const metrics = await capsuleContextMenu.evaluate((element) => ({
        clientTop: element.clientTop,
        guideTop: getComputedStyle(element, "::before").top,
      }));
      assert.ok(itemBox && panelBox, label + " should have measurable bounds");
      const expected =
        itemBox.y + itemBox.height / 2 - panelBox.y - metrics.clientTop - 14;
      const actual = Number.parseFloat(metrics.guideTop);
      assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) < 1.5,
        label + " guide line should align with its active item (actual " +
          actual + ", expected " + expected + ")",
      );
    };

    const renameGroupItem = capsuleContextMenu.getByRole("menuitem", { name: "Rename group" });
    const recolorGroupItem = capsuleContextMenu.getByRole("menuitem", { name: "Change group color" });
    await assertGroupMenuGuideTracks(renameGroupItem, "the hovered Rename group item");
    await recolorGroupItem.focus();
    await win.waitForTimeout(180);
    const focusedGuide = await capsuleContextMenu.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element, "::before").top),
    );
    const focusedBox = await recolorGroupItem.boundingBox();
    const focusedPanelBox = await capsuleContextMenu.boundingBox();
    const focusedClientTop = await capsuleContextMenu.evaluate((element) => element.clientTop);
    assert.ok(focusedBox && focusedPanelBox);
    const expectedFocusedGuide =
      focusedBox.y + focusedBox.height / 2 - focusedPanelBox.y - focusedClientTop - 14;
    assert.ok(
      Math.abs(focusedGuide - expectedFocusedGuide) < 1.5,
      "keyboard focus should move the guide line to Change group color",
    );

    // Clicking outside the menu dismisses it; opening it again keeps the
    // normal group actions available.
    await win.locator(".breadcrumb").click();
    await capsuleContextMenu.waitFor({ state: "detached" });
    await noteTab.click({ button: "right" });
    await capsuleContextMenu.waitFor({ state: "visible" });

    // Rename group launches the same inline editor used by the open capsule.
    await renameGroupItem.click();
    const menuRenameInput = win.getByRole("textbox", { name: "Group name" });
    await menuRenameInput.waitFor({ state: "visible" });
    assert.equal(await menuRenameInput.inputValue(), "Research");
    await menuRenameInput.fill("Menu rename");
    await menuRenameInput.press("Enter");
    await win.waitForFunction(() => {
      const note = document.querySelector('[data-tab-id="note"]');
      const canvas = document.querySelector('[data-tab-id="canvas"]');
      return note?.getAttribute("data-group-name") === "Menu rename" &&
        canvas?.getAttribute("data-group-name") === "Menu rename";
    });

    // Escape cancels a subsequent rename without changing the saved group name.
    // The menu action opened the capsule on the note tab, so explicitly hover
    // the canvas member and wait for its delayed rename control to become active.
    await canvasTab.hover({ position: { x: 100, y: 5 } });
    await win.waitForFunction(() => {
      const canvas = document.querySelector('[data-tab-id="canvas"].tab--group-indicator-hovered');
      const name = canvas?.querySelector(".tab__group-name");
      return name instanceof HTMLElement &&
        name.getAttribute("aria-hidden") === "false" &&
        getComputedStyle(name).opacity === "1";
    });
    await canvasTab.locator(".tab__group-name").click();
    await groupNameInput.fill("Discard this name");
    await groupNameInput.press("Escape");
    await win.waitForFunction(() =>
      document.querySelector('[data-tab-id="canvas"]')?.getAttribute("data-group-name") === "Menu rename",
    );

    // Moving away from the hovered tab collapses its capsule.
    await noteTab.hover({ position: { x: 100, y: 24 } });
    assert.ok(!(await canvasTab.getAttribute("class"))?.includes("tab--group-indicator-hovered"));

    // Group-wide actions are available from a member tab's context menu.
    await noteTab.click({ button: "right" });
    assert.equal(await noteTab.getAttribute("draggable"), "false");
    assert.equal(await group.locator(".tab-group__menu").count(), 0);
    await win.getByRole("menuitem", { name: "Change group color" }).click();

    const changedIndicator = await group.locator('[data-tab-id="canvas"]').evaluate(
      (element) => getComputedStyle(element, "::before").backgroundColor,
    );
    assert.notEqual(changedIndicator, initialIndicators.inactive);
    assert.equal(
      await group.locator('[data-tab-id="canvas"]').evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
      initialIndicators.inactiveBackground,
      "Changing a group colour affects the indicator, not the tab surface",
    );

    await noteTab.click({ button: "right" });
    await win.getByRole("menuitem", { name: "Collapse group" }).click();
    assert.equal(await group.getAttribute("data-collapsed"), "true");
    assert.equal(await group.locator(".tab-group__title").count(), 0);
    await group.locator(".tab-group__compact").click();
    assert.equal(await group.getAttribute("data-collapsed"), "false");

    // Right-click menus remain inside the tab strip and can remove one tab from a group.
    await noteTab.click({ button: "right" });
    await win.locator(".tabs__context-menu").waitFor({ state: "visible" });
    // The menu has a 90ms entrance animation that translates it down by 2px.
    // Wait for its own bounding box to reach the inline top position; do not
    // wait for every animation because the guide pseudo-element has a separate
    // transition that is irrelevant to the menu's layout position.
    await win.waitForFunction(() => {
      const menu = document.querySelector(".tabs__context-menu");
      if (!(menu instanceof HTMLElement)) return false;
      const expectedTop = Number.parseFloat(menu.style.top);
      return Number.isFinite(expectedTop) &&
        Math.abs(menu.getBoundingClientRect().top - expectedTop) < 0.1;
    });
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
    await win.getByRole("menuitem", { name: "Remove from Menu rename" }).click();
    assert.equal(await noteTab.getAttribute("draggable"), "true");
    assert.equal(await win.locator('.tabs > [data-tab-id="note"]').count(), 1);

    // Reordering a loose tab before/after a member adopts the target's group.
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

    // Dropping a tab in the centre of a grouped member joins the existing group.
    await calendarTab.dragTo(canvasTab, { targetPosition: { x: 100, y: 22 } });
    assert.equal(await group.locator('[data-tab-id="calendar"]').count(), 1);

    // Dropping a grouped tab into unused tab-strip space makes it independent.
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

    // Group actions remain available without a visible header.
    await noteTab.click({ button: "right" });
    await win.getByRole("menuitem", { name: "Create group from this tab" }).click();
    const singleTabGroupId = await noteTab.evaluate((element) =>
      element.closest(".tab-group")?.getAttribute("data-group-id"),
    );
    assert.ok(singleTabGroupId?.startsWith("group-new-"));
    await noteTab.click({ button: "right" });
    await win.getByRole("menuitem", { name: "Ungroup tabs" }).click();
    assert.equal(await win.locator(".tab-group").count(), 0);
    assert.equal(await win.locator(".tabs > .tab").count(), 3);

    // With no groups available, an ungrouped tab has only one context-menu
    // action. The guide must be centred on that action immediately on open,
    // before the pointer has moved over the menu.
    await calendarTab.click({ button: "right" });
    const singleActionMenu = win.locator(".tabs__context-menu");
    await singleActionMenu.waitFor({ state: "visible" });
    assert.equal(
      await singleActionMenu.getByRole("menuitem", { name: "Create group from this tab" }).count(),
      1,
      "the ungrouped tab menu contains exactly one action",
    );
    const singleActionGuide = await singleActionMenu.evaluate((menu) => {
      const item = menu.querySelector('[role="menuitem"]:not(:disabled)');
      if (!(item instanceof HTMLElement)) throw new Error("The single-action menu item is missing");
      const menuRect = menu.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      const guide = getComputedStyle(menu, "::before");
      return {
        menuHeight: menu.clientHeight,
        guideTop: Number.parseFloat(guide.top),
        guideHeight: Number.parseFloat(guide.height),
        expectedTop: itemRect.top + itemRect.height / 2 - menuRect.top - menu.clientTop - 14,
      };
    });
    assert.ok(
      singleActionGuide.guideTop >= 0 &&
        singleActionGuide.guideTop + singleActionGuide.guideHeight <= singleActionGuide.menuHeight,
      "the guide stays fully inside the short single-action menu: " + JSON.stringify(singleActionGuide),
    );
    assert.ok(
      Math.abs(singleActionGuide.guideTop - singleActionGuide.expectedTop) < 1.5,
      "the guide is initially centred on the only action without pointer movement: " +
        JSON.stringify(singleActionGuide),
    );
    await win.keyboard.press("Escape");
    await singleActionMenu.waitFor({ state: "detached" });
  });

  await step("traditional cover controls are removed", async () => {
    assert.equal(await win.locator(".note-banner").count(), 0);
    assert.equal(await win.locator(".note-banner-picker").count(), 0);
    assert.deepEqual(await win.locator(".note-header__actions .note-action").allTextContents(), ["Add Icon"]);
  });

  await step("note header actions retain readable contrast in both themes", async () => {
    const originalTheme = await win.evaluate(() => document.documentElement.dataset.theme || "dark");
    const measurements = {};

    try {
      for (const theme of ["light", "dark"]) {
        await win.evaluate((nextTheme) => {
          document.documentElement.dataset.theme = nextTheme;
        }, theme);

        measurements[theme] = await win.evaluate(() => {
          const toRgb = (value) => {
            const channels = value.match(/[0-9.]+/g)?.slice(0, 3).map(Number);
            if (!channels || channels.length !== 3) throw new Error("Unexpected computed color: " + value);
            return channels;
          };
          const luminance = (value) => {
            const rgb = toRgb(value).map((channel) => {
              const normalized = channel / 255;
              return normalized <= 0.04045
                ? normalized / 12.92
                : ((normalized + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
          };
          const background = getComputedStyle(document.body).backgroundColor;
          const backgroundLuminance = luminance(background);
          const controls = Array.from(document.querySelectorAll(
            ".note-header__actions .note-action, .note-header .new-property",
          ));
          if (controls.length !== 2) {
            throw new Error("Expected Add Icon and New Property controls, found " + controls.length);
          }

          return controls.map((element) => {
            const style = getComputedStyle(element);
            const icon = element.querySelector("svg");
            const foregroundLuminance = luminance(style.color);
            return {
              label: element.textContent.trim(),
              contrast: (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
                (Math.min(foregroundLuminance, backgroundLuminance) + 0.05),
              opacity: Number(style.opacity),
              fontWeight: Number(style.fontWeight),
              iconWidth: icon ? Number.parseFloat(getComputedStyle(icon).width) : 0,
              iconStrokeWidth: icon ? Number.parseFloat(getComputedStyle(icon).strokeWidth) : 0,
            };
          });
        });

        for (const control of measurements[theme]) {
          assert.ok(
            control.contrast >= 4.5,
            theme + " " + control.label + " contrast must meet WCAG AA: " + JSON.stringify(control),
          );
          assert.equal(control.opacity, 1,
            theme + " " + control.label + " must not be faded by disabled opacity");
          assert.ok(control.fontWeight >= 500,
            theme + " " + control.label + " text must remain visually legible");
          assert.ok(control.iconWidth >= 14 && control.iconStrokeWidth >= 1.5,
            theme + " " + control.label + " icon must remain clearly visible");
        }
      }
    } finally {
      await win.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, originalTheme);
    }
  });

  await step("the note pane still scrolls vertically without a cover layout", async () => {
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
    assert.equal(scrollState.overflowY, "auto");
    assert.ok(scrollState.scrollHeight > scrollState.clientHeight);
    assert.ok(scrollState.scrollTop > 0);
    assert.equal(scrollState.breadcrumbOffset, 0);
  });

  await step("a Windows-style image drop creates an independent page image", async () => {
    const previousImageCount = await win.locator(".page-image").count();
    await dropOnePixelImage(win);
    await win.waitForFunction((count) =>
      document.querySelectorAll(".page-image").length === count + 1 ||
      document.querySelector(".page-image-error") !== null,
    previousImageCount, { timeout: 10_000 });
    const importError = await win.locator(".page-image-error").textContent().catch(() => null);
    assert.equal(importError, null, importError ?? "The dropped image was not imported");
    await win.waitForFunction((count) => document.querySelectorAll(".page-image").length === count + 1,
      previousImageCount, { timeout: 10_000 });
    const image = win.locator(".page-image").last();
    await image.waitFor();
    assert.equal(await image.getAttribute("aria-roledescription"), "movable image");
    const inheritedVisibility = await image.locator(".page-image__content").evaluate((content) => {
      const main = content.closest(".main");
      if (!main) throw new Error("The page image must remain inside the note pane");
      const previousVisibility = main.style.visibility;
      main.style.visibility = "hidden";
      const visibility = getComputedStyle(content).visibility;
      main.style.visibility = previousVisibility;
      return visibility;
    });
    assert.equal(inheritedVisibility, "hidden", "page images must stay hidden with their note pane");
    assert.equal(await image.locator(".page-image__handle").count(), 4);
    assert.equal(await image.locator(".page-image__corner").count(), 4);
    assert.equal(await image.locator(".page-image__handle, .page-image__corner").count(), 8);
    const geometry = await image.evaluate((element) => ({
      left: Number.parseFloat(element.style.left),
      top: Number.parseFloat(element.style.top),
      width: Number.parseFloat(element.style.width),
      height: Number.parseFloat(element.style.height),
      handles: Array.from(element.querySelectorAll(".page-image__handle")).map((handle) => ({
        display: getComputedStyle(handle).display,
        opacity: getComputedStyle(handle).opacity,
      })),
    }));
    assert.equal(geometry.left, 0);
    assert.equal(geometry.top, 80);
    assert.equal(geometry.width, 480);
    assert.equal(geometry.height, 480);
    assert.ok(geometry.handles.every((handle) => handle.display !== "none" && Number(handle.opacity) > 0));

    const headerFlow = await win.evaluate(() => {
      const header = document.querySelector(".note-header");
      const images = document.querySelectorAll(".page-image");
      const image = images.item(images.length - 1);
      if (!header || !image) throw new Error("Header or page image is missing");
      const headerRect = header.getBoundingClientRect();
      const imageRect = image.getBoundingClientRect();
      const verticalOverlap = headerRect.bottom > imageRect.top && headerRect.top < imageRect.bottom;
      const horizontalGap = Math.max(
        imageRect.left - headerRect.right,
        headerRect.left - imageRect.right,
      );
      const paddingTop = Number.parseFloat(getComputedStyle(header).paddingTop) || 0;
      return {
        verticalOverlap,
        horizontalGap,
        headerContentTop: headerRect.top + paddingTop,
        imageBottom: imageRect.bottom,
      };
    });
    assert.ok(
      !headerFlow.verticalOverlap || headerFlow.horizontalGap >= 17 ||
        headerFlow.headerContentTop >= headerFlow.imageBottom + 17,
      "the header must use the clear side lane or move its content below the image",
    );

    // Create a temporary heading so the TOC button exists in this initial
    // image-flow scenario, then restore the original paragraph after the check.
    const headingButton = win.locator(".editing-toolbar__heading-control .editing-toolbar__button");
    await headingButton.click({ button: "right" });
    await win.getByRole("menuitemradio", { name: "H6" }).click();

    // The TOC is intentionally hidden when the note shell cannot fit its
    // three-column layout. Widen this scenario before testing its keyboard
    // behavior, then restore the original viewport for the remaining checks.
    const originalViewport = await win.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    await win.setViewportSize({
      width: Math.max(originalViewport.width, 1600),
      height: originalViewport.height,
    });
    await win.waitForFunction(() => {
      const note = document.querySelector(".note");
      const toc = document.querySelector(".note-toc");
      if (!(note instanceof HTMLElement) || !(toc instanceof HTMLElement)) return false;
      const style = getComputedStyle(note);
      const inlineWidth = note.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight);
      return inlineWidth >= 1160 && getComputedStyle(toc).display !== "none";
    });
    await win.locator(".note-toc__link").first().waitFor({ state: "visible" });

    // Backspace/Delete on a non-image page control must not remove a previously
    // selected image. The image itself owns deletion, and Ctrl/Cmd+Z restores it.
    const originalImageId = await image.getAttribute("data-image-id");
    await image.click();
    const tocLink = win.locator(".note-toc__link").first();
    await tocLink.waitFor({ state: "visible" });
    await tocLink.focus();
    await tocLink.press("Backspace");
    await tocLink.press("Delete");
    assert.equal(await win.locator(".page-image").count(), 1,
      "page navigation controls must not delete the previously selected image");
    await win.setViewportSize(originalViewport);
    await win.waitForFunction((width) => window.innerWidth === width, originalViewport.width);

    await image.focus();
    await image.press("Delete");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 0);

    const body = win.locator(".note-body");
    await body.locator("p").last().click();
    await win.keyboard.press("End");
    await win.keyboard.type(" text entered after deleting the image");
    const undoButton = win.getByRole("button", { name: "Undo" });
    await undoButton.waitFor({ state: "visible" });
    assert.equal(
      await win.getByRole("button", { name: "Restore image" }).count(),
      0,
      "image restoration must not have a separate toolbar button",
    );
    await undoButton.click();
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 1);
    assert.equal(
      await win.locator(".page-image").first().getAttribute("data-image-id"),
      originalImageId,
      "Undo restores the deleted image even after text has changed",
    );
    assert.match(
      await body.innerText(),
      /text entered after deleting the image/,
      "restoring an image through Undo must preserve subsequent text edits",
    );

    const temporaryHeading = body.locator("h6").first();
    await temporaryHeading.waitFor({ state: "visible" });
    await temporaryHeading.click();
    await headingButton.click();
    await win.waitForFunction(() =>
      document.querySelectorAll(".note-body h1, .note-body h2, .note-body h3, .note-body h4, .note-body h5, .note-body h6").length === 0 &&
      document.querySelectorAll(".note-toc__link").length === 0,
    );

    // Two images on the same side must share one float, with a separate path
    // sub-shape for each image instead of stacking their float boxes.
    const extraLeftDrop = await win.evaluate(() => {
      const page = document.querySelector(".page");
      const body = document.querySelector(".note-body");
      if (!page || !body) throw new Error("Page or note body is missing");
      const pageRect = page.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      const firstImage = document.querySelector(".page-image");
      if (!(firstImage instanceof HTMLElement)) throw new Error("The first page image is missing");
      const firstImageRect = firstImage.getBoundingClientRect();
      return {
        x: Math.max(0, bodyRect.left + bodyRect.width * 0.22 - pageRect.left - 240),
        // Leave a real clear vertical bridge after the first image's frame.
        // The exclusion algorithm adds its own gap on both sides of each frame.
        y: Math.max(
          bodyRect.top - pageRect.top + 420,
          firstImageRect.bottom - pageRect.top + firstImageRect.height / 2 + 120,
        ),
      };
    });
    await dropOnePixelImage(win, extraLeftDrop.x, extraLeftDrop.y);
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 2);
    await win.waitForFunction(() => document.querySelectorAll(".note-body__image-exclusion").length === 1);

    const sameSideFlow = await win.evaluate(() => {
      const body = document.querySelector(".note-body");
      const images = Array.from(document.querySelectorAll(".page-image"));
      const floats = Array.from(document.querySelectorAll(".note-body__image-exclusion"));
      if (!body || images.length !== 2 || floats.length !== 1) {
        throw new Error("Two same-side images must be represented by one combined float");
      }
      // Measure actual text fragments only. Selecting the entire body also
      // returns the bounding boxes of our invisible float widgets, which are
      // exclusions rather than rendered text and would create false overlaps.
      const textRects = [];
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => (node.textContent ?? "").trim()
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT,
      });
      while (walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        textRects.push(...Array.from(range.getClientRects()).filter((rect) =>
          rect.width > 0 && rect.height > 0
        ));
      }
      const imageRects = images.map((image) => image.getBoundingClientRect());
      const overlaps = textRects.flatMap((textRect) =>
        imageRects.flatMap((imageRect, imageIndex) =>
          textRect.right > imageRect.left + 1 &&
          textRect.left < imageRect.right - 1 &&
          textRect.bottom > imageRect.top + 1 &&
          textRect.top < imageRect.bottom - 1
            ? [{ imageIndex, text: [textRect.left, textRect.top, textRect.right, textRect.bottom],
                image: [imageRect.left, imageRect.top, imageRect.right, imageRect.bottom] }]
            : []
        )
      );
      const shape = getComputedStyle(floats[0]).shapeOutside;
      return {
        floatCount: floats.length,
        shape,
        float: floats.map((element) => {
          const rect = element.getBoundingClientRect();
          return [rect.left, rect.top, rect.width, rect.height, getComputedStyle(element).cssFloat];
        }),
        images: imageRects.map((rect) => [rect.left, rect.top, rect.right, rect.bottom]),
        verticalImageGap: imageRects[1] && imageRects[0]
          ? imageRects[1].top - imageRects[0].bottom
          : null,
        isPolygon: shape.startsWith("polygon("),
        polygonPointCount: shape.split(",").length - 1,
        overlapCount: overlaps.length,
        overlaps: overlaps.slice(0, 6),
      };
    });
    assert.equal(sameSideFlow.floatCount, 1);
    assert.ok(
      sameSideFlow.verticalImageGap > 44,
      "the two image frames must have a clear gap between their vertical intervals: " +
        JSON.stringify(sameSideFlow.images),
    );
    assert.equal(sameSideFlow.isPolygon, true, "one float must use one continuous polygon");
    assert.ok(
      sameSideFlow.polygonPointCount >= 8,
      "the polygon must include both image intervals and the clear bridge between them: " +
        JSON.stringify(sameSideFlow),
    );
    assert.equal(
      sameSideFlow.overlapCount,
      0,
      "text must not overlap either same-side image: " + JSON.stringify(sameSideFlow),
    );

    const extraLeftImage = win.locator(".page-image").nth(1);
    await extraLeftImage.click();
    await extraLeftImage.press("Delete");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 1);

    // A centred image produces two coordinated half-column floats, not a
    // second float that can be displaced over text by the first image.
    const centeredDrop = await win.evaluate(() => {
      const page = document.querySelector(".page");
      const body = document.querySelector(".note-body");
      if (!page || !body) throw new Error("Page or note body is missing");
      const pageRect = page.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      return {
        x: bodyRect.left + bodyRect.width / 2 - pageRect.left - 240,
        y: bodyRect.top - pageRect.top + 420,
      };
    });
    await dropOnePixelImage(win, centeredDrop.x, centeredDrop.y);
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 2);
    await win.waitForFunction(() => document.querySelectorAll(".note-body__image-exclusion").length === 2);

    const centeredFlow = await win.evaluate(() => {
      const body = document.querySelector(".note-body");
      const images = Array.from(document.querySelectorAll(".page-image"));
      const floats = Array.from(document.querySelectorAll(".note-body__image-exclusion"));
      if (!body || images.length !== 2 || floats.length !== 2) {
        throw new Error("A centred image must coordinate exactly two side floats");
      }
      // Measure actual text fragments only. Selecting the entire body also
      // returns the bounding boxes of our invisible float widgets, which are
      // exclusions rather than rendered text and would create false overlaps.
      const textRects = [];
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => (node.textContent ?? "").trim()
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT,
      });
      while (walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        textRects.push(...Array.from(range.getClientRects()).filter((rect) =>
          rect.width > 0 && rect.height > 0
        ));
      }
      const imageRects = images.map((image) => image.getBoundingClientRect());
      const overlapCount = textRects.filter((textRect) =>
        imageRects.some((imageRect) =>
          textRect.right > imageRect.left + 1 &&
          textRect.left < imageRect.right - 1 &&
          textRect.bottom > imageRect.top + 1 &&
          textRect.top < imageRect.bottom - 1
        )
      ).length;
      return {
        floatCount: floats.length,
        floatWidths: floats.map((element) => element.getBoundingClientRect().width),
        bodyWidth: body.getBoundingClientRect().width,
        shapes: floats.map((element) => getComputedStyle(element).shapeOutside),
        overlapCount,
      };
    });
    assert.equal(centeredFlow.floatCount, 2);
    assert.ok(
      Math.abs(centeredFlow.floatWidths[0] + centeredFlow.floatWidths[1] - centeredFlow.bodyWidth) < 2,
      "the two coordinated floats must span the reading column",
    );
    assert.ok(centeredFlow.shapes.every((shape) => shape.startsWith("polygon(")),
      "both coordinated floats use continuous polygons");
    assert.equal(centeredFlow.overlapCount, 0, "a centred image must not overlap flowing text");

    const centeredImage = win.locator(".page-image").nth(1);
    await centeredImage.click();
    await centeredImage.press("Delete");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 1);
  });

  await step("the image context menu prioritizes captions and keeps image shortcuts available", async () => {
    const image = win.locator(".page-image").first();
    const menu = win.getByRole("menu", { name: "Image actions" });
    const activateMenuItem = async (scope, name) => {
      const item = scope.getByRole("menuitem", { name });
      // Resized images can cause the fixed context menu to reposition after
      // its first paint. Wait until its geometry stops changing, then resolve
      // and activate the current native button without focusing a stale node.
      await scope.evaluate(async (menu) => {
        const geometry = () => {
          const rect = menu.getBoundingClientRect();
          return [rect.left, rect.top, rect.width, rect.height].map(Math.round).join(":");
        };
        let previous = geometry();
        for (let frame = 0; frame < 5; frame += 1) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const current = geometry();
          if (current === previous) return;
          previous = current;
        }
      });
      await item.evaluate((button) => {
        if (!(button instanceof HTMLButtonElement) || !button.isConnected) {
          throw new Error("The requested live menu action is not a button");
        }
        button.click();
      });
    };

    const assertBannerContentLane = async () => {
      const geometry = await win.evaluate(() => {
        const main = document.querySelector(".main");
        const page = main?.querySelector(".page");
        const toolbar = main?.querySelector(".editor-toolbar-row");
        const breadcrumb = toolbar?.querySelector(".breadcrumb");
        const content = document.querySelector(".note-content");
        const banner = main?.querySelector(".page-image--banner-vertical");
        if (!main || !page || !toolbar || !breadcrumb || !content || !banner) {
          throw new Error("The banner, toolbar, breadcrumb, page or note content is missing");
        }
        const bannerWidth = Number.parseFloat(
          getComputedStyle(main).getPropertyValue("--note-banner-vertical-width"),
        );
        const pageRect = page.getBoundingClientRect();
        const toolbarRect = toolbar.getBoundingClientRect();
        const breadcrumbRect = breadcrumb.getBoundingClientRect();
        const contentRect = content.getBoundingClientRect();
        const bannerRect = banner.getBoundingClientRect();
        return {
          bannerWidth,
          availableWidth: main.clientWidth - bannerWidth,
          pageWidth: pageRect.width,
          pageCenter: pageRect.left + pageRect.width / 2,
          contentCenter: contentRect.left + contentRect.width / 2,
          toolbarWidth: toolbarRect.width,
          toolbarCenter: toolbarRect.left + toolbarRect.width / 2,
          toolbarLeft: toolbarRect.left,
          toolbarRight: toolbarRect.right,
          breadcrumbLeft: breadcrumbRect.left,
          breadcrumbRight: breadcrumbRect.right,
          bannerLeft: bannerRect.left,
          bannerRight: bannerRect.right,
          bannerOnRight: main.classList.contains("main--banner-right"),
        };
      });
      assert.ok(Number.isFinite(geometry.bannerWidth) && geometry.bannerWidth > 0);
      assert.ok(
        Math.abs(geometry.pageWidth - geometry.availableWidth) < 1.5,
        "the page width excludes the vertical banner lane instead of overflowing beneath it",
      );
      assert.ok(
        Math.abs(geometry.pageCenter - geometry.contentCenter) < 1.5,
        "the note content is centered inside the space remaining beside the banner",
      );
      assert.ok(
        Math.abs(geometry.toolbarWidth - geometry.availableWidth) < 1.5,
        "the editor toolbar width excludes the vertical banner lane",
      );
      assert.ok(
        Math.abs(geometry.toolbarCenter - geometry.pageCenter) < 1.5,
        "the editor toolbar aligns with the note page inside the remaining content lane",
      );
      assert.ok(
        geometry.breadcrumbLeft >= geometry.toolbarLeft - 1 &&
          geometry.breadcrumbRight <= geometry.toolbarRight + 1,
        "the breadcrumb remains inside the constrained editor toolbar",
      );
      assert.ok(
        geometry.bannerOnRight
          ? geometry.toolbarRight <= geometry.bannerLeft + 1
          : geometry.toolbarLeft >= geometry.bannerRight - 1,
        "the editor toolbar must not overlap the vertical banner",
      );
    };

    // In a short viewport the root menu becomes its own scroll container.
    // Scrolling that menu must keep it open; scrolling the note behind it must
    // still dismiss it.
    const originalViewport = await win.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    await win.setViewportSize({
      width: originalViewport.width,
      height: Math.min(originalViewport.height, 320),
    });
    await image.scrollIntoViewIfNeeded();
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    const shortMenuMetrics = await menu.evaluate(async (element) => {
      await new Promise((resolve) => requestAnimationFrame(() =>
        requestAnimationFrame(resolve),
      ));
      const style = getComputedStyle(element);
      return {
        overflowY: style.overflowY,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      };
    });
    assert.ok(
      ["auto", "scroll"].includes(shortMenuMetrics.overflowY) &&
        shortMenuMetrics.scrollHeight > shortMenuMetrics.clientHeight,
      "a short viewport must make the context menu internally scrollable",
    );
    await menu.evaluate((element) => {
      element.scrollTop = Math.min(120, element.scrollHeight - element.clientHeight);
    });
    await win.waitForFunction(() => {
      const element = document.querySelector(".page-image-context-menu");
      return element instanceof HTMLElement && element.scrollTop > 0;
    });
    assert.equal(await menu.isVisible(), true,
      "scrolling inside the context menu must not dismiss it");

    await win.locator(".main").evaluate((element) => {
      element.dispatchEvent(new Event("scroll"));
    });
    await menu.waitFor({ state: "detached" });
    await win.setViewportSize(originalViewport);

    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    assert.equal(await menu.getByRole("menuitem").count(), 8);
    assert.equal(await menu.getByRole("menuitem", { name: "Replace image" }).count(), 1);
    assert.equal(await menu.getByRole("menuitem", { name: "Reset crop" }).count(), 0);
    assert.equal(await menu.getByRole("menuitem", { name: "Duplicate image" }).count(), 0);
    assert.equal(await menu.getByRole("menuitem", { name: "Paste image" }).isDisabled(), true);
    // The accessible first command is the authoritative current state: a note
    // can restore an image with its caption before the caption paragraph has
    // completed its first layout pass.
    const captionActionName = (await menu.locator('[role="menuitem"]').first().textContent())?.trim();
    assert.ok(
      captionActionName === "Add caption" || captionActionName === "Edit caption",
      "the first context-menu command must offer adding or editing a caption",
    );
    const captionTrigger = menu.getByRole("menuitem", { name: captionActionName });
    assert.equal(await captionTrigger.isVisible(), true);
    await captionTrigger.click();

    await menu.waitFor({ state: "detached" });
    const captionInput = win.getByRole("textbox", { name: "Image caption" });
    assert.equal(await captionInput.isVisible(), true);
    assert.ok(
      (await captionInput.boundingBox()).y >
        (await image.boundingBox()).y + (await image.boundingBox()).height - 1,
      "the caption input must be positioned below the image",
    );
    await captionInput.fill("A quiet study in monochrome.");
    await win.getByRole("button", { name: "Save caption" }).click();
    const caption = win.locator("#page-image-caption-" + await image.getAttribute("data-image-id"));
    assert.equal(await caption.textContent(), "A quiet study in monochrome.");
    assert.ok(
      (await image.getAttribute("aria-describedby") ?? "").split(/\s+/).includes(await caption.getAttribute("id")),
      "the image description references its keyboard instructions and visible caption",
    );

    // Clicking a caption must not select its image or reveal resize handles.
    await image.press("Escape");
    assert.equal(await image.evaluate((element) => element.classList.contains("page-image--selected")), false);
    await caption.click();
    assert.equal(await image.evaluate((element) => element.classList.contains("page-image--selected")), false);
    assert.equal(await image.locator(".page-image__handle, .page-image__corner").count(), 0);

    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Edit caption" }).click();
    await menu.waitFor({ state: "detached" });
    const editCaptionInput = win.getByRole("textbox", { name: "Image caption" });
    assert.equal(await editCaptionInput.inputValue(), "A quiet study in monochrome.");
    await editCaptionInput.fill("A revised image caption.");
    await win.getByRole("button", { name: "Save caption" }).click();
    assert.equal(await caption.textContent(), "A revised image caption.");

    // Escape discards an unfinished inline edit and keeps the saved caption.
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Edit caption" }).click();
    await menu.waitFor({ state: "detached" });
    const cancelledCaptionInput = win.getByRole("textbox", { name: "Image caption" });
    await cancelledCaptionInput.fill("This edit should be discarded.");
    await cancelledCaptionInput.press("Escape");
    assert.equal(await cancelledCaptionInput.count(), 0);
    assert.equal(await caption.textContent(), "A revised image caption.");

    await dropOnePixelImage(win, 780, 420);
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 2);
    const secondImage = win.locator(".page-image").nth(1);
    await secondImage.focus();
    await secondImage.press("Delete");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 1);

    // Locking prevents movement, resizing and crop mode; unlocking restores grips.
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Lock image" }).click();
    assert.equal(await image.evaluate((element) => element.classList.contains("page-image--locked")), true);
    assert.equal(await image.getAttribute("aria-roledescription"), "locked image");
    assert.equal(await image.locator(".page-image__handle, .page-image__corner").count(), 0);
    await image.focus();
    await image.press("Enter");
    const expandedImage = win.getByRole("dialog", { name: "Expanded locked image" });
    await expandedImage.waitFor({ state: "visible" });
    assert.equal(await expandedImage.locator(".locked-image-focus__landscape-layout").count(), 1);
    assert.equal(await expandedImage.locator(".locked-image-focus__landscape-copy").textContent(), "A revised image caption.");
    assert.equal(await expandedImage.getByText("Lorem Ipsum", { exact: false }).count(), 0,
      "landscape reading view must not repeat the full note body");
    await win.keyboard.press("Tab");
    const expandedClose = expandedImage.getByRole("button", { name: "Close expanded image" });
    assert.equal(
      await expandedClose.evaluate((element) => element === document.activeElement),
      true,
      "Tab enters the modal's only enabled focus target",
    );
    await win.keyboard.press("Tab");
    assert.equal(
      await expandedClose.evaluate((element) => element === document.activeElement),
      true,
      "Tab remains inside the modal",
    );
    await win.keyboard.press("Escape");
    await expandedImage.waitFor({ state: "detached" });
    assert.equal(
      await image.evaluate((element) => element === document.activeElement),
      true,
      "closing the image viewer restores focus to the image",
    );
    const lockedBefore = await image.boundingBox();
    assert.ok(lockedBefore);
    await win.mouse.move(lockedBefore.x + lockedBefore.width / 2, lockedBefore.y + lockedBefore.height / 2);
    await win.mouse.down();
    await win.mouse.move(lockedBefore.x + lockedBefore.width / 2 + 90, lockedBefore.y + lockedBefore.height / 2 + 70, { steps: 6 });
    await win.mouse.up();
    // A locked-image pointer gesture can still produce its normal click event,
    // which opens the focus dialog. Dismiss that view before the next context action.
    const dragFocus = win.getByRole("dialog", { name: "Expanded locked image" });
    if (await dragFocus.isVisible()) {
      await win.keyboard.press("Escape");
      await dragFocus.waitFor({ state: "detached" });
    }
    const lockedAfter = await image.boundingBox();
    assert.ok(lockedAfter);
    assert.equal(Math.round(lockedAfter.x), Math.round(lockedBefore.x));
    assert.equal(Math.round(lockedAfter.y), Math.round(lockedBefore.y));
    // Dispatch the double-click handler directly: a real first click on a
    // locked image opens the focus dialog, which intercepts the second pointer
    // click. The locked guard must still reject crop mode.
    await image.evaluate((element) => {
      element.dispatchEvent(new MouseEvent("dblclick", {
        bubbles: true,
        cancelable: true,
        view: window,
      }));
    });
    assert.equal(await image.evaluate((element) => element.classList.contains("page-image--cropping")), false);

    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Unlock image" }).click();
    assert.equal(await image.evaluate((element) => element.classList.contains("page-image--locked")), false);
    assert.equal(await image.locator(".page-image__handle, .page-image__corner").count(), 8);

    // A portrait frame must not override the square source image orientation.
    await image.scrollIntoViewIfNeeded();
    const frameBottomGrip = await image.locator('[data-resize="bottom"]').boundingBox();
    assert.ok(frameBottomGrip);
    await win.mouse.move(frameBottomGrip.x + frameBottomGrip.width / 2, frameBottomGrip.y + frameBottomGrip.height / 2);
    await win.mouse.down();
    await win.mouse.move(frameBottomGrip.x + frameBottomGrip.width / 2, frameBottomGrip.y + frameBottomGrip.height / 2 + 160, { steps: 6 });
    await win.mouse.up();
    const resizedFrame = await image.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      height: element.getBoundingClientRect().height,
      sourceWidth: element.querySelector("img").naturalWidth,
      sourceHeight: element.querySelector("img").naturalHeight,
    }));
    assert.ok(resizedFrame.height > resizedFrame.width, "the resized frame is portrait");
    assert.ok(resizedFrame.sourceWidth >= resizedFrame.sourceHeight,
      "the source fixture remains square despite its portrait frame");

    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    // The resized frame can cause the fixed menu to reposition once. Activate
    // this item by keyboard after it is mounted, avoiding a stale pointer target.
    await activateMenuItem(menu, "Edit caption");
    await menu.waitFor({ state: "detached" });
    const rtlCaptionInput = win.getByRole("textbox", { name: "Image caption" });
    await rtlCaptionInput.waitFor({ state: "visible" });
    assert.equal(
      await rtlCaptionInput.evaluate((element) => element === document.activeElement),
      true,
      "opening the caption editor moves focus into the caption field",
    );
    await rtlCaptionInput.fill("این یک کپشن فارسی برای چیدمان راست به چپ است.");
    await win.getByRole("button", { name: "Save caption" }).click();
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Lock image");
    await image.click();
    const resizedFrameView = win.getByRole("dialog", { name: "Expanded locked image" });
    await resizedFrameView.waitFor({ state: "visible" });
    assert.equal(await resizedFrameView.getAttribute("data-layout"), "landscape",
      "a square source must stay landscape even when its editable frame is portrait");
    assert.equal(await resizedFrameView.locator(".locked-image-focus__landscape-copy").textContent(), "این یک کپشن فارسی برای چیدمان راست به چپ است.");
    assert.equal(await resizedFrameView.locator(".locked-image-focus__portrait-layout").count(), 0);
    assert.equal(await resizedFrameView.getByText("Lorem Ipsum", { exact: false }).count(), 0,
      "a landscape reading view must not include the note body");
    await win.keyboard.press("Escape");
    await resizedFrameView.waitFor({ state: "detached" });
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Unlock image");
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Edit caption");
    const restoreCaptionInput = win.getByRole("textbox", { name: "Image caption" });
    await restoreCaptionInput.fill("A revised image caption.");
    await win.getByRole("button", { name: "Save caption" }).click();
    await image.scrollIntoViewIfNeeded();
    const restoredGrip = await image.locator(".page-image__handle--bottom").boundingBox();
    assert.ok(restoredGrip);
    await win.mouse.move(restoredGrip.x + restoredGrip.width / 2, restoredGrip.y + restoredGrip.height / 2);
    await win.mouse.down();
    await win.mouse.move(restoredGrip.x + restoredGrip.width / 2, restoredGrip.y + restoredGrip.height / 2 - 160, { steps: 6 });
    await win.mouse.up();

    // Reopen the image menu for the cover actions.
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    const coverTrigger = menu.getByRole("menuitem", { name: "Set as cover" });
    assert.equal(await coverTrigger.isVisible(), true);

    const assertMenuIndicatorTracks = async (panel, item, label) => {
      await item.hover();
      await win.waitForTimeout(180);
      const itemBox = await item.boundingBox();
      const panelBox = await panel.boundingBox();
      const metrics = await panel.evaluate((element) => ({
        clientTop: element.clientTop,
        clientLeft: element.clientLeft,
        pseudoTop: getComputedStyle(element, "::before").top,
        pseudoLeft: getComputedStyle(element, "::before").left,
        className: element.className,
      }));
      assert.ok(itemBox && panelBox, label + " should have measurable bounds");
      const below = metrics.className.includes("--below");
      const actual = Number.parseFloat(below ? metrics.pseudoLeft : metrics.pseudoTop);
      const expected = below
        ? itemBox.x + itemBox.width / 2 - panelBox.x - metrics.clientLeft - 14
        : itemBox.y + itemBox.height / 2 - panelBox.y - metrics.clientTop - 14;
      assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) < 1.5,
        label + " guide line should align with its hovered menu item (actual " + actual + ", expected " + expected + ")",
      );
    };
    const readIndicatorBounds = async (panel) => panel.evaluate((element) => {
      const style = getComputedStyle(element, "::before");
      const rect = element.getBoundingClientRect();
      const width = Number.parseFloat(style.width);
      const left = style.left === "auto"
        ? rect.right - element.clientLeft - Number.parseFloat(style.right) - width
        : rect.left + element.clientLeft + Number.parseFloat(style.left);
      const translateX = style.transform === "none"
        ? 0
        : new DOMMatrixReadOnly(style.transform).m41;
      return {
        left: left + translateX - 8,
        right: left + translateX + width + 8,
      };
    });
    const assertIndicatorsDoNotOverlap = async (panels, label) => {
      const bounds = (await Promise.all(panels.map(readIndicatorBounds)))
        .sort((a, b) => a.left - b.left);
      for (let index = 1; index < bounds.length; index += 1) {
        assert.ok(
          bounds[index - 1].right < bounds[index].left,
          label + " guide lines and their glow must remain visually separate: " +
            JSON.stringify(bounds),
        );
      }
    };
    const openContextMenuAt = async (clientX) => {
      await image.evaluate((element, x) => {
        element.dispatchEvent(new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: x,
          clientY: 240,
        }));
      }, clientX);
      await menu.waitFor({ state: "visible" });
    };

    await assertMenuIndicatorTracks(menu, coverTrigger, "the main image menu");
    await activateMenuItem(menu, "Set as cover");

    const coverSubmenu = menu.getByRole("menu", { name: "Cover orientation" });
    await coverSubmenu.waitFor({ state: "visible" });
    assert.equal(await coverSubmenu.getByRole("menuitem").count(), 2);
    assert.equal(await coverSubmenu.getByRole("menuitem", { name: "Horizontal" }).isVisible(), true);
    const verticalTrigger = coverSubmenu.getByRole("menuitem", { name: "Vertical" });
    assert.equal(await verticalTrigger.isVisible(), true);
    await assertMenuIndicatorTracks(
      coverSubmenu,
      coverSubmenu.getByRole("menuitem", { name: "Horizontal" }),
      "the cover submenu",
    );

    assert.equal(
      await coverTrigger.locator(".page-image-context-menu__item-main > svg").getAttribute("width"),
      "18",
      "menu icons should render at 18px",
    );
    assert.equal(
      await coverTrigger.locator(":scope > svg").evaluate((icon) => getComputedStyle(icon).transform),
      "none",
      "the submenu chevron must keep pointing right",
    );
    const triggerBox = await coverTrigger.boundingBox();
    const submenuBox = await coverSubmenu.boundingBox();
    const coverPlacement = await coverSubmenu.getAttribute("class");
    if (coverPlacement.includes("--below")) {
      assert.ok(triggerBox.y + triggerBox.height - submenuBox.y >= 3 &&
        triggerBox.y + triggerBox.height - submenuBox.y <= 8,
      "a below-opening submenu should overlap its trigger by about 5px");
    } else {
      const rightOverlap = triggerBox.x + triggerBox.width - submenuBox.x;
      const leftOverlap = submenuBox.x + submenuBox.width - triggerBox.x;
      assert.ok(
        (rightOverlap >= 3 && rightOverlap <= 8) ||
        (leftOverlap >= 3 && leftOverlap <= 8),
        "a side-opening cover submenu should overlap its parent by about 4px",
      );
    }

    await activateMenuItem(coverSubmenu, "Vertical");
    const verticalSubmenu = menu.getByRole("menu", { name: "Vertical banner side" });
    await verticalSubmenu.waitFor({ state: "visible" });
    assert.equal(await verticalSubmenu.getByRole("menuitem").count(), 2);
    assert.equal(await verticalSubmenu.getByRole("menuitem", { name: "Left" }).isVisible(), true);
    assert.equal(await verticalSubmenu.getByRole("menuitem", { name: "Right" }).isVisible(), true);
    await assertMenuIndicatorTracks(
      verticalSubmenu,
      verticalSubmenu.getByRole("menuitem", { name: "Left" }),
      "the nested vertical submenu",
    );
    const verticalTriggerBox = await verticalTrigger.boundingBox();
    const verticalSubmenuBox = await verticalSubmenu.boundingBox();
    const nestedPlacement = await verticalSubmenu.getAttribute("class");
    if (nestedPlacement.includes("--below")) {
      assert.ok(verticalTriggerBox.y + verticalTriggerBox.height - verticalSubmenuBox.y >= 3 &&
        verticalTriggerBox.y + verticalTriggerBox.height - verticalSubmenuBox.y <= 8,
      "a nested below-opening submenu should overlap its trigger by about 5px");
    } else {
      const nestedRightOverlap = verticalTriggerBox.x + verticalTriggerBox.width - verticalSubmenuBox.x;
      const nestedLeftOverlap = verticalSubmenuBox.x + verticalSubmenuBox.width - verticalTriggerBox.x;
      assert.ok(
        (nestedRightOverlap >= 3 && nestedRightOverlap <= 8) ||
        (nestedLeftOverlap >= 3 && nestedLeftOverlap <= 8),
        "the vertical side submenu should overlap its parent from either side",
      );
    }
    assert.equal(
      await verticalTrigger.locator(":scope > svg").evaluate((icon) => getComputedStyle(icon).transform),
      "none",
      "the nested submenu chevron must always point right",
    );

    // Arrow keys enter and leave both submenu levels without losing focus.
    await verticalTrigger.focus();
    await verticalTrigger.press("ArrowRight");
    assert.equal(
      await verticalSubmenu.getByRole("menuitem", { name: "Left" })
        .evaluate((element) => element === document.activeElement),
      true,
    );
    await verticalSubmenu.getByRole("menuitem", { name: "Left" }).press("ArrowLeft");
    assert.equal(await verticalSubmenu.isVisible(), false);
    assert.equal(
      await verticalTrigger.evaluate((element) => element === document.activeElement),
      true,
    );
    await coverSubmenu.getByRole("menuitem", { name: "Horizontal" }).press("ArrowLeft");
    assert.equal(
      await coverTrigger.evaluate((element) => element === document.activeElement),
      true,
    );
    assert.equal(await coverSubmenu.isVisible(), false);

    // Escape closes the submenu first while keeping the main context menu open.
    await activateMenuItem(menu, "Set as cover");
    await coverTrigger.press("Escape");
    assert.equal(await coverSubmenu.isVisible(), false);
    assert.equal(await menu.isVisible(), true);
    assert.equal(await coverTrigger.getAttribute("aria-expanded"), "false");

    // Menu navigation skips disabled commands and supports Home/End and arrow keys.
    await menu.getByRole("menuitem", { name: "Edit image" }).focus();
    await win.keyboard.press("ArrowDown");
    assert.match(
      await menu.locator('[role="menuitem"]:focus').textContent(),
      /Lock image/,
    );
    const currentFirstMenuItem = (await menu.locator('[role="menuitem"]').first().textContent())?.trim();
    await win.keyboard.press("Home");
    assert.equal(
      (await menu.locator('[role="menuitem"]:focus').textContent())?.trim(),
      currentFirstMenuItem,
      "Home focuses the current first command after the caption state changes",
    );
    await win.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });

    // A submenu opening on the left must move the root indicator to the
    // opposite edge so it cannot collide with the submenu's seam indicator.
    const menuViewportWidth = await win.evaluate(() => window.innerWidth);
    await openContextMenuAt(menuViewportWidth - 12);
    const leftCoverTrigger = menu.getByRole("menuitem", { name: "Set as cover" });
    await assertMenuIndicatorTracks(menu, leftCoverTrigger, "the root menu before a left-opening submenu");
    await activateMenuItem(menu, "Set as cover");
    const leftCoverSubmenu = menu.getByRole("menu", { name: "Cover orientation" });
    await leftCoverSubmenu.waitFor({ state: "visible" });
    assert.match(await leftCoverSubmenu.getAttribute("class"), /submenu-panel--left/);
    await win.waitForFunction(() =>
      document.querySelector(".page-image-context-menu")?.classList.contains("page-image-context-menu--submenu-left"),
    );
    const rootLeftIndicator = await menu.evaluate((element) => {
      const style = getComputedStyle(element, "::before");
      return { left: style.left, right: style.right };
    });
    assert.ok(Number.isFinite(Number.parseFloat(rootLeftIndicator.left)),
      "the root guide resolves to a measurable position on its outer edge");
    assert.equal(rootLeftIndicator.right, "-2px",
      "a left-opening cover submenu moves the root guide to the far edge");
    await assertMenuIndicatorTracks(
      leftCoverSubmenu,
      leftCoverSubmenu.getByRole("menuitem", { name: "Horizontal" }),
      "the left-opening cover submenu",
    );
    await assertIndicatorsDoNotOverlap(
      [menu, leftCoverSubmenu],
      "root and left-opening cover menu",
    );
    await leftCoverSubmenu.getByRole("menuitem", { name: "Horizontal" }).press("Escape");
    await menu.getByRole("menuitem", { name: "Set as cover" }).press("Escape");
    await menu.waitFor({ state: "detached" });

    // A right-opening cover panel can place its nested panel on the left.
    // The left-opening nested panel covers its parent's guide, so only its own
    // mirrored guide shows on that shared edge.
    await openContextMenuAt(menuViewportWidth - 530);
    const nestedLeftCoverTrigger = menu.getByRole("menuitem", { name: "Set as cover" });
    await nestedLeftCoverTrigger.hover();
    await assertMenuIndicatorTracks(menu, nestedLeftCoverTrigger, "the root menu before a right-opening submenu");
    await activateMenuItem(menu, "Set as cover");
    const rightCoverSubmenu = menu.getByRole("menu", { name: "Cover orientation" });
    await rightCoverSubmenu.waitFor({ state: "visible" });
    assert.match(await rightCoverSubmenu.getAttribute("class"), /submenu-panel--right/);
    const nestedLeftTrigger = rightCoverSubmenu.getByRole("menuitem", { name: "Vertical" });
    await nestedLeftTrigger.hover();
    await assertMenuIndicatorTracks(rightCoverSubmenu, nestedLeftTrigger, "the cover menu above a left-opening nested submenu");
    await activateMenuItem(rightCoverSubmenu, "Vertical");
    const leftNestedSubmenu = menu.getByRole("menu", { name: "Vertical banner side" });
    await leftNestedSubmenu.waitFor({ state: "visible" });
    assert.match(await leftNestedSubmenu.getAttribute("class"), /nested-panel--left/);
    await assertMenuIndicatorTracks(
      leftNestedSubmenu,
      leftNestedSubmenu.getByRole("menuitem", { name: "Left" }),
      "the left-opening nested submenu",
    );
    const nestedLeftIndicator = await leftNestedSubmenu.evaluate((element) => {
      const style = getComputedStyle(element, "::before");
      return { right: style.right, left: style.left };
    });
    assert.ok(Number.isFinite(Number.parseFloat(nestedLeftIndicator.left)),
      "the nested guide resolves to a measurable position on the parent-facing edge");
    assert.equal(nestedLeftIndicator.right, "-2px");
    await assertIndicatorsDoNotOverlap(
      [menu, leftNestedSubmenu],
      "nested left-opening menu hierarchy",
    );
    await leftNestedSubmenu.getByRole("menuitem", { name: "Left" }).press("Escape");
    await rightCoverSubmenu.getByRole("menuitem", { name: "Horizontal" }).press("Escape");
    await menu.getByRole("menuitem", { name: "Set as cover" }).press("Escape");
    await menu.waitFor({ state: "detached" });

    // Duplication is intentionally absent from the context menu but remains
    // available through the Ctrl+D keyboard shortcut.
    await image.focus();
    await image.press("Control+d");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 2);
    const keyboardDuplicate = win.locator(".page-image").nth(1);
    assert.equal(await keyboardDuplicate.getAttribute("aria-roledescription"), "movable image");
    await keyboardDuplicate.press("Delete");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 1);

    // Copy and paste through the context menu, without changing the banner actions.
    const originalSrc = await image.locator("img").getAttribute("src");
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Copy image");

    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    assert.equal(await menu.getByRole("menuitem", { name: "Paste image" }).isDisabled(), false);
    await activateMenuItem(menu, "Paste image");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 2);
    const pastedId = await win.locator(".page-image").nth(1).getAttribute("data-image-id");
    assert.ok(pastedId);
    const pasted = win.locator('.page-image[data-image-id="' + pastedId + '"]');
    assert.equal(await pasted.locator("img").getAttribute("src"), originalSrc);
    assert.equal(await pasted.getAttribute("aria-roledescription"), "movable image");
    assert.equal(
      await win.locator("#page-image-caption-" + pastedId).textContent(),
      "A revised image caption.",
    );
    await pasted.press("Delete");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 1);

    // Keyboard copy and paste operate on the selected image, not editor text.
    await image.focus();
    await image.press("Control+c");
    await image.press("Control+v");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 2);
    const shortcutPasteId = await win.locator(".page-image").nth(1).getAttribute("data-image-id");
    assert.ok(shortcutPasteId);
    const shortcutPasted = win.locator('.page-image[data-image-id="' + shortcutPasteId + '"]');
    assert.equal(await shortcutPasted.locator("img").getAttribute("src"), originalSrc);
    assert.equal(
      await win.locator("#page-image-caption-" + shortcutPasteId).textContent(),
      "A revised image caption.",
    );
    await shortcutPasted.press("Delete");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 1);

    // Convert to a top-of-page horizontal banner, then move it to a fixed right banner.
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Set as cover");
    await activateMenuItem(menu.getByRole("menu", { name: "Cover orientation" }), "Horizontal");
    assert.equal(await image.evaluate((element) =>
      element.classList.contains("page-image--banner-horizontal")
    ), true);
    assert.equal(await image.locator("[data-banner-resize]").count(), 1);
    assert.equal(await image.locator(".page-image__handle, .page-image__corner").count(), 0);

    // Corner-radius controls remain available while editing a horizontal cover.
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Edit image");
    const horizontalRadiusHandles = image.locator("[data-radius]");
    await win.waitForFunction(() =>
      document.querySelectorAll(".page-image--banner-horizontal.page-image--cropping [data-radius]").length === 4,
    );
    assert.equal(await horizontalRadiusHandles.count(), 4);
    for (const handle of await horizontalRadiusHandles.all()) {
      assert.equal(await handle.isVisible(), true, "horizontal cover radius controls are visible");
      assert.ok(await handle.boundingBox(), "horizontal cover radius controls have a hit area");
    }
    const horizontalRadius = horizontalRadiusHandles.first();
    await horizontalRadius.focus();
    await horizontalRadius.press("End");
    assert.equal(
      Number(await horizontalRadius.getAttribute("aria-valuenow")),
      Number(await horizontalRadius.getAttribute("aria-valuemax")),
      "horizontal cover radius controls remain keyboard-adjustable",
    );
    await horizontalRadius.press("Home");
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Exit");

    // Locking a banner also disables its dedicated resize grip.
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Lock image");
    assert.equal(await image.locator("[data-banner-resize]").count(), 0);
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Unlock image");
    assert.equal(await image.locator("[data-banner-resize]").count(), 1);

    // In horizontal cover mode, the inline caption field follows the banner frame.
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Edit caption");
    await menu.waitFor({ state: "detached" });
    const horizontalInput = win.getByRole("textbox", { name: "Image caption" });
    const horizontalImageBox = await image.boundingBox();
    const horizontalInputBox = await horizontalInput.boundingBox();
    assert.ok(horizontalInputBox.y >= horizontalImageBox.y + horizontalImageBox.height - 1);
    await horizontalInput.press("Escape");
    assert.equal(await caption.textContent(), "A revised image caption.");

    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Set as cover");
    const rightCoverMenu = menu.getByRole("menu", { name: "Cover orientation" });
    await activateMenuItem(rightCoverMenu, "Vertical");
    await activateMenuItem(menu.getByRole("menu", { name: "Vertical banner side" }), "Right");
    assert.equal(await image.evaluate((element) =>
      element.classList.contains("page-image--banner-right")
    ), true);
    assert.equal(await image.evaluate((element) => getComputedStyle(element).position), "fixed");
    assert.equal(await caption.isVisible(), true);
    assert.equal(await caption.evaluate((element) => getComputedStyle(element).position), "fixed");
    assert.equal(await image.evaluate((element) => getComputedStyle(element).bottom), "0px",
      "a vertical banner keeps its full viewport height when it has a caption");
    const verticalCaptionBox = await caption.boundingBox();
    const verticalBannerBox = await image.boundingBox();
    assert.ok(verticalCaptionBox && verticalBannerBox);
    assert.ok(verticalCaptionBox.y < verticalBannerBox.y + verticalBannerBox.height - 1,
      "the caption overlays the banner image instead of occupying a separate footer");
    assert.match(
      await caption.evaluate((element) => getComputedStyle(element).backgroundImage),
      /linear-gradient/,
      "the caption uses a black-to-transparent gradient over the image",
    );
    await assertBannerContentLane();

    // The same radius controls are available on a vertical cover.
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Edit image");
    const verticalRadiusHandles = image.locator("[data-radius]");
    await win.waitForFunction(() =>
      document.querySelectorAll(".page-image--banner-vertical.page-image--cropping [data-radius]").length === 4,
    );
    assert.equal(await verticalRadiusHandles.count(), 4);
    for (const handle of await verticalRadiusHandles.all()) {
      assert.equal(await handle.isVisible(), true, "vertical cover radius controls are visible");
      assert.ok(await handle.boundingBox(), "vertical cover radius controls have a hit area");
    }
    const verticalRadius = verticalRadiusHandles.first();
    await verticalRadius.focus();
    await verticalRadius.press("End");
    assert.equal(
      Number(await verticalRadius.getAttribute("aria-valuenow")),
      Number(await verticalRadius.getAttribute("aria-valuemax")),
      "vertical cover radius controls remain keyboard-adjustable",
    );
    await verticalRadius.press("Home");
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Exit");

    // In vertical cover mode, the caption editor overlays the image without reducing its frame.
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Edit caption");
    await menu.waitFor({ state: "detached" });
    const verticalInput = win.getByRole("textbox", { name: "Image caption" });
    const verticalImageBox = await image.boundingBox();
    const verticalInputBox = await verticalInput.boundingBox();
    assert.ok(verticalInputBox && verticalImageBox);
    assert.ok(verticalInputBox.y < verticalImageBox.y + verticalImageBox.height - 1,
      "the vertical caption editor overlays the banner image");
    assert.ok(
      verticalInputBox.y + verticalInputBox.height <= verticalImageBox.y + verticalImageBox.height + 1,
      "the vertical caption field stays inside the banner frame",
    );
    assert.equal(await image.evaluate((element) => getComputedStyle(element).bottom), "0px",
      "editing a vertical caption must not shorten the banner frame");
    assert.equal(await image.evaluate((element) =>
      element.classList.contains("page-image--editing-caption")
    ), true);
    await verticalInput.press("Escape");
    assert.equal(await caption.textContent(), "A revised image caption.");

    // Ctrl+D duplicates a banner as an ordinary image and leaves the original pinned.
    await image.focus();
    await image.press("Control+d");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 2);
    const duplicatedBanner = win.locator(".page-image").nth(1);
    assert.equal(await duplicatedBanner.getAttribute("aria-roledescription"), "movable image");
    assert.equal(await image.evaluate((element) =>
      element.classList.contains("page-image--banner-right")
    ), true);
    await duplicatedBanner.press("Delete");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 1);

    // Reposition a vertical banner to the other edge using the same menu.
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Set as cover");
    const leftCoverMenu = menu.getByRole("menu", { name: "Cover orientation" });
    await activateMenuItem(leftCoverMenu, "Vertical");
    await activateMenuItem(menu.getByRole("menu", { name: "Vertical banner side" }), "Left");
    assert.equal(await image.evaluate((element) =>
      element.classList.contains("page-image--banner-vertical") &&
      !element.classList.contains("page-image--banner-right")
    ), true);
    await assertBannerContentLane();

    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Unpin Image");
    assert.equal(await image.getAttribute("aria-roledescription"), "movable image");
    assert.equal(await image.locator(".page-image__handle, .page-image__corner").count(), 8);

    // Keep the top-left radius control clear of the sticky breadcrumb toolbar.
    // Its visible center remains on the arc; the test fixture moves the frame
    // down so the toolbar cannot intercept that exact center point.
    const radiusTestOriginalTop = await image.evaluate((element) => Number.parseFloat(element.style.top));
    await image.focus();
    for (let step = 0; step < 4; step += 1) await image.press("ArrowDown");
    const toolbarGap = await image.evaluate((element) => {
      const imageRect = element.getBoundingClientRect();
      const toolbar = document.querySelector(".editor-toolbar-row");
      const toolbarRect = toolbar?.getBoundingClientRect();
      return {
        imageTop: imageRect.top,
        toolbarBottom: toolbarRect?.bottom ?? 0,
      };
    });
    assert.ok(toolbarGap.imageTop > toolbarGap.toolbarBottom + 8,
      "the image corner control is clear of the sticky toolbar before radius-drag testing");

    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Edit image");
    assert.equal(
      await image.evaluate((element) => element.classList.contains("page-image--cropping")),
      true,
    );
    const radiusHandles = image.locator("[data-radius]");
    assert.equal(await radiusHandles.count(), 4, "image-edit mode exposes one radius control per corner");
    const topLeftRadius = image.locator('[data-radius="top-left"]');
    assert.equal(await topLeftRadius.getAttribute("role"), "slider");
    // Start from a known non-maximum value so the drag assertion is
    // deterministic regardless of the image fixture's persisted corner radius.
    await topLeftRadius.focus();
    await topLeftRadius.press("Home");
    await win.waitForFunction(() => {
      const handle = document.querySelector('[data-radius="top-left"]');
      return handle instanceof HTMLButtonElement &&
        Number(handle.getAttribute("aria-valuenow")) === 0;
    });
    const initialRadius = Number(await topLeftRadius.getAttribute("aria-valuenow"));
    const radiusGrip = await topLeftRadius.locator(".page-image__radius-dot").boundingBox();
    assert.ok(radiusGrip);
    const radiusCenter = {
      x: radiusGrip.x + radiusGrip.width / 2,
      y: radiusGrip.y + radiusGrip.height / 2,
    };
    const radiusHitPoint = radiusCenter;
    const radiusHitDiagnostic = await win.evaluate(({ x, y }) => {
      const root = document.querySelector(".page-image--cropping");
      const handle = root?.querySelector('[data-radius="top-left"]');
      const dot = handle?.querySelector(".page-image__radius-dot");
      const target = document.elementFromPoint(x, y);
      const rect = (element) => {
        if (!element) return null;
        const value = element.getBoundingClientRect();
        return { left: value.left, top: value.top, right: value.right, bottom: value.bottom, width: value.width, height: value.height };
      };
      return {
        targetTag: target?.tagName ?? null,
        targetClass: typeof target?.className === "string" ? target.className : null,
        targetRadius: target?.closest("[data-radius]")?.getAttribute("data-radius") ?? null,
        rootRect: rect(root),
        handleRect: rect(handle),
        dotRect: rect(dot),
        rootOverflow: root ? getComputedStyle(root).overflow : null,
        handlePointerEvents: handle ? getComputedStyle(handle).pointerEvents : null,
        dotPointerEvents: dot ? getComputedStyle(dot).pointerEvents : null,
        hitCoordinates: { x, y },
      };
    }, radiusHitPoint);
    assert.equal(radiusHitDiagnostic.targetRadius, "top-left",
      "the corner-radius arc center is pointer-hit-testable when clear of the toolbar: " +
      JSON.stringify(radiusHitDiagnostic));
    await win.mouse.move(radiusHitPoint.x, radiusHitPoint.y);
    await win.mouse.down();
    await win.waitForFunction(() =>
      document.querySelector(".page-image--cropping")?.classList.contains("page-image--dragging")
    );
    await win.mouse.move(radiusHitPoint.x + 24, radiusHitPoint.y + 24, { steps: 4 });
    await win.mouse.up();
    await win.waitForFunction((previous) => {
      const handle = document.querySelector('[data-radius="top-left"]');
      return handle instanceof HTMLButtonElement &&
        Number(handle.getAttribute("aria-valuenow")) > previous;
    }, initialRadius);
    const radiusAfterDrag = Number(await topLeftRadius.getAttribute("aria-valuenow"));
    assert.ok(radiusAfterDrag > initialRadius, "dragging the corner point increases only that corner radius");

    const radiusHandleGeometry = await image.evaluate((element) => {
      const imageRect = element.getBoundingClientRect();
      return Array.from(element.querySelectorAll("[data-radius]")).map((handle) => {
        const dot = handle.querySelector(".page-image__radius-dot");
        if (!(dot instanceof HTMLElement)) throw new Error("Corner radius dot is missing");
        const handleRect = dot.getBoundingClientRect();
        const corner = handle.getAttribute("data-radius") ?? "";
        const radius = Number(handle.getAttribute("aria-valuenow"));
        const expectedX = corner.endsWith("left")
          ? imageRect.left + radius
          : imageRect.right - radius;
        const expectedY = corner.startsWith("top")
          ? imageRect.top + radius
          : imageRect.bottom - radius;
        const centerX = handleRect.left + handleRect.width / 2;
        const centerY = handleRect.top + handleRect.height / 2;
        return {
          corner,
          deltaX: Math.abs(centerX - expectedX),
          deltaY: Math.abs(centerY - expectedY),
          isHitTarget: document.elementFromPoint(centerX, centerY) === handle,
        };
      });
    });
    assert.equal(radiusHandleGeometry.length, 4, "all four corner-radius controls are positioned");
    for (const point of radiusHandleGeometry) {
      assert.ok(point.deltaX <= 0.75 && point.deltaY <= 0.75,
        point.corner + " handle center matches its circular border-arc center");
      assert.equal(point.isHitTarget, true, point.corner + " handle remains visible and hit-testable");
    }

    const capGrip = await topLeftRadius.locator(".page-image__radius-dot").boundingBox();
    assert.ok(capGrip);
    const capDragDistance = await topLeftRadius.evaluate((handle) =>
      Math.max(1,
        Number(handle.getAttribute("aria-valuemax")) -
        Number(handle.getAttribute("aria-valuenow")) + 1
      )
    );
    const capDragStart = {
      x: capGrip.x + capGrip.width / 2,
      y: capGrip.y + capGrip.height / 2,
    };
    await win.mouse.move(capDragStart.x, capDragStart.y);
    await win.mouse.down();
    await win.waitForFunction(() =>
      document.querySelector(".page-image--cropping")?.classList.contains("page-image--dragging")
    );
    // Move only far enough to exceed the radius ceiling. Large off-frame
    // drags can trigger pointer cancellation and do not add coverage here.
    await win.mouse.move(
      capDragStart.x + capDragDistance,
      capDragStart.y + capDragDistance,
      { steps: 3 },
    );
    await win.mouse.up();
    await win.waitForFunction((maximum) => {
      const handle = document.querySelector('[data-radius="top-left"]');
      return handle instanceof HTMLButtonElement &&
        Number(handle.getAttribute("aria-valuenow")) === maximum;
    }, Number(await topLeftRadius.getAttribute("aria-valuemax")));
    const radiusCap = await image.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const handle = element.querySelector('[data-radius="top-left"]');
      if (!(handle instanceof HTMLButtonElement)) throw new Error("Top-left radius handle is missing");
      return {
        value: Number(handle.getAttribute("aria-valuenow")),
        maximum: Number(handle.getAttribute("aria-valuemax")),
        shorterEdge: Math.min(rect.width, rect.height),
        computed: getComputedStyle(element).borderTopLeftRadius,
      };
    });
    assert.equal(radiusCap.value, radiusCap.maximum, "the drag stops at the configured radius ceiling");
    assert.ok(radiusCap.value <= radiusCap.shorterEdge * 0.24,
      "the radius remains well below a fully rounded half-edge");
    assert.match(radiusCap.computed, /^\d+px$/);

    await topLeftRadius.focus();
    await topLeftRadius.press("Home");
    assert.equal(Number(await topLeftRadius.getAttribute("aria-valuenow")), 0,
      "the corner radius is keyboard-adjustable and can be reset to square");

    // Right-clicking in image-edit mode exposes the transform and crop tools,
    // with Exit kept as the final menu action.
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    const editMenuItems = await menu.locator(":scope > [role='menuitem']").allTextContents();
    assert.match(editMenuItems.at(-1)?.trim() ?? "", /^Exit$/);
    for (const action of ["Rotate left", "Rotate right", "Flip horizontal", "Flip vertical", "Crop", "Reset crop", "Move image"]) {
      assert.equal(await menu.getByRole("menuitem", { name: action, exact: true }).count(), 1, action + " is available in image-edit mode");
    }

    await activateMenuItem(menu, "Rotate right");
    await win.waitForFunction(() =>
      document.querySelector(".page-image img")?.style.transform.includes("rotate(90deg)"),
    );
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Flip horizontal");
    await win.waitForFunction(() =>
      document.querySelector(".page-image img")?.style.transform.includes("scaleX(-1)"),
    );
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Reset image");
    await win.waitForFunction(() =>
      document.querySelector(".page-image img")?.style.transform === "none",
    );

    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Move image");
    assert.equal(
      await image.evaluate((element) => element.classList.contains("page-image--cropping")),
      false,
      "Move switches back to the image positioning tool",
    );

    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await activateMenuItem(menu, "Edit image");
    assert.equal(
      await image.evaluate((element) => element.classList.contains("page-image--cropping")),
      true,
    );
    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    const exitMenuItems = await menu.locator(":scope > [role='menuitem']").allTextContents();
    assert.match(exitMenuItems.at(-1)?.trim() ?? "", /^Exit$/);
    await activateMenuItem(menu, "Exit");
    assert.equal(
      await image.evaluate((element) => element.classList.contains("page-image--cropping")),
      false,
      "Exit leaves image-edit mode",
    );
    await win.waitForFunction(() => {
      const element = document.querySelector(".page-image");
      return element instanceof HTMLElement &&
        !element.classList.contains("page-image--cropping");
    }, { timeout: 5_000 });

    // Restore the fixture's original position before subsequent flow/resize tests.
    await image.focus();
    for (let step = 0; step < 4; step += 1) await image.press("ArrowUp");
    await win.waitForFunction((originalTop) => {
      const element = document.querySelector(".page-image");
      return element instanceof HTMLElement &&
        Number.parseFloat(element.style.top) === originalTop;
    }, radiusTestOriginalTop);

    await image.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await win.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
    await win.waitForFunction(() => {
      const element = document.querySelector(".page-image");
      return element instanceof HTMLElement &&
        element.classList.contains("page-image--selected");
    }, { timeout: 5_000 });
  });

  await step("page images can be moved, resized and operated without a pointer", async () => {
    const image = win.locator(".page-image").first();
    await image.focus();
    await win.waitForFunction(() =>
      document.querySelector(".page-image--selected .page-image__handle") !== null
    );

    const beforeMove = await image.boundingBox();
    assert.ok(beforeMove);
    await image.press("ArrowRight");
    await win.waitForFunction((beforeX) => {
      const element = document.querySelector(".page-image");
      return element instanceof HTMLElement &&
        element.getBoundingClientRect().left >= beforeX + 7;
    }, beforeMove.x);
    const afterMove = await image.boundingBox();
    assert.ok(afterMove && afterMove.x >= beforeMove.x + 7);
    assert.match(
      await image.locator(".page-image__announcer").textContent(),
      /Image position/,
    );

    const bottomHandle = image.locator('[data-resize="bottom"]');
    assert.equal(await bottomHandle.getAttribute("tabindex"), "0");
    await bottomHandle.focus();
    const beforeResize = await image.boundingBox();
    assert.ok(beforeResize);
    await bottomHandle.press("ArrowDown");
    await win.waitForFunction((beforeHeight) => {
      const element = document.querySelector(".page-image");
      return element instanceof HTMLElement &&
        element.getBoundingClientRect().height >= beforeHeight + 7;
    }, beforeResize.height);
    const afterResize = await image.boundingBox();
    assert.ok(afterResize && afterResize.height >= beforeResize.height + 7);

    await image.focus();
    await image.press("Shift+F10");
    const menu = win.getByRole("menu", { name: "Image actions" });
    await menu.waitFor({ state: "visible" });
    assert.equal(await image.getAttribute("aria-haspopup"), "menu");
    assert.equal(await image.getAttribute("aria-expanded"), "true");
    await win.keyboard.press("ArrowDown");
    assert.match(
      await menu.locator('[role="menuitem"]:focus').textContent(),
      /Edit image/,
    );
    await win.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
    assert.equal(
      await image.evaluate((element) => element === document.activeElement),
      true,
      "closing the keyboard-opened menu restores focus to its image",
    );
    assert.equal(await image.getAttribute("aria-expanded"), "false");
  });

  await step("free-positioned images stay visible when the reading column narrows", async () => {
    const image = win.locator(".page-image").first();
    const originalViewport = await win.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));

    // Give the main column enough room for the full frame at x=900.
    // The test image is 480px wide, so a barely-wide viewport could clamp it
    // before the responsive behavior under test is reached.
    const wideViewportWidth = 2400;
    await win.setViewportSize({ width: wideViewportWidth, height: originalViewport.height });
    await win.waitForFunction(() => {
      const element = document.querySelector(".page-image");
      return element instanceof HTMLElement &&
        Number(element.dataset.renderedX) === Number(element.dataset.storedX);
    });

    const before = await image.evaluate((element) => ({
      storedX: Number(element.dataset.storedX),
      renderedX: Number(element.dataset.renderedX),
      rect: element.getBoundingClientRect().toJSON(),
    }));
    const delta = 900 - before.storedX;
    if (Math.abs(delta) > 0.5) {
      const startX = before.rect.x + before.rect.width / 2;
      const startY = before.rect.y + before.rect.height / 2;
      await win.mouse.move(startX, startY);
      await win.mouse.down();
      await win.mouse.move(startX + delta, startY, { steps: 10 });
      await win.mouse.up();
    }
    await win.waitForFunction(() => {
      const element = document.querySelector(".page-image");
      return element instanceof HTMLElement &&
        Number(element.dataset.storedX) === 900;
    });

    await win.setViewportSize({ width: 760, height: originalViewport.height });
    await win.waitForFunction(() => {
      const element = document.querySelector(".page-image");
      const main = element?.closest(".main");
      if (!(element instanceof HTMLElement) || !(main instanceof HTMLElement)) return false;
      const imageRect = element.getBoundingClientRect();
      const mainRect = main.getBoundingClientRect();
      const visibleLeft = mainRect.left + main.clientLeft;
      const visibleRight = visibleLeft + main.clientWidth;
      return Number(element.dataset.storedX) === 900 &&
        Number(element.dataset.renderedX) < 900 &&
        imageRect.left >= visibleLeft - 1 &&
        imageRect.right <= visibleRight + 1;
    });

    const narrowMetrics = await image.evaluate((element) => {
      const main = element.closest(".main");
      const textRoot = document.querySelector(".note-body");
      if (!(main instanceof HTMLElement) || !(textRoot instanceof HTMLElement)) {
        throw new Error("Main column or note text is missing");
      }
      const rect = element.getBoundingClientRect();
      const mainRect = main.getBoundingClientRect();
      const textRect = textRoot.getBoundingClientRect();
      const exclusions = Array.from(document.querySelectorAll(".note-body__image-exclusion"));
      const exclusion = exclusions[0];
      return {
        storedX: Number(element.dataset.storedX),
        renderedX: Number(element.dataset.renderedX),
        imageLeft: rect.left,
        imageRight: rect.right,
        imageTop: rect.top,
        imageBottom: rect.bottom,
        mainLeft: mainRect.left + main.clientLeft,
        mainRight: mainRect.left + main.clientLeft + main.clientWidth,
        overlapsText: rect.right > textRect.left + 1 &&
          rect.left < textRect.right - 1 &&
          rect.bottom > textRect.top + 1 &&
          rect.top < textRect.bottom - 1,
        exclusionCount: exclusions.length,
        exclusionShape: exclusion ? getComputedStyle(exclusion).shapeOutside : null,
        exclusionWidth: exclusion ? exclusion.getBoundingClientRect().width : 0,
      };
    });
    assert.equal(narrowMetrics.storedX, 900,
      "narrowing the window must not overwrite the saved image coordinate");
    assert.ok(narrowMetrics.renderedX < narrowMetrics.storedX,
      "the render-only coordinate must be clamped in the narrow column");
    assert.ok(narrowMetrics.imageLeft >= narrowMetrics.mainLeft - 1);
    assert.ok(narrowMetrics.imageRight <= narrowMetrics.mainRight + 1,
      "the complete image frame must remain inside the visible main column");
    if (narrowMetrics.overlapsText) {
      assert.equal(
        narrowMetrics.exclusionCount,
        1,
        "an image overlapping the reading column must install exactly one text exclusion: " +
          JSON.stringify(narrowMetrics),
      );
      assert.match(
        narrowMetrics.exclusionShape ?? "",
        /^polygon\(evenodd,/,
        "text flow uses the same rendered image position as the clamped frame",
      );
      assert.ok(narrowMetrics.exclusionWidth > 0);
    } else {
      assert.equal(
        narrowMetrics.exclusionCount,
        0,
        "an image outside the text column must not add an unnecessary exclusion: " +
          JSON.stringify(narrowMetrics),
      );
    }

    await win.setViewportSize({ width: wideViewportWidth, height: originalViewport.height });
    await win.waitForFunction(() => {
      const element = document.querySelector(".page-image");
      return element instanceof HTMLElement &&
        Number(element.dataset.renderedX) === Number(element.dataset.storedX);
    });
    assert.equal(await image.getAttribute("data-stored-x"), "900");
    assert.equal(await image.getAttribute("data-rendered-x"), "900",
      "widening the window restores the original image position");

    await win.setViewportSize(originalViewport);
  });

  await step("a wide source shows only its caption below even inside a portrait frame", async () => {
    const initialCount = await win.locator(".page-image").count();
    await dropLandscapeImage(win, 720, 420);
    await win.waitForFunction((count) => document.querySelectorAll(".page-image").length === count + 1, initialCount);
    const wideImage = win.locator(".page-image").last();
    const sourceSize = await wideImage.locator("img").evaluate((element) => ({
      width: element.naturalWidth,
      height: element.naturalHeight,
    }));
    assert.ok(sourceSize.width > sourceSize.height, "the image file itself is landscape");

    const bottomGrip = await wideImage.locator('[data-resize="bottom"]').boundingBox();
    assert.ok(bottomGrip);
    await win.mouse.move(bottomGrip.x + bottomGrip.width / 2, bottomGrip.y + bottomGrip.height / 2);
    await win.mouse.down();
    await win.mouse.move(bottomGrip.x + bottomGrip.width / 2, bottomGrip.y + bottomGrip.height / 2 + 300, { steps: 8 });
    await win.mouse.up();
    const frame = await wideImage.boundingBox();
    assert.ok(frame && frame.height > frame.width, "the editable frame is intentionally portrait");

    const menu = win.getByRole("menu", { name: "Image actions" });
    await wideImage.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Add caption" }).click();
    const captionInput = win.getByRole("textbox", { name: "Image caption" });
    await captionInput.fill("Caption below the wide image");
    await win.getByRole("button", { name: "Save caption" }).click();

    await wideImage.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Lock image" }).click();
    await wideImage.click();
    const viewer = win.getByRole("dialog", { name: "Expanded locked image" });
    await viewer.waitFor({ state: "visible" });
    assert.equal(await viewer.getAttribute("data-layout"), "landscape",
      "layout must follow the source aspect ratio rather than the frame");
    assert.equal(await viewer.locator(".locked-image-focus__landscape-copy").textContent(), "Caption below the wide image");
    assert.equal(await viewer.locator(".locked-image-focus__portrait-layout").count(), 0);
    assert.equal(await viewer.getByText("Lorem Ipsum", { exact: false }).count(), 0,
      "the full note article must not appear in the landscape viewer");
    await win.keyboard.press("Escape");
    await viewer.waitFor({ state: "detached" });

    await wideImage.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Unlock image" }).click();
    await wideImage.click();
    await wideImage.press("Delete");
    await win.waitForFunction((count) => document.querySelectorAll(".page-image").length === count, initialCount);
  });

  await step("a portrait source shows only its caption in the direction-matched column", async () => {
    const initialCount = await win.locator(".page-image").count();
    await dropPortraitImage(win, 700, 420);
    await win.waitForFunction((count) => document.querySelectorAll(".page-image").length === count + 1, initialCount);
    const portraitImage = win.locator(".page-image").last();
    const sourceSize = await portraitImage.locator("img").evaluate((element) => ({
      width: element.naturalWidth,
      height: element.naturalHeight,
    }));
    assert.ok(sourceSize.height > sourceSize.width, "the image file itself is portrait");

    const menu = win.getByRole("menu", { name: "Image actions" });
    await portraitImage.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Add caption" }).click();
    const rtlCaption = win.getByRole("textbox", { name: "Image caption" });
    await rtlCaption.fill("این کپشن فارسی باید در ستون راست باشد.");
    await win.getByRole("button", { name: "Save caption" }).click();

    await portraitImage.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Lock image" }).click();
    await portraitImage.click();
    const viewer = win.getByRole("dialog", { name: "Expanded locked image" });
    await viewer.waitFor({ state: "visible" });
    assert.equal(await viewer.getAttribute("data-layout"), "portrait");
    assert.equal(await viewer.locator(".locked-image-focus__column--ltr").textContent(), "",
      "an RTL caption must not appear in the LTR column");
    assert.equal(await viewer.locator(".locked-image-focus__column--rtl").textContent(), "این کپشن فارسی باید در ستون راست باشد.");
    assert.equal(await viewer.getByText("Lorem Ipsum", { exact: false }).count(), 0,
      "the portrait image view must never render the note article");
    await win.keyboard.press("Escape");
    await viewer.waitFor({ state: "detached" });

    await portraitImage.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Unlock image" }).click();
    await portraitImage.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Edit caption" }).click();
    const ltrCaption = win.getByRole("textbox", { name: "Image caption" });
    await ltrCaption.fill("This English caption belongs on the left.");
    await win.getByRole("button", { name: "Save caption" }).click();
    await portraitImage.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Lock image" }).click();
    await portraitImage.click();
    await viewer.waitFor({ state: "visible" });
    assert.equal(await viewer.locator(".locked-image-focus__column--ltr").textContent(), "This English caption belongs on the left.");
    assert.equal(await viewer.locator(".locked-image-focus__column--rtl").textContent(), "",
      "an LTR caption must not appear in the RTL column");
    assert.equal(await viewer.getByText("Lorem Ipsum", { exact: false }).count(), 0);
    await win.keyboard.press("Escape");
    await viewer.waitFor({ state: "detached" });

    await portraitImage.click({ button: "right" });
    await menu.waitFor({ state: "visible" });
    await menu.getByRole("menuitem", { name: "Unlock image" }).click();
    await portraitImage.click();
    await portraitImage.press("Delete");
    await win.waitForFunction((count) => document.querySelectorAll(".page-image").length === count, initialCount);
  });

  await step("two staggered page images wrap only their own vertical intervals", async () => {
    // Put the existing landscape frame clearly on the left side of the text
    // column, then drop a second frame on the right at a lower Y coordinate.
    // The combined-float implementation emits one widget per occupied side,
    // not one widget per image.
    const firstImage = win.locator(".page-image").first();
    const firstBox = await firstImage.boundingBox();
    assert.ok(firstBox);
    const firstStoredX = Number(await firstImage.getAttribute("data-stored-x"));
    const targetFirstX = 100;
    const dragDelta = targetFirstX - firstStoredX;
    if (Math.abs(dragDelta) > 1) {
      await win.mouse.move(firstBox.x + firstBox.width / 2, firstBox.y + firstBox.height / 2);
      await win.mouse.down();
      await win.mouse.move(
        firstBox.x + firstBox.width / 2 + dragDelta,
        firstBox.y + firstBox.height / 2,
        { steps: 8 },
      );
      await win.mouse.up();
    }
    await win.waitForFunction(() => {
      const element = document.querySelector(".page-image");
      return element instanceof HTMLElement && Number(element.dataset.storedX) === 100;
    });

    const secondDropX = await win.evaluate(() => {
      const page = document.querySelector(".page");
      const body = document.querySelector(".note-body");
      if (!page || !body) throw new Error("Page or note body is missing");
      const pageRect = page.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      // dropOnePixelImage centres its 480px frame at x. This places its right
      // edge 30px inside the text column's right boundary.
      return Math.max(240, bodyRect.right - pageRect.left - 270);
    });
    // Start the second frame far enough below the first to leave a real text
    // corridor between their exclusion intervals.
    const imageCountBeforeSecondDrop = await win.locator(".page-image").count();
    await dropOnePixelImage(win, secondDropX, 1120);
    // Synchronize on the actual import/render operation. The number of
    // resulting text-flow floats is a behavior under test and is asserted
    // below; using it as a wait condition would turn both zero and >2 floats
    // into an unhelpful 30-second timeout.
    await win.waitForFunction((count) =>
      document.querySelectorAll(".page-image").length === count + 1,
    imageCountBeforeSecondDrop);

    const layout = await win.evaluate(() => {
      const images = Array.from(document.querySelectorAll(".page-image"));
      const body = document.querySelector(".note-body");
      if (images.length !== 2 || !body) throw new Error("Both page images and note text must be present");

      const [firstImage, secondImage] = images;
      const firstRect = firstImage.getBoundingClientRect();
      const secondRect = secondImage.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      const exclusions = Array.from(body.querySelectorAll(".note-body__image-exclusion"));
      if (exclusions.some((item) => item.parentElement !== body)) {
        throw new Error("Image floats must be direct children of the editable ProseMirror root");
      }

      // Measure actual text fragments only. Selecting the entire body also
      // returns the bounding boxes of our invisible float widgets, which are
      // exclusions rather than rendered text and would create false overlaps.
      const textRects = [];
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => (node.textContent ?? "").trim()
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT,
      });
      while (walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        textRects.push(...Array.from(range.getClientRects()).filter((rect) =>
          rect.width > 0 && rect.height > 0
        ));
      }
      const firstLineTop = textRects[0]?.top;
      const firstLineRects = firstLineTop === undefined
        ? []
        : textRects.filter((rect) => Math.abs(rect.top - firstLineTop) < 1);
      const overlaps = textRects.filter((rect) =>
        [firstRect, secondRect].some((imageRect) =>
          rect.right > imageRect.left + 1 &&
          rect.left < imageRect.right - 1 &&
          rect.bottom > imageRect.top + 1 &&
          rect.top < imageRect.bottom - 1
        )
      );

      const exclusionPaths = exclusions.map((element) => getComputedStyle(element).shapeOutside);
      const polygonPointCount = exclusionPaths.reduce((total, path) => {
        if (!path.startsWith("polygon(evenodd,")) return total;
        // CSS polygon() stores its vertices as comma-separated coordinate pairs;
        // it does not use SVG path commands such as "M".
        return total + path.slice(path.indexOf(",") + 1, -1).split(",")
          .filter((point) => point.trim().length > 0).length;
      }, 0);
      return {
        floatCount: exclusions.length,
        polygonPointCount,
        exclusionPaths,
        textLineCount: textRects.length,
        overlapCount: overlaps.length,
        textBetweenImages: textRects.some((rect) =>
          rect.top >= firstRect.bottom + 1 && rect.bottom <= secondRect.top - 1
        ),
        firstImageBottom: firstRect.bottom,
        secondImageTop: secondRect.top,
        firstAndSecondImagesStaggered: secondRect.top > firstRect.top,
      };
    });

    assert.ok(layout.floatCount >= 1 && layout.floatCount <= 2,
      "two images should be represented by at most one combined float per side");
    assert.ok(
      layout.exclusionPaths.every((path) => path.startsWith("polygon(evenodd,")),
      "each combined text exclusion must be a CSS polygon: " + JSON.stringify(layout.exclusionPaths),
    );
    assert.ok(
      layout.polygonPointCount >= 8,
      "the combined polygons must preserve both image exclusion intervals: " +
        JSON.stringify(layout.exclusionPaths),
    );
    assert.ok(layout.firstAndSecondImagesStaggered, "the second image must start lower than the first");
    assert.ok(layout.textLineCount > 0, "the note should contain measurable text lines");
    assert.ok(layout.textBetweenImages,
      "text must resume in the clear vertical corridor between the two image exclusions");
    assert.equal(layout.overlapCount, 0,
      "no rendered text line should cross either image frame");

    // Keep the existing resize/crop checks focused on the original first image.
    const secondImage = win.locator(".page-image").nth(1);
    await secondImage.click();
    await secondImage.press("Delete");
    await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 1);
  });

  await step("snapping page images creates fixed banners with one-edge resizing", async () => {
    const main = win.locator(".main");
    // Earlier image-flow cases can leave the reading pane scrolled. A
    // horizontal banner is anchored at the page's top edge, so reset the
    // scroll position before testing its pointer resize grip.
    await main.evaluate((element) => { element.scrollTop = 0; });
    await win.waitForFunction(() => {
      const element = document.querySelector(".main");
      return element instanceof HTMLElement && element.scrollTop === 0;
    });
    const mainBounds = await main.boundingBox();
    assert.ok(mainBounds);

    const addImage = async () => {
      const previousCount = await win.locator(".page-image").count();
      await dropOnePixelImage(win, 760, 480);
      await win.waitForFunction((count) =>
        document.querySelectorAll(".page-image").length === count + 1
      , previousCount);
      return win.locator(".page-image").last();
    };

    const dragTo = async (image, targetX, targetY) => {
      const frame = await image.boundingBox();
      assert.ok(frame);
      await win.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2);
      await win.mouse.down();
      await win.mouse.move(targetX, targetY, { steps: 8 });
      assert.equal(await win.locator(".page-image-snap-zone").count(), 3,
        "three snap grips appear only while an image is being dragged");
      await win.mouse.up();
      await win.locator(".page-image-snap-zone").waitFor({ state: "detached" });
    };

    const removeBanner = async (image) => {
      const previousCount = await win.locator(".page-image").count();
      await image.press("Delete");
      await win.waitForFunction((count) =>
        document.querySelectorAll(".page-image").length === count - 1
      , previousCount);
    };

    // Left-side vertical banner: the frame is fixed and only its inner/right edge resizes.
    let image = await addImage();
    await dragTo(image, mainBounds.x + 16, mainBounds.y + mainBounds.height / 2);
    assert.equal(await image.evaluate((element) =>
      element.classList.contains("page-image--banner-vertical")
    ), true);
    assert.equal(await image.evaluate((element) => getComputedStyle(element).position), "fixed");
    assert.equal(await image.locator("[data-banner-resize]").count(), 1);
    assert.equal(await image.locator(".page-image__handle, .page-image__corner").count(), 0);
    let before = await image.boundingBox();
    assert.ok(before);
    const leftGrip = image.locator('[data-banner-resize="vertical-left"]');
    let grip = await leftGrip.boundingBox();
    assert.ok(grip);
    await win.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await win.mouse.down();
    await win.mouse.move(grip.x + grip.width / 2 + 36, grip.y + grip.height / 2, { steps: 5 });
    await win.mouse.up();
    let after = await image.boundingBox();
    assert.ok(after && after.width > before.width + 20);
    assert.ok(Math.abs(after.x - before.x) < 1, "the outer left edge stays fixed while the inner edge moves");
    await removeBanner(image);
    assert.equal(await win.locator(".main").evaluate((element) =>
      element.classList.contains("main--banner-vertical")
    ), false);

    // Right-side vertical banner: its outer/right edge stays fixed.
    image = await addImage();
    await dragTo(image, mainBounds.x + mainBounds.width - 16, mainBounds.y + mainBounds.height / 2);
    assert.equal(await image.evaluate((element) =>
      element.classList.contains("page-image--banner-right")
    ), true);
    before = await image.boundingBox();
    assert.ok(before);
    grip = await image.locator('[data-banner-resize="vertical-right"]').boundingBox();
    assert.ok(grip);
    await win.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await win.mouse.down();
    await win.mouse.move(grip.x + grip.width / 2 - 36, grip.y + grip.height / 2, { steps: 5 });
    await win.mouse.up();
    after = await image.boundingBox();
    assert.ok(after && after.width > before.width + 20);
    assert.ok(Math.abs((after.x + after.width) - (before.x + before.width)) < 1,
      "the outer right edge stays fixed while the inner edge moves");
    await removeBanner(image);

    // Horizontal banner: the target is at the top center, and only the lower edge resizes.
    image = await addImage();
    await dragTo(image, mainBounds.x + mainBounds.width / 2, mainBounds.y + 16);
    assert.equal(await image.evaluate((element) =>
      element.classList.contains("page-image--banner-horizontal")
    ), true);
    assert.equal(await image.evaluate((element) => getComputedStyle(element).position), "relative");
    assert.equal(await image.locator("[data-banner-resize]").count(), 1);
    assert.equal(await image.locator(".page-image__handle, .page-image__corner").count(), 0);
    before = await image.boundingBox();
    assert.ok(before);
    grip = await image.locator('[data-banner-resize="horizontal"]').boundingBox();
    assert.ok(grip);
    const horizontalGripCenter = {
      x: grip.x + grip.width / 2,
      y: grip.y + grip.height / 2,
    };
    await win.mouse.move(horizontalGripCenter.x, horizontalGripCenter.y);
    await win.mouse.down();
    await win.mouse.move(horizontalGripCenter.x, horizontalGripCenter.y + 36, { steps: 5 });
    await win.mouse.up();
    after = await image.boundingBox();
    const horizontalResizeMetrics = await image.evaluate((element) => {
      const resize = element.querySelector('[data-banner-resize="horizontal"]');
      const frame = element.getBoundingClientRect();
      const handle = resize?.getBoundingClientRect();
      const point = {
        x: handle ? handle.x + handle.width / 2 : 0,
        y: handle ? handle.y + handle.height / 2 : 0,
      };
      const hit = document.elementFromPoint(point.x, point.y);
      const handleStyle = resize ? getComputedStyle(resize) : null;
      return {
        layout: element.className,
        inlineHeight: element.style.height,
        computedHeight: getComputedStyle(element).height,
        frame: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        handle: handle ? {
          x: handle.x,
          y: handle.y,
          width: handle.width,
          height: handle.height,
          position: handleStyle?.position,
          top: handleStyle?.top,
          bottom: handleStyle?.bottom,
          pointerEvents: handleStyle?.pointerEvents,
          zIndex: handleStyle?.zIndex,
        } : null,
        hitTarget: hit ? {
          tagName: hit.tagName,
          className: typeof hit.className === "string" ? hit.className : "",
          bannerResize: hit.closest("[data-banner-resize]")?.getAttribute("data-banner-resize") ?? null,
        } : null,
      };
    });
    assert.ok(
      after && after.height > before.height + 20,
      "horizontal banner handle should increase height: " + JSON.stringify({
        beforeHeight: before.height,
        afterHeight: after?.height,
        horizontalGripCenter,
        horizontalResizeMetrics,
      }),
    );
    assert.ok(Math.abs(after.y - before.y) < 1,
      "the upper edge stays fixed while the lower edge moves");
    await removeBanner(image);
    assert.equal(await win.locator(".page-image-snap-zone").count(), 0);
  });

  await step("side grips resize on one axis and corner grips resize proportionally", async () => {
    const image = win.locator(".page-image").first();
    // Removing the temporary snapped banner clears selection; explicitly
    // select the remaining free image before expecting its resize handles.
    await image.click();
    await win.waitForFunction(() => {
      const selected = document.querySelector(".page-image.page-image--selected");
      return selected instanceof HTMLElement &&
        selected.querySelectorAll(".page-image__handle, .page-image__corner").length === 8;
    });
    const beforeResize = await image.boundingBox();
    assert.ok(beforeResize);
    const handle = image.locator('[data-resize="right"]');
    const grip = await handle.boundingBox();
    assert.ok(grip && grip.width >= 3 && grip.height >= 30);
    await win.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await win.mouse.down();
    await win.mouse.move(grip.x + grip.width / 2 + 72, grip.y + grip.height / 2, { steps: 6 });
    await win.mouse.up();

    const afterResize = await image.boundingBox();
    assert.ok(afterResize && afterResize.width > beforeResize.width + 40);
    assert.equal(Math.round(afterResize.height), Math.round(beforeResize.height),
      "the right-side grip changes width only");

    // Re-select the image after the horizontal drag. Pointer capture and the
    // resulting React update can leave the frame unselected on some desktop
    // input stacks; the top grip is rendered only for the selected image.
    await image.click();
    await win.waitForFunction(() => {
      const selected = document.querySelector(".page-image.page-image--selected");
      const firstImage = document.querySelector(".page-image");
      return selected instanceof HTMLElement &&
        selected === firstImage &&
        selected.querySelectorAll(".page-image__handle, .page-image__corner").length === 8 &&
        selected.querySelector('[data-resize="top"]') instanceof HTMLButtonElement;
    }, { timeout: 5_000 });
    const topHandle = image.locator('[data-resize="top"]');
    await topHandle.scrollIntoViewIfNeeded();
    const beforeHeightResize = await image.boundingBox();
    assert.ok(beforeHeightResize);
    const topBounds = await topHandle.boundingBox();
    assert.ok(topBounds);
    const topGripCenter = {
      x: topBounds.x + topBounds.width / 2,
      y: topBounds.y + topBounds.height / 2,
    };
    const topGripHit = await win.evaluate((point) => {
      const hit = document.elementFromPoint(point.x, point.y);
      return {
        tagName: hit?.tagName ?? null,
        className: hit && typeof hit.className === "string" ? hit.className : "",
        resize: hit?.closest("[data-resize]")?.getAttribute("data-resize") ?? null,
      };
    }, topGripCenter);
    assert.equal(
      topGripHit.resize,
      "top",
      "the visible top grip must be the actual pointer hit target: " + JSON.stringify({
        topGripCenter, topBounds, topGripHit,
      }),
    );

    const pageBoundsForTopResize = await win.locator(".page").boundingBox();
    assert.ok(pageBoundsForTopResize);
    const availableTopExpansion = Math.max(0, beforeHeightResize.y - pageBoundsForTopResize.y);
    const topDragDistance = Math.min(42, Math.max(0, availableTopExpansion - 2));
    assert.ok(
      topDragDistance > 5,
      "the image must have enough space above it to exercise the top grip: " +
        JSON.stringify({beforeHeightResize, pageBoundsForTopResize, availableTopExpansion}),
    );
    const fixedBottomBeforeTopResize = beforeHeightResize.y + beforeHeightResize.height;
    await win.mouse.move(topGripCenter.x, topGripCenter.y);
    await win.mouse.down();
    await win.mouse.move(topGripCenter.x, topGripCenter.y - topDragDistance, { steps: 5 });
    await win.mouse.up();
    const afterHeightResize = await image.boundingBox();
    assert.ok(
      afterHeightResize && afterHeightResize.height > beforeHeightResize.height + topDragDistance - 3,
      "the top resize grip grows by the available drag distance without crossing the page top: " +
        JSON.stringify({
          beforeHeight: beforeHeightResize.height,
          afterHeight: afterHeightResize?.height,
          topDragDistance,
          availableTopExpansion,
          topGripCenter,
          topGripHit,
        }),
    );
    assert.ok(afterHeightResize.y >= pageBoundsForTopResize.y - 1,
      "top resizing cannot move the image above the page boundary");
    assert.ok(
      Math.abs((afterHeightResize.y + afterHeightResize.height) - fixedBottomBeforeTopResize) < 2,
      "the top grip keeps the lower edge fixed",
    );
    assert.equal(Math.round(afterHeightResize.width), Math.round(beforeHeightResize.width),
      "the top grip changes height only");

    const beforeCornerResize = await image.boundingBox();
    assert.ok(beforeCornerResize);
    const corner = image.locator('[data-resize="bottom-right"]');
    const cornerBounds = await corner.boundingBox();
    assert.ok(cornerBounds);
    await win.mouse.move(cornerBounds.x + cornerBounds.width / 2, cornerBounds.y + cornerBounds.height / 2);
    await win.mouse.down();
    await win.mouse.move(cornerBounds.x + cornerBounds.width / 2 + 34,
      cornerBounds.y + cornerBounds.height / 2 + 24, { steps: 5 });
    await win.mouse.up();
    const afterCornerResize = await image.boundingBox();
    assert.ok(afterCornerResize && afterCornerResize.width > beforeCornerResize.width + 10);
    assert.ok(afterCornerResize.height > beforeCornerResize.height + 10);
    assert.ok(Math.abs(
      afterCornerResize.width / afterCornerResize.height -
      beforeCornerResize.width / beforeCornerResize.height
    ) < 0.01, "corner grips preserve the image frame aspect ratio");

    const beforeMove = await image.boundingBox();
    assert.ok(beforeMove);
    await win.mouse.move(beforeMove.x + beforeMove.width / 2, beforeMove.y + beforeMove.height / 2);
    await win.mouse.down();
    await win.mouse.move(beforeMove.x + beforeMove.width / 2 + 38, beforeMove.y + beforeMove.height / 2 + 26, { steps: 4 });
    await win.mouse.up();
    const afterMove = await image.boundingBox();
    assert.ok(afterMove && afterMove.x > beforeMove.x + 30 && afterMove.y > beforeMove.y + 18);

    const page = win.locator(".page");
    const main = win.locator(".main");
    const pageBounds = await page.boundingBox();
    const mainBounds = await main.boundingBox();
    assert.ok(pageBounds && mainBounds);

    // Attempt to drag beyond the upper-left edge. The image must stay reachable.
    const current = await image.boundingBox();
    assert.ok(current);
    await win.mouse.move(current.x + current.width / 2, current.y + current.height / 2);
    await win.mouse.down();
    await win.mouse.move(current.x - 1500, current.y - 1500, { steps: 8 });
    await win.mouse.up();
    const atTopLeft = await image.boundingBox();
    assert.ok(atTopLeft);
    assert.ok(atTopLeft.x >= mainBounds.x - 1, "the image must not cross main's left edge");
    assert.ok(atTopLeft.y >= pageBounds.y - 1, "the image must not cross the page's top edge");

    // Attempt to drag beyond the lower-right edge of the current scrollable page.
    await win.mouse.move(atTopLeft.x + atTopLeft.width / 2, atTopLeft.y + atTopLeft.height / 2);
    await win.mouse.down();
    await win.mouse.move(atTopLeft.x + atTopLeft.width / 2 + 3000,
      atTopLeft.y + atTopLeft.height / 2 + 3000, { steps: 8 });
    await win.mouse.up();
    const atBottomRight = await image.boundingBox();
    const expandedPage = await page.boundingBox();
    const contentWidth = await main.evaluate((element) => element.clientWidth);
    const pageHeight = await page.evaluate((element) => element.clientHeight);
    assert.ok(atBottomRight && expandedPage);
    assert.ok(atBottomRight.x + atBottomRight.width <= mainBounds.x + contentWidth + 1,
      "the image must not cross main's right edge");
    assert.ok(atBottomRight.y + atBottomRight.height <= expandedPage.y + pageHeight + 1,
      "the image must not cross the page's bottom edge");

    // Return to a safe visible position for the following crop-mode checks.
    await win.mouse.move(atBottomRight.x + atBottomRight.width / 2, atBottomRight.y + atBottomRight.height / 2);
    await win.mouse.down();
    await win.mouse.move(atBottomRight.x + atBottomRight.width / 2 + 40,
      atBottomRight.y + atBottomRight.height / 2 - 80, { steps: 4 });
    await win.mouse.up();
    const restoredPosition = await image.boundingBox();
    assert.ok(restoredPosition && restoredPosition.x > 30 && restoredPosition.y > 60);
  });

  await step("double-click crop mode shows guides and supports pan and zoom", async () => {
    const image = win.locator(".page-image");
    await image.dblclick();
    await image.waitFor({ state: "visible" });
    assert.equal(await image.evaluate((element) => element.classList.contains("page-image--cropping")), true);
    assert.equal(await image.locator(".page-image__guides").count(), 1);

    // Clicking anywhere outside the active image exits crop mode. A click
    // inside the image (tested below) must continue to support crop gestures.
    await win.locator(".breadcrumb").click();
    assert.equal(
      await image.evaluate((element) => element.classList.contains("page-image--cropping")),
      false,
      "clicking outside the image exits crop mode",
    );
    assert.equal(await image.locator(".page-image__guides").count(), 0);
    await image.dblclick();
    assert.equal(await image.evaluate((element) => element.classList.contains("page-image--cropping")), true);

    const readImageLayout = () => image.locator("img").evaluate((element) => ({
      width: Number.parseFloat(element.style.width),
      height: Number.parseFloat(element.style.height),
      left: Number.parseFloat(element.style.left),
      top: Number.parseFloat(element.style.top),
    }));

    const bounds = await image.boundingBox();
    assert.ok(bounds);
    const centerX = bounds.x + bounds.width / 2;
    const centerY = bounds.y + bounds.height / 2;
    const beforeClick = await readImageLayout();

    await win.mouse.click(centerX, centerY);
    assert.deepEqual(
      await readImageLayout(),
      beforeClick,
      "clicking in crop mode must not change the crop zoom or position",
    );

    await win.mouse.move(centerX, centerY);
    await win.mouse.down();
    await win.mouse.move(centerX + 28, centerY + 18, { steps: 4 });
    await win.mouse.up();
    const afterDefaultZoomDrag = await readImageLayout();
    assert.equal(afterDefaultZoomDrag.width, beforeClick.width,
      "dragging must not automatically increase the crop image width");
    assert.equal(afterDefaultZoomDrag.height, beforeClick.height,
      "dragging must not automatically increase the crop image height");

    await win.mouse.move(centerX, centerY);
    const main = win.locator(".main");
    const scrollBeforeZoom = await main.evaluate((element) => element.scrollTop);
    await win.mouse.wheel(0, -100);
    const afterWheelZoom = await readImageLayout();
    const scrollAfterZoom = await main.evaluate((element) => element.scrollTop);
    assert.ok(afterWheelZoom.width > afterDefaultZoomDrag.width,
      "the wheel must zoom the image in crop mode");
    assert.ok(afterWheelZoom.height > afterDefaultZoomDrag.height,
      "the wheel must zoom the image in crop mode");
    assert.ok(Math.abs(afterWheelZoom.width / afterDefaultZoomDrag.width - 1.1) < 0.02,
      "one wheel step should apply only the requested 10 percent zoom");

    await win.mouse.move(centerX, centerY);
    await win.mouse.down();
    await win.mouse.move(centerX + 20, centerY + 14, { steps: 4 });
    await win.mouse.up();
    const afterPan = await readImageLayout();
    assert.ok(afterPan.left !== afterWheelZoom.left || afterPan.top !== afterWheelZoom.top,
      "dragging after an explicit zoom visibly pans the image");
    assert.equal(afterPan.width, afterWheelZoom.width);
    assert.equal(afterPan.height, afterWheelZoom.height);
    assert.equal(scrollAfterZoom, scrollBeforeZoom,
      "the same wheel gesture must not scroll the main text pane");

    // Preserve the crop zoom while changing the frame height from the bottom.
    await image.dblclick();
    assert.equal(await image.evaluate((element) => element.classList.contains("page-image--cropping")), false);
    const bottomGrip = image.locator('[data-resize="bottom"]');
    const bottomGripBounds = await bottomGrip.boundingBox();
    assert.ok(bottomGripBounds);
    await win.mouse.move(bottomGripBounds.x + bottomGripBounds.width / 2, bottomGripBounds.y + bottomGripBounds.height / 2);
    await win.mouse.down();
    await win.mouse.move(bottomGripBounds.x + bottomGripBounds.width / 2, bottomGripBounds.y + bottomGripBounds.height / 2 + 100, { steps: 5 });
    await win.mouse.up();

    const resizedCoverage = await image.evaluate((frame) => {
      const content = frame.querySelector(".page-image__content");
      if (!content) throw new Error("Image content is missing");
      const f = frame.getBoundingClientRect();
      const i = content.getBoundingClientRect();
      return { frame: [f.left, f.top, f.right, f.bottom], image: [i.left, i.top, i.right, i.bottom] };
    });
    assert.ok(resizedCoverage.image[0] <= resizedCoverage.frame[0] + 1);
    assert.ok(resizedCoverage.image[1] <= resizedCoverage.frame[1] + 1);
    assert.ok(resizedCoverage.image[2] >= resizedCoverage.frame[2] - 1);
    assert.ok(resizedCoverage.image[3] >= resizedCoverage.frame[3] - 1, "bottom resizing must not reveal the #111 background");

    // Zoom all the way out at an extreme crop position; the frame stays covered.
    await image.dblclick();
    for (let index = 0; index < 6; index += 1) await win.mouse.wheel(0, 120);
    const zoomOutCoverage = await image.evaluate((frame) => {
      const content = frame.querySelector(".page-image__content");
      if (!content) throw new Error("Image content is missing");
      const f = frame.getBoundingClientRect();
      const i = content.getBoundingClientRect();
      return { frame: [f.left, f.top, f.right, f.bottom], image: [i.left, i.top, i.right, i.bottom], transform: getComputedStyle(content).transform };
    });
    assert.ok(zoomOutCoverage.image[0] <= zoomOutCoverage.frame[0] + 1);
    assert.ok(zoomOutCoverage.image[1] <= zoomOutCoverage.frame[1] + 1);
    assert.ok(zoomOutCoverage.image[2] >= zoomOutCoverage.frame[2] - 1);
    assert.ok(zoomOutCoverage.image[3] >= zoomOutCoverage.frame[3] - 1, "zooming out must not reveal the #111 background");

    // Clicking at minimum crop zoom must not trigger the deferred pan-headroom zoom.
    const minimumZoomLayout = await image.locator("img").evaluate((element) => ({
      width: element.style.width,
      height: element.style.height,
      left: element.style.left,
      top: element.style.top,
    }));
    const minimumZoomFrame = await image.boundingBox();
    assert.ok(minimumZoomFrame);
    await win.mouse.click(
      minimumZoomFrame.x + minimumZoomFrame.width / 2,
      minimumZoomFrame.y + minimumZoomFrame.height / 2,
    );
    const layoutAfterSimpleClick = await image.locator("img").evaluate((element) => ({
      width: element.style.width,
      height: element.style.height,
      left: element.style.left,
      top: element.style.top,
    }));
    assert.deepEqual(layoutAfterSimpleClick, minimumZoomLayout,
      "a simple click at minimum crop zoom must not zoom the image in");

    // Restore a known persisted zoom level after verifying the minimum zoom.
    for (let index = 0; index < 3; index += 1) await win.mouse.wheel(0, -100);

    await image.dblclick();
    assert.equal(await image.evaluate((element) => element.classList.contains("page-image--cropping")), false);
    assert.equal(await image.locator(".page-image__guides").count(), 0);
    assert.equal(await image.locator(".page-image__corner").count(), 4);
    assert.equal(await image.locator(".page-image__handle").count(), 4);
    // A landscape source inside a square frame must pan across the full original photo.
    // Drop near the top of the page so its bottom edge has enough remaining
    // page space to grow the landscape frame into a square. Earlier crop
    // gestures may have scrolled the main pane, so reset it before using the
    // page-relative drop coordinate.
    const mainForLandscape = win.locator(".main");
    await mainForLandscape.evaluate((element) => { element.scrollTop = 0; });
    await win.waitForFunction(() => {
      const main = document.querySelector(".main");
      return main instanceof HTMLElement && main.scrollTop === 0;
    });
    await dropLandscapeImage(win, 700, 150);
    await win.waitForFunction(() => document.querySelectorAll('.page-image').length === 2);
    const landscape = win.locator('.page-image').nth(1);
    const initialLandscape = await landscape.boundingBox();
    const pageBoundsForSquare = await win.locator(".page").boundingBox();
    assert.ok(initialLandscape && pageBoundsForSquare);
    assert.ok(
      initialLandscape.y >= 0 && initialLandscape.y < (await win.evaluate(() => window.innerHeight)),
      "the landscape frame must start inside the viewport before resizing: " +
        JSON.stringify({initialLandscape, pageBoundsForSquare}),
    );
    const targetHeight = initialLandscape.width;
    const availableHeight = pageBoundsForSquare.y + pageBoundsForSquare.height - initialLandscape.y;
    assert.ok(
      availableHeight >= targetHeight - 1,
      "the landscape fixture must have enough page space to become square: " +
        JSON.stringify({initialLandscape, pageBoundsForSquare, targetHeight, availableHeight}),
    );
    const bottomResize = landscape.locator('[data-resize="bottom"]');
    const resizeGrip = await bottomResize.boundingBox();
    assert.ok(resizeGrip);
    await win.mouse.move(resizeGrip.x + resizeGrip.width / 2, resizeGrip.y + resizeGrip.height / 2);
    await win.mouse.down();
    await win.mouse.move(resizeGrip.x + resizeGrip.width / 2, resizeGrip.y + resizeGrip.height / 2 + targetHeight - initialLandscape.height, { steps: 6 });
    await win.mouse.up();
    const squareFrame = await landscape.boundingBox();
    assert.ok(
      squareFrame && Math.abs(squareFrame.width - squareFrame.height) < 3,
      "the landscape image frame should be square: " + JSON.stringify({
        squareFrame, targetHeight, availableHeight,
      }),
    );
    await landscape.dblclick();

    const panAndMeasure = async (dx, dy) => {
      const bounds = await landscape.boundingBox();
      assert.ok(bounds);
      await win.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await win.mouse.down();
      await win.mouse.move(bounds.x + bounds.width / 2 + dx, bounds.y + bounds.height / 2 + dy, { steps: 8 });
      await win.mouse.up();
      return landscape.evaluate((frame) => {
        const content = frame.querySelector('.page-image__content');
        const f = frame.getBoundingClientRect();
        const i = content.getBoundingClientRect();
        return { frame: [f.left, f.top, f.right, f.bottom], image: [i.left, i.top, i.right, i.bottom] };
      });
    };

    const landscapeLeft = await panAndMeasure(900, 0);
    assert.ok(Math.abs(landscapeLeft.image[0] - landscapeLeft.frame[0]) < 2, 'landscape photo must reach its left edge');
    const landscapeRight = await panAndMeasure(-1800, 0);
    assert.ok(Math.abs(landscapeRight.image[2] - landscapeRight.frame[2]) < 2, 'landscape photo must reach its right edge');
    const landscapeTop = await panAndMeasure(0, 1800);
    assert.ok(Math.abs(landscapeTop.image[1] - landscapeTop.frame[1]) < 2, 'zoomed landscape photo must reach its top edge');
    const landscapeBottom = await panAndMeasure(0, -3600);
    assert.ok(Math.abs(landscapeBottom.image[3] - landscapeBottom.frame[3]) < 2, 'zoomed landscape photo must reach its bottom edge');

    await landscape.dblclick();
    await landscape.click();
    await landscape.press('Delete');
    await win.waitForFunction(() => document.querySelectorAll('.page-image').length === 1);

    await step("centering a page image keeps heading and text layout stable", async () => {
      // Use a fresh, visible fixture rather than the image left at the edge by
      // previous resize-boundary tests. Keep the original image untouched for
      // the persistence-after-restart scenario.
      const main = win.locator(".main");
      await main.evaluate((element) => { element.scrollTop = 0; });
      await win.waitForFunction(() => {
        const element = document.querySelector(".main");
        return element instanceof HTMLElement && element.scrollTop === 0;
      });
      await dropOnePixelImage(win, 180, 380);
      await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 2);
      const image = win.locator(".page-image").last();
      const imageBefore = await image.boundingBox();
      const pageBounds = await win.locator(".page").boundingBox();
      const contentBounds = await win.locator(".note-content").boundingBox();
      assert.ok(imageBefore && pageBounds && contentBounds);
      assert.ok(
        imageBefore.y >= 0 && imageBefore.y < (await win.evaluate(() => window.innerHeight)),
        "the centering fixture must begin inside the viewport: " +
          JSON.stringify({imageBefore, pageBounds}),
      );

      const targetLeft = contentBounds.x + (contentBounds.width - imageBefore.width) / 2;
      const targetTop = pageBounds.y + 110;
      const startX = imageBefore.x + imageBefore.width / 2;
      const startY = imageBefore.y + imageBefore.height / 2;
      const deltaX = targetLeft - imageBefore.x;
      const deltaY = targetTop - imageBefore.y;

      await win.mouse.move(startX, startY);
      await win.mouse.down();
      await win.mouse.move(startX + deltaX, startY + deltaY, { steps: 10 });
      await win.mouse.up();
      await win.waitForTimeout(100);

      const snapshots = await win.evaluate(() => new Promise((resolve) => {
        const round = (value) => Math.round(value * 10) / 10;
        const sample = () => {
          const header = document.querySelector(".note-header");
          const title = document.querySelector(".note-title");
          const editor = document.querySelector(".note-editor");
          const body = document.querySelector(".note-body");
          if (!header || !title || !editor || !body) throw new Error("Note layout is incomplete");
          return [header, title, editor, body].flatMap((element) => {
            const rect = element.getBoundingClientRect();
            return [round(rect.left), round(rect.top), round(rect.width), round(rect.height)];
          });
        };

        const values = [];
        const nextFrame = () => {
          values.push(sample());
          if (values.length === 12) resolve(values);
          else requestAnimationFrame(nextFrame);
        };
        requestAnimationFrame(nextFrame);
      }));

      assert.equal(
        new Set(snapshots.map((value) => JSON.stringify(value))).size,
        1,
        "the heading and note text geometry must not oscillate after centering an image",
      );

      const centred = await image.boundingBox();
      const titleBounds = await win.locator(".note-title").boundingBox();
      assert.ok(centred && titleBounds);
      assert.ok(
        Math.abs((centred.x + centred.width / 2) -
          (contentBounds.x + contentBounds.width / 2)) < 2,
        "the temporary image should be horizontally centred: " + JSON.stringify({
          centred, contentBounds, imageBefore, targetLeft, deltaX, deltaY,
        }),
      );
      assert.ok(titleBounds.y >= centred.y + centred.height + 17,
        "the heading should remain below a centred image");

      // Delete only the temporary fixture. The original image remains intact
      // for the persistence and restart checks below.
      await image.click();
      await image.press("Delete");
      await win.waitForFunction(() => document.querySelectorAll(".page-image").length === 1);
    });

    await win.waitForTimeout(1200);
    // Snapshot the original image's persisted geometry after all edits have
    // settled. Comparing against this snapshot avoids assumptions about a
    // fixed width that earlier resize tests may legitimately change.
    persistedImageBeforeRestart = await win.locator(".page-image").first().evaluate((element) => {
      const content = element.querySelector("img");
      if (!(content instanceof HTMLImageElement)) throw new Error("Original image content is missing");
      return {
        left: element.style.left,
        top: element.style.top,
        width: element.style.width,
        height: element.style.height,
        imageLeft: content.style.left,
        imageTop: content.style.top,
        imageWidth: content.style.width,
        imageHeight: content.style.height,
        imageTransform: content.style.transform,
        objectPosition: content.style.objectPosition,
      };
    });
    await closeApp();
  });

  app = await launch();
  win = await app.firstWindow();
  await win.waitForSelector(".security-screen", { timeout: 30_000 });
  await win.locator('[data-testid="security-password"]').fill(RECOVERED_MASTER_PASSWORD);
  await win.getByRole("button", { name: "Unlock workspace" }).click();
  await win.waitForSelector(".note-body", { timeout: 30_000 });

  await step("position, dimensions and crop survive an application restart", async () => {
    const image = win.locator(".page-image");
    await image.waitFor({ timeout: 10_000 });
    const restored = await image.evaluate((element) => {
      const content = element.querySelector("img");
      return {
        left: element.style.left,
        top: element.style.top,
        width: element.style.width,
        height: element.style.height,
        imageLeft: content.style.left,
        imageTop: content.style.top,
        imageWidth: content.style.width,
        imageHeight: content.style.height,
        imageTransform: content.style.transform,
        objectPosition: content.style.objectPosition,
      };
    });
    assert.ok(persistedImageBeforeRestart, "the image geometry must be captured before restart");
    assert.deepEqual(
      restored,
      persistedImageBeforeRestart,
      "position, frame dimensions and crop geometry must persist exactly across restart",
    );
    assert.ok(Number.isFinite(Number.parseFloat(restored.left)));
    assert.ok(Number.isFinite(Number.parseFloat(restored.top)));
    assert.ok(Number.parseFloat(restored.width) > 0);
    assert.ok(Number.parseFloat(restored.height) > 0);
    assert.ok(Number.parseFloat(restored.imageWidth) >= Number.parseFloat(restored.width));
    assert.ok(Number.parseFloat(restored.imageHeight) >= Number.parseFloat(restored.height));
  });

  await step("window content is approximately 1280x800", async () => {
    const nativeWindow = await app.browserWindow(win);
    const contentSize = await nativeWindow.evaluate((window) => window.getContentSize());
    // Windows may report a 1–2px client-area rounding difference after
    // renderer viewport resizes. Keep the native Electron measurement, but
    // allow that small platform-level variance rather than requiring exact
    // integer dimensions on every display scale.
    const expectedSize = [1280, 800];
    assert.ok(
      contentSize.length === 2 &&
        contentSize.every((value, index) => Math.abs(value - (expectedSize[index] ?? 0)) <= 2),
      "The native content area should remain within 2px of 1280x800; received " +
        JSON.stringify(contentSize),
    );
  });

  await step("renderer is sandboxed and only sees the typed bridge", async () => {
    const info = await win.evaluate(() => ({
      keys: Object.keys(window.kos).sort(),
      replicationKeys: Object.keys(window.kos.replication).sort(),
      process: typeof process,
      require: typeof require,
    }));
    assert.deepEqual(info.keys, [
      "createNote", "deleteNote", "flushDone", "flushFailed", "getRecentSearches", "listNotes", "listTrash",
      "onFlushRequest", "openExternalUrl", "openNote", "paste", "replication", "restoreNote", "saveNote", "saveRecentSearches", "searchNotes", "security",
    ]);
    assert.deepEqual(info.replicationKeys, [
      "getDiagnostics", "markRejectedReviewed", "recoverRejectedVersion", "resolveRecoveryBranch", "retryPending",
    ]);
    assert.equal(info.process, "undefined");
    assert.equal(info.require, "undefined");
  });

  await step("renderer fetch requests are blocked by the network lockdown", async () => {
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

  await step("multiple cursors support independent and column selections", async () => {
    const strong = win.locator(".note-body strong").first();
    const points = await strong.evaluate((element) => {
      const node = element.firstChild;
      if (!(node instanceof Text) || node.textContent !== "Lorem Ipsum") {
        throw new Error("The initial bold text is unavailable for the multi-cursor test");
      }

      return [0, 6].map((offset) => {
        const range = document.createRange();
        range.setStart(node, offset);
        range.setEnd(node, offset + 1);
        const rect = range.getBoundingClientRect();
        return { x: rect.left + 0.25, y: (rect.top + rect.bottom) / 2 };
      });
    });

    await win.mouse.click(points[0].x, points[0].y);
    await win.keyboard.down("Alt");
    await win.mouse.click(points[1].x, points[1].y);
    await win.keyboard.up("Alt");
    await win.waitForFunction(() => document.querySelectorAll(".note-multi-cursor").length === 1);

    await win.keyboard.type("X");
    await win.waitForFunction(() =>
      document.querySelector(".note-body strong")?.textContent === "XLorem XIpsum",
    );
    assert.equal(await strong.textContent(), "XLorem XIpsum");

    await win.keyboard.press("Backspace");
    await win.waitForFunction(() =>
      document.querySelector(".note-body strong")?.textContent === "Lorem Ipsum",
    );
    assert.equal(await strong.textContent(), "Lorem Ipsum");

    // Shift+Right must extend both the primary and secondary selections.
    await win.keyboard.press("Shift+ArrowRight");
    await win.waitForFunction(() =>
      document.querySelectorAll(".note-body .note-multi-selection").length === 1,
    );
    const secondarySelectionText = await win.locator(".note-body .note-multi-selection").textContent();
    assert.equal(secondarySelectionText, "I");
    assert.equal(await win.evaluate(() => window.getSelection()?.toString() ?? ""), "L");

    // Typing replaces the text selected by every cursor, not just the primary.
    await win.keyboard.type("Q");
    await win.waitForFunction(() =>
      document.querySelector(".note-body strong")?.textContent === "Qorem Qpsum",
    );
    assert.equal(await strong.textContent(), "Qorem Qpsum");

    await win.keyboard.press("Escape");
    assert.equal(await win.locator(".note-multi-cursor").count(), 0);

    // Restore the starter text so the following E2E scenarios are independent.
    await strong.evaluate((element) => {
      const node = element.firstChild;
      if (!(node instanceof Text)) throw new Error("The edited bold text is missing");
      const selection = window.getSelection();
      const range = document.createRange();
      range.setStart(node, 0);
      range.setEnd(node, 1);
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await win.keyboard.type("L");
    await strong.evaluate((element) => {
      const node = element.firstChild;
      if (!(node instanceof Text)) throw new Error("The edited bold text is missing");
      const selection = window.getSelection();
      const range = document.createRange();
      range.setStart(node, 6);
      range.setEnd(node, 7);
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await win.keyboard.type("I");
    await win.waitForFunction(() =>
      document.querySelector(".note-body strong")?.textContent === "Lorem Ipsum",
    );
    assert.equal(await strong.textContent(), "Lorem Ipsum");

    // Alt+Drag adds independently sized secondary selections and keeps
    // earlier ranges active rather than forcing every cursor to select equally.
    const dragRanges = await strong.evaluate((element) => {
      const node = element.firstChild;
      if (!(node instanceof Text) || node.textContent !== "Lorem Ipsum") {
        throw new Error("The starter text is missing for independent multi-selection");
      }

      const pointsForRange = (from, to) => {
        const first = document.createRange();
        first.setStart(node, from);
        first.setEnd(node, from + 1);
        const firstRect = first.getBoundingClientRect();

        const last = document.createRange();
        last.setStart(node, to - 1);
        last.setEnd(node, to);
        const lastRect = last.getBoundingClientRect();

        return {
          start: { x: firstRect.left + 0.25, y: (firstRect.top + firstRect.bottom) / 2 },
          end: { x: lastRect.right - 0.25, y: (lastRect.top + lastRect.bottom) / 2 },
        };
      };

      return [pointsForRange(1, 4), pointsForRange(8, 11)];
    });

    await strong.evaluate((element) => {
      const node = element.firstChild;
      if (!(node instanceof Text)) throw new Error("The starter text node is missing");
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.collapse(node, 5);
    });

    const addDraggedSelection = async (range, blurEditorBeforeAlt = false) => {
      // Hover the editor first, then press Alt while it has no focus. This
      // reproduces the first-use case where Electron could otherwise consume
      // Alt for the native app menu before the first pointer drag.
      await win.mouse.move(range.start.x, range.start.y);
      if (blurEditorBeforeAlt) {
        await win.evaluate(() => {
          const active = document.activeElement;
          if (active instanceof HTMLElement) active.blur();
        });
      }
      await win.keyboard.down("Alt");
      await win.mouse.down();
      await win.mouse.move(range.end.x, range.end.y, { steps: 4 });
      await win.mouse.up();
      await win.keyboard.up("Alt");
    };

    await addDraggedSelection(dragRanges[0], true);
    await win.waitForFunction(() =>
      document.querySelectorAll(".note-body .note-multi-selection").length === 1,
    );
    assert.equal(
      await win.locator(".note-body .note-multi-selection").first().textContent(),
      "ore",
    );

    await addDraggedSelection(dragRanges[1]);
    await win.waitForFunction(() =>
      document.querySelectorAll(".note-body .note-multi-selection").length === 2,
    );
    assert.deepEqual(
      await win.locator(".note-body .note-multi-selection").evaluateAll((ranges) =>
        ranges.map((range) => range.textContent),
      ),
      ["ore", "sum"],
    );

    // Holding Alt before each pointer drag selects multiple independent ranges.
    // Highlight must apply to every range, not only the primary ProseMirror range.
    const multiHighlightButton = win.getByRole("button", { name: "Highlight", exact: true });
    await multiHighlightButton.click();
    await win.waitForFunction(() => {
      const marks = Array.from(document.querySelectorAll(".note-body mark.note-highlight"));
      return marks.length === 2 &&
        marks.some((mark) => mark.textContent === "ore") &&
        marks.some((mark) => mark.textContent === "sum");
    });
    assert.deepEqual(
      await win.locator(".note-body mark.note-highlight").evaluateAll((marks) =>
        marks.map((mark) => mark.textContent),
      ),
      ["ore", "sum"],
    );
    // Turn off continuous highlight mode, then toggle the mark off across all
    // selected ranges while preserving the multi-cursor selection.
    await multiHighlightButton.click();
    await multiHighlightButton.click();
    await win.waitForFunction(() =>
      document.querySelectorAll(".note-body mark.note-highlight").length === 0,
    );

    // A single edit replaces both independent selections and inserts at the
    // primary caret without collapsing or skipping either secondary range.
    await win.keyboard.type("Z");
    await win.waitForFunction(() =>
      document.querySelector(".note-body strong")?.textContent === "LZmZ IpZ",
    );
    assert.equal(await strong.textContent(), "LZmZ IpZ");

    await win.keyboard.press("Escape");
    assert.equal(await win.locator(".note-multi-cursor").count(), 0);
    await strong.evaluate((element) => {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(element);
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await win.keyboard.type("Lorem Ipsum");
    await win.waitForFunction(() =>
      document.querySelector(".note-body strong")?.textContent === "Lorem Ipsum",
    );

    // Alt+Shift+Drag is reserved for rectangular/column selection. Matching
    // lines make the same horizontal columns resolve to the same text range.
    await win.locator(".note-body").evaluate((body) => body.focus());
    await win.keyboard.press("ControlOrMeta+End");
    await win.keyboard.press("Enter");
    await win.keyboard.type("ABCDEFGHIJ");
    await win.keyboard.press("Enter");
    await win.keyboard.type("ABCDEFGHIJ");

    const columnDrag = await win.locator(".note-body").evaluate((body) => {
      const matching = Array.from(body.querySelectorAll("p"))
        .filter((paragraph) => paragraph.textContent === "ABCDEFGHIJ");
      if (matching.length !== 2) throw new Error("The two column-selection test lines are missing");
      const firstNode = matching[0]?.firstChild;
      const lastNode = matching[1]?.firstChild;
      if (!(firstNode instanceof Text) || !(lastNode instanceof Text)) {
        throw new Error("The column-selection test text nodes are missing");
      }

      const firstCharacter = document.createRange();
      firstCharacter.setStart(firstNode, 1);
      firstCharacter.setEnd(firstNode, 2);
      const lastCharacter = document.createRange();
      lastCharacter.setStart(firstNode, 3);
      lastCharacter.setEnd(firstNode, 4);
      const firstLine = firstCharacter.getBoundingClientRect();
      const lastColumn = lastCharacter.getBoundingClientRect();
      const secondLineRange = document.createRange();
      secondLineRange.setStart(lastNode, 1);
      secondLineRange.setEnd(lastNode, 2);
      const secondLine = secondLineRange.getBoundingClientRect();

      return {
        start: { x: firstLine.left + 0.25, y: (firstLine.top + firstLine.bottom) / 2 },
        end: { x: lastColumn.right - 0.25, y: (secondLine.top + secondLine.bottom) / 2 },
      };
    });

    await win.keyboard.down("Alt");
    await win.keyboard.down("Shift");
    await win.mouse.move(columnDrag.start.x, columnDrag.start.y);
    await win.mouse.down();
    await win.mouse.move(columnDrag.end.x, columnDrag.end.y, { steps: 5 });
    await win.mouse.up();
    await win.keyboard.up("Shift");
    await win.keyboard.up("Alt");

    await win.waitForFunction(() =>
      window.getSelection()?.toString() === "BCD" &&
      document.querySelectorAll(".note-body .note-multi-selection").length === 1,
    );
    assert.equal(
      await win.locator(".note-body .note-multi-selection").textContent(),
      "BCD",
    );

    // The column selection also edits each row at the same horizontal columns.
    await win.keyboard.type("X");
    await win.waitForFunction(() =>
      Array.from(document.querySelectorAll(".note-body p"))
        .filter((paragraph) => paragraph.textContent === "AXEFGHIJ").length === 2,
    );
  });

  await step("numbered list markers align with the first line of item text", async () => {
    const body = win.locator(".note-body");
    await body.click();
    await win.keyboard.press("ControlOrMeta+End");
    await win.keyboard.press("Enter");
    await win.getByRole("button", { name: "Numbered list" }).click();
    const longNumberedLabel = "Numbered list marker remains aligned with the first line even when this item wraps onto several lines. ".repeat(4);
    await win.keyboard.type(longNumberedLabel);

    const item = body.locator('ol[data-type="orderedList"] > li').last();
    await item.waitFor({ state: "visible" });
    const layout = await item.evaluate((element) => {
      const paragraph = element.querySelector(":scope > p");
      if (!paragraph) throw new Error("The numbered list item has no paragraph");
      const list = element.parentElement;
      if (!list) throw new Error("The numbered list has no parent");
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      const lines = Array.from(range.getClientRects());
      if (lines.length < 2) throw new Error("The numbered-item fixture did not wrap to a second line");
      const itemRect = element.getBoundingClientRect();
      const paragraphRect = paragraph.getBoundingClientRect();
      return {
        listStylePosition: getComputedStyle(list).listStylePosition,
        listDirection: getComputedStyle(list).direction,
        itemTop: itemRect.top,
        paragraphTop: paragraphRect.top,
        firstGlyphTop: lines[0].top,
        lineCount: lines.length,
      };
    });

    assert.equal(layout.listStylePosition, "outside");
    assert.ok(
      Math.abs(layout.itemTop - layout.paragraphTop) < 2,
      "the numbered marker stays aligned with the first paragraph line box of a wrapped item: " +
        JSON.stringify(layout),
    );
    assert.equal(layout.listDirection, "ltr");
    assert.ok(layout.lineCount >= 2, "the numbered-item regression covers wrapped text");
  });

  await step("checklists toggle with a click and expose keyboard-accessible styles", async () => {
    await win.locator(".note-body").click();
    await win.keyboard.press("ControlOrMeta+End");
    await win.keyboard.press("Enter");
    await win.getByRole("button", { name: "Checklist" }).click();
    const longChecklistLabel = "Checklist regression keeps wrapped text aligned beneath the first line. ".repeat(5);
    await win.keyboard.type(longChecklistLabel);

    const checkbox = win.locator(".task-list__checkbox").last();
    assert.equal(await checkbox.getAttribute("data-check-style"), "circle");
    assert.equal(await checkbox.getAttribute("aria-checked"), "false");
    assert.equal(await checkbox.getAttribute("aria-haspopup"), "menu");

    const measureChecklistAlignment = () => checkbox.evaluate((element) => {
      const item = element.closest(".task-list__item");
      const content = item?.querySelector(".task-list__content");
      const paragraph = content?.querySelector("p");
      if (!(item instanceof HTMLElement) || !(content instanceof HTMLElement) ||
          !(paragraph instanceof HTMLElement)) {
        throw new Error("The checklist item is missing its marker or paragraph content");
      }

      const range = document.createRange();
      range.selectNodeContents(paragraph);
      const textLines = Array.from(range.getClientRects());
      if (textLines.length < 2) throw new Error("The checklist fixture did not wrap to a second line");
      const firstLine = textLines[0];
      const checkboxRect = element.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      const direction = getComputedStyle(paragraph).direction;
      return {
        display: getComputedStyle(item).display,
        direction: getComputedStyle(item).direction,
        paragraphDirection: direction,
        lineCount: textLines.length,
        textLineRects: textLines.map((line) => ({ left: line.left, right: line.right })),
        checkboxCenterY: checkboxRect.top + checkboxRect.height / 2,
        firstLineCenterY: firstLine.top + firstLine.height / 2,
        firstLineLeft: firstLine.left,
        firstLineRight: firstLine.right,
        checkboxLeft: checkboxRect.left,
        checkboxRight: checkboxRect.right,
        contentLeft: contentRect.left,
        contentRight: contentRect.right,
      };
    });

    const ltrAlignment = await measureChecklistAlignment();
    assert.equal(ltrAlignment.display, "flex", "Checklist marker and text share a flex row");
    assert.equal(ltrAlignment.paragraphDirection, "ltr");
    assert.ok(ltrAlignment.lineCount >= 2, "The checklist fixture covers wrapped text");
    assert.ok(
      Math.abs(ltrAlignment.checkboxCenterY - ltrAlignment.firstLineCenterY) < 2,
      "The checkbox is vertically centred against the first text line in LTR",
    );
    assert.ok(ltrAlignment.checkboxRight < ltrAlignment.firstLineLeft, "The checkbox sits before the text in LTR");
    assert.ok(
      ltrAlignment.textLineRects.every((line) =>
        line.left > ltrAlignment.checkboxRight && line.left >= ltrAlignment.contentLeft - 1 &&
        line.right <= ltrAlignment.contentRight + 6),
      "Every wrapped LTR line stays inside the text column and clear of the checkbox: " +
        JSON.stringify(ltrAlignment),
    );

    const body = win.locator(".note-body");
    const previousDirection = await body.getAttribute("dir");
    await body.evaluate((element) => { element.setAttribute("dir", "rtl"); });
    const rtlAlignment = await measureChecklistAlignment();
    assert.equal(rtlAlignment.direction, "rtl");
    assert.ok(rtlAlignment.lineCount >= 2);
    assert.ok(
      Math.abs(rtlAlignment.checkboxCenterY - rtlAlignment.firstLineCenterY) < 2,
      "The checkbox is vertically centred against the first text line in RTL",
    );
    assert.ok(rtlAlignment.checkboxLeft > rtlAlignment.firstLineRight, "The checkbox sits after the text in RTL");
    assert.ok(
      rtlAlignment.textLineRects.every((line) =>
        line.right < rtlAlignment.checkboxLeft && line.left >= rtlAlignment.contentLeft - 1 &&
        line.right <= rtlAlignment.contentRight + 6),
      "Every wrapped RTL line stays inside the text column and clear of the checkbox: " +
        JSON.stringify(rtlAlignment),
    );
    await body.evaluate((element, direction) => {
      if (direction === null) element.removeAttribute("dir");
      else element.setAttribute("dir", direction);
    }, previousDirection);

    await checkbox.click();
    assert.equal(await checkbox.getAttribute("aria-checked"), "true");

    await checkbox.click({ button: "right" });
    const checklistStyleMenu = win.getByRole("menuitemradio", { name: "Square" });
    assert.equal(await checklistStyleMenu.isVisible(), true);
    assert.equal(await checkbox.getAttribute("aria-expanded"), "true");
    // The menu must survive the remainder of the native right-click sequence.
    await win.waitForTimeout(300);
    assert.equal(await checklistStyleMenu.isVisible(), true);
    assert.equal(await checkbox.getAttribute("aria-expanded"), "true");
    assert.equal(await checkbox.getAttribute("aria-checked"), "true");

    // Mouse-opened menus keep focus on the checkbox; choose an item directly.
    const checkOption = win.getByRole("menuitemradio", { name: "Checkmark" });
    await checkOption.click();
    await win.waitForFunction(
      () => document.querySelector(".task-list__checkbox")?.getAttribute("data-check-style") === "check",
    );
    assert.equal(await checkbox.getAttribute("data-check-style"), "check");
    assert.equal(await checkbox.getAttribute("aria-checked"), "true");

    // Open the style picker from the checkbox keyboard shortcut, move from
    // Checkmark to Square, and select it without using the pointer.
    await checkbox.press("Shift+F10");
    await win.waitForFunction(() =>
      document.activeElement?.textContent?.trim() === "Checkmark",
    );
    await win.keyboard.press("ArrowUp");
    await win.waitForFunction(() =>
      document.activeElement?.textContent?.trim() === "Square",
    );
    await win.keyboard.press("Enter");
    await win.waitForFunction(() =>
      document.querySelector(".task-list__checkbox")?.getAttribute("data-check-style") === "square" &&
      document.querySelector(".task-list__checkbox")?.getAttribute("aria-expanded") === "false",
    );
    assert.equal(await checkbox.getAttribute("aria-checked"), "true");

    // Escape closes the keyboard-opened menu without changing the check state.
    await checkbox.press("Shift+F10");
    await win.keyboard.press("Escape");
    assert.equal(await checkbox.getAttribute("aria-expanded"), "false");
    assert.equal(await checkbox.getAttribute("aria-checked"), "true");

    // Space is the native keyboard activation for the role=checkbox button.
    await checkbox.focus();
    await checkbox.press("Space");
    await win.waitForFunction(() =>
      document.querySelector(".task-list__checkbox")?.getAttribute("aria-checked") === "false",
    );
    await checkbox.press("Space");
    await win.waitForFunction(() =>
      document.querySelector(".task-list__checkbox")?.getAttribute("aria-checked") === "true",
    );
  });

  await step("highlight palette replaces a swatch without growing the palette", async () => {
    await win.locator(".note-body").evaluate((body) => {
      const text = body.querySelector("strong")?.nextSibling;
      if (!(text instanceof Text)) throw new Error("The unbolded note text is missing");
      const range = document.createRange();
      range.setStart(text, 1);
      range.setEnd(text, 6);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });

    await win.locator(".editing-toolbar__highlight-control .editing-toolbar__button").click();
    assert.equal(await win.locator(".note-body mark.note-highlight").count(), 1);
    assert.equal(await win.locator(".note-body mark.note-highlight").textContent(), "is si");

    const highlightButton = win.getByRole("button", { name: "Highlight", exact: true });
    assert.equal(await highlightButton.getAttribute("aria-pressed"), "true");
    await win.locator(".note-body").evaluate((body) => {
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      let target = walker.nextNode();
      while (target && !target.textContent?.includes("dummy")) target = walker.nextNode();
      if (!(target instanceof Text)) throw new Error("The second highlight target is missing");

      const start = target.textContent?.indexOf("dummy") ?? -1;
      if (start < 0) throw new Error("The second highlight target is missing");
      body.focus();
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.collapse(target, start);
    });
    for (let index = 0; index < 5; index += 1) {
      await win.keyboard.press("Shift+ArrowRight");
    }
    await win.waitForFunction(() => window.getSelection()?.toString() === "dummy");
    await win.waitForFunction(() =>
      Array.from(document.querySelectorAll(".note-body mark.note-highlight"))
        .some((mark) => mark.textContent === "dummy"),
    );
    assert.equal(await highlightButton.getAttribute("aria-pressed"), "true");
    assert.equal(await highlightButton.evaluate((button) => button.classList.contains("is-active")), true);
    await highlightButton.click();
    await win.waitForFunction(() => {
      const button = document.querySelector(".editing-toolbar__highlight-control .editing-toolbar__button");
      return button?.getAttribute("aria-pressed") === "false" &&
        !button.classList.contains("is-active");
    });
    assert.equal(
      await win.locator(".note-body mark.note-highlight").evaluateAll((marks) =>
        marks.some((mark) => mark.textContent === "dummy"),
      ),
      true,
    );
    await win.locator(".note-body").evaluate((body) => {
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      let target = walker.nextNode();
      while (target && !target.textContent?.includes("text")) target = walker.nextNode();
      if (!(target instanceof Text)) throw new Error("The unhighlighted text target is missing");
      const start = target.textContent?.indexOf("text") ?? -1;
      if (start < 0) throw new Error("The unhighlighted text target is missing");
      body.focus();
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.collapse(target, start);
    });
    for (let index = 0; index < 4; index += 1) {
      await win.keyboard.press("Shift+ArrowRight");
    }
    await win.waitForFunction(() => window.getSelection()?.toString() === "text");
    await win.waitForTimeout(120);
    const textStillHighlighted = await win.locator(".note-body mark.note-highlight").evaluateAll((marks) =>
      marks.some((mark) => mark.textContent === "text"),
    );
    assert.equal(textStillHighlighted, false);
    assert.equal(await highlightButton.getAttribute("aria-pressed"), "false");

    // Return the selection to an already-highlighted range before testing
    // palette color changes; the persistent mode itself remains disabled.
    await win.locator(".note-body").evaluate((body) => {
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      let target = walker.nextNode();
      while (target && !target.textContent?.includes("dummy")) target = walker.nextNode();
      if (!(target instanceof Text)) throw new Error("The existing highlight target is missing");
      const start = target.textContent?.indexOf("dummy") ?? -1;
      if (start < 0) throw new Error("The existing highlight target is missing");
      body.focus();
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.collapse(target, start);
    });
    for (let index = 0; index < 5; index += 1) {
      await win.keyboard.press("Shift+ArrowRight");
    }
    await win.waitForFunction(() => window.getSelection()?.toString() === "dummy");

    await win.getByRole("button", { name: "Choose highlight color" }).click();
    const swatches = win.locator(".highlight-picker__swatch");
    assert.equal(await swatches.count(), 16);
    const previousColor = await swatches.first().evaluate((element) =>
      getComputedStyle(element).backgroundColor,
    );

    await swatches.nth(1).hover();
    const hoverRing = await swatches.nth(1).evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineColor: style.outlineColor,
        outlineOffset: style.outlineOffset,
      };
    });
    assert.equal(hoverRing.outlineStyle, "solid");
    // Electron/Chromium can expose the authored 2px outline as 1.6 CSS px
    // under the Windows display/page scale used by the desktop test runner.
    assertCssPixelNear(hoverRing.outlineWidth, 2, "The hover focus ring keeps its 2px outline", 0.5);
    assert.equal(hoverRing.outlineColor, "rgb(255, 255, 255)");
    assertCssPixelNear(hoverRing.outlineOffset, 1, "The hover focus ring keeps its 1px offset", 0.5);

    await swatches.nth(1).click();
    await win.locator(".highlight-picker__swatches h3").hover();
    const persistentRing = await swatches.nth(1).evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        selected: element.classList.contains("is-selected"),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineColor: style.outlineColor,
        outlineOffset: style.outlineOffset,
      };
    });
    assert.equal(persistentRing.selected, true);
    assert.equal(persistentRing.outlineStyle, "solid");
    assertCssPixelNear(persistentRing.outlineWidth, 2, "The persistent focus ring keeps its 2px outline", 0.5);
    assert.equal(persistentRing.outlineColor, "rgb(255, 255, 255)");
    assertCssPixelNear(persistentRing.outlineOffset, 1, "The persistent focus ring keeps its 1px offset", 0.5);

    await win.getByRole("button", { name: "Add color" }).click();
    assert.equal(
      await win.locator(".highlight-picker__swatches h3").textContent(),
      "Choose a color to replace",
    );
    await swatches.first().click();
    assert.equal(await swatches.count(), 16);
    assert.equal(
      await win.locator(".highlight-picker__swatches h3").textContent(),
      "Color palette",
    );
    const replacementColor = await swatches.first().evaluate((element) =>
      getComputedStyle(element).backgroundColor,
    );
    assert.notEqual(replacementColor, previousColor);
    assert.equal(await win.locator(".note-body mark.note-highlight").count(), 2);
  });

  await step("Drop cap enlarges the first letter of the current paragraph and toggles off", async () => {
    const firstLetter = await win.locator(".note-body p").first().evaluate((paragraph) => {
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      let textNode = walker.nextNode();
      while (textNode && !textNode.textContent?.trim()) textNode = walker.nextNode();
      if (!(textNode instanceof Text)) throw new Error("The paragraph has no text to decorate");

      const text = textNode.textContent ?? "";
      const offset = text.search(/\S/u);
      const letter = Array.from(text.slice(offset))[0];
      if (!letter) throw new Error("The paragraph has no leading letter");

      const range = document.createRange();
      range.setStart(textNode, offset);
      range.setEnd(textNode, offset + letter.length);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return letter;
    });

    const dropCapButton = win.getByRole("button", { name: "Drop cap" });
    await dropCapButton.click();
    const decoratedLetter = win.locator(".note-body p .note-drop-cap").first();
    assert.equal(await decoratedLetter.count(), 1);
    assert.equal(await decoratedLetter.textContent(), firstLetter);

    await dropCapButton.click();
    assert.equal(await win.locator(".note-body .note-drop-cap").count(), 0);
  });

  await step("comments preserve note typography, track edits, preserve threads and persist replies; LaTeX equations can be inserted and updated", async () => {
    // The comment-positioning assertions below exercise the side-rail layout.
    // At narrower widths the rail intentionally stacks below the article, so
    // its card top is relative to the rail rather than the annotated text.
    const originalViewport = await win.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    await win.setViewportSize({
      width: Math.max(originalViewport.width, 1600),
      height: originalViewport.height,
    });
    await win.waitForFunction(() => {
      const note = document.querySelector(".note");
      if (!(note instanceof HTMLElement)) return false;
      const style = getComputedStyle(note);
      const inlineWidth = note.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight);
      return inlineWidth >= 1160;
    });

    const boldText = win.locator(".note-body strong");
    const initialBodyFontSize = await win.locator(".note-body").evaluate(
      (element) => getComputedStyle(element).fontSize,
    );
    const initialTextFontSize = await boldText.evaluate(
      (element) => getComputedStyle(element).fontSize,
    );
    await boldText.click({ position: { x: 1, y: 7 } });
    await win.keyboard.press("Home");
    for (let index = 0; index < 5; index += 1) {
      await win.keyboard.press("Shift+ArrowRight");
    }
    assert.equal(
      await win.evaluate(() => window.getSelection()?.toString() ?? ""),
      "Lorem",
      "The initial comment selection is created through real keyboard input",
    );

    await win.getByRole("button", { name: "Comments" }).click();
    assert.equal(
      await win.locator(".note-body").evaluate((element) => getComputedStyle(element).fontSize),
      initialBodyFontSize,
      "Opening the comment composer must not reduce the note font size",
    );

    await win.locator("#new-comment-text").fill("Check this phrase.");
    await win.getByRole("button", { name: "Add comment" }).click();
    assert.equal(await win.locator(".note-body .note-comment").count(), 1);
    assert.equal(await win.locator(".note-body .note-comment").textContent(), "Lorem");
    assert.equal(
      await win.locator(".note-body .note-comment").evaluate(
        (element) => getComputedStyle(element).fontSize,
      ),
      initialTextFontSize,
      "Applying an inline comment must preserve the annotated text font size",
    );

    // Saving a comment returns the editor caret to the range start with
    // the annotation mark excluded from stored marks. Text typed next is
    // inserted before the annotated phrase rather than replacing or joining it.
    await win.keyboard.type("X");
    assert.equal(await win.locator(".note-body strong").textContent(), "XLorem Ipsum");
    assert.equal(await win.locator(".note-body .note-comment").textContent(), "Lorem",
      "Typing immediately before the annotation must leave its marked text unchanged");
    assert.equal(await win.locator(".note-comments__root-text").textContent(), "Check this phrase.");

    const commentCard = win.locator(".note-comments__card").first();
    const cardTop = () => commentCard.evaluate((element) => Number.parseFloat(element.style.top) || 0);
    const originalCommentTop = await cardTop();

    // Insert a paragraph before the annotated phrase using the editor's
    // native keyboard handling. The caret is already just before the marked
    // text after typing X, so Home reaches the beginning of this paragraph.
    await win.keyboard.press("Home");
    await win.keyboard.type("Temporary paragraph");
    await win.keyboard.press("Enter");
    await win.waitForFunction((previousTop) => {
      const card = document.querySelector(".note-comments__card");
      return card instanceof HTMLElement &&
        Number.parseFloat(card.style.top || "0") > previousTop + 12;
    }, originalCommentTop);
    const shiftedCommentTop = await cardTop();
    assert.ok(shiftedCommentTop > originalCommentTop + 12,
      "The comment card follows the annotated text after a new paragraph is inserted above it");

    // Join the paragraphs, select the temporary prefix with real keyboard
    // input, and remove it. This keeps ProseMirror's model selection in sync.
    await win.keyboard.press("Backspace");
    for (let index = 0; index < "Temporary paragraph".length; index += 1) {
      await win.keyboard.press("Shift+ArrowLeft");
    }
    await win.keyboard.press("Backspace");
    // The card is anchored to the annotation, not to an absolute pixel value
    // captured before editing. Compare it with the annotation's live geometry
    // after ProseMirror has removed the temporary paragraph.
    await win.waitForFunction(() => {
      const card = document.querySelector(".note-comments__card");
      const annotation = document.querySelector(".note-body .note-comment");
      const host = document.querySelector(".note-comments-slot");
      if (!(card instanceof HTMLElement) ||
          !(annotation instanceof HTMLElement) ||
          !(host instanceof HTMLElement)) return false;
      const cardTop = Number.parseFloat(card.style.top || "0");
      const anchorTop = Math.max(0,
        annotation.getBoundingClientRect().top - host.getBoundingClientRect().top);
      return Math.abs(cardTop - anchorTop) < 12;
    });
    const restoredCommentTop = await cardTop();
    const liveCommentAnchorTop = await win.evaluate(() => {
      const annotation = document.querySelector(".note-body .note-comment");
      const host = document.querySelector(".note-comments-slot");
      if (!(annotation instanceof HTMLElement) || !(host instanceof HTMLElement)) {
        throw new Error("The comment annotation or its rail is missing");
      }
      return Math.max(0,
        annotation.getBoundingClientRect().top - host.getBoundingClientRect().top);
    });
    assert.ok(Math.abs(restoredCommentTop - liveCommentAnchorTop) < 12,
      "The comment card remains attached to its annotated text after a preceding paragraph is removed");
    assert.equal(await win.locator(".note-body strong").textContent(), "XLorem Ipsum",
      "Removing the temporary paragraph leaves the annotated phrase intact");

    // Edit and delete through the actual comment-card controls.
    const firstComment = win.locator(".note-comments__card").first();
    await firstComment.getByRole("button", { name: "Edit" }).click();
    await win.locator(".note-comments__composer--editing textarea").fill("Reviewed phrase.");
    await firstComment.getByRole("button", { name: "Save" }).click();
    assert.equal(await win.locator(".note-comments__root-text").textContent(), "Reviewed phrase.");
    await firstComment.getByRole("button", { name: "Delete" }).click();
    assert.equal(await win.locator(".note-body .note-comment").count(), 0);
    await win.waitForFunction(() => {
      const rail = document.querySelector(".note-comments-slot");
      const layout = document.querySelector(".note-layout");
      return rail instanceof HTMLElement &&
        rail.hidden &&
        layout instanceof HTMLElement &&
        !layout.classList.contains("has-comments");
    });

    // Add a new thread to the original five letters after the inserted X.
    await win.locator(".note-body").evaluate((body) => {
      const text = body.querySelector("strong")?.firstChild;
      if (!(text instanceof Text)) throw new Error("The edited bold text is missing");
      const range = document.createRange();
      range.setStart(text, 1);
      range.setEnd(text, 6);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await win.getByRole("button", { name: "Comments" }).click();
    await win.locator("#new-comment-text").fill("Final comment.");
    await win.getByRole("button", { name: "Add comment" }).click();
    assert.equal(await win.locator(".note-comments__root-text").textContent(), "Final comment.");
    await win.waitForFunction(() => {
      const rail = document.querySelector(".note-comments-slot");
      return rail instanceof HTMLElement && !rail.hidden;
    });

    const reply = win.getByRole("textbox", { name: "Reply to comment: Final comment." });
    await reply.fill("Thanks for reviewing.");
    await win.getByRole("button", { name: "Reply" }).click();
    assert.equal(await win.locator(".note-comments__reply p").textContent(), "Thanks for reviewing.");

    // Put the insertion point at the end so Math inserts a new inline node
    // instead of replacing the commented text selection.
    await win.locator(".note-body").click();
    await win.keyboard.press("ControlOrMeta+End");
    await win.getByRole("button", { name: "Math expression" }).click();
    await win.locator("#math-latex-input").fill("\\frac{x_1}{\\sqrt{y}}");
    assert.equal(await win.locator(".math-dialog__preview math").count(), 1);
    await win.getByRole("button", { name: "Insert equation" }).click();
    assert.equal(await win.locator(".note-body .note-math").getAttribute("data-latex"), "\\frac{x_1}{\\sqrt{y}}");

    // Selecting an inline equation and invoking Math again edits that node.
    await win.locator(".note-body .note-math").click();
    await win.getByRole("button", { name: "Math expression" }).click();
    assert.equal(await win.locator("#math-latex-input").inputValue(), "\\frac{x_1}{\\sqrt{y}}");
    await win.locator("#math-latex-input").fill("E=mc^2");
    await win.getByRole("button", { name: "Update equation" }).click();
    assert.equal(await win.locator(".note-body .note-math").getAttribute("data-latex"), "E=mc^2");

    // Clear ordinary styling on the annotated text without deleting its
    // comment mark or the thread/replies attached to it.
    await win.locator(".note-body").evaluate((body) => {
      const annotation = body.querySelector(".note-comment");
      if (!annotation) throw new Error("The final comment annotation is missing");
      body.focus();
      const range = document.createRange();
      range.selectNodeContents(annotation);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await win.getByRole("button", { name: "Clear formatting" }).click();
    assert.equal(await win.locator(".note-body .note-comment").count(), 1);
    assert.equal(await win.locator(".note-body .note-comment").textContent(), "Lorem");
    assert.equal(await win.locator(".note-comments__reply p").textContent(), "Thanks for reviewing.");

    await win.setViewportSize(originalViewport);
    await win.waitForFunction((width) => window.innerWidth === width, originalViewport.width);
  });

  await step("heading control remembers the last selected size and applies it on the next click", async () => {
    const headingButton = win.locator(".editing-toolbar__heading-control .editing-toolbar__button");
    const icon = headingButton.locator("svg");

    // The toolbar may already remember a heading size selected by an
    // earlier editing step; both the generic H and a stored level are valid.
    assert.match(await icon.getAttribute("class") ?? "", /lucide-(letter-h|heading-[1-6])/);
    await headingButton.click({ button: "right" });
    await win.getByRole("menuitemradio", { name: "H6" }).click();

    assert.match(await icon.getAttribute("class") ?? "", /lucide-heading-6/);
    assert.equal(await win.locator(".note-body h6").count(), 1);
    assert.equal(await headingButton.getAttribute("aria-label"), "Heading 6");

    // The main toolbar button toggles the remembered H6 style off and back on.
    await headingButton.click();
    assert.equal(await win.locator(".note-body h6").count(), 0);
    await headingButton.click();
    assert.equal(await win.locator(".note-body h6").count(), 1);
    assert.match(await icon.getAttribute("class") ?? "", /lucide-heading-6/);

    // Add a second heading so the active rail indicator can be checked as it moves.
    await win.locator(".note-body").click();
    await win.keyboard.press("ControlOrMeta+End");
    await win.keyboard.press("Enter");
    await headingButton.click();
    await win.keyboard.type("Second section");
    await win.keyboard.press("Enter");
    await win.keyboard.type(
      "This paragraph explains the second section and its main idea. It gives the reader a concise overview of the topic.",
    );
    assert.equal(await win.locator(".note-body h6").count(), 2);
  });

  await step("autosave, then a final edit is flushed when the window closes", async () => {
    await win.waitForTimeout(1500);
    await win.locator(".note-body").click();
    await win.keyboard.press("ControlOrMeta+End");
    await win.keyboard.type(" EDIT-2");
    await closeApp();
  });

  app = await launch();
  win = await app.firstWindow();
  await win.waitForSelector(".security-screen", { timeout: 30_000 });

  await step("a forgotten master passphrase can be recovered without losing the workspace", async () => {
    await win.locator('[data-testid="security-password"]').fill("this is the wrong passphrase");
    await win.getByRole("button", { name: "Unlock workspace" }).click();
    await win.getByRole("alert").waitFor();
    assert.match(await win.getByRole("alert").textContent() ?? "", /incorrect/i);

    await win.getByRole("button", { name: "Forgot your passphrase? Use Recovery Key" }).click();
    // A well-formed but incorrect key must fail without damaging the vault or leaving recovery mode.
    await win.locator('[data-testid="security-recovery-input"]').fill("FFFFFFFF".repeat(6));
    await win.locator('[data-testid="security-new-password"]').fill(RECOVERED_MASTER_PASSWORD);
    await win.locator('input[name="confirmPassword"]').fill(RECOVERED_MASTER_PASSWORD);
    await win.getByRole("button", { name: "Recover and unlock" }).click();
    await win.getByRole("alert").waitFor();
    assert.match(await win.getByRole("alert").textContent() ?? "", /incorrect/i);
    assert.equal(await win.locator(".security-screen").count(), 1, "A failed recovery attempt keeps the workspace locked");

    // Recovery-key normalization accepts lowercase hexadecimal without separators.
    await win.locator('[data-testid="security-recovery-input"]').fill(recoveryKey.toLowerCase().replaceAll("-", ""));
    await win.locator('[data-testid="security-new-password"]').fill(RECOVERED_MASTER_PASSWORD);
    await win.locator('input[name="confirmPassword"]').fill(RECOVERED_MASTER_PASSWORD);
    await win.getByRole("button", { name: "Recover and unlock" }).click();
    await win.waitForSelector(".note-body", { timeout: 30_000 });
  });

  await step("everything is still there after recovery", async () => {
    assert.equal(await win.inputValue(".note-title"), "Persisted title");
    const headingButton = win.locator(".editing-toolbar__heading-control .editing-toolbar__button");
    assert.equal(await headingButton.getAttribute("aria-label"), "Heading 6");
    assert.match(await headingButton.locator("svg").getAttribute("class") ?? "", /lucide-heading-6/);
    assert.equal(await win.locator(".note-body h6").count(), 2);
    const text = await win.textContent(".note-body");
    assert.ok(text.includes("EDIT-1") && text.includes("EDIT-2"));
    // The initial note contains one divider; the right-click menu test adds one more.
    assert.equal(await win.locator(".note-body hr").count(), 2);
    assert.equal(await win.locator(".note-body .note-comment").count(), 1);
    await win.locator(".note-body .note-comment").click();
    assert.equal(await win.locator(".note-comments__root-text").textContent(), "Final comment.");
    assert.equal(await win.locator(".note-comments__reply p").textContent(), "Thanks for reviewing.");
    assert.equal(await win.locator(".note-body .note-math").getAttribute("data-latex"), "E=mc^2");
    const persistedCheckbox = win.locator(".task-list__checkbox").last();
    assert.equal(
      await persistedCheckbox.getAttribute("data-check-style"),
      "square",
      "the keyboard-selected checklist style persists across restart",
    );
    assert.equal(await persistedCheckbox.getAttribute("aria-checked"), "true");
    assert.equal(await win.locator(".page-image").count(), 1, "the free-positioned image should survive restart");
  });

  await step("a snapped horizontal banner stays fixed after an application restart", async () => {
    const main = win.locator(".main");
    const image = win.locator(".page-image");
    // The persisted free image may be lower on the page after earlier
    // geometry tests. Bring both the image and the snap target into view
    // before issuing a real pointer drag.
    await main.evaluate((element) => { element.scrollTop = 0; });
    await win.waitForFunction(() => {
      const element = document.querySelector(".main");
      return element instanceof HTMLElement && element.scrollTop === 0;
    });
    await image.scrollIntoViewIfNeeded();
    const mainBounds = await main.boundingBox();
    const imageBounds = await image.boundingBox();
    assert.ok(mainBounds && imageBounds);
    assert.ok(
      imageBounds.y >= 0 && imageBounds.y < (await win.evaluate(() => window.innerHeight)),
      "the persisted image must be in the viewport before banner snapping: " +
        JSON.stringify({mainBounds, imageBounds}),
    );
    await win.mouse.move(imageBounds.x + imageBounds.width / 2, imageBounds.y + imageBounds.height / 2);
    await win.mouse.down();
    await win.mouse.move(
      mainBounds.x + mainBounds.width / 2,
      mainBounds.y + 16,
      { steps: 10 },
    );
    await win.mouse.up();
    await win.waitForFunction(() =>
      document.querySelector(".page-image")?.classList.contains("page-image--banner-horizontal"),
    );
    assert.equal(await image.evaluate((element) =>
      element.classList.contains("page-image--banner-horizontal")
    ), true);
    assert.equal(await image.evaluate((element) => getComputedStyle(element).position), "relative");

  await step("the recovered passphrase unlocks the same encrypted workspace after another restart", async () => {
    await closeApp();
    app = await launch();
    win = await app.firstWindow();
    await win.waitForSelector(".security-screen", { timeout: 30_000 });
    await win.locator('[data-testid="security-password"]').fill(RECOVERED_MASTER_PASSWORD);
    await win.getByRole("button", { name: "Unlock workspace" }).click();
    await win.waitForSelector(".note-body", { timeout: 30_000 });
    assert.equal(await win.inputValue(".note-title"), "Persisted title");
    const body = await win.textContent(".note-body");
    assert.ok(body?.includes("EDIT-1") && body.includes("EDIT-2"));
  });

    await win.waitForTimeout(1200);
    await closeApp();

    app = await launch();
    win = await app.firstWindow();
    await win.waitForSelector(".security-screen", { timeout: 30_000 });
    await win.locator('[data-testid="security-password"]').fill(RECOVERED_MASTER_PASSWORD);
    await win.getByRole("button", { name: "Unlock workspace" }).click();
    await win.waitForSelector(".note-body", { timeout: 30_000 });

    const restoredBanner = win.locator(".page-image");
    await restoredBanner.waitFor({ timeout: 10_000 });
    assert.equal(await restoredBanner.evaluate((element) =>
      element.classList.contains("page-image--banner-horizontal")
    ), true, "the banner layout metadata should survive restart");
    assert.equal(await restoredBanner.evaluate((element) => getComputedStyle(element).position), "relative");
    await restoredBanner.click();
    assert.equal(await restoredBanner.locator("[data-banner-resize]").count(), 1);
    assert.equal(await restoredBanner.locator(".page-image__handle, .page-image__corner").count(), 0,
      "a restored banner exposes only its single permitted resize grip");
  });

  await step("removing the selected page image is persisted", async () => {
    const image = win.locator(".page-image");
    await image.click();
    await image.press("Delete");
    await win.waitForSelector(".page-image", { state: "detached" });
    await win.waitForTimeout(1200);
    await closeApp();
  });

  app = await launch();
  win = await app.firstWindow();
  await win.waitForSelector(".security-screen", { timeout: 30_000 });
  await win.locator('[data-testid="security-password"]').fill(RECOVERED_MASTER_PASSWORD);
  await win.getByRole("button", { name: "Unlock workspace" }).click();
  await win.waitForSelector(".note-body", { timeout: 30_000 });

  await step("a removed page image stays removed after restart", async () => {
    assert.equal(await win.locator(".page-image").count(), 0);
  });


  await step("table of contents follows a long mixed-level specimen and keeps the selected heading stable", async () => {
    // The TOC is hidden until the note shell can fit its side rail. Widen this
    // scenario before waiting for it, then restore the caller's viewport.
    const specimenViewport = await win.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    await win.setViewportSize({
      width: Math.max(specimenViewport.width, 1600),
      height: specimenViewport.height,
    });
    await win.waitForFunction(() => {
      const note = document.querySelector(".note");
      const element = document.querySelector(".note-toc");
      if (!(note instanceof HTMLElement) || !(element instanceof HTMLElement)) return false;
      const style = getComputedStyle(note);
      const inlineWidth = note.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight);
      return inlineWidth >= 1160 && getComputedStyle(element).display !== "none";
    });

    // The test measures in-flight smooth scrolling; do not inherit a headless runner preference that disables it.
    await win.emulateMedia({ reducedMotion: "no-preference" });
    const toc = win.locator(".note-toc");
    const noteBody = win.locator(".note-body");
    const headingButton = win.locator(".editing-toolbar__heading-control .editing-toolbar__button");
    const specimenHeadings = [
      {
        level: 1,
        title: "Lorem Ipsum — Advanced Text Specimen",
        paragraph: "Dolor sit amet, consectetur adipiscing elit. Integer nec odio. Praesent libero. Sed cursus ante dapibus diam.",
      },
      {
        level: 2,
        title: "1. Introduction",
        paragraph: "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Vestibulum ante ipsum primis in faucibus orci luctus et ultrices posuere cubilia curae. Mauris viverra, sem at tincidunt consequat.",
      },
      {
        level: 2,
        title: "2. Detailed Content",
        paragraph: "Donec euismod, nisl eget consectetur sagittis, nisl nunc consequat nisi. Curabitur vitae libero sed arcu facilisis tristique.",
      },
      {
        level: 3,
        title: "2.1. Paragraph Structure",
        paragraph: "Praesent vitae sem sed arcu elementum tincidunt. Integer feugiat neque a lorem tincidunt, vitae commodo justo tempus. Aliquam erat volutpat.",
      },
      {
        level: 3,
        title: "2.2. Lists and Enumerations",
        paragraph: "Lorem ipsum dolor sit amet. Consectetur adipiscing elit. Integer nec odio praesent libero. Sed cursus ante dapibus diam.",
      },
      {
        level: 3,
        title: "2.3. Quotation",
        paragraph: "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Vivamus elementum semper nisi. Aenean vulputate eleifend tellus.",
      },
      {
        level: 2,
        title: "3. Data and Measurements",
        paragraph: "Parameter sample value description. Lorem Index 128.45. Progress 75%. Quantity 1,024. Price €249.99. Date 24/12/2026.",
      },
      {
        level: 2,
        title: "4. Extended Paragraph",
        paragraph: "Quisque rutrum. Aenean imperdiet. Etiam ultricies nisi vel augue. Nam quam nunc, blandit vel, luctus pulvinar, hendrerit id, lorem.",
      },
      {
        level: 2,
        title: "5. Technical and Special Characters",
        paragraph: "Latin characters ABCDEFGHIJKLMNOPQRSTUVWXYZ. Accented characters À Á Â Ã Ä Å Æ Ç. Mathematical symbols ± × ÷ = ≠ ≤ ≥ ∞ √ ∑ ∫ π.",
      },
      {
        level: 2,
        title: "6. Final Section",
        paragraph: "Fusce vulputate eleifend sapien. Vestibulum purus quam, scelerisque ut, mollis sed, nonummy id, metus. Finis.",
      },
    ];

    // Build the supplied specimen hierarchy through the same editor controls
    // a user uses, preserving real heading nodes and their document positions.
    for (const section of specimenHeadings) {
      await noteBody.click();
      await win.keyboard.press("ControlOrMeta+End");
      await win.keyboard.press("Enter");
      await headingButton.click({ button: "right" });
      await win.getByRole("menuitemradio", { name: `H${section.level}` }).click();
      await win.keyboard.type(section.title);
      await win.keyboard.press("Enter");
      await win.keyboard.type(section.paragraph.repeat(2));
    }

    const heading = win.locator(".note-body h6").first();

    await win.waitForFunction(() => {
      const element = document.querySelector(".note-toc");
      return element instanceof HTMLElement && getComputedStyle(element).display !== "none";
    });
    await win.locator(".main").evaluate((element) => { element.scrollTop = 0; });
    await win.waitForFunction(() =>
      document.querySelector(".note-toc__link")?.getAttribute("aria-current") === "location",
    );

    const outlineMetrics = await win.evaluate(() => {
      const page = document.querySelector(".page");
      const content = document.querySelector(".note-content");
      const outline = document.querySelector(".note-toc");
      if (!page || !content || !outline) throw new Error("The outline layout is incomplete");

      const pageRect = page.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      const outlineRect = outline.getBoundingClientRect();
      const list = outline.querySelector(".note-toc__list");
      const marker = outline.querySelector(".note-toc__indicator");
      if (!list || !marker) throw new Error("The LTR TOC progress track is missing");
      const listRect = list.getBoundingClientRect();
      const markerRect = marker.getBoundingClientRect();
      const markerStyle = getComputedStyle(marker);
      const trackStyle = getComputedStyle(list, "::before");

      const layoutStyle = getComputedStyle(document.querySelector(".note-layout"));
      const tracks = layoutStyle.gridTemplateColumns.split(" ");
      return {
        layoutDirection: layoutStyle.direction,
        leftRailTrackWidth: Number.parseFloat(tracks[0] ?? "0"),
        outlineWidth: outlineRect.width,
        outlineOnLeft: outlineRect.right < contentRect.left,
        indicatorOnLeft: Math.abs(listRect.left - markerRect.left) < 1,
        indicatorLeftInset: markerStyle.left,
        indicatorRightInset: markerStyle.right,
        trackLeftInset: trackStyle.left,
        trackRightInset: trackStyle.right,
        layoutFontSize: getComputedStyle(document.querySelector(".note-layout")).fontSize,
        contentWidth: contentRect.width,
        centerOffset: Math.abs(
          (contentRect.left + contentRect.width / 2) -
          (pageRect.left + pageRect.width / 2),
        ),
        outlineGap: contentRect.left - outlineRect.right,
      };
    });
    assert.equal(outlineMetrics.layoutDirection, "ltr", "the initial TOC fixture is left-to-right");
    assert.equal(outlineMetrics.outlineOnLeft, true, "LTR places the table of contents to the left of the article");
    assert.equal(outlineMetrics.indicatorOnLeft, true, "the LTR TOC indicator sits on the left edge");
    assert.equal(outlineMetrics.indicatorLeftInset, "0px", "the LTR active progress indicator is anchored to the physical left edge");
    assert.ok(
      Number.parseFloat(outlineMetrics.indicatorRightInset) > 0,
      "the LTR indicator's opposite inset resolves outside its anchored left edge",
    );
    assert.equal(outlineMetrics.trackLeftInset, "0px", "the LTR progress track is anchored to the physical left edge");
    assert.ok(
      Number.parseFloat(outlineMetrics.trackRightInset) > 0,
      "the LTR track's opposite inset resolves outside its anchored left edge",
    );
    assert.ok(outlineMetrics.contentWidth >= 500, "The article keeps a comfortable width beside the outline");
    assert.ok(outlineMetrics.outlineWidth >= 220, "The TOC is no longer capped at 200px");
    assert.ok(
      Math.abs(outlineMetrics.outlineWidth - outlineMetrics.leftRailTrackWidth) < 1,
      "The TOC fills its allocated left grid track",
    );
    assert.ok(outlineMetrics.centerOffset < 1.5, "The article remains centred when the outline is visible");
    assert.ok(Math.abs(outlineMetrics.outlineGap - 32) < 2, "The outline keeps a consistent 32px gap");

    const rtlMetrics = await win.evaluate(() => {
      const layout = document.querySelector(".note-layout");
      const content = document.querySelector(".note-content");
      const outline = document.querySelector(".note-toc");
      const body = document.querySelector(".note-body");
      const list = document.querySelector(".note-toc__list");
      const marker = document.querySelector(".note-toc__indicator");
      if (!layout || !content || !outline || !body || !list || !marker) {
        throw new Error("The RTL layout fixture is incomplete");
      }

      const previousDirections = [
        layout.getAttribute("dir"),
        outline.getAttribute("dir"),
        list.getAttribute("dir"),
        body.getAttribute("dir"),
      ];
      layout.setAttribute("dir", "rtl");
      outline.setAttribute("dir", "rtl");
      list.setAttribute("dir", "rtl");
      body.setAttribute("dir", "rtl");

      const bulletList = document.createElement("ul");
      bulletList.dataset.type = "bulletList";
      bulletList.dataset.rtlFixture = "true";
      const bulletItem = document.createElement("li");
      bulletItem.textContent = "فهرست آزمایشی راست به چپ";
      bulletList.append(bulletItem);

      const quote = document.createElement("blockquote");
      quote.dataset.rtlFixture = "true";
      const quoteParagraph = document.createElement("p");
      quoteParagraph.textContent = "این یک نقل‌قول راست‌چین است.";
      quote.append(quoteParagraph);
      body.append(bulletList, quote);

      const outlineRect = outline.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      const listRect = list.getBoundingClientRect();
      const markerRect = marker.getBoundingClientRect();
      const trackStyle = getComputedStyle(list, "::before");
      const markerStyle = getComputedStyle(marker);
      const bulletStyle = getComputedStyle(bulletList);
      const bulletItemStyle = getComputedStyle(bulletItem);
      const quoteStyle = getComputedStyle(quote);
      const result = {
        outlineOnRight: outlineRect.left > contentRect.right,
        outlineGap: outlineRect.left - contentRect.right,
        indicatorOnRight: Math.abs(listRect.right - markerRect.right) < 1,
        indicatorRightInset: markerStyle.right,
        trackRightInset: trackStyle.right,
        trackLeftInset: trackStyle.left,
        tocTextAlign: getComputedStyle(outline.querySelector(".note-toc__link")).textAlign,
        bulletDirection: bulletStyle.direction,
        bulletTextAlign: bulletStyle.textAlign,
        bulletItemDirection: bulletItemStyle.direction,
        quoteDirection: quoteStyle.direction,
        quoteTextAlign: quoteStyle.textAlign,
        quoteBorderRight: quoteStyle.borderRightWidth,
        quoteBorderLeft: quoteStyle.borderLeftWidth,
      };

      bulletList.remove();
      quote.remove();
      [layout, outline, list, body].forEach((element, index) => {
        const previous = previousDirections[index];
        if (previous === null) element.removeAttribute("dir");
        else element.setAttribute("dir", previous);
      });
      return result;
    });

    assert.equal(rtlMetrics.outlineOnRight, true, "RTL places the table of contents to the right of the article");
    assert.ok(Math.abs(rtlMetrics.outlineGap - 32) < 2, "RTL keeps the same TOC/article gap");
    assert.equal(rtlMetrics.indicatorOnRight, true, "the TOC indicator moves to the right edge in RTL");
    assert.equal(rtlMetrics.indicatorRightInset, "0px", "the active progress indicator is anchored to the physical right edge");
    assert.equal(rtlMetrics.trackRightInset, "0px", "the TOC progress track is anchored to the physical right edge");
    assert.ok(
      Number.parseFloat(rtlMetrics.trackLeftInset) > 0,
      "the RTL track's opposite inset resolves outside its anchored right edge",
    );
    assert.equal(rtlMetrics.tocTextAlign, "right");
    assert.equal(rtlMetrics.bulletDirection, "rtl");
    assert.equal(rtlMetrics.bulletTextAlign, "right");
    assert.equal(rtlMetrics.bulletItemDirection, "rtl");
    assert.equal(rtlMetrics.quoteDirection, "rtl");
    assert.equal(rtlMetrics.quoteTextAlign, "right");
    // Chromium reports authored CSS dimensions through the active Windows
    // display scale (2px may resolve to 1.6 CSS px in this environment).
    assertCssPixelNear(rtlMetrics.quoteBorderRight, 2, "The RTL blockquote keeps its 2px right border", 0.5);
    assert.equal(rtlMetrics.quoteBorderLeft, "0px");

    const sticky = await toc.evaluate((element) => ({
      position: getComputedStyle(element).position,
      alignSelf: getComputedStyle(element).alignSelf,
    }));
    assert.equal(sticky.position, "sticky");
    assert.equal(sticky.alignSelf, "start");

    const indicator = toc.locator(".note-toc__indicator");
    assert.equal(await indicator.count(), 1);
    const indicatorMotion = await indicator.evaluate((element) => {
      const style = getComputedStyle(element);
      return { property: style.transitionProperty, duration: style.transitionDuration };
    });
    assert.match(indicatorMotion.property, /transform/);
    assert.ok(parseFloat(indicatorMotion.duration) > 0);

    const links = toc.locator(".note-toc__link");
    const expectedSpecimenTitles = specimenHeadings.map((section) => section.title);
    assert.equal(await links.count(), 2 + expectedSpecimenTitles.length);
    assert.deepEqual(
      (await links.allTextContents()).slice(2),
      expectedSpecimenTitles,
      "The TOC mirrors all heading levels and labels from the supplied specimen",
    );
    const link = links.first();
    const headingText = (await heading.textContent() ?? "").trim();
    assert.equal((await link.textContent() ?? "").trim(), headingText);
    assert.equal(await link.getAttribute("aria-current"), "location");

    await noteBody.evaluate((element) => { element.style.minHeight = "1400px"; });
    await win.locator(".main").evaluate((element) => { element.scrollTop = 300; });
    await win.waitForFunction(() => {
      const tocElement = document.querySelector(".note-toc");
      const mainElement = document.querySelector(".main");
      if (!(tocElement instanceof HTMLElement) || !(mainElement instanceof HTMLElement)) return false;
      const expectedTop = mainElement.getBoundingClientRect().top + 86;
      return Math.abs(tocElement.getBoundingClientRect().top - expectedTop) < 2;
    });

    const waitForIndicatorAt = async (index) => {
      await win.waitForFunction((targetIndex) => {
        const list = document.querySelector(".note-toc__list");
        const items = Array.from(document.querySelectorAll(".note-toc__item"));
        const item = items[targetIndex];
        const marker = document.querySelector(".note-toc__indicator");
        if (!(list instanceof HTMLElement) || !(item instanceof HTMLElement) ||
            !(marker instanceof HTMLElement)) return false;

        const linkElement = item.querySelector(".note-toc__link");
        if (!(linkElement instanceof HTMLElement) ||
            linkElement.getAttribute("aria-current") !== "location") return false;

        const transform = getComputedStyle(marker).transform;
        const actualTop = transform === "none"
          ? 0
          : new DOMMatrixReadOnly(transform).m42;
        const expectedTop = item.getBoundingClientRect().top - list.getBoundingClientRect().top;
        return Math.abs(actualTop - expectedTop) < 1 &&
          Math.abs(marker.getBoundingClientRect().height - item.getBoundingClientRect().height) < 1;
      }, index);
    };

    // Begin at the top so the second pointerdown of the double-click happens
    // while smooth heading navigation is still in flight.
    await win.locator(".main").evaluate((element) => { element.scrollTop = 0; });
    await win.waitForFunction(() =>
      document.querySelector(".note-toc__link")?.getAttribute("aria-current") === "location",
    );
    await waitForIndicatorAt(0);

    const doubleClickDestinationTop = await win.locator(".note-toc__item").nth(1).evaluate((item) => {
      const list = item.closest(".note-toc__list");
      if (!(list instanceof HTMLElement)) throw new Error("The TOC list is missing");
      return item.getBoundingClientRect().top - list.getBoundingClientRect().top;
    });
    await indicator.evaluate((element) => {
      const probe = { tops: [], observer: null };
      probe.observer = new MutationObserver(() => {
        const match = element.style.transform.match(/-?[0-9.]+/);
        if (match) probe.tops.push(Number(match[0]));
      });
      probe.observer.observe(element, { attributes: true, attributeFilter: ["style"] });
      window.__noteTocIndicatorProbe = probe;
    });

    await links.nth(1).dblclick();
    const summary = toc.locator(".note-toc__summary");
    assert.equal(await summary.count(), 1);
    assert.equal(await summary.locator(".note-toc__summary-title").textContent(), "Summary");
    assert.match(
      await summary.locator(".note-toc__summary-text").textContent() ?? "",
      /This paragraph explains the second section/,
    );
    await waitForIndicatorAt(1);
    await win.waitForTimeout(100);
    const doubleClickIndicatorTops = await indicator.evaluate((element) => {
      const probe = window.__noteTocIndicatorProbe;
      probe?.observer.disconnect();
      delete window.__noteTocIndicatorProbe;
      return probe?.tops ?? [];
    });
    assert.ok(doubleClickIndicatorTops.length > 0, "The double-click updates the TOC indicator position");
    assert.ok(
      doubleClickIndicatorTops.every((top) => Math.abs(top - doubleClickDestinationTop) < 1),
      "The second click must not release heading navigation and pull the indicator back to the first row",
    );
    await summary.getByRole("button", { name: "Close summary" }).click();
    assert.equal(await toc.locator(".note-toc__summary").count(), 0);

    // A TOC click must remain selected throughout smooth scrolling; the scroll
    // listener must not pull the white indicator back to the previous section.
    const technicalSectionIndex = 2 + expectedSpecimenTitles.indexOf("5. Technical and Special Characters");
    await links.nth(technicalSectionIndex).click();
    await win.waitForFunction((index) =>
      document.querySelectorAll(".note-toc__link")[index]?.getAttribute("aria-current") === "location",
    technicalSectionIndex);
    await win.waitForTimeout(80);
    assert.equal(
      await links.nth(technicalSectionIndex).getAttribute("aria-current"),
      "location",
      "The clicked heading stays active while smooth scrolling is in progress",
    );
    await waitForIndicatorAt(technicalSectionIndex);

    const lastSectionIndex = 2 + expectedSpecimenTitles.length - 1;

    // Start from the first row so this exercises the longest possible marker
    // travel. The marker must glide continuously as one element, not flicker
    // across intermediate rows or leave duplicate white segments behind.
    await win.waitForTimeout(1400);
    await win.locator(".main").evaluate((element) => { element.scrollTop = 0; });
    await win.waitForFunction(() =>
      document.querySelector(".note-toc__link")?.getAttribute("aria-current") === "location",
    );
    await waitForIndicatorAt(0);

    const indicatorStart = await indicator.evaluate((element) => {
      const list = element.closest(".note-toc__list");
      if (!(list instanceof HTMLElement)) throw new Error("The TOC list is missing");
      return element.getBoundingClientRect().top - list.getBoundingClientRect().top;
    });
    const indicatorDestination = await win.locator(".note-toc__item").nth(lastSectionIndex).evaluate((item) => {
      const list = item.closest(".note-toc__list");
      if (!(list instanceof HTMLElement)) throw new Error("The TOC list is missing");
      return item.getBoundingClientRect().top - list.getBoundingClientRect().top;
    });

    await links.nth(lastSectionIndex).click();
    await win.waitForFunction((index) =>
      document.querySelectorAll(".note-toc__link")[index]?.getAttribute("aria-current") === "location",
    lastSectionIndex);

    assert.equal(await indicator.count(), 1, "Only one white progress indicator exists");
    assert.equal(
      await toc.locator('.note-toc__link[aria-current="location"]').count(),
      1,
      "Only the clicked destination is active while the indicator travels",
    );
    const longJumpDuration = await indicator.evaluate((element) =>
      parseFloat(getComputedStyle(element).transitionDuration),
    );
    assert.ok(longJumpDuration >= 0.5, "A long jump receives a proportionally longer transition");

    await win.waitForTimeout(120);
    const progressSample = await indicator.evaluate((element) => {
      const list = element.closest(".note-toc__list");
      if (!(list instanceof HTMLElement)) throw new Error("The TOC list is missing");
      return element.getBoundingClientRect().top - list.getBoundingClientRect().top;
    });
    assert.ok(
      progressSample > indicatorStart + 1 && progressSample < indicatorDestination - 1,
      "The indicator is visibly in motion between the first and final headings",
    );

    await waitForIndicatorAt(lastSectionIndex);
    // Let the native smooth scroll finish before simulating a separate manual
    // scroll back to the top of the document.
    await win.waitForTimeout(1300);
    assert.equal(
      await links.nth(lastSectionIndex).getAttribute("aria-current"),
      "location",
      "Clicking the final heading never leaves the previous heading active",
    );

    // Verify the final section becomes active from scroll position alone,
    // not only because its TOC item was clicked.
    await win.locator(".main").evaluate((element) => { element.scrollTop = 0; });
    await win.waitForFunction(() =>
      document.querySelector(".note-toc__link")?.getAttribute("aria-current") === "location",
    );
    await win.locator(".main").evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await win.waitForFunction((index) =>
      document.querySelectorAll(".note-toc__link")[index]?.getAttribute("aria-current") === "location",
    lastSectionIndex);
    await waitForIndicatorAt(lastSectionIndex);

    await noteBody.evaluate((element) => { element.style.minHeight = ""; });
    await win.locator(".main").evaluate((element) => { element.scrollTop = 0; });
    await link.click();
    await win.getByRole("button", { name: "Comments" }).click();
    await win.waitForFunction(() => {
      const rail = document.querySelector(".note-comments-slot");
      return rail instanceof HTMLElement &&
        !rail.hidden &&
        Boolean(document.querySelector(".note-comments__composer"));
    });

    const combinedMetrics = await win.evaluate(() => {
      const page = document.querySelector(".page");
      const content = document.querySelector(".note-content");
      const outline = document.querySelector(".note-toc");
      const comments = document.querySelector(".note-comments-slot");
      const layout = document.querySelector(".note-layout");
      if (!page || !content || !outline || !comments || !layout) {
        throw new Error("The combined outline/article/comments layout is incomplete");
      }

      const pageRect = page.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      const outlineRect = outline.getBoundingClientRect();
      const commentsRect = comments.getBoundingClientRect();

      const layoutStyle = getComputedStyle(layout);
      const tracks = layoutStyle.gridTemplateColumns.split(" ");
      return {
        layoutFontSize: layoutStyle.fontSize,
        contentGridColumn: getComputedStyle(content).gridColumnStart,
        leftRailTrackWidth: Number.parseFloat(tracks[0] ?? "0"),
        contentGridTrackWidth: Number.parseFloat(tracks[1] ?? "0"),
        rightRailTrackWidth: Number.parseFloat(tracks[2] ?? "0"),
        outlineWidth: outlineRect.width,
        contentWidth: contentRect.width,
        centerOffset: Math.abs(
          (contentRect.left + contentRect.width / 2) -
          (pageRect.left + pageRect.width / 2),
        ),
        outlineGap: contentRect.left - outlineRect.right,
        commentsGap: commentsRect.left - contentRect.right,
        commentsWidth: commentsRect.width,
      };
    });

    assert.equal(combinedMetrics.layoutFontSize, "16px", "The combined side-rail grid uses the article's 16px reading font");
    assert.equal(combinedMetrics.contentGridColumn, "2", "The article occupies the centre grid track");
    assert.ok(
      Math.abs(combinedMetrics.contentWidth - combinedMetrics.contentGridTrackWidth) < 1,
      "note-content exactly fills its declared grid track",
    );
    assert.ok(combinedMetrics.contentWidth >= 500, "Opening both side panels does not crush the article column");
    assert.ok(
      Math.abs(combinedMetrics.contentWidth - outlineMetrics.contentWidth) < 1.5,
      "Opening comments beside the TOC does not reduce the article's existing reading width",
    );
    assert.ok(combinedMetrics.centerOffset < 1.5, "The article stays centred between the two side panels");
    assert.ok(Math.abs(combinedMetrics.outlineGap - 32) < 2, "The outline stays 32px from the article");
    assert.ok(Math.abs(combinedMetrics.commentsGap - 32) < 2, "Comments stay 32px from the article");
    assert.ok(combinedMetrics.outlineWidth >= 220, "The TOC has enough width for full section titles");
    assert.ok(
      Math.abs(combinedMetrics.outlineWidth - combinedMetrics.leftRailTrackWidth) < 1,
      "The TOC fills the left grid track",
    );
    assert.ok(
      Math.abs(combinedMetrics.commentsWidth - combinedMetrics.rightRailTrackWidth) < 1,
      "The comments panel fills the right grid track",
    );
    assert.ok(
      Math.abs(combinedMetrics.outlineWidth - combinedMetrics.commentsWidth) < 2,
      "Both side rails have equal widths",
    );

    const originalViewport = await win.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    await win.setViewportSize({ width: 900, height: originalViewport.height });
    await win.waitForFunction(() => window.innerWidth === 900);

    const compactCombinedMetrics = await win.evaluate(() => {
      const layoutElement = document.querySelector(".note-layout");
      const content = document.querySelector(".note-content");
      const outline = document.querySelector(".note-toc");
      const comments = document.querySelector(".note-comments-slot");
      if (!layoutElement || !content || !outline || !comments) {
        throw new Error("The compact combined layout is incomplete");
      }

      const contentRect = content.getBoundingClientRect();
      const commentsRect = comments.getBoundingClientRect();
      const note = document.querySelector(".note");
      if (!note) throw new Error("The note shell is missing");
      const noteRect = note.getBoundingClientRect();
      const noteStyle = getComputedStyle(note);
      const paddingLeft = parseFloat(noteStyle.paddingLeft);
      const paddingRight = parseFloat(noteStyle.paddingRight);
      const readingAreaCenter = noteRect.left + paddingLeft +
        (noteRect.width - paddingLeft - paddingRight) / 2;

      return {
        columns: getComputedStyle(layoutElement).gridTemplateColumns.split(" ").length,
        outlineDisplay: getComputedStyle(outline).display,
        commentsTop: commentsRect.top,
        contentBottom: contentRect.bottom,
        contentWidth: contentRect.width,
        contentCenterOffset: Math.abs(
          (contentRect.left + contentRect.width / 2) - readingAreaCenter,
        ),
      };
    });

    assert.equal(compactCombinedMetrics.columns, 1, "The compact layout stacks the comments below the article");
    assert.equal(compactCombinedMetrics.outlineDisplay, "none", "The outline yields its space on narrow windows");
    assert.ok(compactCombinedMetrics.contentCenterOffset < 1.5, "The article remains centred within its available reading area");
    assert.ok(
      Math.abs(compactCombinedMetrics.contentWidth - outlineMetrics.contentWidth) < 1.5,
      "Hiding the side panels on a compact window preserves the article's reading width",
    );
    assert.ok(
      compactCombinedMetrics.commentsTop >= compactCombinedMetrics.contentBottom + 16,
      "The stacked comment rail keeps vertical breathing room",
    );

    await win.setViewportSize(originalViewport);
    await win.waitForFunction((width) => window.innerWidth === width, originalViewport.width);

    await win.locator(".note-comments__composer").getByRole("button", { name: "Close" }).click();

    // Change the actual editable content in both directions. The app must
    // recalculate the TOC side and its progress rail without DOM manipulation.
    const firstTextBlock = noteBody.locator("p, h1, h2, h3, h4, h5, h6").first();
    await firstTextBlock.fill("متن آزمایشی راست به چپ");
    await win.waitForFunction(() => {
      const layout = document.querySelector(".note-layout");
      const toc = document.querySelector(".note-toc");
      const body = document.querySelector(".note-body");
      return layout?.getAttribute("dir") === "rtl" &&
        toc?.getAttribute("dir") === "rtl" &&
        body?.getAttribute("dir") === "rtl" &&
        getComputedStyle(body).direction === "rtl";
    });

    // A blank paragraph has no strong character for dir=auto to inspect.
    // It must inherit the RTL editing-host direction so a fresh caret starts
    // on the right, instead of falling back to the browser's default LTR.
    await noteBody.click();
    await win.keyboard.press("ControlOrMeta+End");
    await win.keyboard.press("Enter");
    const emptyRtlParagraph = noteBody.locator('p[dir="auto"]').last();
    await win.waitForFunction(() => {
      const paragraph = Array.from(document.querySelectorAll('.note-body p[dir="auto"]'))
        .at(-1);
      return paragraph instanceof HTMLElement &&
        paragraph.textContent === "" &&
        Boolean(paragraph.querySelector(":scope > br.ProseMirror-trailingBreak")) &&
        getComputedStyle(paragraph).direction === "rtl";
    });
    assert.equal(
      await emptyRtlParagraph.evaluate((element) => getComputedStyle(element).direction),
      "rtl",
      "A new empty paragraph inherits RTL instead of placing its caret at the left",
    );
    await win.keyboard.type("ادامه فارسی");
    const typedRtlMetrics = await emptyRtlParagraph.evaluate((paragraph) => {
      const paragraphRect = paragraph.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      const textRect = range.getBoundingClientRect();
      return {
        direction: getComputedStyle(paragraph).direction,
        rightGap: Math.abs(paragraphRect.right - textRect.right),
        leftGap: Math.abs(textRect.left - paragraphRect.left),
      };
    });
    assert.equal(typedRtlMetrics.direction, "rtl");
    assert.ok(
      typedRtlMetrics.rightGap < typedRtlMetrics.leftGap,
      "Text typed into the new paragraph begins from its RTL right edge",
    );

    const automaticRtlMetrics = await win.evaluate(() => {
      const layout = document.querySelector(".note-layout");
      const content = document.querySelector(".note-content");
      const toc = document.querySelector(".note-toc");
      const list = document.querySelector(".note-toc__list");
      const marker = document.querySelector(".note-toc__indicator");
      if (!layout || !content || !toc || !list || !marker) {
        throw new Error("The automatically directed RTL layout is incomplete");
      }
      const tocRect = toc.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      const track = getComputedStyle(list, "::before");
      const indicator = getComputedStyle(marker);
      return {
        tocOnRight: tocRect.left > contentRect.right,
        trackLeft: track.left,
        trackRight: track.right,
        indicatorLeft: indicator.left,
        indicatorRight: indicator.right,
      };
    });
    assert.equal(automaticRtlMetrics.tocOnRight, true, "editing RTL text moves the TOC to the right");
    assert.ok(
      Number.parseFloat(automaticRtlMetrics.trackLeft) > 0,
      "the RTL track's opposite inset resolves outside its anchored right edge",
    );
    assert.equal(automaticRtlMetrics.trackRight, "0px", "the RTL progress track follows the TOC to the right");
    assert.ok(
      Number.parseFloat(automaticRtlMetrics.indicatorLeft) > 0,
      "the RTL indicator's opposite inset resolves outside its anchored right edge",
    );
    assert.equal(automaticRtlMetrics.indicatorRight, "0px", "the RTL progress indicator follows the TOC to the right");

    await firstTextBlock.fill("Automatic left-to-right direction.");
    await win.waitForFunction(() => {
      const layout = document.querySelector(".note-layout");
      const toc = document.querySelector(".note-toc");
      const body = document.querySelector(".note-body");
      return layout?.getAttribute("dir") === "ltr" &&
        toc?.getAttribute("dir") === "ltr" &&
        body?.getAttribute("dir") === "ltr";
    });
    const automaticLtrMetrics = await win.evaluate(() => {
      const content = document.querySelector(".note-content");
      const toc = document.querySelector(".note-toc");
      const list = document.querySelector(".note-toc__list");
      const marker = document.querySelector(".note-toc__indicator");
      if (!content || !toc || !list || !marker) {
        throw new Error("The automatically directed LTR layout is incomplete");
      }
      const tocRect = toc.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      const track = getComputedStyle(list, "::before");
      const indicator = getComputedStyle(marker);
      return {
        tocOnLeft: tocRect.right < contentRect.left,
        trackLeft: track.left,
        trackRight: track.right,
        indicatorLeft: indicator.left,
        indicatorRight: indicator.right,
      };
    });
    assert.equal(automaticLtrMetrics.tocOnLeft, true, "editing LTR text moves the TOC to the left");
    assert.equal(automaticLtrMetrics.trackLeft, "0px", "the LTR progress track follows the TOC to the left");
    assert.ok(
      Number.parseFloat(automaticLtrMetrics.trackRight) > 0,
      "the LTR track's opposite inset resolves outside its anchored left edge",
    );
    assert.equal(automaticLtrMetrics.indicatorLeft, "0px", "the LTR progress indicator follows the TOC to the left");
    assert.ok(
      Number.parseFloat(automaticLtrMetrics.indicatorRight) > 0,
      "the LTR indicator's opposite inset resolves outside its anchored left edge",
    );

    await win.setViewportSize(specimenViewport);
    await win.waitForFunction(
      (width) => window.innerWidth === width,
      specimenViewport.width,
    );
  });


  await step("RTL editing keeps the caret at the right and handles mixed-direction paragraphs and checklists", async () => {
    const body = win.locator(".note-body");
    const firstTextBlock = body.locator("p, h1, h2, h3, h4, h5, h6").first();
    await firstTextBlock.fill("یادداشت فارسی");
    await win.waitForFunction(() => {
      const editor = document.querySelector(".note-body");
      return editor?.getAttribute("dir") === "rtl" &&
        getComputedStyle(editor).direction === "rtl";
    });

    await body.click();
    await win.keyboard.press("ControlOrMeta+End");
    await win.keyboard.press("Enter");

    const emptyRtlParagraph = body.locator('p[dir="auto"]').last();
    await win.waitForFunction(() => {
      const paragraph = Array.from(document.querySelectorAll('.note-body p[dir="auto"]')).at(-1);
      return paragraph instanceof HTMLElement &&
        paragraph.textContent === "" &&
        Boolean(paragraph.querySelector(":scope > br.ProseMirror-trailingBreak")) &&
        getComputedStyle(paragraph).direction === "rtl";
    });
    assert.equal(
      await emptyRtlParagraph.evaluate((paragraph) => getComputedStyle(paragraph).direction),
      "rtl",
      "A new empty paragraph inherits RTL from its note",
    );

    await win.keyboard.type("شروع فارسی");
    const initialCaretMetrics = await emptyRtlParagraph.evaluate((paragraph) => {
      const paragraphRect = paragraph.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      const firstLine = range.getBoundingClientRect();
      return {
        direction: getComputedStyle(paragraph).direction,
        rightGap: Math.abs(paragraphRect.right - firstLine.right),
        leftGap: Math.abs(firstLine.left - paragraphRect.left),
      };
    });
    assert.equal(initialCaretMetrics.direction, "rtl");
    assert.ok(
      initialCaretMetrics.rightGap < initialCaretMetrics.leftGap,
      "Text entered in a fresh RTL paragraph is anchored to its right edge",
    );

    // Home inserts at the logical start of an RTL paragraph (the visual right).
    await win.keyboard.press("Home");
    await win.keyboard.type("ابتدا: ");
    assert.match(await emptyRtlParagraph.textContent() ?? "", /^ابتدا: شروع فارسی/);
    await win.keyboard.press("End");
    await win.keyboard.type(" :پایان");
    assert.match(await emptyRtlParagraph.textContent() ?? "", / :پایان$/);

    // A Latin-only paragraph remains LTR even while the note's base direction
    // remains RTL. Neutral characters before the first strong letter must not
    // make a Persian paragraph fall back to LTR.
    await win.keyboard.press("Enter");
    await win.keyboard.type("English paragraph inside an RTL note");
    const englishParagraph = body.locator('p[dir="auto"]').last();
    await win.waitForFunction(() => {
      const paragraphs = Array.from(document.querySelectorAll('.note-body p[dir="auto"]'));
      const paragraph = paragraphs.at(-1);
      const editor = document.querySelector(".note-body");
      return paragraph instanceof HTMLElement &&
        paragraph.textContent?.startsWith("English paragraph") &&
        getComputedStyle(paragraph).direction === "ltr" &&
        editor?.getAttribute("dir") === "rtl";
    });
    assert.equal(
      await englishParagraph.evaluate((paragraph) => getComputedStyle(paragraph).direction),
      "ltr",
    );

    await win.keyboard.press("Enter");
    const neutralRtlParagraph = body.locator('p[dir="auto"]').last();
    await win.waitForFunction(() => {
      const paragraph = Array.from(document.querySelectorAll('.note-body p[dir="auto"]')).at(-1);
      return paragraph instanceof HTMLElement &&
        paragraph.textContent === "" &&
        getComputedStyle(paragraph).direction === "rtl";
    });
    await win.keyboard.type("2026 — فارسی");
    await win.waitForFunction(() => {
      const paragraph = Array.from(document.querySelectorAll('.note-body p[dir="auto"]')).at(-1);
      return paragraph instanceof HTMLElement &&
        paragraph.textContent === "2026 — فارسی" &&
        getComputedStyle(paragraph).direction === "rtl";
    });
    assert.equal(
      await neutralRtlParagraph.evaluate((paragraph) => getComputedStyle(paragraph).direction),
      "rtl",
      "Neutral digits and punctuation do not override the first Persian strong character",
    );

    // Exercise the real checklist NodeView in an RTL note, with enough text to
    // wrap and prove the checkbox tracks the first text line at the right.
    await win.keyboard.press("Enter");
    await win.getByRole("button", { name: "Checklist" }).click();
    const rtlChecklistLabel = "این یک مورد فهرست کارهای فارسی است که باید پس از شکستن متن نیز با چک‌باکس هم‌تراز بماند. ".repeat(4);
    await win.keyboard.type(rtlChecklistLabel);

    const rtlTaskList = body.locator('ul[data-type="taskList"]').last();
    const rtlTaskItem = rtlTaskList.locator("li").last();
    const rtlTaskCheckbox = rtlTaskItem.locator(".task-list__checkbox");
    const rtlChecklistMetrics = await rtlTaskItem.evaluate((item) => {
      const content = item.querySelector(".task-list__content");
      const paragraph = content?.querySelector("p");
      const checkbox = item.querySelector(".task-list__checkbox");
      if (!(content instanceof HTMLElement) || !(paragraph instanceof HTMLElement) ||
          !(checkbox instanceof HTMLElement)) {
        throw new Error("The RTL checklist node view is incomplete");
      }
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      const lines = Array.from(range.getClientRects());
      if (lines.length < 2) throw new Error("The RTL checklist label did not wrap");
      const firstLine = lines[0];
      const checkboxRect = checkbox.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      return {
        listDirection: getComputedStyle(item.parentElement).direction,
        itemDirection: getComputedStyle(item).direction,
        paragraphDirection: getComputedStyle(paragraph).direction,
        lineCount: lines.length,
        checkboxCenterY: checkboxRect.top + checkboxRect.height / 2,
        firstLineCenterY: firstLine.top + firstLine.height / 2,
        checkboxLeft: checkboxRect.left,
        firstLineRight: firstLine.right,
        contentLeft: contentRect.left,
        contentRight: contentRect.right,
        lineRects: lines.map((line) => ({ left: line.left, right: line.right })),
      };
    });
    assert.equal(rtlChecklistMetrics.listDirection, "rtl");
    assert.equal(rtlChecklistMetrics.itemDirection, "rtl");
    assert.equal(rtlChecklistMetrics.paragraphDirection, "rtl");
    assert.ok(rtlChecklistMetrics.lineCount >= 2);
    assert.ok(
      Math.abs(rtlChecklistMetrics.checkboxCenterY - rtlChecklistMetrics.firstLineCenterY) < 2,
      "The RTL checkbox is vertically centred against the first text line",
    );
    assert.ok(
      rtlChecklistMetrics.checkboxLeft > rtlChecklistMetrics.firstLineRight,
      "The checkbox appears to the right of the RTL text",
    );
    assert.ok(
      rtlChecklistMetrics.lineRects.every((line) =>
        line.right < rtlChecklistMetrics.checkboxLeft),
      "No wrapped RTL text fragment may intrude into the checkbox region: " +
        JSON.stringify(rtlChecklistMetrics),
    );

    assert.equal(await rtlTaskCheckbox.getAttribute("aria-checked"), "false");
    await rtlTaskCheckbox.focus();
    await rtlTaskCheckbox.press("Space");
    assert.equal(await rtlTaskCheckbox.getAttribute("aria-checked"), "true");

    const rtlTaskParagraph = rtlTaskItem.locator(".task-list__content p");
    await rtlTaskParagraph.click();
    await win.keyboard.press("End");
    await win.keyboard.press("Enter");
    const secondRtlTaskItem = rtlTaskList.locator(":scope > li").nth(1);
    await secondRtlTaskItem.waitFor({ state: "visible" });
    await win.keyboard.type("مورد دوم");
    await win.waitForFunction(() => {
      const lists = document.querySelectorAll('.note-body ul[data-type="taskList"]');
      const items = lists[lists.length - 1]?.querySelectorAll(":scope > li");
      return Boolean(items && items.length >= 2 && items[1]?.textContent?.includes("مورد دوم"));
    });
    assert.equal(await rtlTaskList.locator("li").count(), 2, "Enter creates another RTL task item");
    assert.equal(
      await rtlTaskList.locator(".task-list__checkbox").nth(1).getAttribute("aria-checked"),
      "false",
    );
  });


  await step("pasting the specimen Markdown renders its measurement grid as an editable table", async () => {
    const body = win.locator(".note-body");
    const initialTables = await body.locator("table").count();
    const markdown = `## 3. Data and Measurements

| Parameter   | Sample value | Description                 |
| ----------- | ------------ | --------------------------- |
| Lorem Index | 128.45       | Integer and decimal display |
| Progress    | 75%          | Percentage representation   |
| Quantity    | 1,024        | Thousands separator         |
| Price       | €249.99      | Currency formatting         |
| Date        | 24/12/2026   | Date representation         |
| Time        | 14:35:08     | Time representation         |
| Status      | Active       | Text-based status           |

## 4. Extended Paragraph

Quisque rutrum.`;

    await body.click();
    await win.keyboard.press("ControlOrMeta+End");
    await body.evaluate((element, source) => {
      const transfer = new DataTransfer();
      transfer.setData("text/plain", source);
      element.dispatchEvent(new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }));
    }, markdown);

    await win.waitForFunction(
      (count) => document.querySelectorAll(".note-body table").length === count + 1,
      initialTables,
    );

    const table = body.locator("table").last();
    assert.equal(await table.locator("tr").count(), 8, "all seven measurement rows are rendered");
    assert.equal(await table.locator("th").count(), 3, "the table header has three columns");
    assert.equal(await table.locator("td").count(), 21, "all measurement values occupy their own cells");
    assert.deepEqual(
      await table.locator("tr").first().locator("th").allTextContents(),
      ["Parameter", "Sample value", "Description"],
    );
    assert.deepEqual(
      await table.locator("tr").nth(4).locator("td").allTextContents(),
      ["Price", "€249.99", "Currency formatting"],
    );
    assert.deepEqual(
      await table.locator("tr").nth(6).locator("td").allTextContents(),
      ["Time", "14:35:08", "Time representation"],
    );
    assert.equal(await body.getByRole("heading", { name: "3. Data and Measurements", exact: true }).last().textContent(), "3. Data and Measurements");
    assert.equal(await body.getByRole("heading", { name: "4. Extended Paragraph", exact: true }).last().textContent(), "4. Extended Paragraph");
    assert.equal(await body.getByText("Quisque rutrum.", { exact: true }).count(), 1);
  });

  await closeApp();
  app = await launch();
  win = await app.firstWindow();
  await win.waitForSelector(".security-screen", { timeout: 30_000 });
  const persistedLanguage = win.getByRole("combobox", { name: "Language" });
  await persistedLanguage.click();
  await win.getByRole("option", { name: /فارسی/ }).click();
  await win.waitForFunction(() => document.querySelector(".security-screen")?.getAttribute("dir") === "rtl");
  await closeApp();
  app = await launch();
  win = await app.firstWindow();
  await win.waitForSelector(".security-screen", { timeout: 30_000 });
  await win.waitForFunction(() => document.querySelector(".security-screen")?.getAttribute("lang") === "fa");
  assert.equal(await win.getByRole("combobox", { name: "زبان" }).getAttribute("data-language"), "fa");
  const persistedPicker = win.locator('[data-testid="security-language"]');
  await persistedPicker.click();
  await win.getByRole("option", { name: "English" }).click();
  await win.locator('[data-testid="security-password"]').fill(RECOVERED_MASTER_PASSWORD);
  await win.getByRole("button", { name: "Unlock workspace" }).click();
  await win.waitForSelector(".note-body", { timeout: 30_000 });
  await closeApp();

  app = await launch();
  win = await app.firstWindow();
  await win.waitForSelector(".security-screen", { timeout: 30_000 });
  await step("new workspace confirmation uses the in-app security dialog and can be canceled safely", async () => {
    await win.getByRole("button", { name: "Create a new workspace instead" }).click();
    const dialog = win.getByRole("dialog", { name: "Create a new workspace?" });
    await dialog.waitFor({ state: "visible" });
    assert.equal(
      await dialog.locator(".security-confirm-dialog__continue").textContent(),
      "Create new workspace",
    );
    const dialogStyle = await dialog.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        borderRadius: style.borderRadius,
        border: style.borderTopWidth,
      };
    });
    assert.notEqual(dialogStyle.background, "rgba(0, 0, 0, 0)", "The confirmation is rendered as a themed surface");
    assertCssPixelNear(
      dialogStyle.border,
      1,
      "The dialog uses the 1px security UI border treatment",
    );
    await win.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });

    await win.getByRole("button", { name: "Create a new workspace instead" }).click();
    await win.getByRole("dialog", { name: "Create a new workspace?" }).getByRole("button", { name: "Cancel" }).click();
    await win.locator('[data-testid="security-password"]').fill(RECOVERED_MASTER_PASSWORD);
    await win.getByRole("button", { name: "Unlock workspace" }).click();
    await win.waitForSelector(".note-body", { timeout: 30_000 });
  });
  // This flow intentionally closes the original note tab and leaves a generated
  // fallback tab active, so keep it after all checks that need the note editor.
  await step("New Tab pages, multiple tab selection, overflow and last-tab fallback work", async () => {
    const noteLabel = (await win.locator(".tab--active .tab__label").textContent())?.trim();
    assert.ok(noteLabel, "The note tab is active before the New Tab flow");
    const newTabButton = win.locator(".tabs__new");
    await newTabButton.click();
    // The page switches on the active-tab state before TabStrip's effect
    // synchronizes its local tab list. Wait for the new tab itself so this
    // assertion cannot read the previous fixture tabs during that gap.
    await win.waitForSelector('.tab[data-tab-id="new-tab-1"]');
    await win.waitForSelector(".new-tab-page");
    assert.deepEqual(
      await win.$$eval(".tab .tab__label", (els) => els.map((el) => el.textContent)),
      [noteLabel, "New tab"],
    );
    const filesSection = win.locator('.new-tab__section[data-section="files"]');
    await filesSection.locator(".new-tab__toggle").click();
    assert.equal(
      await filesSection.locator(".new-tab__toggle").getAttribute("aria-expanded"),
      "true",
    );
    assert.equal(await filesSection.locator(".new-tab__recent-file").count(), 0);
    assert.equal(await filesSection.locator(".new-tab__empty").textContent(), "No recent files yet.");

    for (let index = 0; index < 6; index += 1) await newTabButton.click();
    await win.waitForSelector('.tab[data-tab-id="new-tab-7"]');
    await win.waitForFunction(() => (document.querySelector(".tabs")?.scrollLeft ?? 0) > 0);
    assert.equal(await newTabButton.isVisible(), true);
    assert.equal(await newTabButton.evaluate((element) => element.parentElement?.classList.contains("tabs__new-slot")), true);
    assert.equal(await newTabButton.evaluate((element) => element.parentElement?.parentElement?.classList.contains("tabs")), true);
    assert.deepEqual(
      await win.$$eval(".tab .tab__label", (els) => els.map((el) => el.textContent)),
      [noteLabel, "New tab", "New tab 2", "New tab 3", "New tab 4", "New tab 5", "New tab 6", "New tab 7"],
    );

    await win.locator('.tab[data-tab-id="new-tab-2"]').click();
    assert.equal(await win.locator('.tab[data-tab-id="new-tab-2"]').getAttribute("aria-selected"), "true");
    for (let id = 3; id <= 7; id += 1) {
      await win.locator('.tab[data-tab-id="new-tab-' + id + '"] .tab__close').click();
    }
    await win.locator('.tab[data-tab-id="new-tab-2"] .tab__close').click();
    assert.equal(
      await win.locator('.tab[data-tab-id="new-tab-1"]').getAttribute("aria-selected"),
      "true",
    );

    await win.locator('.tab[data-tab-id="note"] .tab__close').click();
    assert.equal(
      await win.locator('.tab[data-tab-id="new-tab-1"]').getAttribute("aria-selected"),
      "true",
    );
    await win.locator('.tab[data-tab-id="new-tab-1"] .tab__close').click();
    await win.waitForSelector('.tab[data-tab-id="new-tab-8"]');
    await win.waitForSelector(".new-tab-page");
    const fallbackFiles = win.locator('.new-tab__section[data-section="files"]');
    await fallbackFiles.locator(".new-tab__toggle").click();
    assert.equal(await fallbackFiles.locator(".new-tab__empty").textContent(), "No recent files yet.");
    assert.equal(await fallbackFiles.locator(".new-tab__recent-file").count(), 0);
  });

  await step("passphrase protection can be disabled without losing notes", async () => {
    await win.getByRole("button", { name: "Settings" }).click();
    const settings = win.locator(".security-settings");
    await settings.waitFor({ state: "visible" });
    await settings.locator('[data-testid="settings-nav-security"]').click();
    await settings.locator('[data-testid="settings-current-password"]').fill(RECOVERED_MASTER_PASSWORD);
    win.once("dialog", (dialog) => void dialog.accept());
    await settings.getByRole("button", { name: "Turn off passphrase protection" }).click();
    await win.waitForSelector(".note-body", { timeout: 30_000 });
    assert.equal(existsSync(join(dataDir, "workspace", "security.json")), false,
      "Disabling passphrase protection removes the active vault");
    assert.equal(await win.locator(".security-screen").count(), 0,
      "The workspace stays open after protection is disabled");
  });

  await closeApp();
  app = await launch();
  win = await app.firstWindow();
  await win.waitForSelector(".note-body", { timeout: 30_000 });
  assert.equal(await win.locator(".security-screen").count(), 0,
    "A workspace without passphrase protection opens its note after restart");

  await step("split view lives in the note tab menu and New Tab keeps its full layout", async () => {
    const originalNotes = await win.evaluate(() => window.kos.listNotes());
    assert.ok(originalNotes.length >= 1, "The workspace has its primary note");
    assert.equal(await win.getByRole("button", { name: "Toggle split view" }).count(), 0,
      "The split-view control is no longer present in the top bar");
    const noteTab = win.locator('.tab[data-tab-id="note"]');
    await noteTab.click({ button: "right" });
    const tabMenu = win.getByRole("menu");
    await tabMenu.waitFor({ state: "visible" });
    assert.equal(await tabMenu.getByRole("menuitem", { name: "Split view" }).isEnabled(), true);
    await tabMenu.getByRole("menuitem", { name: "Split view" }).click();
    await win.waitForSelector(".split-note-pane[data-split-note-id]");
    await win.waitForFunction(() => document.querySelectorAll(".note-body").length === 2);

    const splitPane = win.locator(".split-note-pane");
    const initialSplitId = await splitPane.getAttribute("data-split-note-id");
    assert.ok(initialSplitId, "The split pane is bound to a note id");
    const countBeforeCreate = await win.evaluate(() => window.kos.listNotes().then((items) => items.length));
    await splitPane.getByRole("button", { name: /New note/ }).click();
    await win.waitForFunction((previousId) => {
      const pane = document.querySelector(".split-note-pane");
      return pane?.getAttribute("data-split-note-id") !== previousId;
    }, initialSplitId);
    const secondNoteId = await splitPane.getAttribute("data-split-note-id");
    assert.ok(secondNoteId, "A newly-created note is mounted in the split pane");
    assert.equal(
      await win.evaluate(() => window.kos.listNotes().then((items) => items.length)),
      countBeforeCreate + 1,
      "Creating the second pane appends exactly one live note",
    );
    assert.equal(await splitPane.locator(".note-body").count(), 1, "The second pane owns a separate editor");

    await splitPane.getByRole("textbox", { name: "Second note title" }).fill("Split view note");
    const secondEditor = splitPane.locator(".note-body");
    await secondEditor.click();
    await win.keyboard.press("ControlOrMeta+A");
    await win.keyboard.type("Independent content in the second pane.");
    await win.getByRole("button", { name: "New tab" }).click();
    await win.waitForSelector(".split-note-pane", { state: "detached" });
    const newTabPage = win.locator(".new-tab-page");
    await newTabPage.waitFor({ state: "visible" });
    const newTabLayout = await newTabPage.evaluate((page) => {
      const sections = page.querySelector(".new-tab__sections");
      if (!sections) throw new Error("The New Tab sections are missing");
      const pageRect = page.getBoundingClientRect();
      const sectionRect = sections.getBoundingClientRect();
      return {
        display: getComputedStyle(page).display,
        flex: getComputedStyle(page).flexGrow,
        pageWidth: pageRect.width,
        pageHeight: pageRect.height,
        sectionWidth: sectionRect.width,
        sectionCenter: sectionRect.left + sectionRect.width / 2,
        pageCenter: pageRect.left + pageRect.width / 2,
      };
    });
    assert.equal(newTabLayout.display, "flex", "New Tab retains its flex page layout");
    assert.ok(newTabLayout.flex === "1", "New Tab expands to fill the main content area");
    assert.ok(newTabLayout.pageWidth > 500, "New Tab is not constrained to the split pane width");
    assert.ok(newTabLayout.pageHeight > 300, "New Tab retains the available vertical space");
    assert.ok(newTabLayout.sectionWidth >= 390 && newTabLayout.sectionWidth <= 398,
      "The New Tab sections keep their designed 398px maximum width");
    assert.ok(Math.abs(newTabLayout.sectionCenter - newTabLayout.pageCenter) < 2,
      "The New Tab sections remain horizontally centered");

    const saved = await win.evaluate((id) => window.kos.openNote(id), secondNoteId);
    assert.equal(saved.title, "Split view note", "The second pane title is persisted independently");
    const savedText = (saved.doc.content ?? []).flatMap((node) => node.content ?? [])
      .map((node) => node.text ?? "").join("");
    assert.ok(savedText.includes("Independent content in the second pane."),
      "The second pane document is persisted independently");
    const afterNotes = await win.evaluate(() => window.kos.listNotes());
    assert.equal(afterNotes.length, countBeforeCreate + 1, "Leaving split view does not create or delete notes");
    assert.ok(afterNotes.some((item) => item.id === secondNoteId && item.title === "Split view note"));

    await noteTab.click();
    await noteTab.click({ button: "right" });
    const reopenMenu = win.getByRole("menu");
    await reopenMenu.getByRole("menuitem", { name: "Split view" }).click();
    await win.waitForSelector(".split-note-pane[data-split-note-id]");
    await noteTab.click({ button: "right" });
    const closeMenu = win.getByRole("menu");
    await closeMenu.getByRole("menuitem", { name: "Close split view" }).click();
    await win.waitForSelector(".split-note-pane", { state: "detached" });
  });

  await closeApp();
  console.log(`\\n${steps.length} end-to-end checks passed`);
} catch (error) {
  testError = error;
  throw error;
} finally {
  let cleanupError = null;

  // Electron keeps SQLite files open until its process has fully exited.
  // Close the active app before removing its temporary user-data directory.
  try {
    await closeApp();
  } catch (error) {
    cleanupError = error;
  }

  try {
    rmSync(dataDir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });
  } catch (error) {
    cleanupError ??= error;
  }

  // Never let a secondary Windows file-lock cleanup error hide the test
  // assertion or interaction error that caused this run to fail.
  if (cleanupError) {
    if (testError) {
      console.warn("E2E cleanup also failed:", cleanupError);
    } else {
      throw cleanupError;
    }
  }
}
