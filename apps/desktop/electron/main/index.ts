import { app, BrowserWindow, ipcMain, net, session } from "electron";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { AllowlistPolicy, SqliteStorage, createSystemIdPort, systemClock, type AllowRule } from "@kos/adapters-desktop";
import { createCore, type Core } from "@kos/core";
import { IPC } from "../../src/shared/ipc";
import { fileAuditSink, installEgressGateway } from "./egress-gateway";
import { registerNoteIpc } from "./note-ipc";
import { registerOcrIpc } from "./ocr-ipc";
import { createBundledOcrService, type OcrService } from "./ocr-service";
import { registerPdfIpc } from "./pdf-ipc";
import { registerTranslationIpc } from "./translation-ipc";

const APP_NAME = "AI Knowledge OS";
const WINDOW_BACKGROUND = "#030303";
const FLUSH_TIMEOUT_MS = 2000;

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
let ocr: OcrService | undefined;

function openWorkspace(): Core {
  const dir = join(app.getPath("userData"), "workspace");
  mkdirSync(join(dir, "snapshots"), { recursive: true });
  storage = SqliteStorage.open({ path: join(dir, "core.db"), snapshotDir: join(dir, "snapshots") });
  return createCore({ storage, clock: systemClock, ids: createSystemIdPort(systemClock) });
}

function installNetworkLockdown(): void {
  // Default-deny egress. The dev renderer origin is allowed in development;
  // production permits only the explicitly opt-in Google translation origin.
  // The renderer CSP still prevents direct fetch; translation is exposed only
  // through the validated main-process bridge.
  const rules: AllowRule[] = [
    ...(devServerUrl ? [{ purpose: "renderer" as const, origin: new URL(devServerUrl).origin }] : []),
    // Translation is opt-in in the reader and only reachable through the
    // validated main-process IPC handler; renderer CSP still blocks network fetch.
    { purpose: "renderer", origin: "https://translate.googleapis.com" },
  ];
  installEgressGateway(
    session.defaultSession,
    new AllowlistPolicy(rules),
    fileAuditSink(join(app.getPath("userData"), "egress-audit.log")),
  );

  app.on("web-contents-created", (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-attach-webview", (e) => e.preventDefault());
    contents.on("will-navigate", (e, url) => {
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
  win.once("ready-to-show", () => win.show());

  // Save a pending edit before the window goes away.
  let closing = false;
  win.on("close", (event) => {
    if (closing) return;
    event.preventDefault();
    closing = true;
    const flushed = new Promise<void>((resolve) => {
      ipcMain.once(IPC.flushDone, () => resolve());
      setTimeout(resolve, FLUSH_TIMEOUT_MS);
    });
    win.webContents.send(IPC.flushRequest);
    void flushed.then(() => win.close());
  });
  win.on("closed", () => {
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
  core = openWorkspace();
  registerNoteIpc(core, () => mainWindow?.webContents);
  registerPdfIpc(() => mainWindow?.webContents);
  registerTranslationIpc(() => mainWindow?.webContents, (url, init) => net.fetch(url, init));
  // OCR is local and offline: bundled language data, no network, no CSP changes.
  ocr = createBundledOcrService(join(app.getPath("userData"), "ocr-data"));
  registerOcrIpc(() => mainWindow?.webContents, ocr);
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => {
  void ocr?.dispose();
  storage?.close();
});
