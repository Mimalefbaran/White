import { WebContentsView, type BrowserWindow, type Rectangle, type Session, type WebContents } from "electron";
import type { BrowserBounds, BrowserState } from "../../src/shared/ipc";
import { IPC } from "../../src/shared/ipc";
import { normalizeBrowserUrl, resolveBrowserInput } from "./browser-url";

const HIDDEN_BOUNDS: Rectangle = { x: 0, y: 0, width: 0, height: 0 };

function isBrowserBounds(value: unknown): value is BrowserBounds {
  if (value === null || typeof value !== "object") return false;
  const bounds = value as Record<string, unknown>;
  return ["x", "y", "width", "height"].every((key) =>
    typeof bounds[key] === "number" && Number.isFinite(bounds[key]),
  );
}

/** A remote web surface isolated from the privileged local-first renderer. */
export class SearchBrowserView {
  private readonly view: WebContentsView;
  private loading = false;
  private error: string | null = null;
  private hasNavigated = false;
  private destroyed = false;

  constructor(
    private readonly parent: BrowserWindow,
    browserSession: Session,
  ) {
    this.view = new WebContentsView({
      webPreferences: {
        session: browserSession,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        devTools: false,
        safeDialogs: true,
        disableDialogs: true,
        navigateOnDragDrop: false,
      },
    });

    this.view.setBackgroundColor("#ffffff");
    this.parent.contentView.addChildView(this.view);
    this.view.setBounds(HIDDEN_BOUNDS);
    this.view.setVisible(false);
    this.installNavigationGuards();
  }

  owns(contents: WebContents): boolean {
    return !this.destroyed && contents === this.view.webContents;
  }

  private installNavigationGuards(): void {
    const contents = this.view.webContents;
    contents.on("will-navigate", (event, url) => {
      if (!normalizeBrowserUrl(url)) event.preventDefault();
    });
    contents.on("will-redirect", (event, url) => {
      if (!normalizeBrowserUrl(url)) event.preventDefault();
    });
    contents.setWindowOpenHandler(({ url }) => {
      this.openFromPage(url);
      return { action: "deny" };
    });
    contents.on("did-start-loading", () => {
      this.loading = true;
      this.error = null;
      this.publishState();
    });
    contents.on("did-stop-loading", () => {
      this.loading = false;
      this.publishState();
    });
    contents.on("did-navigate", () => this.publishState());
    contents.on("did-navigate-in-page", () => this.publishState());
    contents.on("page-title-updated", () => this.publishState());
    contents.on("did-fail-load", (_event, code, _description, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return;
      this.loading = false;
      this.error = "The page could not be loaded.";
      this.publishState();
    });
  }

  private publishState(): void {
    if (this.destroyed || this.parent.isDestroyed()) return;
    this.parent.webContents.send(IPC.browserState, this.getState());
  }

  getState(): BrowserState {
    const contents = this.view.webContents;
    const history = contents.navigationHistory;
    const currentUrl = contents.getURL();
    return {
      url: currentUrl === "about:blank" ? "" : currentUrl,
      title: contents.getTitle(),
      loading: this.loading || contents.isLoading(),
      canGoBack: history.canGoBack(),
      canGoForward: history.canGoForward(),
      error: this.error,
    };
  }

  async navigate(input: unknown): Promise<void> {
    const url = resolveBrowserInput(input);
    if (!url) throw new Error("Enter a valid website address or search phrase.");

    this.hasNavigated = true;
    this.view.setVisible(true);
    this.error = null;
    this.loading = true;
    this.publishState();
    try {
      await this.view.webContents.loadURL(url);
    } catch {
      this.loading = false;
      this.error = "The page could not be loaded. Check the address and your connection.";
      this.publishState();
      throw new Error(this.error);
    }
  }

  openFromPage(rawUrl: string): void {
    const url = normalizeBrowserUrl(rawUrl);
    if (!url) return;
    void this.navigate(url).catch(() => undefined);
  }

  setBounds(raw: unknown): void {
    if (this.destroyed || !isBrowserBounds(raw)) return;
    const content = this.parent.getContentBounds();
    const x = Math.max(0, Math.min(content.width, raw.x));
    const y = Math.max(0, Math.min(content.height, raw.y));
    const width = Math.max(0, Math.min(content.width - x, raw.width));
    const height = Math.max(0, Math.min(content.height - y, raw.height));

    if (width < 2 || height < 2) {
      this.hide();
      return;
    }

    this.view.setBounds({
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(width),
      height: Math.round(height),
    });
    this.view.setVisible(this.hasNavigated);
  }

  hide(): void {
    if (this.destroyed) return;
    this.view.setVisible(false);
    this.view.setBounds(HIDDEN_BOUNDS);
  }

  back(): void {
    const history = this.view.webContents.navigationHistory;
    if (history.canGoBack()) history.goBack();
  }

  forward(): void {
    const history = this.view.webContents.navigationHistory;
    if (history.canGoForward()) history.goForward();
  }

  reload(): void {
    if (this.view.webContents.getURL()) this.view.webContents.reload();
  }

  stop(): void {
    this.view.webContents.stop();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (!this.parent.isDestroyed()) this.parent.contentView.removeChildView(this.view);
    if (!this.view.webContents.isDestroyed()) this.view.webContents.close();
  }
}
