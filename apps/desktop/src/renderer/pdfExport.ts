import { PDFDocument, PDFName, rgb } from "pdf-lib";
import type { StoredPdfAnnotation } from "./pdfAnnotations";

export interface PdfAnnotationLabelImage {
  bytes: Uint8Array;
  width: number;
  height: number;
}

export type PdfAnnotationLabelRenderer = (
  annotation: StoredPdfAnnotation,
  maxWidth: number,
  maxHeight: number,
) => Promise<PdfAnnotationLabelImage>;

interface DisplayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PageGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  displayWidth: number;
  displayHeight: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function pageGeometry(page: ReturnType<PDFDocument["getPage"]>): PageGeometry {
  const crop = page.getCropBox();
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  const swapsAxes = rotation === 90 || rotation === 270;
  return {
    x: crop.x,
    y: crop.y,
    width: crop.width,
    height: crop.height,
    rotation,
    displayWidth: swapsAxes ? crop.height : crop.width,
    displayHeight: swapsAxes ? crop.width : crop.height,
  };
}

/** Converts reader coordinates (top-left, after page rotation) to PDF coordinates. */
function toPdfRect(geometry: PageGeometry, rect: DisplayRect): DisplayRect {
  const { x, y, width, height, rotation } = geometry;
  switch (rotation) {
    case 90:
      return { x: x + rect.y, y: y + rect.x, width: rect.height, height: rect.width };
    case 180:
      return { x: x + width - rect.x - rect.width, y: y + rect.y, width: rect.width, height: rect.height };
    case 270:
      return {
        x: x + width - rect.y - rect.height,
        y: y + height - rect.x - rect.width,
        width: rect.height,
        height: rect.width,
      };
    default:
      return {
        x: x + rect.x,
        y: y + height - rect.y - rect.height,
        width: rect.width,
        height: rect.height,
      };
  }
}

function wrapText(context: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/u)) {
    let line = "";
    for (const token of paragraph.split(/(\s+)/u).filter(Boolean)) {
      if (context.measureText(token).width > maxWidth) {
        for (const character of Array.from(token)) {
          const candidate = line + character;
          if (line && context.measureText(candidate).width > maxWidth) {
            lines.push(line.trimEnd());
            line = character.trimStart();
          } else {
            line = candidate;
          }
        }
        continue;
      }
      const candidate = line + token;
      if (line && context.measureText(candidate).width > maxWidth) {
        lines.push(line.trimEnd());
        line = token.trimStart();
      } else {
        line = candidate;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines.length ? lines : [""];
}

function fitEllipsis(context: CanvasRenderingContext2D, line: string, maxWidth: number): string {
  let result = line.trimEnd();
  while (result && context.measureText(`${result}…`).width > maxWidth) {
    result = Array.from(result).slice(0, -1).join("");
  }
  return `${result}…`;
}

/** Renders note text to an image so Persian/Arabic glyphs do not depend on PDF base fonts. */
export const renderPdfAnnotationLabel: PdfAnnotationLabelRenderer = async (annotation, maxWidth, maxHeight) => {
  await document.fonts?.ready;
  const measureCanvas = document.createElement("canvas");
  const measureContext = measureCanvas.getContext("2d");
  if (!measureContext) throw new Error("Text rendering is unavailable while exporting PDF annotations.");

  const pixelRatio = 2;
  const fontSize = 11;
  const lineHeight = 15;
  const padding = 7;
  const availableWidth = Math.max(24, maxWidth);
  const availableHeight = Math.max(20, maxHeight);
  const maximumTextWidth = Math.max(10, (availableWidth - padding * 2) * pixelRatio);
  measureContext.font = `${fontSize * pixelRatio}px Arial, sans-serif`;

  const content = annotation.kind === "link"
    ? annotation.content.trim() || `Page ${annotation.targetPage ?? "?"}`
    : annotation.content;
  const fullLines = wrapText(measureContext, content, maximumTextWidth);
  const maximumLines = Math.max(1, Math.floor((availableHeight - padding * 2) / lineHeight));
  const truncated = fullLines.length > maximumLines;
  const lines = fullLines.slice(0, maximumLines);
  if (truncated && lines.length) lines[lines.length - 1] = fitEllipsis(measureContext, lines[lines.length - 1] ?? "", maximumTextWidth);

  const measuredTextWidth = Math.max(1, ...lines.map((line) => measureContext.measureText(line).width));
  const width = Math.min(availableWidth, Math.max(36, measuredTextWidth / pixelRatio + padding * 2));
  const height = Math.min(availableHeight, Math.max(20, lines.length * lineHeight + padding * 2));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(width * pixelRatio));
  canvas.height = Math.max(1, Math.ceil(height * pixelRatio));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Text rendering is unavailable while exporting PDF annotations.");
  context.scale(pixelRatio, pixelRatio);
  context.font = `${fontSize}px Arial, sans-serif`;
  context.textBaseline = "top";
  const rtlMatches = content.match(/[\u0590-\u08ff]/gu)?.length ?? 0;
  const ltrMatches = content.match(/[A-Za-z]/gu)?.length ?? 0;
  const rtl = rtlMatches > ltrMatches;
  context.direction = rtl ? "rtl" : "ltr";
  context.textAlign = rtl ? "right" : "left";
  context.fillStyle = annotation.kind === "link" ? "#d7eaff" : annotation.kind === "comment" ? "#242018" : "#172033";
  const textX = rtl ? width - padding : padding;
  lines.forEach((line, index) => context.fillText(line, textX, padding + index * lineHeight));

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not render annotation text.")), "image/png");
  });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
};

