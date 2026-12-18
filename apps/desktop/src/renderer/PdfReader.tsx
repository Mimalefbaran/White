import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, ArrowLeftRight, ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight,
  CalendarDays, CircleHelp, Columns2, Download, Eye, FileText, Grid2X2, Highlighter, List, Maximize,
  MessageCircle, Moon, MoreVertical, PanelLeft, PanelRight, Pointer,
  Printer, Rows2, Ruler, Search, Settings, Settings2, Square, SquarePen, Type, Upload, Volume2, ZoomIn, ZoomOut,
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
type ZoomMode = "manual" | "fit-page" | "fit-width" | "fit-height";
type ScrollMode = "vertical" | "horizontal";
type PageLayout = "single" | "two";
type ReaderPanel = "document" | "toc" | "thumbnails";
type PdfOutlineEntry = { title: string; dest: unknown; items?: PdfOutlineEntry[] };

function PdfPageCanvas({
  pdfDocument, pageNumber, scale, quality, blur, adapt,
}: {
  pdfDocument: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  quality: "standard" | "high";
  blur: boolean;
  adapt: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rendered, setRendered] = useState(false);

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
        const activePage = await pdfDocument.getPage(page);
        const content = await activePage.getTextContent();
        textToRead = content.items.map((item) => ("str" in item ? item.str : "")).filter(Boolean).join(" ");
      } else {
        textToRead = document.querySelector(".pdf-paper")?.textContent ?? "";
      }
      if (!textToRead.trim() || !window.speechSynthesis) {
        setFileError("No readable text is available on this page.");
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(textToRead);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);
    } catch { setFileError("This page could not be read aloud."); }
  };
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
            <select value={zoomMode === "manual" ? String(zoom) : zoomMode} onChange={(event) => selectZoom(event.target.value)}>
              <option value="fit-page">Fit page</option><option value="fit-width">Fit width</option><option value="fit-height">Fit height</option>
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
            {panelMode === "toc" ? "Table of contents" : panelMode === "thumbnails" ? "Thumbnails" : "Document"}
            <button className="pdf-panel-close" aria-label="Close document panel" onClick={() => setLeftPanelOpen(false)}>×</button>
          </div>
          {panelMode === "toc" ? (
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

      <main ref={workspaceRef} className={`pdf-workspace is-${scrollMode}-scroll`}>
        {searchOpen && (
          <form className="pdf-search-popover" onSubmit={searchDocument}>
            <Search size={16} />
            <input autoFocus value={searchText} onChange={(event) => { setSearchText(event.target.value); setSearchResult("idle"); }} placeholder="Find in document" />
            <span>{searchResult === "found" ? "Match found" : searchResult === "missing" ? "No match" : searchResult === "unsupported" ? "Search in PDFs unavailable" : "Enter to find"}</span>
            <button type="button" aria-label="Close search" onClick={() => setSearchOpen(false)}>×</button>
          </form>
        )}
        <div className="pdf-page-stage">
          <div className={scrollMode === "vertical" ? "pdf-pages-strip is-vertical" : "pdf-pages-strip is-horizontal"} style={{ rowGap: verticalGap, columnGap: horizontalGap }}>
            <div className="pdf-page-frame" style={pdfDocument ? undefined : { width: 586 * scale, height: 766 * scale }}>
              {pdfDocument ? (
                <PdfPageCanvas pdfDocument={pdfDocument} pageNumber={page} scale={scale} quality={renderQuality} blur={blurFilter} adapt={adaptToTheme} />
              ) : (
                <div className="pdf-paper" style={{ transform: "scale(" + scale + ")" }}><ArticlePage page={page} /></div>
              )}
              <div className={tool === "pointer" ? "pdf-annotation-overlay" : "pdf-annotation-overlay is-interactive"}
                aria-label="PDF annotations" onPointerDown={startAnnotation} onPointerMove={moveAnnotation}
                onPointerUp={finishAnnotation} onPointerCancel={() => { pointerOrigin.current = null; setAnnotationDraft(null); }}>
                {annotations.filter((item) => item.page === page).map((item) => (
                  item.kind === "highlight" || item.kind === "area" ? (
                    <div key={item.id} className={item.kind === "highlight" ? "pdf-annotation-highlight" : "pdf-annotation-area"}
                      style={{ left: item.left + "%", top: item.top + "%", width: item.width + "%", height: item.height + "%" }}
                      title={item.kind === "highlight" ? "Highlight" : "Area"} />
                  ) : (
                    <button key={item.id} type="button" className={item.kind === "comment" ? "pdf-annotation-note" : "pdf-annotation-text"}
                      style={{ left: item.left + "%", top: item.top + "%" }} title="Click to remove annotation"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => { event.stopPropagation(); setAnnotations((current) => current.filter((entry) => entry.id !== item.id)); }}>
                      {item.kind === "comment" ? "● " : ""}{item.content}
                    </button>
                  )
                ))}
                {annotationDraft && (annotationDraft.kind === "highlight" || annotationDraft.kind === "area") && (
                  <div className={annotationDraft.kind === "highlight" ? "pdf-annotation-highlight is-draft" : "pdf-annotation-area is-draft"}
                    style={{ left: annotationDraft.left + "%", top: annotationDraft.top + "%", width: annotationDraft.width + "%", height: annotationDraft.height + "%"}}
                  />
                )}
                {annotationDraft && (annotationDraft.kind === "comment" || annotationDraft.kind === "text") && (
                  <form className="pdf-annotation-editor"
                    style={{ left: Math.min(annotationDraft.left, 58) + "%", top: Math.min(annotationDraft.top, 82) + "%" }}
                    onSubmit={saveTextAnnotation} onPointerDown={(event) => event.stopPropagation()}>
                    <input autoFocus value={annotationText} onChange={(event) => setAnnotationText(event.target.value)}
                      placeholder={annotationDraft.kind === "comment" ? "Write a comment…" : "Add text…"}
                      aria-label={annotationDraft.kind === "comment" ? "Comment text" : "Annotation text"} />
                    <button type="submit" disabled={!annotationText.trim()}>Add</button>
                    <button type="button" onClick={() => setAnnotationDraft(null)}>×</button>
                  </form>
                )}
              </div>
            </div>
            {pageLayout === "two" && page < pageCount && (
              <div className="pdf-page-frame" style={pdfDocument ? undefined : { width: 586 * scale, height: 766 * scale }}>
                {pdfDocument
                  ? <PdfPageCanvas pdfDocument={pdfDocument} pageNumber={page + 1} scale={scale} quality={renderQuality} blur={blurFilter} adapt={adaptToTheme} />
                  : <div className="pdf-paper" style={{ transform: "scale(" + scale + ")" }}><ArticlePage page={page + 1} /></div>}
              </div>
            )}
          </div>
        </div>
        {settingsOpen && (
          <aside className="pdf-settings-panel">
            <div className="pdf-panel-heading">Reader settings</div>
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
            <div className="pdf-property-value">{annotations.length} in this session</div>
          </aside>
        )}
      </main>

      <nav className="pdf-tool-rail" aria-label="PDF tools">
        <button className="pdf-tool-button pdf-more-button" aria-label="More document actions" title="More options" onClick={() => setMoreOpen((value) => !value)}>
          <Glyph icon={MoreVertical} size={20} />
        </button>
        {moreOpen && (
          <div className="pdf-more-menu pdf-more-menu--rail" role="menu" aria-label="PDF view settings">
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
              <button className={adaptToTheme ? "is-selected" : ""} aria-pressed={adaptToTheme} onClick={() => { setAdaptToTheme((value) => !value); setMoreOpen(false); }}><Glyph icon={Moon} size={21} /> Adapt to theme</button>
            </div>
            <div className="pdf-menu-divider" />
            <div className="pdf-menu-group">
              <button className={leftPanelOpen && panelMode === "toc" ? "is-selected" : ""} aria-pressed={leftPanelOpen && panelMode === "toc"} onClick={() => { setPanelMode("toc"); setLeftPanelOpen(true); setMoreOpen(false); }}><Glyph icon={List} size={21} /> Table of contents</button>
              <button className={leftPanelOpen && panelMode === "thumbnails" ? "is-selected" : ""} aria-pressed={leftPanelOpen && panelMode === "thumbnails"} onClick={() => { setPanelMode("thumbnails"); setLeftPanelOpen(true); setMoreOpen(false); }}><Glyph icon={Grid2X2} size={21} /> Thumbnails</button>
            </div>
            <div className="pdf-menu-divider" />
            <div className="pdf-menu-group">
              <button className={settingsOpen ? "is-selected" : ""} aria-pressed={settingsOpen} onClick={() => { setSettingsOpen((value) => !value); setMoreOpen(false); }}><Glyph icon={Settings} size={21} /> Settings</button>
            </div>
            <div className="pdf-menu-divider" />
            <div className="pdf-menu-group pdf-menu-actions">
              <button onClick={() => { fileInput.current?.click(); setMoreOpen(false); }}><Glyph icon={Upload} size={20} /> Open PDF…</button>
              <button onClick={() => { window.print(); setMoreOpen(false); }}><Glyph icon={Printer} size={20} /> Print</button>
              {loadedFile && <button disabled={isSavingFile} onClick={() => { void savePdfCopy(); setMoreOpen(false); }}><Glyph icon={Download} size={20} /> {isSavingFile ? "Saving…" : "Save a copy…"}</button>}
            </div>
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
