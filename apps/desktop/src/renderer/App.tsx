import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import type { NotePageImage } from "@kos/domain";
import { createUuidV7Generator, MAX_NOTE_PAGE_IMAGES } from "@kos/domain";
import { Breadcrumb } from "./components/Breadcrumb";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { PageImageElement } from "./components/PageImageElement";
import { preparePageImage } from "./components/preparePageImage";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";

const PAGE_IMAGE_DEFAULT_WIDTH = 480;
const newPageImageId = createUuidV7Generator({
  nowMs: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
});

export function App() {
  const { note, title, images, setTitle, setDoc, setImages } = useNote();
  const pageRef = useRef<HTMLDivElement>(null);
  const imagesRef = useRef<NotePageImage[]>([]);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [croppingImageId, setCroppingImageId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  imagesRef.current = images;

  if (!note) return null;

  const label = title.trim() === "" ? UNTITLED : title;

  const updateImage = (next: NotePageImage) => {
    const updated = imagesRef.current.map((image) => image.id === next.id ? next : image);
    imagesRef.current = updated;
    setImages(updated);
  };

  const removeImage = (id: string) => {
    const updated = imagesRef.current.filter((image) => image.id !== id);
    imagesRef.current = updated;
    setImages(updated);
    if (selectedImageId === id) setSelectedImageId(null);
    if (croppingImageId === id) setCroppingImageId(null);
  };

  const importDroppedFiles = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    setImageError(null);

    const files = Array.from(event.dataTransfer.files);
    if (files.length === 0) return;

    const page = pageRef.current;
    if (!page) return;
    const pageRect = page.getBoundingClientRect();
    const dropX = event.clientX - pageRect.left;
    const dropY = event.clientY - pageRect.top;

    try {
      const prepared = await Promise.all(files.map(preparePageImage));
      const current = imagesRef.current;
      if (current.length + prepared.length > MAX_NOTE_PAGE_IMAGES) {
        throw new Error("A note can contain up to " + MAX_NOTE_PAGE_IMAGES + " page images.");
      }

      const added = prepared.map((item, index): NotePageImage => {
        const ratio = item.naturalHeight / Math.max(1, item.naturalWidth);
        const availablePageWidth = Math.max(32, page.clientWidth || PAGE_IMAGE_DEFAULT_WIDTH);
        let width = Math.min(PAGE_IMAGE_DEFAULT_WIDTH, availablePageWidth);
        let height = width * ratio;
        if (height > 8192) {
          height = 8192;
          width = height / ratio;
        }

        return {
          id: newPageImageId(),
          src: item.src,
          alt: item.alt,
          x: Math.min(
            Math.max(0, page.clientWidth - width),
            Math.max(0, dropX - width / 2 + index * 24),
          ),
          // The page is vertically scrollable: keep the drop position and
          // let its content height grow, rather than snapping tall images up.
          y: Math.max(0, dropY - height / 2 + index * 24),
          width: Math.round(width),
          height: Math.round(height),
        };
      });

      const next = [...current, ...added];
      imagesRef.current = next;
      setImages(next);
      setSelectedImageId(added[0]?.id ?? null);
      setCroppingImageId(null);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : "Could not import this image.");
    }
  };

  const handlePageDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragActive(true);
  };

  const handlePageKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, [contenteditable='true']")) return;

    if (event.key === "Escape") {
      if (croppingImageId) setCroppingImageId(null);
      else setSelectedImageId(null);
    } else if ((event.key === "Delete" || event.key === "Backspace") && selectedImageId) {
      event.preventDefault();
      removeImage(selectedImageId);
    }
  };

  return (
    <div className="app">
      <SidebarToggle />
      <TabStrip noteLabel={label} otherTabs={DESIGN_FIXTURE.otherTabs} />
      <RightSidebarToggle />

      <div className="line line--v-left" />
      <div className="line line--v-right" />
      <div className="line line--h" />

      <LeftRail />
      <main className="main">
        <Breadcrumb folderName={DESIGN_FIXTURE.folderName} title={label} />
        <div
          className={"page" + (dragActive ? " page--drag-active" : "")}
          ref={pageRef}
          data-page-image-count={images.length}
          style={{ minHeight: Math.max(640, ...images.map((image) => image.y + image.height + 140)) }}
          aria-label="Note page. Drop image files here to add them."
          onDragEnter={handlePageDragOver}
          onDragOver={handlePageDragOver}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragActive(false);
          }}
          onDrop={importDroppedFiles}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedImageId(null);
              setCroppingImageId(null);
            }
          }}
          onKeyDown={handlePageKeyDown}
        >
          {images.map((image) => (
            <PageImageElement
              key={image.id}
              image={image}
              selected={selectedImageId === image.id}
              cropping={croppingImageId === image.id}
              onSelect={() => setSelectedImageId(image.id)}
              onChange={updateImage}
              onCropToggle={() => setCroppingImageId((current) => current === image.id ? null : image.id)}
              onRemove={() => removeImage(image.id)}
            />
          ))}

          {imageError && (
            <p className="page-image-error" role="alert">
              {imageError}
              <button type="button" aria-label="Dismiss image error" onClick={() => setImageError(null)}>
                ×
              </button>
            </p>
          )}

          <article className="note">
            <div className="note-content">
              <NoteHeader
                title={title}
                images={images}
                pageRef={pageRef}
                onTitleChange={setTitle}
                folderNoteLabel={DESIGN_FIXTURE.folderNoteLabel}
                tagLabel={DESIGN_FIXTURE.tagLabel}
              />
              <NoteEditor
                key={note.id}
                initialDoc={note.doc}
                images={images}
                pageRef={pageRef}
                layoutVersion={title}
                onChange={setDoc}
              />
            </div>
          </article>
        </div>
      </main>
      <RightRail />
    </div>
  );
}
