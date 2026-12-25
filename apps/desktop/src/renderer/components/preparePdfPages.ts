import * as pdfjs from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { MAX_NOTE_PAGE_IMAGES } from "@kos/domain";
import { getPdfPageCaption } from "./pdf-caption";
import { preparePageImage, type PreparedPageImage } from "./preparePageImage";

const MAX_PDF_BYTES = 80 * 1024 * 1024;
const MAX_RENDER_WIDTH = 1600;
const MAX_RENDER_HEIGHT = 2200;
const MAX_RENDER_SCALE = 1.75;

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PreparedPdfPage extends PreparedPageImage {
  pageNumber: number;
  caption?: string;
}

function readBlobAsFile(blob: Blob, name: string): File {
  return new File([blob], name, { type: blob.type || "image/png" });
}

function renderCanvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => blob
        ? resolve(blob)
        : reject(new Error("Could not encode a PDF page as an image.")),
      "image/webp",
      0.86,
    );
  });
}

/**
 * Converts each PDF page into a locally stored raster image. PDF text is also
 * read locally so labelled figure captions can be saved into NotePageImage.caption.
 */
export async function preparePdfPages(
  file: File,
  remainingImageSlots = MAX_NOTE_PAGE_IMAGES,
): Promise<PreparedPdfPage[]> {
  if (file.type !== "application/pdf" && !/\.pdf$/iu.test(file.name)) {
    throw new Error("Choose a PDF document.");
  }
  if (file.size === 0) throw new Error("This PDF is empty.");
  if (file.size > MAX_PDF_BYTES) {
    throw new Error("This PDF is larger than the 80 MB import limit.");
  }
  if (remainingImageSlots < 1) {
    throw new Error("This note has reached its page-image limit.");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({
    data: bytes,
    isEvalSupported: false,
    useWasm: false,
  });
  const pdf = await loadingTask.promise;

  try {
    if (pdf.numPages > remainingImageSlots) {
      throw new Error(
        "This PDF has " + pdf.numPages + " pages, but this note can accept only " +
        remainingImageSlots + " more page images.",
      );
    }

    const baseName = file.name.replace(/\.pdf$/iu, "").trim().slice(0, 170) || "PDF";
    const preparedPages: PreparedPdfPage[] = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const canvas = document.createElement("canvas");

      try {
        const naturalViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(
          MAX_RENDER_SCALE,
          MAX_RENDER_WIDTH / naturalViewport.width,
          MAX_RENDER_HEIGHT / naturalViewport.height,
        );
        const viewport = page.getViewport({ scale });
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));

        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Could not create a canvas to render this PDF.");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvas, canvasContext: context, viewport }).promise;

        const textContent = await page.getTextContent();
        let pageText = "";
        for (const item of textContent.items) {
          if (!("str" in item)) continue;
          pageText += item.str;
          if (item.hasEOL) pageText += "\n";
        }

        const blob = await renderCanvasToBlob(canvas);
        const extension = blob.type === "image/webp" ? "webp" : "png";
        const pageFile = readBlobAsFile(
          blob,
          baseName + " - page " + pageNumber + "." + extension,
        );
        const prepared = await preparePageImage(pageFile);
        const caption = getPdfPageCaption(pageText);

        preparedPages.push({
          ...prepared,
          alt: (baseName + " — page " + pageNumber).slice(0, 255),
          pageNumber,
          ...(caption ? { caption } : {}),
        });
      } finally {
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;
      }
    }

    return preparedPages;
  } finally {
    await pdf.destroy();
  }
}
