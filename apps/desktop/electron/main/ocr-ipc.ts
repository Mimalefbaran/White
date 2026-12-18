import { ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import { IPC, type RecognizeTextResponse } from "../../src/shared/ipc";
import type { OcrService } from "./ocr-service";
import { parseRecognizeTextRequest } from "./ocr-validation";

/**
 * OCR is main-process-only and fully local. The renderer sends one rendered
 * page; the request is validated (closed language list, bounded PNG) and the
 * sender is checked against the trusted main frame before any decoding starts.
 */
export function registerOcrIpc(
  trustedContents: () => WebContents | undefined,
  service: OcrService,
): void {
  const trusted = (event: IpcMainInvokeEvent): boolean => {
    const contents = trustedContents();
    return Boolean(contents) && event.sender === contents && event.senderFrame === contents?.mainFrame;
  };

  ipcMain.handle(IPC.recognizeText, async (event, raw: unknown): Promise<RecognizeTextResponse> => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    return service.recognize(parseRecognizeTextRequest(raw));
  });
}
