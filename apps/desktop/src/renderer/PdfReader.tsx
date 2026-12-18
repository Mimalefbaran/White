import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  ArrowLeft, ArrowRight, ChevronDown, ChevronLeft, ChevronRight,
  CalendarDays, CircleHelp, Download, FileText, Highlighter, Maximize,
  MessageCircle, MoreVertical, PanelLeft, PanelRight, Pointer,
  Printer, Search, Settings, Settings2, Square, SquarePen, Type, Upload, ZoomIn, ZoomOut,
} from "lucide-react";
import { Glyph } from "./components/Glyph";
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "./styles/pdf.css";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type PdfTool = "pointer" | "highlight" | "area" | "comment" | "text";

const ZOOM_LEVELS = [50, 60, 70, 75, 83, 90, 100, 110, 125, 150, 175, 200] as const;
const MAX_PDF_SIZE = 250 * 1024 * 1024;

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
  kind: "highlight" | "area" | "comment" | "text";
  left: number;
  top: number;
  width: number;
  height: number;
  content: string;
};

type AnnotationDraft = Omit<PdfAnnotation, "id">;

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
  const [tool, setTool] = useState<PdfTool>("pointer");
  const [fileName, setFileName] = useState("PDF");
  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy | null>(null);
  const [pdfPageSize, setPdfPageSize] = useState({ width: 586, height: 766 });
  const [renderedPage, setRenderedPage] = useState<number | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [loadedFile, setLoadedFile] = useState<File | null>(null);
  const [isSavingFile, setIsSavingFile] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [annotationDraft, setAnnotationDraft] = useState<AnnotationDraft | null>(null);
  const [annotationText, setAnnotationText] = useState("");
  const pointerOrigin = useRef<{ x: number; y: number } | null>(null);
  const initialFileRef = useRef<File | null>(null);
  const pdfLoadingTaskRef = useRef<ReturnType<typeof getDocument> | null>(null);
  const pdfLoadRequestRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [searchResult, setSearchResult] = useState<"idle" | "found" | "missing" | "unsupported">("idle");
  const [moreOpen, setMoreOpen] = useState(false);
  const [leftPanelOpen, setLeftPanelOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(typeof window === "undefined" ? 1280 : window.innerWidth);
  const fileInput = useRef<HTMLInputElement>(null);
  const demoPageCount = 25;

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => () => {
    pdfLoadRequestRef.current += 1;
    renderTaskRef.current?.cancel();
    renderTaskRef.current = null;
    const loadingTask = pdfLoadingTaskRef.current;
    pdfLoadingTaskRef.current = null;
    if (loadingTask) void loadingTask.destroy();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" && !searchOpen) setPage((value) => Math.max(1, value - 1));
      if (event.key === "ArrowRight" && !searchOpen) setPage((value) => Math.min(pdfDocument?.numPages ?? demoPageCount, value + 1));
      if (event.key === "+" || event.key === "=") setZoom((value) => ZOOM_LEVELS.find((level) => level > value) ?? 200);
      if (event.key === "-") setZoom((value) => [...ZOOM_LEVELS].reverse().find((level) => level < value) ?? 50);
      if (event.key === "Escape") { setSearchOpen(false); setMoreOpen(false); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [searchOpen, pdfDocument]);

  const scale = Math.min(zoom / 83, Math.max(0.45, (viewportWidth - 150) / 586));
  const openFile = async (file?: File) => {
    if (!file) return;
    const requestId = ++pdfLoadRequestRef.current;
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

    setIsLoadingFile(true);
    setFileError(null);
    try {
      const buffer = await file.arrayBuffer();
      if (requestId !== pdfLoadRequestRef.current) return;
      const header = new TextDecoder("latin1").decode(buffer.slice(0, Math.min(1024, buffer.byteLength)));
      if (!header.includes("%PDF-")) throw new Error("The selected file is not a valid PDF.");

      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
      const previousTask = pdfLoadingTaskRef.current;
      pdfLoadingTaskRef.current = null;
      setPdfDocument(null);
      if (previousTask) await previousTask.destroy();
      if (requestId !== pdfLoadRequestRef.current) return;

      const loadingTask = getDocument({
        data: new Uint8Array(buffer),
        useSystemFonts: true,
      });
      pdfLoadingTaskRef.current = loadingTask;
      const nextDocument = await loadingTask.promise;
      if (requestId !== pdfLoadRequestRef.current || pdfLoadingTaskRef.current !== loadingTask) {
        await loadingTask.destroy();
        return;
      }

      setPdfDocument(nextDocument);
      setPdfPageSize({ width: 586, height: 766 });
      setRenderedPage(null);
      setFileName(file.name);
      setLoadedFile(file);
      setSaveStatus(null);
      setPage(1);
      setAnnotations([]);
      setAnnotationDraft(null);
    } catch (error) {
      if (requestId === pdfLoadRequestRef.current) {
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
    if (!initialFile || initialFileRef.current === initialFile) return;
    initialFileRef.current = initialFile;
    void openFile(initialFile);
  }, [initialFile]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!pdfDocument || !canvas) return;

    let cancelled = false;
    let renderTask: { promise: Promise<void>; cancel: () => void } | null = null;
    setRenderedPage(null);

    const renderPage = async () => {
      try {
        const documentPage = await pdfDocument.getPage(page);
        if (cancelled) return;

        const unitViewport = documentPage.getViewport({ scale: 1 });
        const viewport = documentPage.getViewport({
          scale: (586 * scale) / unitViewport.width,
        });
        const outputScale = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.ceil(viewport.width * outputScale);
        canvas.height = Math.ceil(viewport.height * outputScale);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        setPdfPageSize({ width: viewport.width, height: viewport.height });

        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Canvas rendering is not available.");

        renderTask = documentPage.render({
          canvas,
          canvasContext: context,
          viewport,
          transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
          background: "#ffffff",
        });
        renderTaskRef.current = renderTask;
        await renderTask.promise;
        if (!cancelled) setRenderedPage(page);
      } catch (error) {
        if (cancelled || (error instanceof Error && error.name === "RenderingCancelledException")) return;
        setFileError(error instanceof Error ? `Page ${page} could not be rendered: ${error.message}` : "The PDF page could not be rendered.");
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
      renderTask?.cancel();
      if (renderTaskRef.current === renderTask) renderTaskRef.current = null;
    };
  }, [pdfDocument, page, scale]);

  const savePdfCopy = async () => {
    if (!loadedFile || isSavingFile) return;
    setIsSavingFile(true);
    setFileError(null);
    setSaveStatus(null);
    try {
      const data = new Uint8Array(await loadedFile.arrayBuffer());
      const result = await window.kos.savePdf({ fileName, data });
      setSaveStatus(result.saved ? "PDF copy saved." : "Save cancelled.");
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "The PDF could not be saved.");
    } finally {
      setIsSavingFile(false);
    }
  };

  const pageCount = pdfDocument?.numPages ?? demoPageCount;
  const goToPage = (next: number) => setPage(Math.max(1, pageCount ? Math.min(pageCount, next) : next));
  const zoomIn = () => setZoom((value) => ZOOM_LEVELS.find((level) => level > value) ?? 200);
  const zoomOut = () => setZoom((value) => [...ZOOM_LEVELS].reverse().find((level) => level < value) ?? 50);
  const searchDocument = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!searchText.trim()) {
      setSearchResult("idle");
      return;
    }
    if (pdfDocument) {
      setSearchResult("unsupported");
      return;
    }
    const browserFind = (window as Window & { find?: (query: string) => boolean }).find;
    const isFound = browserFind
      ? browserFind.call(window, searchText)
      : (document.querySelector(".pdf-paper")?.textContent?.toLocaleLowerCase().includes(searchText.toLocaleLowerCase()) ?? false);
    setSearchResult(isFound ? "found" : "missing");
  };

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
    const kind = tool as AnnotationDraft["kind"];
    const draft: AnnotationDraft = {
      page, kind, left: point.x, top: point.y, width: 0, height: 0, content: "",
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
      ...annotationDraft, id: crypto.randomUUID(), content: annotationText.trim(),
    }]);
    setAnnotationDraft(null);
    setAnnotationText("");
  };

  return (
    <div
      className="pdf-app"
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
            <select value={zoom} onChange={(event) => setZoom(Number(event.target.value))}>
              {ZOOM_LEVELS.map((value) => <option key={value} value={value}>{value}%</option>)}
            </select>
          </label>
        </div>

        <div className="pdf-page-controls">
          <button className="pdf-icon-button" aria-label="Previous page" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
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
          <button className="pdf-icon-button" aria-label="Next page" onClick={() => goToPage(page + 1)}>
            <Glyph icon={ChevronRight} size={22} />
          </button>
        </div>


      </div>

      {leftPanelOpen && (
        <aside className="pdf-outline-panel">
          <div className="pdf-panel-heading">Document</div>
          <button className="pdf-outline-item" onClick={() => goToPage(1)}><FileText size={16} /> Page 1</button>
          <button className="pdf-outline-item" onClick={() => goToPage(2)}><FileText size={16} /> Introduction</button>
          <button className="pdf-outline-item" onClick={() => goToPage(3)}><FileText size={16} /> Sequencing</button>
        </aside>
      )}

      <main className="pdf-workspace">
        {searchOpen && (
          <form className="pdf-search-popover" onSubmit={searchDocument}>
            <Search size={16} />
            <input autoFocus value={searchText} onChange={(event) => { setSearchText(event.target.value); setSearchResult("idle"); }} placeholder="Find in document" />
            <span>{searchResult === "found" ? "Match found" : searchResult === "missing" ? "No match" : searchResult === "unsupported" ? "Search in PDFs unavailable" : "Enter to find"}</span>
            <button type="button" aria-label="Close search" onClick={() => setSearchOpen(false)}>×</button>
          </form>
        )}
        <div className="pdf-page-stage">
          <div className="pdf-page-frame" style={{ width: pdfDocument ? pdfPageSize.width : 586 * scale, height: pdfDocument ? pdfPageSize.height : 766 * scale }}>
            {pdfDocument ? (
              <canvas
                ref={canvasRef}
                className="pdf-page-canvas"
                data-rendered-page={renderedPage === page ? String(page) : undefined}
                aria-label={`${fileName}, page ${page}`}
              />
            ) : (
              <div className="pdf-paper" style={{ transform: "scale(" + scale + ")" }}>
                <ArticlePage page={page} />
              </div>
            )}
            <div
              className={tool === "pointer" ? "pdf-annotation-overlay" : "pdf-annotation-overlay is-interactive"}
              aria-label="PDF annotations"
              onPointerDown={startAnnotation}
              onPointerMove={moveAnnotation}
              onPointerUp={finishAnnotation}
              onPointerCancel={() => { pointerOrigin.current = null; setAnnotationDraft(null); }}
            >
              {annotations.filter((item) => item.page === page).map((item) => (
                item.kind === "highlight" || item.kind === "area" ? (
                  <div
                    key={item.id}
                    className={item.kind === "highlight" ? "pdf-annotation-highlight" : "pdf-annotation-area"}
                    style={{ left: item.left + "%", top: item.top + "%", width: item.width + "%", height: item.height + "%" }}
                    title={item.kind === "highlight" ? "Highlight" : "Area"}
                  />
                ) : (
                  <button
                    key={item.id}
                    type="button"
                    className={item.kind === "comment" ? "pdf-annotation-note" : "pdf-annotation-text"}
                    style={{ left: item.left + "%", top: item.top + "%" }}
                    title="Click to remove annotation"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      setAnnotations((current) => current.filter((entry) => entry.id !== item.id));
                    }}
                  >
                    {item.kind === "comment" ? "● " : ""}{item.content}
                  </button>
                )
              ))}
              {annotationDraft && (annotationDraft.kind === "highlight" || annotationDraft.kind === "area") && (
                <div
                  className={annotationDraft.kind === "highlight" ? "pdf-annotation-highlight is-draft" : "pdf-annotation-area is-draft"}
                  style={{ left: annotationDraft.left + "%", top: annotationDraft.top + "%", width: annotationDraft.width + "%", height: annotationDraft.height + "%" }}
                />
              )}
              {annotationDraft && (annotationDraft.kind === "comment" || annotationDraft.kind === "text") && (
                <form
                  className="pdf-annotation-editor"
                  style={{ left: Math.min(annotationDraft.left, 58) + "%", top: Math.min(annotationDraft.top, 82) + "%" }}
                  onSubmit={saveTextAnnotation}
                  onPointerDown={(event) => event.stopPropagation()}
                >
                  <input
                    autoFocus
                    value={annotationText}
                    onChange={(event) => setAnnotationText(event.target.value)}
                    placeholder={annotationDraft.kind === "comment" ? "Write a comment…" : "Add text…"}
                    aria-label={annotationDraft.kind === "comment" ? "Comment text" : "Annotation text"}
                  />
                  <button type="submit" disabled={!annotationText.trim()}>Add</button>
                  <button type="button" onClick={() => setAnnotationDraft(null)}>×</button>
                </form>
              )}
            </div>
          </div>
        </div>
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
            <div className="pdf-property-value">{annotations.length} in this session</div>
          </aside>
        )}
      </main>

      <nav className="pdf-tool-rail" aria-label="PDF tools">
        <button className="pdf-tool-button pdf-more-button" aria-label="More document actions" title="More options" onClick={() => setMoreOpen((value) => !value)}>
          <Glyph icon={MoreVertical} size={20} />
        </button>
        {moreOpen && (
          <div className="pdf-more-menu pdf-more-menu--rail">
            <button onClick={() => fileInput.current?.click()}><Glyph icon={Upload} size={16} /> Open PDF…</button>
            <button onClick={() => window.print()}><Glyph icon={Printer} size={16} /> Print</button>
            {loadedFile && <button disabled={isSavingFile} onClick={() => void savePdfCopy()}><Glyph icon={Download} size={16} /> {isSavingFile ? "Saving…" : "Save a copy…"}</button>}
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
        <button className="pdf-tool-button" aria-label="Fit page" title="Fit page" onClick={() => setZoom(83)}><Glyph icon={Maximize} size={21} /></button>
        <div className="pdf-tools-bottom-gap" />
        <button className="pdf-tool-button" aria-label="Edit document" title="Edit document"><Glyph icon={SquarePen} size={21} /></button>
      </nav>

      {isLoadingFile && <div className="pdf-file-status" role="status">Opening PDF…</div>}
      {isSavingFile && <div className="pdf-file-status" role="status">Saving PDF…</div>}
      {saveStatus && <div className="pdf-file-status" role="status">{saveStatus}</div>}
      {fileError && <div className="pdf-file-error" role="alert">{fileError}</div>}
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
