import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { OCR_LANGUAGES, type OcrLanguages, type TranslateTextResponse } from "../shared/ipc";
import {
  ArrowLeft, ArrowRight, ArrowLeftRight, ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight,
  CalendarDays, CircleHelp, Clock3, Columns2, Copy, Download, Eye, FileText, Grid2X2, Highlighter, Image, Link2, List, Maximize,
  MessageCircle, Moon, MoreVertical, PanelLeft, PanelRight, Pointer, Printer, Quote, Rows2, Ruler,
  Search, Settings, Settings2, Square, SquarePen, StickyNote, Strikethrough, Timer, Type, Underline, Upload, Volume2, ZoomIn, ZoomOut, Languages, LoaderCircle, ScanText,
} from "lucide-react";
import { Glyph } from "./components/Glyph";
import { GlobalWorkerOptions, getDocument, TextLayer, type PDFDocumentProxy } from "pdfjs-dist";
import "pdfjs-dist/web/pdf_viewer.css";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "./styles/pdf.css";
import {
  ANNOTATIONS_UNREADABLE_NOTICE, MAX_NOTE_LENGTH, createPdfAnnotationStorageKey, describeAnnotationSaveIssue,
  excerptOf, loadPdfAnnotations, writePdfAnnotations,
} from "./pdfAnnotations";
import { describeIpcError } from "./ipcErrors";
import { exportPdfWithAnnotations } from "./pdfExport";
import { MAX_HOVER_TEXT, joinerBetween, sentenceAt, type HoverSegment } from "./pdfHoverText";
import {
  PdfOcrController, hasTooLittleText, ocrPageText, renderOcrLines, renderPageToPng, textFromItems,
  type BulkOcrResult,
} from "./pdfOcr";
import {
  DEFAULT_PDF_SEARCH_OPTIONS, findPdfTextMatches,
  type PdfSearchOptions, type PdfTextMatch,
} from "./pdfSearch";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type PdfTool = "pointer" | "highlight" | "area" | "comment" | "text";

const ZOOM_LEVELS = [50, 60, 70, 75, 83, 90, 100, 110, 125, 150, 175, 200] as const;
const MAX_PDF_SIZE = 250 * 1024 * 1024;
const OCR_LANGUAGE_LABELS: Record<OcrLanguages, string> = {
  "eng+fas": "English + Persian",
  eng: "English",
  fas: "Persian",
};

const toolItems: { id: PdfTool; label: string; icon: typeof Pointer }[] = [
  { id: "pointer", label: "Select", icon: Pointer },
  { id: "highlight", label: "Highlight", icon: Highlighter },
  { id: "area", label: "Area selection", icon: Square },
  { id: "comment", label: "Comment", icon: MessageCircle },
  { id: "text", label: "Add text", icon: Type },
];

type PdfAnnotation = {
  id: string;
  page: number;
  kind: "highlight" | "area" | "underline" | "strike" | "comment" | "text" | "link";
  left: number;
  top: number;
  width: number;
  height: number;
  content: string;
  targetPage?: number;
};

type AnnotationDraft = Omit<PdfAnnotation, "id">;
type ZoomMode = "manual" | "fit-page" | "fit-width" | "fit-height";
type ScrollMode = "vertical" | "horizontal";
type PageLayout = "single" | "two";
type ReaderPanel = "document" | "toc" | "thumbnails" | "annotations";
type PdfOutlineEntry = { title: string; dest: unknown; items?: PdfOutlineEntry[] };
type SelectionRect = { left: number; top: number; width: number; height: number };
type PdfSearchOccurrence = PdfTextMatch & { page: number };
type PdfContextMenuState = {
  x: number;
  y: number;
  page: number;
  text: string;
  rects: SelectionRect[];
};
type HoverTranslationState = {
  key: string;
  text: string;
  page: number;
  x: number;
  y: number;
  status: "loading" | "translated" | "error";
  result?: TranslateTextResponse;
  error?: string;
};
const TRANSLATION_LANGUAGES = [
  { code: "fa", label: "Persian (فارسی)" },
  { code: "en", label: "English" },
  { code: "de", label: "German" },
  { code: "ar", label: "Arabic" },
  { code: "fr", label: "French" },
  { code: "es", label: "Spanish" },
  { code: "tr", label: "Turkish" },
  { code: "ru", label: "Russian" },
  { code: "ja", label: "Japanese" },
  { code: "zh-CN", label: "Chinese (Simplified)" },
  { code: "ko", label: "Korean" },
  { code: "it", label: "Italian" },
  { code: "pt", label: "Portuguese" },
  { code: "hi", label: "Hindi" },
  { code: "nl", label: "Dutch" },
  { code: "uk", label: "Ukrainian" },
];

/** Text of the page's own (PDF.js) layer, ignoring any OCR lines added on top. */
function ownTextOf(layer: HTMLElement): string {
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement?.closest(".pdf-ocr-line")) text += `${node.textContent ?? ""} `;
  }
  return text;
}

function PdfPageCanvas({ pdfDocument, pageNumber, scale, quality, blur, adapt, ocr = null, ocrEnabled = false, ocrRevision = 0, searchQuery = "", searchOptions = DEFAULT_PDF_SEARCH_OPTIONS, activeSearchMatchIndex = -1 }: {
  pdfDocument: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  quality: "standard" | "high";
  blur: boolean;
  adapt: boolean;
  /** When given, pages without a text layer get one from local OCR. */
  ocr?: PdfOcrController | null;
  ocrEnabled?: boolean;
  /** Bumped when a bulk run finishes, so an already-visible page picks up its new text. */
  ocrRevision?: number;
  searchQuery?: string;
  searchOptions?: PdfSearchOptions;
  activeSearchMatchIndex?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const searchHighlightsRef = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState(false);
  const [ocrStatus, setOcrStatus] = useState<"idle" | "running" | "done" | "error">("idle");
  const [ocrError, setOcrError] = useState("");
  const [ocrAttempt, setOcrAttempt] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const textLayerDiv = textLayerRef.current;
    if (!canvas || !textLayerDiv) return;
    let cancelled = false;
    let canvasTask: { promise: Promise<void>; cancel: () => void } | null = null;
    let textTask: { render: () => Promise<void>; cancel: () => void } | null = null;
    setRendered(false);
    textLayerDiv.replaceChildren();

    const draw = async () => {
      try {
        const documentPage = await pdfDocument.getPage(pageNumber);
        if (cancelled) return;
        const unitViewport = documentPage.getViewport({ scale: 1 });
        const viewport = documentPage.getViewport({ scale: (586 * scale) / unitViewport.width });
        const outputScale = quality === "high" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
        canvas.width = Math.ceil(viewport.width * outputScale);
        canvas.height = Math.ceil(viewport.height * outputScale);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        textLayerDiv.style.width = `${viewport.width}px`;
        textLayerDiv.style.height = `${viewport.height}px`;
        textLayerDiv.style.setProperty("--total-scale-factor", String(viewport.scale));

        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Canvas rendering is not available.");
        textTask = new TextLayer({
          textContentSource: documentPage.streamTextContent(),
          container: textLayerDiv,
          viewport,
        });
        canvasTask = documentPage.render({
          canvas,
          canvasContext: context,
          viewport,
          transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
          background: "#ffffff",
        });
        await Promise.all([canvasTask.promise, textTask.render()]);
        if (!cancelled) {
          textLayerDiv.dataset.rendered = "true";
          textLayerDiv.dataset.error = "";
          setRendered(true);
        }
      } catch (error) {
        if (!cancelled && !(error instanceof Error && error.name === "RenderingCancelledException")) {
          textLayerDiv.dataset.error = error instanceof Error ? error.message : String(error);
          setRendered(false);
        }
      }
    };
    void draw();
    return () => {
      cancelled = true;
      canvasTask?.cancel();
      textTask?.cancel();
      textLayerDiv.removeAttribute("data-rendered");
      delete textLayerDiv.dataset["ocr"];
      textLayerDiv.replaceChildren();
    };
  }, [pdfDocument, pageNumber, scale, quality]);

  // Scanned pages have no text layer, so nothing can be selected, searched or
  // translated. Recognize them locally and put the result in the same layer.
  useEffect(() => {
    const layer = textLayerRef.current;
    if (!layer || !rendered || !ocr) {
      setOcrStatus("idle");
      return;
    }
    if (!hasTooLittleText(ownTextOf(layer))) {
      delete layer.dataset["ocr"];
      setOcrStatus("idle");
      return;
    }
    const cached = ocr.cached(pageNumber);
    if (cached) {
      renderOcrLines(layer, cached.lines);
      layer.dataset["ocr"] = "done";
      setOcrStatus("done");
      return;
    }
    if (!ocrEnabled) {
      layer.querySelectorAll(".pdf-ocr-line").forEach((node) => node.remove());
      delete layer.dataset["ocr"];
      setOcrStatus("idle");
      return;
    }
    let cancelled = false;
    layer.dataset["ocr"] = "running";
    setOcrStatus("running");
    // Debounced: flipping quickly through many pages must not queue a job for each one.
    const timer = window.setTimeout(() => {
      ocr.recognizePage(pageNumber).then((result) => {
        if (cancelled) return;
        renderOcrLines(layer, result.lines);
        layer.dataset["ocr"] = "done";
        setOcrStatus("done");
      }).catch((error: unknown) => {
        if (cancelled) return;
        layer.dataset["ocr"] = "error";
        setOcrError(describeIpcError(error, "Text recognition failed."));
        setOcrStatus("error");
      });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rendered, pageNumber, scale, ocr, ocrEnabled, ocrAttempt, ocrRevision]);

  // Search the rendered text layer itself so offsets line up exactly with the
  // visible/selectable spans, including OCR lines and their line breaks.
  useEffect(() => {
    const layer = textLayerRef.current;
    const overlay = searchHighlightsRef.current;
    if (!layer || !overlay) return;
    overlay.replaceChildren();
    if (!rendered || !searchQuery.trim()) return;

    const ocrLines = Array.from(layer.querySelectorAll(".pdf-ocr-line"));
    const isOcrLayer = ocrLines.length > 0;
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const inOcrLine = Boolean(node.parentElement?.closest(".pdf-ocr-line"));
        return (isOcrLayer ? inOcrLine : !inOcrLine) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    const nodes: Array<{ node: Text; start: number; end: number }> = [];
    let pageText = "";
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent) continue;
      if (nodes.length > 0) pageText += isOcrLayer ? "\n" : " ";
      const textNode = node as Text;
      const start = pageText.length;
      pageText += textNode.textContent;
      nodes.push({ node: textNode, start, end: pageText.length });
    }

    const matches = findPdfTextMatches(pageText, searchQuery, searchOptions);
    const layerBounds = layer.getBoundingClientRect();
    matches.forEach((match, index) => {
      const first = nodes.find((entry) => entry.start <= match.start && entry.end > match.start);
      const last = nodes.find((entry) => entry.start < match.end && entry.end >= match.end);
      if (!first || !last) return;
      const range = document.createRange();
      range.setStart(first.node, Math.max(0, match.start - first.start));
      range.setEnd(last.node, Math.min(last.node.textContent?.length ?? 0, match.end - last.start));
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width <= 0 || rect.height <= 0) continue;
        const highlight = document.createElement("div");
        highlight.className = index === activeSearchMatchIndex ? "pdf-search-hit is-active" : "pdf-search-hit";
        highlight.style.left = `${rect.left - layerBounds.left}px`;
        highlight.style.top = `${rect.top - layerBounds.top}px`;
        highlight.style.width = `${rect.width}px`;
        highlight.style.height = `${rect.height}px`;
        overlay.appendChild(highlight);
      }
    });
  }, [rendered, pageNumber, searchQuery, searchOptions, activeSearchMatchIndex, ocrStatus]);

  const filter = [blur ? "blur(1.5px)" : "", adapt ? "invert(.9) hue-rotate(180deg) contrast(.92)" : ""].filter(Boolean).join(" ");
  return (
    <div className="pdf-rendered-page">
      <canvas ref={canvasRef} className="pdf-page-canvas" data-rendered-page={rendered ? String(pageNumber) : undefined}
        aria-label={`PDF page ${pageNumber}`} style={filter ? { filter } : undefined} />
      <div ref={textLayerRef} className="textLayer pdf-text-layer" aria-label={`Selectable text on page ${pageNumber}`} />
      <div ref={searchHighlightsRef} className="pdf-search-highlights" aria-hidden="true" />
      {ocrStatus !== "idle" && (
        <div className={`pdf-ocr-badge is-${ocrStatus}`} role="status">
          {ocrStatus === "running" ? <><LoaderCircle size={13} /> Recognizing text…</>
            : ocrStatus === "error" ? <><span>{ocrError}</span><button type="button" onClick={() => setOcrAttempt((value) => value + 1)}>Retry</button></>
            : <span>Text recognized</span>}
        </div>
      )}
    </div>
  );
}

