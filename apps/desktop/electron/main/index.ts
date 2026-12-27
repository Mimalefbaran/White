import { app, BrowserWindow, ipcMain, session, shell, type Session } from "electron";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { AllowlistPolicy, SqliteStorage, createSystemIdPort, systemClock, type AllowRule } from "@kos/adapters-desktop";
import { createCore, type Core } from "@kos/core";
import { IPC } from "../../src/shared/ipc";
import { fileAuditSink, installBrowserEgressGateway, installEgressGateway } from "./egress-gateway";
import { registerNoteIpc } from "./note-ipc";
import { registerSecurityIpc } from "./security-ipc";
import { normalizeExternalUrl } from "./external-url";
import { registerBrowserIpc } from "./browser-ipc";
import { SearchBrowserView } from "./browser-view";
import { normalizeBrowserUrl } from "./browser-url";

const APP_NAME = "AI Knowledge OS";
const WINDOW_BACKGROUND = "#030303";
const FLUSH_TIMEOUT_MS = 2000;

function openAllowedExternalUrl(rawUrl: string): void {
  const safeUrl = normalizeExternalUrl(rawUrl);
  if (!safeUrl) return;

  void shell.openExternal(safeUrl).catch((error: unknown) => {
    console.error("[external-link] Could not open URL:", error);
  });
}

app.setName(APP_NAME);
// Lets tests and developers point the app at a throw-away data directory.
if (process.env["KOS_USER_DATA"]) app.setPath("userData", process.env["KOS_USER_DATA"]);

if (!app.requestSingleInstanceLock()) {
  // core.db has a single writer; a second instance would only contend for it.
  app.quit();
}

const devServerUrl = process.env["ELECTRON_RENDERER_URL"];
let mainWindow: BrowserWindow | undefined;
let storage: SqliteStorage | undefined;
let core: Core | undefined;
let browserSession: Session | undefined;
let browserView: SearchBrowserView | undefined;

const workspaceDir = join(app.getPath("userData"), "workspace");

function activateWorkspace(databaseKey: Buffer): void {
  if (core) return;
  mkdirSync(join(workspaceDir, "snapshots"), { recursive: true, mode: 0o700 });
  const nextStorage = SqliteStorage.open({
    path: join(workspaceDir, "core.db"),
    snapshotDir: join(workspaceDir, "snapshots"),
    encryptionKey: databaseKey,
  });
  try {
    const nextCore = createCore({
      storage: nextStorage,
      clock: systemClock,
      ids: createSystemIdPort(systemClock),
    });
    registerNoteIpc(nextCore, () => mainWindow?.webContents);
    storage = nextStorage;
    core = nextCore;
  } catch (error) {
    nextStorage.close();
    throw error;
  }
}

function installNetworkLockdown(): void {
  // Production: empty allowlist, i.e. deny everything that is not a local scheme.
  // Development: the Vite dev server origin only.
  const rules: AllowRule[] = devServerUrl ? [{ purpose: "renderer", origin: new URL(devServerUrl).origin }] : [];
  installEgressGateway(
    session.defaultSession,
    new AllowlistPolicy(rules),
    fileAuditSink(join(app.getPath("userData"), "egress-audit.log")),
  );

  app.on("web-contents-created", (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (browserView?.owns(contents)) browserView.openFromPage(url);
      else openAllowedExternalUrl(url);
      return { action: "deny" };
    });
    contents.on("will-attach-webview", (e) => e.preventDefault());
    contents.on("will-navigate", (e, url) => {
      if (browserView?.owns(contents)) {
        if (!normalizeBrowserUrl(url)) e.preventDefault();
        return;
      }
      const own = devServerUrl ? url.startsWith(devServerUrl) : url.startsWith("file://");
      if (!own) e.preventDefault();
    });
  });
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    useContentSize: true,
    show: false,
    title: APP_NAME,
    backgroundColor: WINDOW_BACKGROUND,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  mainWindow = win;
  if (!browserSession) throw new Error("Browser session is not ready");
  browserView = new SearchBrowserView(win, browserSession);
  win.once("ready-to-show", () => win.show());

  // Save a pending edit before the window goes away.
  let closing = false;
  win.on("close", (event) => {
    if (closing) return;
    event.preventDefault();
    closing = true;
    if (!core) {
      win.close();
      return;
    }
    const flushed = new Promise<void>((resolve) => {
      ipcMain.once(IPC.flushDone, () => resolve());
      setTimeout(resolve, FLUSH_TIMEOUT_MS);
    });
    win.webContents.send(IPC.flushRequest);
    void flushed.then(() => win.close());
  });
  win.on("closed", () => {
    browserView?.destroy();
    browserView = undefined;
    mainWindow = undefined;
  });

  if (devServerUrl) void win.loadURL(devServerUrl);
  else void win.loadFile(join(__dirname, "../renderer/index.html"));
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

void app.whenReady().then(() => {
  installNetworkLockdown();
  browserSession = session.fromPartition("persist:kos-web-browser");
  installBrowserEgressGateway(
    browserSession,
    fileAuditSink(join(app.getPath("userData"), "browser-egress-audit.log")),
  );
  registerBrowserIpc(
    () => browserView,
    () => mainWindow?.webContents,
    () => Boolean(core),
  );
  mkdirSync(workspaceDir, { recursive: true, mode: 0o700 });
  registerSecurityIpc({
    workspaceDir,
    trustedContents: () => mainWindow?.webContents,
    isWorkspaceUnlocked: () => Boolean(core),
    onWorkspaceUnlocked: activateWorkspace,
  });
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => {
  storage?.close();
});
