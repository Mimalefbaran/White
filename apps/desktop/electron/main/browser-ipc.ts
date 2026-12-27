import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from "electron";
import type { BrowserBounds } from "../../src/shared/ipc";
import { IPC } from "../../src/shared/ipc";
import type { SearchBrowserView } from "./browser-view";

function isBrowserBounds(value: unknown): value is BrowserBounds {
  if (value === null || typeof value !== "object") return false;
  const bounds = value as Record<string, unknown>;
  return ["x", "y", "width", "height"].every((key) =>
    typeof bounds[key] === "number" && Number.isFinite(bounds[key]),
  );
}

/** Register a narrow browser API; only the unlocked app's main frame may call it. */
export function registerBrowserIpc(
  browser: () => SearchBrowserView | undefined,
  trustedContents: () => WebContents | undefined,
  isWorkspaceUnlocked: () => boolean,
): void {
  const trusted = (event: IpcMainInvokeEvent | IpcMainEvent): boolean => {
    const contents = trustedContents();
    return isWorkspaceUnlocked() &&
      Boolean(contents) &&
      event.sender === contents &&
      ("senderFrame" in event ? event.senderFrame === contents?.mainFrame : true);
  };

  ipcMain.handle(IPC.browserNavigate, async (event, input: unknown) => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    const view = browser();
    if (!view) throw new Error("Browser is unavailable");
    await view.navigate(input);
  });

  ipcMain.handle(IPC.browserGetState, (event) => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    const view = browser();
    if (!view) throw new Error("Browser is unavailable");
    return view.getState();
  });

  const registerAction = (channel: string, action: (view: SearchBrowserView) => void) => {
    ipcMain.on(channel, (event) => {
      if (!trusted(event)) return;
      const view = browser();
      if (view) action(view);
    });
  };

  registerAction(IPC.browserBack, (view) => view.back());
  registerAction(IPC.browserForward, (view) => view.forward());
  registerAction(IPC.browserReload, (view) => view.reload());
  registerAction(IPC.browserStop, (view) => view.stop());
  registerAction(IPC.browserHide, (view) => view.hide());

  ipcMain.on(IPC.browserSetBounds, (event, rawBounds: unknown) => {
    if (!trusted(event) || !isBrowserBounds(rawBounds)) return;
    browser()?.setBounds(rawBounds);
  });
}