function PdfThumbnail({ pdfDocument, pageNumber, active, onSelect }: {
  pdfDocument: PDFDocumentProxy; pageNumber: number; active: boolean; onSelect: () => void;
}) {
  return (
    <button className={active ? "pdf-thumbnail is-active" : "pdf-thumbnail"} onClick={onSelect} aria-label={`Go to page ${pageNumber}`}>
      <PdfPageCanvas pdfDocument={pdfDocument} pageNumber={pageNumber} scale={0.18} quality="standard" blur={false} adapt={false} />
      <span>{pageNumber}</span>
    </button>
  );
}

function ArticlePage({ page }: { page: number }) {
  if (page > 1) {
    return (
      <div className="paper-continuation">
        <div className="paper-running-head">Qin · Next-generation sequencing and its clinical application</div>
        <div className="paper-columns">
          <section>
            <h2>Clinical application</h2>
            <p>Next-generation sequencing has rapidly become an important tool in clinical molecular diagnostics. Its ability to examine multiple genes simultaneously makes it useful for the analysis of complex diseases and for the identification of clinically relevant variants.</p>
            <p>Results from sequencing studies are interpreted together with clinical findings, family history, and other laboratory investigations. Careful validation and review are essential before results are used to guide patient management.</p>
            <h2>Discussion</h2>
            <p>The selection of an appropriate sequencing strategy depends on the clinical question, the sample type, and the genes or genomic regions under investigation. Advances in sequencing technology continue to improve the accessibility of precision medicine.</p>
          </section>
          <section>
            <h2>Data interpretation</h2>
            <p>Bioinformatics analysis includes base calling, alignment, variant detection, annotation, and interpretation. Quality control is performed throughout the process to ensure that the sequence data are suitable for clinical use.</p>
            <p>Variant interpretation considers population frequency, predicted functional effect, published evidence, and established clinical guidelines. Findings are then summarized in a report for the treating team.</p>
            <h2>Conclusion</h2>
            <p>Next-generation sequencing provides new opportunities for diagnosis and personalized treatment. Close collaboration between clinicians, pathologists, and bioinformaticians remains important for its effective application.</p>
          </section>
        </div>
        <div className="paper-page-number">{page}</div>
      </div>
    );
  }

  return (
    <div className="paper-content">
      <div className="paper-meta">Cancer Biol Med 2019. doi: 10.20892/j.issn.2095-3941.2018.0055</div>
      <div className="paper-open-access">OPEN <span>◉</span> ACCESS</div>
      <div className="paper-kicker">EDITORIAL</div>
      <h1>Next-generation sequencing and its clinical application</h1>
      <div className="paper-author">Dahui Qin</div>
      <div className="paper-affiliation">Molecular Diagnostic Laboratory, Department of Pathology, Moffitt Cancer Center, Tampa 33612-9416, FL, USA</div>
      <div className="paper-columns">
        <section>
          <p className="paper-lead">Next-generation sequencing (NGS) is a new technology used for DNA and RNA sequencing and variant/mutation detection. NGS can sequence hundreds and thousands of genes or whole genome in a short period of time. The sequence variants/mutations detected by NGS have been widely used for disease diagnosis, prognosis, therapeutic decision, and follow up of patients. The capacity of its massive parallel sequencing offers new opportunities for personalized precision medicine.</p>
          <h2>Introduction</h2>
          <p>NGS is a new technology for DNA and RNA sequencing and variant/mutation detection. This technology combines the advantages of unique sequencing chemistries, different sequencing matrices, and bioinformatics technology. Such a combination allows a massive parallel sequencing of various lengths of DNA or RNA sequences or even whole genome within a relatively short period of time. It is a revolutionary sequencing technology after Sanger sequencing.</p>
          <p>NGS involves several major steps in sequencing. For example, DNA NGS involves DNA fragmentation, library preparation, massive parallel sequencing, bioinformatics analysis, and variant/mutation annotation and interpretation.</p>
          <h2>DNA fragmentation</h2>
          <p>DNA fragmentation is used to break the targeted DNA into many short segments, usually 100–300 bp in length. Different methods can be used to achieve this. DNA can be fragmented using mechanical methods, enzymatic digestion, or other methods. For example, sonication can be used to break DNA into short segments.</p>
          <div className="paper-correspondence">
            Correspondence to: Dahui Qin<br />
            E-mail: dahui.qin@moffitt.org<br />
            Received March 30, 2018; accepted April 28, 2018.<br />
            Available at www.cancerbiomed.org<br />
            Copyright © 2019 by Cancer Biology &amp; Medicine
          </div>
        </section>
        <section>
          <p>into short segments. The short segments relevant to the targeted DNA sequences are pulled out using specific complementary probes of different designs. This method is usually referred to as hybridization capture assay. Another method involves polymerase chain reaction (PCR) amplification. In this method, many pairs of primers are used to amplify the targeted DNA segments using PCR. The PCR products serve as short segments of targeted DNA. This method is usually called amplicon assay. The DNA segments are then used for library preparation.</p>
          <h2>Library preparation</h2>
          <p>Library preparation is a process by which DNA segments are modified so that each DNA sample can have a sample-specific index like sample identification which helps to identify the patient from whom DNA sequencing was performed. This process also allows the sequencing adaptors to be added to the DNA segments. Such modification allows the sequencing primers to bind to all the DNA segments and enables massive parallel sequencing later.</p>
          <h2>Sequencing</h2>
          <p>Massive parallel sequencing is performed using an NGS sequencer. The library is uploaded onto a sequencing matrix in a certain sequencer. Different sequencers have different sequencing matrices. For example, Illumina NGS sequencer uses flow cells and Ion Torrent NGS sequencer uses sequencing chips. However, its goal is the same, which is to allow massive parallel sequencing of all the DNA segments at the same time. The sequence information generated from such massive parallel sequencing is analyzed using bioinformatics software.</p>
          <h2>Bioinformatics analysis and data interpretation</h2>
          <p>Bioinformatics analysis is a process involving base calling, alignment, variant detection, annotation, and interpretation of the sequencing data.</p>
        </section>
      </div>
    </div>
  );
}

