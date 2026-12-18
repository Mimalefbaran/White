import { ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import { IPC, type TranslateTextResponse } from "../../src/shared/ipc";
import { parseTranslateTextRequest } from "./translation-validation";
import { translateWithGoogle, type GoogleFetch } from "./translation-service";

/**
 * Translation is deliberately main-process-only: the renderer cannot choose a
 * URL or call the network directly. The request is bounded and the sender is
 * checked against the trusted main frame before the Google origin is contacted.
 */
export function registerTranslationIpc(
  trustedContents: () => WebContents | undefined,
  fetcher: GoogleFetch,
): void {
  const trusted = (event: IpcMainInvokeEvent): boolean => {
    const contents = trustedContents();
    return Boolean(contents) && event.sender === contents && event.senderFrame === contents?.mainFrame;
  };

  ipcMain.handle(IPC.translateText, async (event, raw: unknown): Promise<TranslateTextResponse> => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    const request = parseTranslateTextRequest(raw);
    return translateWithGoogle(request, fetcher);
  });
}
