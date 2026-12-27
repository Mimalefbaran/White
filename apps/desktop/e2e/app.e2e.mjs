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
const step = async (name, fn) => {
  await fn();
  steps.push(name);
  console.log(`  ok  ${name}`);
};

const FIRST_MASTER_PASSWORD = "correct horse battery staple";
const RECOVERED_MASTER_PASSWORD = "a different correct horse battery staple";
let recoveryKey = "";

try {
  let app = await launch();
  let win = await app.firstWindow();
  await win.waitForSelector('.security-screen[data-stage="intro"]', { timeout: 30_000 });

  await step("welcome visual fills the window, then moves aside to reveal the form behind a one-pixel divider", async () => {
    const intro = await win.evaluate(() => {
      const screen = document.querySelector(".security-screen");
      const panel = document.querySelector(".security-panel");
      const visual = document.querySelector(".security-visual");
      if (!screen || !panel || !visual) throw new Error("The welcome composition is incomplete");
      const bounds = visual.getBoundingClientRect();
      const line = getComputedStyle(visual, "::before");
      return {
        stage: screen.getAttribute("data-stage"),
        visualLeft: bounds.left,
        visualWidth: bounds.width,
        viewportWidth: screen.clientWidth,
        lineLeft: Number.parseFloat(line.left),
        lineWidth: Number.parseFloat(line.width),
        lineColor: line.backgroundColor,
        panelInert: panel.inert,
      };
    });
    assert.equal(intro.stage, "intro");
    assert.ok(Math.abs(intro.visualLeft) < 1, "The visual begins at the leading edge");
    assert.ok(Math.abs(intro.visualWidth - intro.viewportWidth) < 1, "The welcome visual initially covers the full window");
    assert.ok(intro.lineLeft >= 32 && intro.lineLeft <= 58, "The opening rule sits near the left edge like the reference");
    assert.equal(intro.lineWidth, 1, "The opening rule is exactly one pixel");
    assert.equal(intro.lineColor, "rgb(34, 33, 29)", "The opening rule uses White's #22211D divider");
    assert.equal(intro.panelInert, true, "The hidden form cannot receive focus during the welcome");

    await win.waitForSelector('.security-screen[data-stage="revealed"]', { timeout: 5_000 });
    await win.waitForFunction(() => {
      const screen = document.querySelector(".security-screen");
      const panel = document.querySelector(".security-panel");
      const visual = document.querySelector(".security-visual");
      if (!screen || !panel || !visual || screen.getAttribute("data-stage") !== "revealed") return false;
      const bounds = visual.getBoundingClientRect();
      const visualStyle = getComputedStyle(visual);
      const divider = getComputedStyle(visual, "::before");
      const panelStyle = getComputedStyle(panel);
      return Math.abs(bounds.left) < 1 &&
        Math.abs(bounds.width - screen.clientWidth) < 1 &&
        visualStyle.clipPath.includes("42%") &&
        Number.parseFloat(divider.left) >= screen.clientWidth * 0.40 &&
        divider.width === "1px" &&
        divider.backgroundColor === "rgb(34, 33, 29)" &&
        Number.parseFloat(panelStyle.opacity) > 0.99 &&
        !panel.inert;
    }, { timeout: 5_000 });
  });

  await step("security gate uses a split sign-in layout with an architectural visual panel", async () => {
    const layout = await win.evaluate(() => {
      const card = document.querySelector(".security-card");
      const heading = document.querySelector(".security-card h1");
      const panel = document.querySelector(".security-panel");
      const visual = document.querySelector(".security-visual");
      const bars = Array.from(document.querySelectorAll(".security-visual__bar"));
      return {
        cardWidth: card?.getBoundingClientRect().width ?? 0,
        headingSize: heading ? Number.parseFloat(getComputedStyle(heading).fontSize) : 0,
        panelWidth: panel?.getBoundingClientRect().width ?? 0,
        visualWidth: visual?.getBoundingClientRect().width ?? 0,
        visualBackground: visual ? getComputedStyle(visual).backgroundColor : "",
        barHeights: bars.map((bar) => bar.getBoundingClientRect().height),
        hasSidebar: document.querySelector(".security-sidebar") !== null,
      };
    });
    assert.ok(layout.cardWidth > 0 && layout.cardWidth <= 420);
    assert.ok(layout.headingSize > 0, "The security heading is rendered");
    assert.ok(layout.panelWidth > 380);
    assert.ok(layout.visualWidth > 380);
    assert.equal(layout.visualBackground, "rgb(0, 0, 0)");
    assert.equal(layout.barHeights.length, 9);
    assert.ok(layout.barHeights.every((height, index, values) => index === 0 || height > values[index - 1]));
    assert.equal(layout.hasSidebar, false);
  });

  await step("security gate switches between English and Persian with matching text direction", async () => {
    await win.waitForFunction(() =>
      document.querySelector("#security-title")?.textContent === "A private space, protected.",
    );
    const languageSelect = win.locator('[data-testid="security-language"]');
    assert.equal(await languageSelect.getAttribute("data-language"), "en");
    await languageSelect.click();
    const languageMenu = win.getByRole("listbox", { name: "Language" });
    await languageMenu.waitFor({ state: "visible" });
    const menuMetrics = await win.evaluate(() => {
      const menu = document.querySelector(".security-language__menu");
      const option = document.querySelector('[data-testid="security-language-option-en"]');
      if (!menu || !option) throw new Error("The language menu is incomplete");
      const menuStyle = getComputedStyle(menu);
      const optionStyle = getComputedStyle(option);
      return {
        background: menuStyle.backgroundColor,
        border: menuStyle.borderTopWidth,
        borderColor: menuStyle.borderTopColor,
        radius: menuStyle.borderTopLeftRadius,
        shadow: menuStyle.boxShadow,
        optionHeight: option.getBoundingClientRect().height,
        optionBackground: optionStyle.backgroundColor,
        optionCount: menu.querySelectorAll('[role="option"]').length,
      };
    });
    assert.equal(menuMetrics.background, "rgb(17, 17, 15)");
    assert.equal(menuMetrics.border, "1px");
    assert.equal(menuMetrics.borderColor, "rgb(48, 47, 42)");
    assert.equal(menuMetrics.radius, "6px");
    assert.notEqual(menuMetrics.shadow, "none");
    assert.ok(menuMetrics.optionHeight >= 39);
    assert.equal(menuMetrics.optionCount, 2);
    await win.getByRole("option", { name: /فارسی/ }).click();
    await languageMenu.waitFor({ state: "hidden" });
    assert.equal(await languageSelect.getAttribute("data-language"), "fa");
    await win.waitForFunction(() => {
      const screen = document.querySelector(".security-screen");
      return screen?.getAttribute("dir") === "rtl" &&
        document.querySelector("#security-title")?.textContent === "فضایی خصوصی، با حفاظت کامل.";
    });
    const rtlMetrics = await win.evaluate(() => {
      const panel = document.querySelector(".security-panel")?.getBoundingClientRect();
      const visual = document.querySelector(".security-visual")?.getBoundingClientRect();
      const password = document.querySelector('input[name="password"]');
      return {
        panelOnRight: Boolean(panel && visual && panel.left > visual.left),
        passwordDirection: password ? getComputedStyle(password).direction : "",
        visualClipPath: visual ? getComputedStyle(document.querySelector(".security-visual")).clipPath : "",
        language: document.querySelector(".security-screen")?.getAttribute("lang"),
      };
    });
    assert.equal(rtlMetrics.panelOnRight, true);
    assert.ok(rtlMetrics.visualClipPath.includes("42%"), "Persian layout clips the opposite side and keeps the welcome visual on the left");
    assert.equal(rtlMetrics.passwordDirection, "ltr");
    assert.equal(rtlMetrics.language, "fa");

    await languageSelect.focus();
    await languageSelect.press("ArrowDown");
    assert.equal(await languageSelect.getAttribute("aria-expanded"), "true");
    assert.equal(await languageSelect.getAttribute("aria-activedescendant"), "security-language-option-fa");
    await languageSelect.press("ArrowUp");
    assert.equal(await languageSelect.getAttribute("aria-activedescendant"), "security-language-option-en");
    await languageSelect.press("Enter");
    await win.waitForFunction(() =>
      document.querySelector(".security-screen")?.getAttribute("dir") === "ltr",
    );
    assert.equal(await languageSelect.getAttribute("data-language"), "en");
  });

  await step("security gate adapts without horizontal overflow across desktop, tablet and mobile widths", async () => {
    const viewports = [
      { width: 1440, height: 900, stacked: false },
      { width: 1280, height: 800, stacked: false },
      { width: 1024, height: 768, stacked: false },
      { width: 960, height: 800, stacked: true },
      { width: 768, height: 1024, stacked: true },
      { width: 390, height: 844, stacked: true },
      { width: 320, height: 700, stacked: true },
    ];

    for (const viewport of viewports) {
      await win.setViewportSize({ width: viewport.width, height: viewport.height });
      await win.waitForTimeout(40);
      const metrics = await win.evaluate(() => {
        const screen = document.querySelector(".security-screen");
        const panel = document.querySelector(".security-panel");
        const visual = document.querySelector(".security-visual");
        const card = document.querySelector(".security-card");
        if (!screen || !panel || !visual || !card) {
          throw new Error("The security layout is incomplete");
        }
        const panelRect = panel.getBoundingClientRect();
        const visualRect = visual.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        return {
          viewportWidth: document.documentElement.clientWidth,
          pageWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
          panelRight: panelRect.right,
          visualRight: visualRect.right,
          panelBottom: panelRect.bottom,
          visualTop: visualRect.top,
          cardLeft: cardRect.left,
          cardRight: cardRect.right,
          stacked: visualRect.top >= panelRect.bottom - 1,
        };
      });

      assert.ok(
        metrics.pageWidth <= metrics.viewportWidth + 1,
        `No horizontal overflow at ${viewport.width}px (content: ${metrics.pageWidth}px)`,
      );
      assert.ok(metrics.panelRight <= metrics.viewportWidth + 1);
      assert.ok(metrics.visualRight <= metrics.viewportWidth + 1);
      assert.ok(metrics.cardLeft >= -1 && metrics.cardRight <= metrics.viewportWidth + 1);
      assert.equal(metrics.stacked, viewport.stacked, `Expected responsive composition at ${viewport.width}px`);
    }

    await win.setViewportSize({ width: 1280, height: 800 });
    await win.waitForTimeout(40);
  });

  await step("passphrase can be shown or hidden and Caps Lock is reported", async () => {
    const password = win.locator('[data-testid="security-password"]');
    const reveal = win.locator('[data-testid="security-password-toggle"]');

    await reveal.click();
    assert.equal(await password.getAttribute("type"), "text", "Show reveals the passphrase");
    assert.equal(await reveal.getAttribute("aria-pressed"), "true");
    await reveal.click();
    assert.equal(await password.getAttribute("type"), "password", "Hide masks the passphrase again");
    assert.equal(await reveal.getAttribute("aria-pressed"), "false");

    await password.evaluate((input) => {
      const event = new KeyboardEvent("keydown", { key: "a", bubbles: true });
      Object.defineProperty(event, "getModifierState", {
        value: (modifier) => modifier === "CapsLock",
      });
      input.dispatchEvent(event);
    });
    await win.locator(".security-caps-lock").waitFor();
    assert.match(await win.locator(".security-caps-lock").textContent(), /Caps Lock is on/);

    await password.evaluate((input) => {
      const event = new KeyboardEvent("keyup", { key: "a", bubbles: true });
      Object.defineProperty(event, "getModifierState", {
        value: () => false,
      });
      input.dispatchEvent(event);
    });
    await win.locator(".security-caps-lock").waitFor({ state: "detached" });
  });

  await step("first run secures the workspace and displays a one-time Recovery Key", async () => {
    await win.locator('[data-testid="security-password"]').fill(FIRST_MASTER_PASSWORD);
    await win.locator('input[name="confirmPassword"]').fill(FIRST_MASTER_PASSWORD);
    await win.locator('[data-testid="security-create"]').click();
    await win.waitForSelector('[data-testid="security-recovery-key"]');
    recoveryKey = (await win.locator('[data-testid="security-recovery-key"]').textContent() ?? "").trim();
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

    await win.locator('[data-testid="security-recovery-saved"]').check();
    await win.locator('[data-testid="security-continue"]').click();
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
    assert.equal(await win.locator(".note-toc").count(), 0);
  });

  await step("security settings manage passphrase, Recovery Key, automatic lock and manual lock", async () => {
    await win.getByRole("button", { name: "Settings" }).click();
    const settings = win.getByRole("dialog", { name: "Settings" });
    await settings.waitFor({ state: "visible" });

    const autoLock = settings.locator('[data-testid="settings-auto-lock"]');
    await autoLock.selectOption("30");
    assert.equal(await autoLock.inputValue(), "30");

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
    await win.waitForSelector(".security-screen[data-stage='intro']", { timeout: 10_000 });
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
    const reopenedSettings = win.getByRole("dialog", { name: "Settings" });
    await reopenedSettings.waitFor();
    assert.equal(await reopenedSettings.locator('[data-testid="settings-auto-lock"]').inputValue(), "30");
    await reopenedSettings.getByRole("button", { name: "Close settings" }).click();
  });

  await step("breadcrumb path only appears when it fits before toolbar controls", async () => {
    const row = win.locator(".editor-toolbar-row");
    const breadcrumb = win.locator(".breadcrumb");
    const path = win.locator(".breadcrumb__path");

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
    await row.evaluate((element) => {
      element.style.width = "100%";
    });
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
      };
    });

    if (panelMetrics.innerWidth >= 1040) {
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
      };
    });

    assert.equal(mobileMetrics.columns, 1, "The compact layout stacks the comments below the article");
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
    assert.deepEqual(info.keys, ["flushDone", "flushFailed", "onFlushRequest", "openNote", "saveNote", "security"]);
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

    const addDraggedSelection = async (range) => {
      await win.keyboard.down("Alt");
      await win.mouse.move(range.start.x, range.start.y);
      await win.mouse.down();
      await win.mouse.move(range.end.x, range.end.y, { steps: 4 });
      await win.mouse.up();
      await win.keyboard.up("Alt");
    };

    await addDraggedSelection(dragRanges[0]);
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

  await step("checklists toggle with a click and expose keyboard-accessible styles", async () => {
    await win.locator(".note-body").click();
    await win.keyboard.press("ControlOrMeta+End");
    await win.keyboard.press("Enter");
    await win.getByRole("button", { name: "Checklist" }).click();
    await win.keyboard.type("Checklist regression");

    const checkbox = win.locator(".task-list__checkbox").last();
    assert.equal(await checkbox.getAttribute("data-check-style"), "circle");
    assert.equal(await checkbox.getAttribute("aria-checked"), "false");
    assert.equal(await checkbox.getAttribute("aria-haspopup"), "menu");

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
    assert.equal(hoverRing.outlineWidth, "2px");
    assert.equal(hoverRing.outlineColor, "rgb(255, 255, 255)");
    assert.equal(hoverRing.outlineOffset, "1px");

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
    assert.equal(persistentRing.outlineWidth, "2px");
    assert.equal(persistentRing.outlineColor, "rgb(255, 255, 255)");
    assert.equal(persistentRing.outlineOffset, "1px");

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

    // The composer auto-focuses its textarea. Re-focus the annotated text,
    // place the caret at the start of its text block, and insert before the
    // saved comment range. This avoids relying on browser-specific restoration
    // of a DOM selection after focus has moved into the composer.
    await boldText.click({ position: { x: 1, y: 7 } });
    await win.keyboard.press("Home");
    assert.equal(
      await win.evaluate(() => window.getSelection()?.toString() ?? ""),
      "",
      "The editor caret is collapsed before inserting text",
    );
    await win.keyboard.type("X");
    assert.match(await win.locator(".note-body strong").textContent(), /^XLorem/);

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
    assert.equal(await win.locator(".note-body strong").textContent(), "XLorem Ipsum");
    assert.equal(await win.locator(".note-comments__root-text").textContent(), "Check this phrase.");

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
  });

  await step("heading control remembers the last selected size and applies it on the next click", async () => {
    const headingButton = win.locator(".editing-toolbar__heading-control .editing-toolbar__button");
    const icon = headingButton.locator("svg");

    assert.match(await icon.getAttribute("class") ?? "", /lucide-letter-h/);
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
    await app.close();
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
    const body = await win.textContent(".note-body");
    assert.ok(body.includes("EDIT-1") && body.includes("EDIT-2"));
    assert.equal(await win.locator(".note-body hr").count(), 1);
    assert.equal(await win.locator(".note-body .note-comment").count(), 1);
    await win.locator(".note-body .note-comment").click();
    assert.equal(await win.locator(".note-comments__root-text").textContent(), "Final comment.");
    assert.equal(await win.locator(".note-comments__reply p").textContent(), "Thanks for reviewing.");
    assert.equal(await win.locator(".note-body .note-math").getAttribute("data-latex"), "E=mc^2");
    const persistedCheckbox = win.locator(".task-list__checkbox").last();
    assert.equal(await persistedCheckbox.getAttribute("data-check-style"), "check");
    assert.equal(await persistedCheckbox.getAttribute("aria-checked"), "true");
  });


  await step("the recovered passphrase unlocks the same encrypted workspace after another restart", async () => {
    await app.close();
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

  await step("table of contents follows a long mixed-level specimen and keeps the selected heading stable", async () => {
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

      return {
        layoutFontSize: getComputedStyle(document.querySelector(".note-layout")).fontSize,
        contentWidth: contentRect.width,
        centerOffset: Math.abs(
          (contentRect.left + contentRect.width / 2) -
          (pageRect.left + pageRect.width / 2),
        ),
        outlineGap: contentRect.left - outlineRect.right,
      };
    });
    assert.ok(outlineMetrics.contentWidth >= 500, "The article keeps a comfortable width beside the outline");
    assert.ok(outlineMetrics.centerOffset < 1.5, "The article remains centred when the outline is visible");
    assert.ok(Math.abs(outlineMetrics.outlineGap - 32) < 2, "The outline keeps a consistent 32px gap");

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

    await links.nth(1).click();
    await win.waitForFunction(() =>
      document.querySelectorAll(".note-toc__link")[1]?.getAttribute("aria-current") === "location",
    );
    await waitForIndicatorAt(1);

    await links.nth(1).dblclick();
    const summary = toc.locator(".note-toc__summary");
    assert.equal(await summary.count(), 1);
    assert.equal(await summary.locator(".note-toc__summary-title").textContent(), "Summary");
    assert.match(
      await summary.locator(".note-toc__summary-text").textContent() ?? "",
      /This paragraph explains the second section/,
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

      return {
        layoutFontSize: getComputedStyle(layout).fontSize,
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
    assert.ok(combinedMetrics.contentWidth >= 500, "Opening both side panels does not crush the article column");
    assert.ok(
      Math.abs(combinedMetrics.contentWidth - outlineMetrics.contentWidth) < 1.5,
      "Opening comments beside the TOC does not reduce the article's existing reading width",
    );
    assert.ok(combinedMetrics.centerOffset < 1.5, "The article stays centred between the two side panels");
    assert.ok(Math.abs(combinedMetrics.outlineGap - 32) < 2, "The outline stays 32px from the article");
    assert.ok(Math.abs(combinedMetrics.commentsGap - 32) < 2, "Comments stay 32px from the article");
    assert.ok(combinedMetrics.commentsWidth >= 130, "The comments panel remains readable");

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
  });


  await app.close();
  app = await launch();
  win = await app.firstWindow();
  await win.waitForSelector(".security-screen", { timeout: 30_000 });
  const persistedLanguage = win.getByRole("combobox", { name: "Language" });
  await persistedLanguage.click();
  await win.getByRole("option", { name: /فارسی/ }).click();
  await win.waitForFunction(() => document.querySelector(".security-screen")?.getAttribute("dir") === "rtl");
  await app.close();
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
  await app.close();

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
    assert.equal(await dialogStyle.border, "1px", "The dialog uses the security UI border treatment");
    await win.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });

    await win.getByRole("button", { name: "Create a new workspace instead" }).click();
    await win.getByRole("dialog", { name: "Create a new workspace?" }).getByRole("button", { name: "Cancel" }).click();
    await win.locator('[data-testid="security-password"]').fill(RECOVERED_MASTER_PASSWORD);
    await win.getByRole("button", { name: "Unlock workspace" }).click();
    await win.waitForSelector(".note-body", { timeout: 30_000 });
  });
  await app.close();
  console.log(`\n${steps.length} end-to-end checks passed`);
} finally {
  rmSync(dataDir, { recursive: true, force: true });
}
