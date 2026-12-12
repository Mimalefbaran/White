import { basename } from "node:path";
import type { SavePdfRequest } from "../../src/shared/ipc";

const MAX_PDF_BYTES = 250 * 1024 * 1024;

/** Validate and normalize a PDF-save request received from the renderer. */
export function parseSavePdfRequest(raw: unknown): SavePdfRequest {
  if (raw === null || typeof raw !== "object") throw new Error("Invalid PDF save request");

  const request = raw as Record<string, unknown>;
  if (typeof request["fileName"] !== "string" || request["fileName"].length > 200) {
    throw new Error("Invalid PDF file name");
  }
  if (!(request["data"] instanceof Uint8Array)) throw new Error("Invalid PDF data");
  if (request["data"].byteLength === 0 || request["data"].byteLength > MAX_PDF_BYTES) {
    throw new Error("Invalid PDF size");
  }

  const sourceName = request["fileName"].replace(/\\/g, "/");
  const leafName = basename(sourceName)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/^\.+/, "")
    .trim();
  const fileName = leafName
    ? (/\.pdf$/i.test(leafName) ? leafName : leafName + ".pdf")
    : "document.pdf";

  const header = Buffer.from(request["data"].subarray(0, 1024)).toString("latin1");
  if (!header.includes("%PDF-")) throw new Error("Invalid PDF file");

  return { fileName, data: request["data"] };
}
