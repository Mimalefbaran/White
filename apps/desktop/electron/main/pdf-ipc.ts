import { BrowserWindow, dialog, ipcMain } from "electron";
import { writeFile } from "node:fs/promises";
import type { IpcMainInvokeEvent, WebContents } from "electron";
import { IPC, type SavePdfResponse } from "../../src/shared/ipc";
import { parseSavePdfRequest } from "./pdf-validation";

/**
 * Save a PDF using the native Save dialog. The renderer cannot choose a path:
 * the final write location is always selected by the user in the main process.
 */
export function registerPdfIpc(trustedContents: () => WebContents | undefined): void {
  const trusted = (event: IpcMainInvokeEvent): boolean => {
    const contents = trustedContents();
    return Boolean(contents) && event.sender === contents && event.senderFrame === contents?.mainFrame;
  };

  ipcMain.handle(IPC.savePdf, async (event, raw: unknown): Promise<SavePdfResponse> => {
    if (!trusted(event)) throw new Error("Untrusted sender");

    const request = parseSavePdfRequest(raw);
    const parent = BrowserWindow.fromWebContents(event.sender);
    const options = {
      title: "Save PDF",
      defaultPath: request.fileName,
      filters: [{ name: "PDF document", extensions: ["pdf"] }],
    };
    const result = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options);

    if (result.canceled || !result.filePath) return { saved: false };

    const destination = /\.pdf$/i.test(result.filePath)
      ? result.filePath
      : result.filePath + ".pdf";
    await writeFile(destination, Buffer.from(
      request.data.buffer,
      request.data.byteOffset,
      request.data.byteLength,
    ));
    return { saved: true };
  });
}