export function PdfReader({ initialFile, onClose }: { initialFile?: File | null; onClose?: () => void }) {
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(83);
  const [zoomMode, setZoomMode] = useState<ZoomMode>("manual");
  const [scrollMode, setScrollMode] = useState<ScrollMode>("vertical");
  const [pageLayout, setPageLayout] = useState<PageLayout>("single");
  const [verticalGap, setVerticalGap] = useState(24);
  const [horizontalGap, setHorizontalGap] = useState(24);
  const [blurFilter, setBlurFilter] = useState(false);
  const [adaptToTheme, setAdaptToTheme] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [outlineItems, setOutlineItems] = useState<PdfOutlineEntry[]>([]);
  const [panelMode, setPanelMode] = useState<ReaderPanel>("document");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [renderQuality, setRenderQuality] = useState<"standard" | "high">("high");
  const [liveTranslationEnabled, setLiveTranslationEnabled] = useState(false);
  const [translationTarget, setTranslationTarget] = useState("fa");
  const [translationHoverUnit, setTranslationHoverUnit] = useState<"word" | "sentence">("word");
  const [translationDelayMs, setTranslationDelayMs] = useState(500);
  const [hoverTranslation, setHoverTranslation] = useState<HoverTranslationState | null>(null);
  const hoverSegmentsRef = useRef(new WeakMap<Element, { segments: HoverSegment[]; index: number }>());
  const translationTimerRef = useRef<number | null>(null);
  const translationRequestRef = useRef(0);
  const translationHoverKeyRef = useRef("");
  const translationCacheRef = useRef(new Map<string, TranslateTextResponse>());
  const [ocrEnabled, setOcrEnabled] = useState(true);
  const [ocrLanguages, setOcrLanguages] = useState<OcrLanguages>("eng+fas");
  const [ocrJob, setOcrJob] = useState<{ done: number; total: number; failed: number } | null>(null);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);
  const [ocrRevision, setOcrRevision] = useState(0);
  const ocrAbortRef = useRef<AbortController | null>(null);
  const pageTextCacheRef = useRef(new Map<number, string>());
  const [workspaceSize, setWorkspaceSize] = useState({ width: 1400, height: 800 });
  const [tool, setTool] = useState<PdfTool>("pointer");
  const [fileName, setFileName] = useState("PDF");
  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [loadedFile, setLoadedFile] = useState<File | null>(null);
  const [isSavingFile, setIsSavingFile] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<PdfContextMenuState | null>(null);
  const [linkDraft, setLinkDraft] = useState<PdfContextMenuState | null>(null);
  const [linkTargetPage, setLinkTargetPage] = useState("1");
  const [visualPreview, setVisualPreview] = useState<{ image: string | null; text: string } | null>(null);
  const [timerSeconds, setTimerSeconds] = useState<number | null>(null);
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [annotationStorageKey, setAnnotationStorageKey] = useState<string | null>(null);
  /** False when this PDF's saved annotations could not be read: never write over what we could not see. */
  const [annotationsWritable, setAnnotationsWritable] = useState(true);
  const [annotationNotice, setAnnotationNotice] = useState<string | null>(null);
  /** The array that was loaded from storage; saving waits until the reader changes it. */
  const loadedAnnotationsRef = useRef<readonly unknown[] | null>(null);
  const [annotationDraft, setAnnotationDraft] = useState<AnnotationDraft | null>(null);
  const [annotationText, setAnnotationText] = useState("");
  const pointerOrigin = useRef<{ x: number; y: number } | null>(null);
  const initialFileRef = useRef<File | null>(null);
  /** PDF.js task for a document that is still being opened. */
  const pdfLoadingTaskRef = useRef<ReturnType<typeof getDocument> | null>(null);
  /** PDF.js task backing the document that is currently visible. */
  const pdfDocumentTaskRef = useRef<ReturnType<typeof getDocument> | null>(null);
  const pdfLoadRequestRef = useRef(0);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<HTMLDivElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchOpenRef = useRef(searchOpen);
  searchOpenRef.current = searchOpen;
  const [searchText, setSearchText] = useState("");
  const [searchOptions, setSearchOptions] = useState<PdfSearchOptions>(DEFAULT_PDF_SEARCH_OPTIONS);
  const submittedSearchRef = useRef<string | null>(null);
  const [searchResult, setSearchResult] = useState<"idle" | "found" | "missing" | "unsupported">("idle");
  const [searchMatches, setSearchMatches] = useState<PdfSearchOccurrence[]>([]);
  const [searchMatchIndex, setSearchMatchIndex] = useState(0);
  const [searchPendingScans, setSearchPendingScans] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [leftPanelOpen, setLeftPanelOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(typeof window === "undefined" ? 1280 : window.innerWidth);
  const fileInput = useRef<HTMLInputElement>(null);
  const demoPageCount = 25;

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    const workspace = workspaceRef.current;
    const observer = workspace ? new ResizeObserver(() => {
      setWorkspaceSize({ width: workspace.clientWidth, height: workspace.clientHeight });
    }) : null;
    if (workspace) setWorkspaceSize({ width: workspace.clientWidth, height: workspace.clientHeight });
    if (workspace && observer) observer.observe(workspace);
    return () => {
      window.removeEventListener("resize", onResize);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => () => {
    pdfLoadRequestRef.current += 1;
    window.speechSynthesis?.cancel();
    const loadingTask = pdfLoadingTaskRef.current;
    const documentTask = pdfDocumentTaskRef.current;
    pdfLoadingTaskRef.current = null;
    pdfDocumentTaskRef.current = null;
    if (loadingTask) void loadingTask.destroy();
    if (documentTask && documentTask !== loadingTask) void documentTask.destroy();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        clearHoverTranslation();
        submittedSearchRef.current = null;
        setSearchOpen(false);
        setSearchMatches([]);
        setSearchMatchIndex(0);
        setSearchResult("idle");
        setSearchPendingScans(0);
        setMoreOpen(false);
        setContextMenu(null);
        setLinkDraft(null);
        setVisualPreview(null);
        return;
      }

      const primaryModifier = event.ctrlKey || event.metaKey;
      if (primaryModifier && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === "f") {
          event.preventDefault();
          setSearchOpen(true);
          setSearchResult("idle");
          return;
        }
        if (event.key === "0") {
          event.preventDefault();
          setZoomMode("fit-page");
          return;
        }
        if (event.key === "+" || event.key === "=") {
          event.preventDefault();
          setZoomMode("manual");
          setZoom((value) => ZOOM_LEVELS.find((level) => level > value) ?? 200);
          return;
        }
        if (event.key === "-") {
          event.preventDefault();
          setZoomMode("manual");
          setZoom((value) => [...ZOOM_LEVELS].reverse().find((level) => level < value) ?? 50);
          return;
        }
      }

      const target = event.target;
      const isEditing = target instanceof Element
        && target.closest("input, textarea, select, [contenteditable='true']");
      if (isEditing || event.altKey || primaryModifier) return;

      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setZoomMode("manual");
        setZoom((value) => ZOOM_LEVELS.find((level) => level > value) ?? 200);
        return;
      }
      if (event.key === "-") {
        event.preventDefault();
        setZoomMode("manual");
        setZoom((value) => [...ZOOM_LEVELS].reverse().find((level) => level < value) ?? 50);
        return;
      }

      if (searchOpen) return;
      const step = pageLayout === "two" ? 2 : 1;
      const lastPage = pdfDocument?.numPages ?? demoPageCount;
      if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        setPage((value) => Math.max(1, value - step));
      } else if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        setPage((value) => Math.min(lastPage, value + step));
      } else if (event.key === "Home") {
        event.preventDefault();
        setPage(1);
      } else if (event.key === "End") {
        event.preventDefault();
        setPage(lastPage);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [searchOpen, pdfDocument, pageLayout]);

  useEffect(() => {
    if (timerSeconds === null) return;
    if (timerSeconds <= 0) {
      setTimerSeconds(null);
      setSaveStatus("Your 5-minute reading timer is complete.");
      return;
    }
    const timerId = window.setTimeout(() => setTimerSeconds((value) => value === null ? null : value - 1), 1000);
    return () => window.clearTimeout(timerId);
  }, [timerSeconds]);

  const availableWidth = Math.max(280, workspaceSize.width - 88);
  const availableHeight = Math.max(360, workspaceSize.height - 92);
  const scale = zoomMode === "fit-page"
    ? Math.min(availableWidth / 586, availableHeight / 766)
    : zoomMode === "fit-width"
      ? availableWidth / 586
      : zoomMode === "fit-height"
        ? availableHeight / 766
        : Math.min(zoom / 83, Math.max(0.45, (viewportWidth - 150) / 586));
  const openFile = async (file?: File) => {
    if (!file) return;
    // Reject invalid selections before creating a new request ID. An invalid
    // file must never supersede a valid PDF that is already being opened.
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setFileError("Please choose a PDF file.");
      if (fileInput.current) fileInput.current.value = "";
      return;
    }
    if (file.size > MAX_PDF_SIZE) {
      setFileError("PDFs larger than 250 MiB are not supported.");
      if (fileInput.current) fileInput.current.value = "";
      return;
    }

    const requestId = ++pdfLoadRequestRef.current;
    setIsLoadingFile(true);
    setFileError(null);
    try {
      // Cancel only an older pending open. The visible document and its
      // annotation key stay active until this new document is fully parsed.
      const previousPendingTask = pdfLoadingTaskRef.current;
      pdfLoadingTaskRef.current = null;
      if (previousPendingTask) await previousPendingTask.destroy();
      if (requestId !== pdfLoadRequestRef.current) return;

      const buffer = await file.arrayBuffer();
      if (requestId !== pdfLoadRequestRef.current) return;
      const header = new TextDecoder("latin1").decode(buffer.slice(0, Math.min(1024, buffer.byteLength)));
      if (!header.includes("%PDF-")) throw new Error("The selected file is not a valid PDF.");

      // Fingerprint before loading so document content and its annotations
      // can be switched together only after PDF.js accepts the document.
      const storageKey = await createPdfAnnotationStorageKey(buffer);
      if (requestId !== pdfLoadRequestRef.current) return;

      const loadingTask = getDocument({
        data: new Uint8Array(buffer),
        useSystemFonts: true,
      });
      pdfLoadingTaskRef.current = loadingTask;
      const nextDocument = await loadingTask.promise;
      if (requestId !== pdfLoadRequestRef.current || pdfLoadingTaskRef.current !== loadingTask) {
        if (pdfLoadingTaskRef.current === loadingTask) pdfLoadingTaskRef.current = null;
        await loadingTask.destroy();
        return;
      }

      // No await from here on: React applies the new document, marks and key
      // in one render. Until this point, a failed open cannot disable saves for
      // or remove annotations from the document that is already on screen.
      const loadedAnnotations = loadPdfAnnotations(window.localStorage, storageKey);
      const previousDocumentTask = pdfDocumentTaskRef.current;
      pdfDocumentTaskRef.current = loadingTask;
      pdfLoadingTaskRef.current = null;
      loadedAnnotationsRef.current = loadedAnnotations.annotations;
      setFileError(null);
      setPdfDocument(nextDocument);
      setFileName(file.name);
      setLoadedFile(file);
      setSaveStatus(null);
      setPage(1);
      setAnnotations(loadedAnnotations.annotations);
      setAnnotationsWritable(loadedAnnotations.readable);
      setAnnotationNotice(loadedAnnotations.readable ? null : ANNOTATIONS_UNREADABLE_NOTICE);
      setAnnotationStorageKey(storageKey);
      setAnnotationDraft(null);

      // Let the new page components commit and cancel their old render tasks
      // before destroying the PDF.js document they were using.
      if (previousDocumentTask) {
        window.setTimeout(() => { void previousDocumentTask.destroy(); }, 0);
      }
    } catch (error) {
      if (requestId === pdfLoadRequestRef.current) {
        const failedTask = pdfLoadingTaskRef.current;
        pdfLoadingTaskRef.current = null;
        if (failedTask) void failedTask.destroy();
        setFileError(error instanceof Error ? error.message : "The PDF could not be opened.");
      }
    } finally {
      if (requestId === pdfLoadRequestRef.current) {
        setIsLoadingFile(false);
        if (fileInput.current) fileInput.current.value = "";
      }
    }
  };

  useEffect(() => {
    if (!annotationStorageKey || !annotationsWritable) return;
    // Opening a PDF must never rewrite its stored annotations: wait for a real edit.
    if (annotations === loadedAnnotationsRef.current) return;
    setAnnotationNotice(describeAnnotationSaveIssue(writePdfAnnotations(window.localStorage, annotationStorageKey, annotations)));
  }, [annotations, annotationStorageKey, annotationsWritable]);

  useEffect(() => {
    if (!initialFile || initialFileRef.current === initialFile) return;
    initialFileRef.current = initialFile;
    void openFile(initialFile);
  }, [initialFile]);

  useEffect(() => {
    if (!pdfDocument) {
      setOutlineItems([]);
      return;
    }
    let cancelled = false;
    void pdfDocument.getOutline().then((items) => {
      if (!cancelled) setOutlineItems((items ?? []) as PdfOutlineEntry[]);
    }).catch(() => {
      if (!cancelled) setOutlineItems([]);
    });
    return () => { cancelled = true; };
  }, [pdfDocument]);

  const savePdfCopy = async () => {
    if (!loadedFile || isSavingFile) return;
    setIsSavingFile(true);
    setFileError(null);
    setSaveStatus(null);
    try {
      const original = new Uint8Array(await loadedFile.arrayBuffer());
      const data = annotations.length
        ? await exportPdfWithAnnotations(original, annotations)
        : original;
      const hasAnnotations = annotations.length > 0;
      const outputFileName = hasAnnotations
        ? `${fileName.replace(/\.pdf$/iu, "")}-annotated.pdf`
        : fileName;
      const result = await window.kos.savePdf({ fileName: outputFileName, data });
      setSaveStatus(result.saved
        ? hasAnnotations
          ? `Annotated PDF copy saved (${annotations.length} annotations).`
          : "PDF copy saved."
        : "Save cancelled.");
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "The PDF could not be saved.");
    } finally {
      setIsSavingFile(false);
    }
  };

  const pageCount = pdfDocument?.numPages ?? demoPageCount;
  const pageStep = pageLayout === "two" ? 2 : 1;
  const goToPage = (next: number) => setPage(Math.max(1, pageCount ? Math.min(pageCount, next) : next));
  const zoomIn = () => { setZoomMode("manual"); setZoom((value) => ZOOM_LEVELS.find((level) => level > value) ?? 200); };
  const zoomOut = () => { setZoomMode("manual"); setZoom((value) => [...ZOOM_LEVELS].reverse().find((level) => level < value) ?? 50); };
  const selectZoom = (value: string) => {
    if (value === "fit-page" || value === "fit-width" || value === "fit-height") setZoomMode(value);
    else { setZoomMode("manual"); setZoom(Number(value)); }
  };
  const selectOutline = async (entry: PdfOutlineEntry) => {
    if (!pdfDocument || entry.dest == null) return;
    try {
      const destination = typeof entry.dest === "string" ? await pdfDocument.getDestination(entry.dest) : entry.dest;
      if (!Array.isArray(destination) || !destination[0]) return;
      const index = await pdfDocument.getPageIndex(destination[0] as Parameters<PDFDocumentProxy["getPageIndex"]>[0]);
      goToPage(index + 1);
    } catch { setFileError("This table-of-contents entry could not be opened."); }
  };
  const renderOutline = (items: PdfOutlineEntry[], depth = 0): ReactNode =>
    items.map((entry, index) => (
      <div key={`${depth}-${index}-${entry.title}`}>
        <button className="pdf-outline-item" style={{ paddingLeft: 8 + depth * 14 }} onClick={() => void selectOutline(entry)}>
          <FileText size={15} /> <span>{entry.title}</span>
        </button>
        {entry.items?.length ? renderOutline(entry.items, depth + 1) : null}
      </div>
    ));
  const readAloud = async () => {
    if (isSpeaking) {
      window.speechSynthesis?.cancel();
      setIsSpeaking(false);
      return;
    }
    try {
      let textToRead = "";
      if (pdfDocument) {
        textToRead = (await getOwnPageText(pdfDocument, page)).replace(/\s+/g, " ").trim();
        if (hasTooLittleText(textToRead) && ocrController) {
          // A scan: read the recognized text (recognizing it now if allowed).
          const recognized = ocrController.cached(page) ?? (ocrEnabled ? await ocrController.recognizePage(page) : undefined);
          if (recognized) textToRead = ocrPageText(recognized).replace(/\s+/g, " ").trim();
        }
      } else {
        textToRead = document.querySelector(".pdf-paper")?.textContent ?? "";
      }
      if (!textToRead.trim() || !window.speechSynthesis) {
        setFileError(pdfDocument && ocrController && !ocrEnabled
          ? "This page has no text. Turn on text recognition in Settings to read it aloud."
          : "No readable text is available on this page.");
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(textToRead);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);
    } catch (error) { setFileError(describeIpcError(error, "This page could not be read aloud.")); }
  };
  // Local OCR for scanned pages; one controller per document and language set.
  const ocrController = useMemo(() => {
    if (!pdfDocument || typeof window.kos?.recognizeText !== "function") return null;
    return new PdfOcrController({
      languages: ocrLanguages,
      renderPng: (pageNumber) => renderPageToPng(pdfDocument, pageNumber),
      recognize: (request) => window.kos.recognizeText(request),
    });
  }, [pdfDocument, ocrLanguages]);
  const ocrControllerRef = useRef(ocrController);
  ocrControllerRef.current = ocrController;

  useEffect(() => {
    pageTextCacheRef.current = new Map();
    return () => { ocrAbortRef.current?.abort(); };
  }, [pdfDocument, ocrController]);

  useEffect(() => {
    if (!ocrNotice) return;
    const timer = window.setTimeout(() => setOcrNotice(null), 9000);
    return () => window.clearTimeout(timer);
  }, [ocrNotice]);

  /** Text PDF.js itself finds on a page (empty for scans); cached per document. */
  const getOwnPageText = async (document_: PDFDocumentProxy, pageNumber: number): Promise<string> => {
    const cached = pageTextCacheRef.current.get(pageNumber);
    if (cached !== undefined) return cached;
    const documentPage = await document_.getPage(pageNumber);
    const text = textFromItems((await documentPage.getTextContent()).items);
    pageTextCacheRef.current.set(pageNumber, text);
    return text;
  };

  const runDocumentOcr = async () => {
    const controller = ocrController;
    const target = pdfDocument;
    if (!controller || !target || ocrJob) return;
    const abort = new AbortController();
    ocrAbortRef.current = abort;
    setOcrNotice(null);
    setOcrJob({ done: 0, total: target.numPages, failed: 0 });
    let result: BulkOcrResult;
    try {
      result = await controller.recognizePages(
        Array.from({ length: target.numPages }, (_, index) => index + 1),
        {
          isScanned: async (pageNumber) => hasTooLittleText(await getOwnPageText(target, pageNumber)),
          onProgress: setOcrJob,
          signal: abort.signal,
        },
      );
    } finally {
      if (ocrAbortRef.current === abort) ocrAbortRef.current = null;
      setOcrJob(null);
    }
    // The document or language changed while this ran: its result no longer applies.
    if (ocrControllerRef.current !== controller) return;
    setOcrRevision((value) => value + 1);
    const submittedQuery = submittedSearchRef.current;
    if (searchOpenRef.current && submittedQuery?.trim()) {
      // The OCR controller cache is already populated. Re-search immediately so
      // both matching pages and the remaining scanned-page count become current.
      await findTextInDocument(submittedQuery);
    }
    const count = (n: number) => `${n} page${n === 1 ? "" : "s"}`;
    setOcrNotice(
      result.aborted ? `Text recognition stopped after repeated errors (${count(result.recognized)} recognized). Try again later.`
        : result.cancelled ? `Stopped. ${count(result.recognized)} recognized.`
        : result.failed.length ? `${count(result.recognized)} recognized; ${count(result.failed.length)} failed (${result.failed.slice(0, 6).join(", ")}${result.failed.length > 6 ? "…" : ""}).`
        : result.recognized ? `Recognized ${count(result.recognized)}. They are now searchable and translatable.`
        : "Every page already has selectable text.",
    );
  };

  const findTextInDocument = async (query: string) => {
    setSearchMatches([]);
    setSearchMatchIndex(0);
    setSearchPendingScans(0);
    if (!query.trim()) {
      setSearchResult("idle");
      return;
    }

    if (!pdfDocument) {
      const sampleText = document.querySelector(".pdf-paper")?.textContent ?? "";
      const matches = findPdfTextMatches(sampleText, query, searchOptions)
        .map((match) => ({ ...match, page }));
      setSearchMatches(matches);
      setSearchResult(matches.length ? "found" : "missing");
      if (matches[0]) goToPage(matches[0].page);
      return;
    }

    setSearchResult("idle");
    try {
      const allMatches: PdfSearchOccurrence[] = [];
      let pendingScans = 0;
      for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
        let pageText = await getOwnPageText(pdfDocument, pageNumber);
        if (hasTooLittleText(pageText)) {
          // A scan: search recognized text and count pages that still need OCR.
          const recognized = ocrController?.cached(pageNumber);
          if (recognized) pageText = ocrPageText(recognized);
          else pendingScans += 1;
        }
        for (const match of findPdfTextMatches(pageText, query, searchOptions)) {
          allMatches.push({ ...match, page: pageNumber });
        }
      }
      setSearchPendingScans(ocrController ? pendingScans : 0);
      setSearchMatches(allMatches);
      setSearchMatchIndex(0);
      const firstMatch = allMatches[0];
      if (firstMatch) {
        goToPage(firstMatch.page);
        setSearchResult("found");
      } else {
        setSearchResult("missing");
      }
    } catch {
      setSearchResult("missing");
    }
  };

  const navigateSearchMatch = (direction: -1 | 1) => {
    if (!searchMatches.length) return;
    const nextIndex = (searchMatchIndex + direction + searchMatches.length) % searchMatches.length;
    const nextMatch = searchMatches[nextIndex];
    if (!nextMatch) return;
    setSearchMatchIndex(nextIndex);
    goToPage(nextMatch.page);
  };

  const searchDocument = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submittedSearchRef.current = searchText.trim() ? searchText : null;
    void findTextInDocument(searchText);
  };

  const toggleSearchOption = (option: keyof PdfSearchOptions) => {
    submittedSearchRef.current = null;
    setSearchOptions((current) => ({ ...current, [option]: !current[option] }));
    setSearchMatches([]);
    setSearchMatchIndex(0);
    setSearchResult("idle");
    setSearchPendingScans(0);
  };

  const currentSearchMatch = searchMatches[searchMatchIndex] ?? null;
  const activeSearchMatchIndexForPage = (pageNumber: number) => searchMatches
    .filter((match) => match.page === pageNumber)
    .findIndex((match) => match === currentSearchMatch);

  const clearHoverTranslation = () => {
    if (translationTimerRef.current !== null) {
      window.clearTimeout(translationTimerRef.current);
      translationTimerRef.current = null;
    }
    translationRequestRef.current += 1;
    translationHoverKeyRef.current = "";
    setHoverTranslation(null);
  };

  /**
   * Neighbouring text-layer spans around the hovered one, with how each joins
   * the previous (space, mid-word, hyphenated line end, column/paragraph break),
   * measured from their on-screen boxes. Cached per span: a text layer is
   * rebuilt (new elements) whenever zoom or the page changes.
   */
  const sentenceFromLayer = (layer: Element, node: Text, offset: number): string => {
    const hovered = node.parentElement;
    if (!hovered) return "";
    let cached = hoverSegmentsRef.current.get(hovered);
    if (!cached) {
      const spans = Array.from(layer.querySelectorAll("span")).filter(
        (span) => span.firstChild?.nodeType === Node.TEXT_NODE && (span.textContent ?? "").trim() !== "",
      );
      const hoveredIndex = spans.indexOf(hovered);
      if (hoveredIndex === -1) return "";
      const from = Math.max(0, hoveredIndex - 12);
      const windowSpans = spans.slice(from, hoveredIndex + 13);
      const rects = windowSpans.map((span) => span.getBoundingClientRect());
      const segments: HoverSegment[] = windowSpans.map((span, index) => {
        const text = span.textContent ?? "";
        const previous = windowSpans[index - 1];
        const previousRect = rects[index - 1];
        const rect = rects[index];
        if (!previous || !previousRect || !rect) return { text, joinBefore: "space" };
        const height = Math.max(previousRect.height, 1);
        const centerDelta = Math.abs((previousRect.top + previousRect.bottom) / 2 - (rect.top + rect.bottom) / 2);
        const sameLine = centerDelta < Math.max(previousRect.height, rect.height) * 0.5;
        return {
          text,
          joinBefore: joinerBetween(previous.textContent ?? "", text, {
            sameLine,
            gap: sameLine ? Math.min(Math.abs(rect.left - previousRect.right), Math.abs(previousRect.left - rect.right)) : 0,
            verticalDistance: rect.top - previousRect.top,
            height,
          }),
        };
      });
      cached = { segments, index: hoveredIndex - from };
      hoverSegmentsRef.current.set(hovered, cached);
    }
    return sentenceAt(cached.segments, cached.index, offset);
  };

  const extractHoverText = (x: number, y: number) => {
    const documentWithCaret = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    };
    let caret = documentWithCaret.caretRangeFromPoint?.(x, y) ?? null;
    if (!caret) {
      const position = documentWithCaret.caretPositionFromPoint?.(x, y);
      if (position) {
        caret = document.createRange();
        caret.setStart(position.offsetNode, position.offset);
        caret.setEnd(position.offsetNode, position.offset);
      }
    }
    if (!caret || caret.startContainer.nodeType !== Node.TEXT_NODE) return null;
    const node = caret.startContainer as Text;
    const textElement = node.parentElement?.closest(".pdf-text-layer");
    if (!textElement) return null;
    const source = node.textContent ?? "";
    if (!source) return null;

    // The word under the pointer: it decides whether the pointer is really on
    // text, and it anchors the tooltip in both modes.
    let start = caret.startOffset;
    let end = caret.startOffset;
    const wordCharacter = (value: string | undefined) => Boolean(value && /[\p{L}\p{N}'’_-]/u.test(value));
    if (!wordCharacter(source[start]) && wordCharacter(source[start - 1])) start -= 1;
    while (start > 0 && wordCharacter(source[start - 1])) start -= 1;
    while (end < source.length && wordCharacter(source[end])) end += 1;
    const word = source.slice(start, end).trim();
    if (!word) return null;

    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const rect = range.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1 || x < rect.left - 4 || x > rect.right + 4 || y < rect.top - 4 || y > rect.bottom + 4) {
      return null;
    }

    // A sentence is rarely inside one span: rebuild it from the neighbouring ones.
    const text = translationHoverUnit === "sentence"
      ? sentenceFromLayer(textElement, node, caret.startOffset) || word
      : word;
    if (!text || text.length > MAX_HOVER_TEXT) return null;

    const pageFrame = textElement.closest(".pdf-page-frame");
    const pageNumber = Number(pageFrame?.getAttribute("data-page-number") ?? page);
    return { text, rect, page: Number.isFinite(pageNumber) && pageNumber > 0 ? pageNumber : page };
  };

  const handleTranslationMouseMove = (event: ReactMouseEvent<HTMLElement>) => {
    if (event.target instanceof Element && event.target.closest(".pdf-translation-tooltip")) return;
    if (!liveTranslationEnabled || !pdfDocument || tool !== "pointer" || contextMenu || linkDraft) {
      clearHoverTranslation();
      return;
    }
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim()) {
      clearHoverTranslation();
      return;
    }
    const hit = extractHoverText(event.clientX, event.clientY);
    if (!hit) {
      clearHoverTranslation();
      return;
    }

    const key = `${hit.page}|${translationTarget}|${hit.text}`;
    // Moving over other words of the same sentence keeps the tooltip where it opened.
    if (translationHoverKeyRef.current === key) return;
    const x = Math.max(12, Math.min(hit.rect.left, window.innerWidth - 370));
    const y = Math.max(58, Math.min(hit.rect.bottom + 9, window.innerHeight - 190));

    if (translationTimerRef.current !== null) window.clearTimeout(translationTimerRef.current);
    const requestId = ++translationRequestRef.current;
    translationHoverKeyRef.current = key;
    setHoverTranslation(null);
    translationTimerRef.current = window.setTimeout(async () => {
      translationTimerRef.current = null;
      if (requestId !== translationRequestRef.current) return;
      const cached = translationCacheRef.current.get(key);
      if (cached) {
        setHoverTranslation({ key, text: hit.text, page: hit.page, x, y, status: "translated", result: cached });
        return;
      }
      setHoverTranslation({ key, text: hit.text, page: hit.page, x, y, status: "loading" });
      try {
        const result = await window.kos.translateText({
          text: hit.text,
          sourceLang: "auto",
          targetLang: translationTarget,
        });
        if (requestId !== translationRequestRef.current) return;
        translationCacheRef.current.set(key, result);
        if (translationCacheRef.current.size > 250) {
          const oldest = translationCacheRef.current.keys().next().value;
          if (oldest) translationCacheRef.current.delete(oldest);
        }
        setHoverTranslation({ key, text: hit.text, page: hit.page, x, y, status: "translated", result });
      } catch (error) {
        if (requestId !== translationRequestRef.current) return;
        setHoverTranslation({
          key, text: hit.text, page: hit.page, x, y, status: "error",
          error: describeIpcError(error, "Translation is unavailable."),
        });
      }
    }, translationDelayMs);
  };

  useEffect(() => {
    clearHoverTranslation();
  }, [liveTranslationEnabled, translationTarget, translationHoverUnit, translationDelayMs]);

  useEffect(() => () => {
    if (translationTimerRef.current !== null) window.clearTimeout(translationTimerRef.current);
    translationRequestRef.current += 1;
  }, []);

  const positionFromEvent = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100)),
    };
  };

  const startAnnotation = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (tool === "pointer") return;
    const point = positionFromEvent(event);
    const framePage = Number(event.currentTarget.closest<HTMLElement>(".pdf-page-frame")?.dataset.pageNumber);
    const targetPage = Number.isInteger(framePage) && framePage > 0 ? framePage : page;
    const kind = tool as AnnotationDraft["kind"];
    const draft: AnnotationDraft = {
      page: targetPage, kind, left: point.x, top: point.y, width: 0, height: 0, content: "",
    };
    setAnnotationDraft(draft);
    setAnnotationText("");
    if (kind === "highlight" || kind === "area") {
      pointerOrigin.current = point;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  };

  const moveAnnotation = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointerOrigin.current || !annotationDraft) return;
    const point = positionFromEvent(event);
    const origin = pointerOrigin.current;
    setAnnotationDraft({
      ...annotationDraft,
      left: Math.min(origin.x, point.x),
      top: Math.min(origin.y, point.y),
      width: Math.abs(point.x - origin.x),
      height: Math.abs(point.y - origin.y),
    });
  };

  const finishAnnotation = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointerOrigin.current || !annotationDraft) return;
    const point = positionFromEvent(event);
    const origin = pointerOrigin.current;
    const next: AnnotationDraft = {
      ...annotationDraft,
      left: Math.min(origin.x, point.x),
      top: Math.min(origin.y, point.y),
      width: Math.abs(point.x - origin.x),
      height: Math.abs(point.y - origin.y),
    };
    pointerOrigin.current = null;
    setAnnotationDraft(null);
    if (next.width < 0.3 || next.height < 0.3) return;
    setAnnotations((current) => [...current, { ...next, id: crypto.randomUUID() }]);
  };

  const saveTextAnnotation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!annotationDraft || !annotationText.trim()) return;
    setAnnotations((current) => [...current, {
      ...annotationDraft, id: crypto.randomUUID(), content: annotationText.trim().slice(0, MAX_NOTE_LENGTH),
    }]);
    setAnnotationDraft(null);
    setAnnotationText("");
  };

  const renderAnnotationOverlay = (targetPage: number) => (
    <div className={tool === "pointer" ? "pdf-annotation-overlay" : "pdf-annotation-overlay is-interactive"}
      aria-label="PDF annotations" onPointerDown={startAnnotation} onPointerMove={moveAnnotation}
      onPointerUp={finishAnnotation} onPointerCancel={() => { pointerOrigin.current = null; setAnnotationDraft(null); }}>
      {annotations.filter((item) => item.page === targetPage).map((item) => (
        item.kind === "highlight" || item.kind === "area" || item.kind === "underline" || item.kind === "strike" ? (
          <div key={item.id}
            className={
              item.kind === "highlight" ? "pdf-annotation-highlight"
                : item.kind === "area" ? "pdf-annotation-area"
                  : item.kind === "underline" ? "pdf-annotation-underline"
                    : "pdf-annotation-strike"
            }
            style={{ left: item.left + "%", top: item.top + "%", width: item.width + "%", height: item.height + "%" }}
            title={item.kind} />
        ) : item.kind === "link" ? (
          <button key={item.id} type="button" className="pdf-annotation-link"
            style={{ left: item.left + "%", top: item.top + "%", width: item.width + "%", minHeight: Math.max(22, item.height) + "%" }}
            title={`Go to page ${item.targetPage}`}
            onClick={() => goToPage(item.targetPage ?? 1)}>
            <Glyph icon={Link2} size={12} /> {item.content || `Page ${item.targetPage}`}
          </button>
        ) : (
          <button key={item.id} type="button" className={item.kind === "comment" ? "pdf-annotation-note" : "pdf-annotation-text"}
            style={{ left: item.left + "%", top: item.top + "%" }} title="Click to remove annotation"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => { event.stopPropagation(); setAnnotations((current) => current.filter((entry) => entry.id !== item.id)); }}>
            {item.kind === "comment" ? "● " : ""}{item.content}
          </button>
        )
      ))}
      {annotationDraft && annotationDraft.page === targetPage && (annotationDraft.kind === "highlight" || annotationDraft.kind === "area") && (
        <div className={annotationDraft.kind === "highlight" ? "pdf-annotation-highlight is-draft" : "pdf-annotation-area is-draft"}
          style={{ left: annotationDraft.left + "%", top: annotationDraft.top + "%", width: annotationDraft.width + "%", height: annotationDraft.height + "%"}}
        />
      )}
      {annotationDraft && annotationDraft.page === targetPage && (annotationDraft.kind === "comment" || annotationDraft.kind === "text") && (
        <form className="pdf-annotation-editor"
          style={{ left: Math.min(annotationDraft.left, 58) + "%", top: Math.min(annotationDraft.top, 82) + "%" }}
          onSubmit={saveTextAnnotation} onPointerDown={(event) => event.stopPropagation()}>
          <input autoFocus value={annotationText} maxLength={MAX_NOTE_LENGTH} onChange={(event) => setAnnotationText(event.target.value)}
            placeholder={annotationDraft.kind === "comment" ? "Write a comment…" : "Add text…"}
            aria-label={annotationDraft.kind === "comment" ? "Comment text" : "Annotation text"} />
          <button type="submit" disabled={!annotationText.trim()}>Add</button>
          <button type="button" onClick={() => setAnnotationDraft(null)}>×</button>
        </form>
      )}
    </div>
  );

  const handlePageContextMenu = (event: ReactMouseEvent<HTMLDivElement>, targetPage: number) => {
    event.preventDefault();
    event.stopPropagation();
    const frame = event.currentTarget;
    const frameBounds = frame.getBoundingClientRect();
    const selection = window.getSelection();
    const selectedText = selection?.toString().trim() ?? "";
    const selectionRects: SelectionRect[] = [];
    if (selectedText && selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      if (frame.contains(range.commonAncestorContainer)) {
        for (const rect of Array.from(range.getClientRects())) {
          if (rect.width < 1 || rect.height < 1) continue;
          selectionRects.push({
            left: Math.max(0, Math.min(100, ((rect.left - frameBounds.left) / frameBounds.width) * 100)),
            top: Math.max(0, Math.min(100, ((rect.top - frameBounds.top) / frameBounds.height) * 100)),
            width: Math.max(0.4, Math.min(100, (rect.width / frameBounds.width) * 100)),
            height: Math.max(0.4, Math.min(100, (rect.height / frameBounds.height) * 100)),
          });
        }
      }
    }

    const app = appRef.current;
    const appBounds = app?.getBoundingClientRect();
    const scaleX = app && appBounds?.width ? appBounds.width / app.offsetWidth : 1;
    const scaleY = app && appBounds?.height ? appBounds.height / app.offsetHeight : 1;
    const localX = appBounds ? (event.clientX - appBounds.left) / scaleX : event.clientX;
    const localY = appBounds ? (event.clientY - appBounds.top) / scaleY : event.clientY;
    setMoreOpen(false);
    setSettingsOpen(false);
    setVisualPreview(null);
    setContextMenu({
      x: Math.max(10, Math.min(localX, (app?.offsetWidth ?? 1280) - 310)),
      y: Math.max(66, Math.min(localY, (app?.offsetHeight ?? 800) - 500)),
      page: targetPage,
      text: selectedText,
      rects: selectionRects,
    });
  };

  const closeContextMenu = () => setContextMenu(null);

  const copySelectedText = async () => {
    if (!contextMenu?.text) return;
    try {
      await navigator.clipboard.writeText(contextMenu.text);
      setSaveStatus("Selected text copied to clipboard.");
    } catch {
      setFileError("Clipboard access is unavailable in this window.");
    }
    closeContextMenu();
  };

  const searchSelectedText = () => {
    if (!contextMenu?.text) return;
    const query = contextMenu.text;
    setSearchText(query);
    setSearchOpen(true);
    setContextMenu(null);
    void findTextInDocument(query);
  };

  const addSelectionMark = (kind: "highlight" | "underline" | "strike") => {
    if (!contextMenu?.text || contextMenu.rects.length === 0) return;
    const marks: PdfAnnotation[] = contextMenu.rects.map((rect) => ({
      id: crypto.randomUUID(),
      page: contextMenu.page,
      kind,
      ...rect,
      // One mark per selected line: quote a short excerpt, not the whole selection each time.
      content: excerptOf(contextMenu.text),
    }));
    setAnnotations((current) => [...current, ...marks]);
    window.getSelection()?.removeAllRanges();
    closeContextMenu();
  };

  const addStickyNoteFromSelection = () => {
    const rect = contextMenu?.rects[0];
    setAnnotationDraft({
      page: contextMenu?.page ?? page,
      kind: "comment",
      left: rect?.left ?? 12,
      top: rect?.top ?? 12,
      width: 0,
      height: 0,
      content: "",
    });
    setAnnotationText("");
    setTool("pointer");
    closeContextMenu();
  };

  const beginLinkToPage = () => {
    if (!contextMenu?.text || contextMenu.rects.length === 0) return;
    setLinkTargetPage(String(Math.min(pageCount, contextMenu.page + 1)));
    setLinkDraft(contextMenu);
    setContextMenu(null);
  };

  const savePageLink = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!linkDraft) return;
    const targetPage = Math.max(1, Math.min(pageCount, Number(linkTargetPage) || 1));
    const rect = linkDraft.rects[0];
    if (rect) {
      setAnnotations((current) => [...current, {
        id: crypto.randomUUID(),
        page: linkDraft.page,
        kind: "link",
        ...rect,
        content: linkDraft.text.slice(0, 90),
        targetPage,
      }]);
    }
    setLinkDraft(null);
    window.getSelection()?.removeAllRanges();
  };

  const magnifySelection = () => {
    if (contextMenu) goToPage(contextMenu.page);
    setZoomMode("manual");
    setZoom(150);
    setSaveStatus("Page magnified to 150%.");
    closeContextMenu();
  };

  const createMarkdownExcerpt = async () => {
    if (!contextMenu?.text) return;
    const excerpt = contextMenu.text.split(/\\r?\\n/).map((line) => `> ${line}`).join("\\n");
    try {
      await navigator.clipboard.writeText(excerpt);
      setSaveStatus("Markdown excerpt copied.");
    } catch {
      setFileError("Clipboard access is unavailable in this window.");
    }
    closeContextMenu();
  };

  const previewSelectedArea = () => {
    if (!contextMenu) return;
    let imageData: string | null = null;
    const frame = document.querySelector<HTMLElement>(`.pdf-page-frame[data-page-number="${contextMenu.page}"]`);
    const canvas = frame?.querySelector<HTMLCanvasElement>(".pdf-page-canvas");
    const rect = contextMenu.rects[0];
    if (frame && canvas && rect) {
      const canvasScaleX = canvas.width / frame.clientWidth;
      const canvasScaleY = canvas.height / frame.clientHeight;
      const left = Math.max(0, Math.floor((rect.left / 100) * frame.clientWidth * canvasScaleX));
      const top = Math.max(0, Math.floor((rect.top / 100) * frame.clientHeight * canvasScaleY));
      const width = Math.max(1, Math.min(canvas.width - left, Math.ceil((rect.width / 100) * frame.clientWidth * canvasScaleX)));
      const height = Math.max(1, Math.min(canvas.height - top, Math.ceil((rect.height / 100) * frame.clientHeight * canvasScaleY)));
      const crop = document.createElement("canvas");
      crop.width = width;
      crop.height = height;
      const context = crop.getContext("2d");
      if (context) {
        context.drawImage(canvas, left, top, width, height, 0, 0, width, height);
        imageData = crop.toDataURL("image/png");
      }
    }
    setVisualPreview({ image: imageData, text: contextMenu.text });
    closeContextMenu();
  };

  return (
    <div
      ref={appRef}
      className="pdf-app"
      onPointerDownCapture={(event) => {
        if (!(event.target instanceof Element) || !event.target.closest(".pdf-context-menu")) setContextMenu(null);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        void openFile(event.dataTransfer.files[0]);
      }}
    >
      <header className="pdf-globalbar">
        <div className="pdf-global-left">
          <button className="pdf-icon-button" aria-label="Toggle navigation panel" onClick={() => setLeftPanelOpen((value) => !value)}>
            <Glyph icon={PanelLeft} size={20} />
          </button>
          <button className="pdf-icon-button" aria-label="Search in document" onClick={() => setSearchOpen((value) => !value)}>
            <Glyph icon={Search} size={20} />
          </button>
        </div>
        <div className="pdf-global-right">
          <button className="pdf-icon-button" aria-label="Toggle document information" onClick={() => setRightPanelOpen((value) => !value)}>
            <Glyph icon={PanelRight} size={20} />
          </button>
        </div>
      </header>

      <aside className="pdf-left-rail" aria-label="Document navigation">
        <button className="pdf-icon-button" aria-label="Customize"><Glyph icon={Settings2} size={20} /></button>
        <button className="pdf-icon-button" aria-label="Calendar"><Glyph icon={CalendarDays} size={20} /></button>
        <button className="pdf-icon-button" aria-label="Help"><Glyph icon={CircleHelp} size={20} /></button>
        <button className="pdf-icon-button" aria-label="Settings"><Glyph icon={Settings} size={20} /></button>
      </aside>

      <div className="pdf-toolbar">
        <div className="pdf-toolbar-leading">
          <button className="pdf-icon-button" aria-label="Back to notes" title="Back to notes" onClick={onClose}><Glyph icon={ArrowLeft} size={20} /></button>
          <button className="pdf-icon-button" aria-label="Forward"><Glyph icon={ArrowRight} size={20} /></button>
          <div className="pdf-breadcrumb">
            <span>{fileName}</span>
            <Glyph icon={ChevronRight} size={19} />
            <strong>Reading View</strong>
          </div>
          <button className="pdf-chevron" aria-label="View options"><Glyph icon={ChevronDown} size={20} /></button>
          <label className="pdf-zoom-select" aria-label="Zoom level">
            <select value={zoomMode === "manual" ? String(zoom) : zoomMode} onChange={(event) => selectZoom(event.target.value)}>
              <option value="fit-page">Fit page</option>
              <option value="fit-width">Fit width</option>
              <option value="fit-height">Fit height</option>
              {ZOOM_LEVELS.map((value) => <option key={value} value={String(value)}>{value}%</option>)}
            </select>
          </label>
        </div>

        <div className="pdf-page-controls">
          <button className="pdf-icon-button" aria-label="Previous page" disabled={page <= 1} onClick={() => goToPage(page - pageStep)}>
            <Glyph icon={ChevronLeft} size={22} />
          </button>
          <input
            className="pdf-page-input"
            aria-label="Current page"
            type="number"
            min={1}
            max={pageCount ?? undefined}
            value={page}
            onChange={(event) => goToPage(Number(event.target.value || 1))}
          />
          <span className="pdf-page-total">of {pageCount ?? "—"}</span>
          <button className="pdf-icon-button" aria-label="Next page" disabled={page >= pageCount} onClick={() => goToPage(page + pageStep)}>
            <Glyph icon={ChevronRight} size={22} />
          </button>
        </div>


      </div>

      {leftPanelOpen && (
        <aside className={panelMode === "thumbnails" ? "pdf-outline-panel pdf-thumbnails-panel" : "pdf-outline-panel"}>
          <div className="pdf-panel-heading">
            {panelMode === "toc" ? "Table of contents" : panelMode === "thumbnails" ? "Thumbnails" : panelMode === "annotations" ? "Annotations (" + annotations.length + ")" : "Document"}
            <button className="pdf-panel-close" aria-label="Close document panel" onClick={() => setLeftPanelOpen(false)}>×</button>
          </div>
          {panelMode === "annotations" ? (
            annotations.length ? (
              <div className="pdf-annotation-list">
                {annotations.map((item) => (
                  <div className="pdf-annotation-list-item" key={item.id}>
                    <button className="pdf-annotation-list-jump" onClick={() => { goToPage(item.page); setLeftPanelOpen(false); }}>
                      <span className="pdf-annotation-list-meta">Page {item.page} · {item.kind}</span>
                      <span className="pdf-annotation-list-content">{item.content || "Area annotation"}</span>
                    </button>
                    <button className="pdf-annotation-list-delete" aria-label={"Delete annotation on page " + item.page} title="Delete annotation"
                      onClick={() => setAnnotations((current) => current.filter((entry) => entry.id !== item.id))}>×</button>
                  </div>
                ))}
              </div>
            ) : <p className="pdf-panel-empty">No annotations yet. Use the highlight, area, comment, or text tools to add one.</p>
          ) : panelMode === "toc" ? (
            pdfDocument
              ? outlineItems.length ? renderOutline(outlineItems) : <p className="pdf-panel-empty">This PDF does not contain a table of contents.</p>
              : ["Introduction", "DNA fragmentation", "Library preparation", "Sequencing", "Bioinformatics analysis"].map((item, index) => (
                  <button className="pdf-outline-item" key={item} onClick={() => goToPage(index + 1)}><FileText size={15} /> <span>{item}</span></button>
                ))
          ) : panelMode === "thumbnails" ? (
            <div className="pdf-thumbnail-grid">
              {Array.from({ length: pageCount }, (_, index) => index + 1).map((pageNumber) => (
                pdfDocument
                  ? <PdfThumbnail key={pageNumber} pdfDocument={pdfDocument} pageNumber={pageNumber} active={pageNumber === page} onSelect={() => goToPage(pageNumber)} />
                  : <button key={pageNumber} className={pageNumber === page ? "pdf-thumbnail pdf-thumbnail--sample is-active" : "pdf-thumbnail pdf-thumbnail--sample"} onClick={() => goToPage(pageNumber)}><span>{pageNumber}</span></button>
              ))}
            </div>
          ) : (
            <>
              <button className="pdf-outline-item" onClick={() => goToPage(1)}><FileText size={16} /> Page 1</button>
              <button className="pdf-outline-item" onClick={() => goToPage(2)}><FileText size={16} /> Page 2</button>
            </>
          )}
        </aside>
      )}

      <main
        ref={workspaceRef}
        className={`pdf-workspace is-${scrollMode}-scroll`}
        onMouseMove={handleTranslationMouseMove}
        onMouseLeave={clearHoverTranslation}
        onScroll={clearHoverTranslation}
      >
        {hoverTranslation && (
          <aside className="pdf-translation-tooltip" role="status" style={{ left: hoverTranslation.x, top: hoverTranslation.y }}>
            <div className="pdf-translation-tooltip-head">
              <span><Languages size={14} /> Google Translate</span>
              <button type="button" aria-label="Close translation" onClick={clearHoverTranslation}>×</button>
            </div>
            {hoverTranslation.status === "loading" ? (
              <div className="pdf-translation-loading"><LoaderCircle size={16} /> Translating…</div>
            ) : hoverTranslation.status === "error" ? (
              <p className="pdf-translation-error" dir="auto">{hoverTranslation.error}</p>
            ) : (
              <>
                <div className="pdf-translation-result" dir="auto">{hoverTranslation.result?.translation}</div>
                {hoverTranslation.result?.dictionary?.length ? (
                  <div className="pdf-translation-dictionary">
                    {hoverTranslation.result.dictionary.map((entry, index) => (
                      <div key={index}><span>{entry.partOfSpeech}</span> {entry.terms.join(" · ")}</div>
                    ))}
                  </div>
                ) : null}
                {hoverTranslation.result?.transliteration ? <div className="pdf-translation-translit">{hoverTranslation.result.transliteration}</div> : null}
                <div className="pdf-translation-source" dir="auto">{hoverTranslation.text}</div>
                <div className="pdf-translation-meta">{hoverTranslation.result?.sourceLang ?? "auto"} → {hoverTranslation.result?.targetLang}</div>
              </>
            )}
          </aside>
        )}
        {searchOpen && (
          <form className="pdf-search-popover" onSubmit={searchDocument}>
            <div className="pdf-search-row">
              <Search size={16} />
              <input autoFocus value={searchText} onChange={(event) => {
                const nextQuery = event.target.value;
                if (submittedSearchRef.current !== null && nextQuery !== submittedSearchRef.current) submittedSearchRef.current = null;
                setSearchText(nextQuery);
                setSearchResult("idle");
                setSearchMatches([]);
                setSearchMatchIndex(0);
                setSearchPendingScans(0);
              }} placeholder="Find in document" aria-label="Find in document" />
              <span className="pdf-search-status" aria-live="polite">
                {searchResult === "found" && currentSearchMatch
                  ? `Page ${currentSearchMatch.page} · ${searchMatchIndex + 1} of ${searchMatches.length} matches`
                  : searchResult === "missing" ? (searchPendingScans ? "No match yet" : "No match")
                    : searchResult === "unsupported" ? "Search in PDFs unavailable" : "Enter to find"}
              </span>
              <button type="button" aria-label="Previous search result" disabled={!searchMatches.length} onClick={() => navigateSearchMatch(-1)}><ChevronLeft size={15} /></button>
              <button type="button" aria-label="Next search result" disabled={!searchMatches.length} onClick={() => navigateSearchMatch(1)}><ChevronRight size={15} /></button>
              <button type="button" aria-label="Close search" onClick={() => {
                submittedSearchRef.current = null;
                setSearchMatches([]);
                setSearchMatchIndex(0);
                setSearchResult("idle");
                setSearchPendingScans(0);
                setSearchOpen(false);
              }}>×</button>
            </div>
            <div className="pdf-search-options">
              <button type="button" aria-label="Case sensitive search" aria-pressed={searchOptions.matchCase}
                className={searchOptions.matchCase ? "is-selected" : ""} onClick={() => toggleSearchOption("matchCase")}>Aa Case</button>
              <button type="button" aria-label="Whole word search" aria-pressed={searchOptions.wholeWord}
                className={searchOptions.wholeWord ? "is-selected" : ""} onClick={() => toggleSearchOption("wholeWord")}>Whole word</button>
              {searchPendingScans > 0 && ocrController && !ocrJob && (
                <button type="button" className="pdf-search-ocr" onClick={() => void runDocumentOcr()}>
                  <ScanText size={14} /> Recognize {searchPendingScans} scanned page{searchPendingScans === 1 ? "" : "s"}
                </button>
              )}
              {currentSearchMatch && searchResult === "found" && (
                <span className="pdf-search-match-preview" dir="auto">{currentSearchMatch.snippet}</span>
              )}
            </div>
          </form>
        )}
        {(ocrJob || ocrNotice) && (
          <div className="pdf-ocr-status" role="status">
            {ocrJob ? (
              <>
                <LoaderCircle size={14} />
                <span>Recognizing text… {ocrJob.done} / {ocrJob.total} pages{ocrJob.failed ? ` · ${ocrJob.failed} failed` : ""}</span>
                <button type="button" onClick={() => ocrAbortRef.current?.abort()}>Cancel</button>
              </>
            ) : (
              <>
                <span>{ocrNotice}</span>
                <button type="button" aria-label="Dismiss message" onClick={() => setOcrNotice(null)}>×</button>
              </>
            )}
          </div>
        )}
        <div className="pdf-page-stage">
          <div className={scrollMode === "vertical" ? "pdf-pages-strip is-vertical" : "pdf-pages-strip is-horizontal"} style={{ rowGap: verticalGap, columnGap: horizontalGap }}>
            <div
              className="pdf-page-frame"
              data-page-number={page}
              style={pdfDocument ? undefined : { width: 586 * scale, height: 766 * scale }}
              onContextMenu={(event) => handlePageContextMenu(event, page)}
            >
              {pdfDocument ? (
                <PdfPageCanvas pdfDocument={pdfDocument} pageNumber={page} scale={scale} quality={renderQuality} blur={blurFilter} adapt={adaptToTheme} ocr={ocrController} ocrEnabled={ocrEnabled} ocrRevision={ocrRevision} searchQuery={searchResult === "found" ? searchText : ""} searchOptions={searchOptions} activeSearchMatchIndex={activeSearchMatchIndexForPage(page)} />
              ) : (
                <div className="pdf-paper" style={{ transform: "scale(" + scale + ")" }}><ArticlePage page={page} /></div>
              )}
              {renderAnnotationOverlay(page)}
            </div>
            {pageLayout === "two" && page < pageCount && (
              <div
                className="pdf-page-frame"
                data-page-number={page + 1}
                style={pdfDocument ? undefined : { width: 586 * scale, height: 766 * scale }}
                onContextMenu={(event) => handlePageContextMenu(event, page + 1)}
              >
                {pdfDocument
                  ? <PdfPageCanvas pdfDocument={pdfDocument} pageNumber={page + 1} scale={scale} quality={renderQuality} blur={blurFilter} adapt={adaptToTheme} ocr={ocrController} ocrEnabled={ocrEnabled} ocrRevision={ocrRevision} searchQuery={searchResult === "found" ? searchText : ""} searchOptions={searchOptions} activeSearchMatchIndex={activeSearchMatchIndexForPage(page + 1)} />
                  : <div className="pdf-paper" style={{ transform: "scale(" + scale + ")" }}><ArticlePage page={page + 1} /></div>}
                {renderAnnotationOverlay(page + 1)}
              </div>
            )}
          </div>
        </div>
        {settingsOpen && (
          <aside className="pdf-settings-panel">
            <div className="pdf-panel-heading">Reader settings</div>
            <div className="pdf-translation-settings">
              <label className="pdf-setting-toggle">
                <input type="checkbox" checked={liveTranslationEnabled} onChange={(event) => {
                  setLiveTranslationEnabled(event.target.checked);
                  if (!event.target.checked) clearHoverTranslation();
                }} />
                <span>Live translation on hover</span>
              </label>
              <p className="pdf-setting-note">When enabled, the word or sentence under your pointer is sent to Google Translate after the hover delay. Translation is off by default.</p>
              <label className="pdf-setting-row">
                <span>Translate to</span>
                <select value={translationTarget} onChange={(event) => setTranslationTarget(event.target.value)}>
                  {TRANSLATION_LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.label}</option>)}
                </select>
              </label>
              <label className="pdf-setting-row">
                <span>Hover unit</span>
                <select value={translationHoverUnit} onChange={(event) => setTranslationHoverUnit(event.target.value as "word" | "sentence")}>
                  <option value="word">Word</option><option value="sentence">Sentence</option>
                </select>
              </label>
              <label className="pdf-setting-row">
                <span>Hover delay</span>
                <select value={translationDelayMs} onChange={(event) => setTranslationDelayMs(Number(event.target.value))}>
                  <option value={300}>300 ms</option><option value={500}>500 ms</option><option value={800}>800 ms</option><option value={1200}>1200 ms</option>
                </select>
              </label>
            </div>
            <div className="pdf-translation-settings">
              <label className="pdf-setting-toggle">
                <input type="checkbox" checked={ocrEnabled} onChange={(event) => setOcrEnabled(event.target.checked)} />
                <span>Recognize text in scanned pages</span>
              </label>
              <p className="pdf-setting-note">Runs on this device, offline. Scanned pages get a selectable, searchable text layer, so Read aloud and hover translation work on them too.</p>
              <label className="pdf-setting-row">
                <span>Scan language</span>
                <select value={ocrLanguages} onChange={(event) => setOcrLanguages(event.target.value as OcrLanguages)}>
                  {OCR_LANGUAGES.map((languages) => <option key={languages} value={languages}>{OCR_LANGUAGE_LABELS[languages]}</option>)}
                </select>
              </label>
            </div>
            <label className="pdf-setting-row">
              <span>Rendering quality</span>
              <select value={renderQuality} onChange={(event) => setRenderQuality(event.target.value as "standard" | "high")}>
                <option value="standard">Standard</option><option value="high">High resolution</option>
              </select>
            </label>
            <label className="pdf-setting-row">
              <span>Page theme</span>
              <button type="button" aria-pressed={adaptToTheme} onClick={() => setAdaptToTheme((value) => !value)}>{adaptToTheme ? "Adapted" : "Original"}</button>
            </label>
            <button className="pdf-setting-reset" onClick={() => {
              setZoomMode("manual"); setZoom(83); setScrollMode("vertical"); setPageLayout("single");
              setVerticalGap(24); setHorizontalGap(24); setBlurFilter(false); setAdaptToTheme(false); setRenderQuality("high");
            }}>Reset reader settings</button>
          </aside>
        )}
        {rightPanelOpen && (
          <aside className="pdf-properties-panel">
            <div className="pdf-panel-heading">Document details</div>
            <div className="pdf-property-label">Name</div>
            <div className="pdf-property-value">{fileName}</div>
            <div className="pdf-property-label">View</div>
            <div className="pdf-property-value">Reading View</div>
            <div className="pdf-property-label">Pages</div>
            <div className="pdf-property-value">{pageCount ?? "Unknown"}</div>
            <div className="pdf-property-label">Zoom</div>
            <div className="pdf-property-value">{zoom}%</div>
            <div className="pdf-property-label">Annotations</div>
            <div className="pdf-property-value">{annotations.length} saved locally</div>
          </aside>
        )}
      </main>

      <nav className="pdf-tool-rail" aria-label="PDF tools">
        <button className="pdf-tool-button pdf-more-button" aria-label="More document actions" title="More options" onClick={() => setMoreOpen((value) => !value)}>
          <Glyph icon={MoreVertical} size={20} />
        </button>
        {moreOpen && (
          <div className="pdf-more-menu pdf-more-menu--rail" role="menu" aria-label="PDF view settings">
            <div className="pdf-menu-group pdf-menu-actions">
              <button onClick={() => { fileInput.current?.click(); setMoreOpen(false); }}><Glyph icon={Upload} size={20} /> Open PDF…</button>
              <button onClick={() => { window.print(); setMoreOpen(false); }}><Glyph icon={Printer} size={20} /> Print</button>
              {loadedFile && <button disabled={isSavingFile} onClick={() => { void savePdfCopy(); setMoreOpen(false); }}><Glyph icon={Download} size={20} /> {isSavingFile ? "Saving…" : annotations.length > 0 ? "Save annotated copy…" : "Save a copy…"}</button>}
            </div>
            <div className="pdf-menu-divider" />
            <div className="pdf-menu-group">
              <button className={zoomMode === "fit-page" ? "is-selected" : ""} aria-pressed={zoomMode === "fit-page"} onClick={() => { setZoomMode("fit-page"); setMoreOpen(false); }}><Glyph icon={Maximize} size={21} /> Fit page</button>
              <button className={zoomMode === "fit-width" ? "is-selected" : ""} aria-pressed={zoomMode === "fit-width"} onClick={() => { setZoomMode("fit-width"); setMoreOpen(false); }}><Glyph icon={ArrowLeftRight} size={21} /> Fit width</button>
              <button className={zoomMode === "fit-height" ? "is-selected" : ""} aria-pressed={zoomMode === "fit-height"} onClick={() => { setZoomMode("fit-height"); setMoreOpen(false); }}><Glyph icon={ArrowUpDown} size={21} /> Fit height</button>
            </div>
            <div className="pdf-menu-divider" />
            <div className="pdf-menu-group">
              <button className={scrollMode === "vertical" ? "is-selected" : ""} aria-pressed={scrollMode === "vertical"} onClick={() => { setScrollMode("vertical"); setMoreOpen(false); }}><Glyph icon={Rows2} size={21} /> Vertical scroll</button>
              <button className={scrollMode === "horizontal" ? "is-selected" : ""} aria-pressed={scrollMode === "horizontal"} onClick={() => { setScrollMode("horizontal"); setMoreOpen(false); }}><Glyph icon={Columns2} size={21} /> Horizontal scroll</button>
            </div>
            <div className="pdf-menu-divider" />
            <div className="pdf-menu-group">
              <button className={pageLayout === "single" ? "is-selected" : ""} aria-pressed={pageLayout === "single"} onClick={() => { setPageLayout("single"); setMoreOpen(false); }}><Glyph icon={FileText} size={21} /> Single page</button>
              <button className={pageLayout === "two" ? "is-selected" : ""} aria-pressed={pageLayout === "two"} onClick={() => { setPageLayout("two"); setMoreOpen(false); }}><Glyph icon={Columns2} size={21} /> Two pages</button>
            </div>
            <div className="pdf-menu-divider" />
            <div className="pdf-menu-group">
              <button className={verticalGap > 0 ? "is-selected" : ""} aria-pressed={verticalGap > 0} onClick={() => { setVerticalGap((value) => value === 0 ? 24 : 0); setMoreOpen(false); }}><Glyph icon={Ruler} size={21} /> Vertical gap <span className="pdf-menu-value">{verticalGap}px</span></button>
              <button className={horizontalGap > 0 ? "is-selected" : ""} aria-pressed={horizontalGap > 0} onClick={() => { setHorizontalGap((value) => value === 0 ? 24 : 0); setMoreOpen(false); }}><Glyph icon={Ruler} size={21} /> Horizontal gap <span className="pdf-menu-value">{horizontalGap}px</span></button>
            </div>
            <div className="pdf-menu-divider" />
            <div className="pdf-menu-group">
              <button className={blurFilter ? "is-selected" : ""} aria-pressed={blurFilter} onClick={() => { setBlurFilter((value) => !value); setMoreOpen(false); }}><Glyph icon={Eye} size={21} /> Blur filter</button>
              <button className={isSpeaking ? "is-selected" : ""} aria-pressed={isSpeaking} onClick={() => { void readAloud(); setMoreOpen(false); }}><Glyph icon={Volume2} size={21} /> {isSpeaking ? "Stop reading" : "Read aloud"}</button>
              {pdfDocument && <button disabled={!ocrController || Boolean(ocrJob)} onClick={() => { void runDocumentOcr(); setMoreOpen(false); }}><Glyph icon={ScanText} size={21} /> Recognize text (OCR)</button>}
              <button className={adaptToTheme ? "is-selected" : ""} aria-pressed={adaptToTheme} onClick={() => { setAdaptToTheme((value) => !value); setMoreOpen(false); }}><Glyph icon={Moon} size={21} /> Adapt to theme</button>
            </div>
            <div className="pdf-menu-divider" />
            <div className="pdf-menu-group">
              <button className={leftPanelOpen && panelMode === "toc" ? "is-selected" : ""} aria-pressed={leftPanelOpen && panelMode === "toc"} onClick={() => { setPanelMode("toc"); setLeftPanelOpen(true); setMoreOpen(false); }}><Glyph icon={List} size={21} /> Table of contents</button>
              <button className={leftPanelOpen && panelMode === "thumbnails" ? "is-selected" : ""} aria-pressed={leftPanelOpen && panelMode === "thumbnails"} onClick={() => { setPanelMode("thumbnails"); setLeftPanelOpen(true); setMoreOpen(false); }}><Glyph icon={Grid2X2} size={21} /> Thumbnails</button>
              <button className={leftPanelOpen && panelMode === "annotations" ? "is-selected" : ""} aria-pressed={leftPanelOpen && panelMode === "annotations"} onClick={() => { setPanelMode("annotations"); setLeftPanelOpen(true); setMoreOpen(false); }}><Glyph icon={Highlighter} size={21} /> Annotations ({annotations.length})</button>
            </div>
            <div className="pdf-menu-divider" />
            <div className="pdf-menu-group">
              <button className={settingsOpen ? "is-selected" : ""} aria-pressed={settingsOpen} onClick={() => { setSettingsOpen((value) => !value); setMoreOpen(false); }}><Glyph icon={Settings} size={21} /> Settings</button>
              <button onClick={() => { setSettingsOpen(true); setMoreOpen(false); }}><Glyph icon={Languages} size={21} /> Live translation settings</button>
            </div>
            <div className="pdf-menu-divider" />

          </div>
        )}
        <div className="pdf-tools-top-gap" />
        <button className="pdf-tool-button" aria-label="Zoom in" title="Zoom in" onClick={zoomIn}><Glyph icon={ZoomIn} size={22} /></button>
        <button className="pdf-tool-button" aria-label="Zoom out" title="Zoom out" onClick={zoomOut}><Glyph icon={ZoomOut} size={22} /></button>
        {toolItems.map((item) => (
          <button
            key={item.id}
            className={tool === item.id ? "pdf-tool-button is-active" : "pdf-tool-button"}
            aria-label={item.label}
            aria-pressed={tool === item.id}
            title={item.label}
            onClick={() => setTool(item.id)}
          >
            <Glyph icon={item.icon} size={21} />
          </button>
        ))}
        <button className="pdf-tool-button" aria-label="Fit page" title="Fit page" onClick={() => setZoomMode("fit-page")}><Glyph icon={Maximize} size={21} /></button>
        <div className="pdf-tools-bottom-gap" />
        <button className="pdf-tool-button" aria-label="Edit document" title="Edit document"><Glyph icon={SquarePen} size={21} /></button>
      </nav>

      {contextMenu && (
        <div
          className="pdf-context-menu"
          role="menu"
          aria-label="Selected text actions"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div className="pdf-context-selection">
            {contextMenu.text ? contextMenu.text.slice(0, 92) : "Page actions"}
          </div>
          <div className="pdf-context-group">
            <button disabled={!contextMenu.text} onClick={() => void copySelectedText()}><Glyph icon={Copy} size={18} /> Copy selected text</button>
            <button disabled={!contextMenu.text} onClick={searchSelectedText}><Glyph icon={Search} size={18} /> Search in this PDF</button>
          </div>
          <div className="pdf-context-divider" />
          <div className="pdf-context-group">
            <button disabled={!contextMenu.text || contextMenu.rects.length === 0} onClick={() => addSelectionMark("highlight")}><Glyph icon={Highlighter} size={18} /> Highlight selection</button>
            <button disabled={!contextMenu.text || contextMenu.rects.length === 0} onClick={() => addSelectionMark("underline")}><Glyph icon={Underline} size={18} /> Underline selection</button>
            <button disabled={!contextMenu.text || contextMenu.rects.length === 0} onClick={() => addSelectionMark("strike")}><Glyph icon={Strikethrough} size={18} /> Strike through selection</button>
          </div>
          <div className="pdf-context-divider" />
          <div className="pdf-context-group">
            <button disabled={!contextMenu.text || contextMenu.rects.length === 0} onClick={beginLinkToPage}><Glyph icon={Link2} size={18} /> Link to another PDF page</button>
            <button disabled={!contextMenu.text} onClick={() => void createMarkdownExcerpt()}><Glyph icon={Quote} size={18} /> Create Markdown excerpt</button>
            <button onClick={addStickyNoteFromSelection}><Glyph icon={StickyNote} size={18} /> Add sticky note</button>
          </div>
          <div className="pdf-context-divider" />
          <div className="pdf-context-group">
            <button onClick={magnifySelection}><Glyph icon={ZoomIn} size={18} /> Magnify page</button>
            <button onClick={() => { setTimerSeconds(300); setContextMenu(null); setSaveStatus("5-minute reading timer started."); }}><Glyph icon={Timer} size={18} /> Start 5-minute timer</button>
            <button disabled={!contextMenu.text} onClick={previewSelectedArea}><Glyph icon={Image} size={18} /> Preview selected area</button>
          </div>
        </div>
      )}

      {linkDraft && (
        <form className="pdf-link-dialog" onSubmit={savePageLink}>
          <div className="pdf-panel-heading">Create an internal PDF link</div>
          <p>Link “{linkDraft.text.slice(0, 72)}” to a page in this document.</p>
          <label>Target page
            <input type="number" min={1} max={pageCount} value={linkTargetPage} onChange={(event) => setLinkTargetPage(event.target.value)} />
          </label>
          <div className="pdf-link-actions">
            <button type="button" onClick={() => setLinkDraft(null)}>Cancel</button>
            <button type="submit">Add link</button>
          </div>
        </form>
      )}

      {visualPreview && (
        <aside className="pdf-visual-preview">
          <div className="pdf-panel-heading">Selection preview <button aria-label="Close preview" onClick={() => setVisualPreview(null)}>×</button></div>
          {visualPreview.image ? <img src={visualPreview.image} alt="Selected PDF area" /> : null}
          <p>{visualPreview.text}</p>
        </aside>
      )}

      {timerSeconds !== null && (
        <div className="pdf-timer-status" role="status">
          <Glyph icon={Clock3} size={15} />
          Reading timer {String(Math.floor(timerSeconds / 60)).padStart(2, "0")}:{String(timerSeconds % 60).padStart(2, "0")}
          <button onClick={() => setTimerSeconds(null)}>Stop</button>
        </div>
      )}

      {isLoadingFile && <div className="pdf-file-status" role="status">Opening PDF…</div>}
      {isSavingFile && <div className="pdf-file-status" role="status">Saving PDF…</div>}
      {saveStatus && <div className="pdf-file-status" role="status">{saveStatus}</div>}
      {fileError && <div className="pdf-file-error" role="alert">{fileError}</div>}
      {annotationNotice && <div className="pdf-save-warning" role="alert">{annotationNotice}</div>}
      <input
        ref={fileInput}
        className="pdf-file-input"
        type="file"
        accept="application/pdf,.pdf"
        onChange={(event) => openFile(event.target.files?.[0])}
      />
    </div>
  );
}