const addLabel = async (
  document: PDFDocument,
  page: ReturnType<PDFDocument["getPage"]>,
  geometry: PageGeometry,
  annotation: StoredPdfAnnotation,
  left: number,
  top: number,
  maximumWidth: number,
  maximumHeight: number,
  renderer: PdfAnnotationLabelRenderer,
  link = false,
) => {
  const padding = 7;
  const label = await renderer(annotation, maximumWidth - padding * 2, maximumHeight - padding * 2);
  const width = Math.min(maximumWidth, label.width + padding * 2);
  const height = Math.min(maximumHeight, label.height + padding * 2);
  if (width <= 0 || height <= 0) return null;

  const rect = toPdfRect(geometry, { x: left, y: top, width, height });
  page.drawRectangle({
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    color: link ? rgb(0.08, 0.16, 0.26) : annotation.kind === "comment" ? rgb(1, 0.953, 0.741) : rgb(0.929, 0.949, 0.984),
    borderColor: link ? rgb(0.29, 0.56, 0.86) : annotation.kind === "comment" ? rgb(0.835, 0.671, 0.212) : rgb(0.604, 0.659, 0.741),
    borderWidth: 0.8,
  });
  const image = await document.embedPng(label.bytes);
  const imageWidth = Math.min(label.width, Math.max(1, rect.width - padding * 2));
  const imageHeight = Math.min(label.height, Math.max(1, rect.height - padding * 2));
  page.drawImage(image, {
    x: rect.x + padding,
    y: rect.y + padding,
    width: imageWidth,
    height: imageHeight,
  });
  return rect;
};

/**
 * Adds the reader's locally stored annotation appearance to a copy of the source PDF.
 * Original page content remains vector/text content; only note labels are rasterized
 * so right-to-left scripts render consistently without requiring embedded fonts.
 */
export async function exportPdfWithAnnotations(
  source: Uint8Array,
  annotations: readonly StoredPdfAnnotation[],
  renderLabel: PdfAnnotationLabelRenderer = renderPdfAnnotationLabel,
): Promise<Uint8Array> {
  if (annotations.length === 0) return source.slice();
  const document = await PDFDocument.load(source, { updateMetadata: false });
  const pages = document.getPages();

  for (const annotation of annotations) {
    const page = pages[annotation.page - 1];
    if (!page) continue;
    const geometry = pageGeometry(page);
    if (geometry.displayWidth <= 0 || geometry.displayHeight <= 0) continue;

    const leftPercent = clamp(annotation.left, 0, 100);
    const topPercent = clamp(annotation.top, 0, 100);
    const left = (leftPercent / 100) * geometry.displayWidth;
    const top = (topPercent / 100) * geometry.displayHeight;
    const selectionWidth = (clamp(annotation.width, 0, 100 - leftPercent) / 100) * geometry.displayWidth;
    const selectionHeight = (clamp(annotation.height, 0, 100 - topPercent) / 100) * geometry.displayHeight;

    switch (annotation.kind) {
      case "highlight": {
        if (selectionWidth <= 0 || selectionHeight <= 0) break;
        const rect = toPdfRect(geometry, { x: left, y: top, width: selectionWidth, height: selectionHeight });
        page.drawRectangle({
          ...rect,
          color: rgb(1, 0.878, 0.314),
          opacity: 0.42,
          borderColor: rgb(0.827, 0.651, 0.094),
          borderOpacity: 0.42,
          borderWidth: 0.7,
        });
        break;
      }
      case "area": {
        if (selectionWidth <= 0 || selectionHeight <= 0) break;
        const rect = toPdfRect(geometry, { x: left, y: top, width: selectionWidth, height: selectionHeight });
        page.drawRectangle({
          ...rect,
          color: rgb(0.894, 0.341, 0.208),
          opacity: 0.08,
          borderColor: rgb(0.894, 0.341, 0.208),
          borderWidth: 1.2,
        });
        break;
      }
      case "underline":
      case "strike": {
        if (selectionWidth <= 0) break;
        const rect = toPdfRect(geometry, {
          x: left,
          y: top,
          width: selectionWidth,
          height: Math.max(1, selectionHeight),
        });
        const lineY = annotation.kind === "underline" ? rect.y : rect.y + rect.height;
        page.drawLine({
          start: { x: rect.x, y: lineY },
          end: { x: rect.x + rect.width, y: lineY },
          thickness: annotation.kind === "underline" ? 1.4 : 1.2,
          color: annotation.kind === "underline" ? rgb(0.412, 0.659, 1) : rgb(0.898, 0.482, 0.439),
        });
        break;
      }
      case "comment":
      case "text": {
        const maximumWidth = Math.min(190, geometry.displayWidth - left);
        const maximumHeight = geometry.displayHeight - top;
        if (maximumWidth < 24 || maximumHeight < 20) break;
        await addLabel(document, page, geometry, annotation, left, top, maximumWidth, maximumHeight, renderLabel);
        break;
      }
      case "link": {
        const targetPageNumber = annotation.targetPage ?? 0;
        const targetPage = pages[targetPageNumber - 1];
        const linkWidth = Math.min(geometry.displayWidth - left, Math.max(46, selectionWidth));
        const linkHeight = Math.min(geometry.displayHeight - top, Math.max(20, selectionHeight));
        if (linkWidth < 24 || linkHeight < 16) break;
        const rect = await addLabel(
          document, page, geometry, annotation, left, top,
          linkWidth, linkHeight, renderLabel, true,
        );
        if (!rect || !targetPage) break;
        const annotationRef = document.context.register(document.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
          Border: [0, 0, 0],
          Dest: [targetPage.ref, PDFName.of("XYZ"), null, null, null],
        }));
        page.node.addAnnot(annotationRef);
        break;
      }
    }
  }

  return document.save({ useObjectStreams: true });
}
