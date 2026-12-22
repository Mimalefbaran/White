import { useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { NotePageImage } from "@kos/domain";
import { createUuidV7Generator, MAX_NOTE_PAGE_IMAGES } from "@kos/domain";
import { Breadcrumb } from "./components/Breadcrumb";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { PageImageElement } from "./components/PageImageElement";
import { alignPageImages, expandPageImageSelection, getPageImageLayerPosition, normalizePageImageGroups, reorderPageImageLayers, setPageImageGroup, type PageImageAlignment, type PageImageLayerAction } from "./components/page-image-layers";
import { PageImageLayersPanel } from "./components/PageImageLayersPanel";
import { preparePageImage } from "./components/preparePageImage";
import {
  getPageImageSnapZone,
  snapPageImageToZone,
  type PageImageSnapBounds,
  type PageImageSnapZone,
} from "./components/page-image-snap";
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
  const imageClipboardRef = useRef<NotePageImage | null>(null);
  const [hasCopiedImage, setHasCopiedImage] = useState(false);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [selectedImageIds, setSelectedImageIds] = useState<string[]>([]);
  const [layersOpen, setLayersOpen] = useState(false);
  const [croppingImageId, setCroppingImageId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [draggingPageImageId, setDraggingPageImageId] = useState<string | null>(null);
  const [activeSnapZone, setActiveSnapZone] = useState<PageImageSnapZone | null>(null);
  const [snapOverlayBounds, setSnapOverlayBounds] = useState<PageImageSnapBounds | null>(null);
  imagesRef.current = images;

  const bannerImage = images.find((image) => image.banner && !image.hidden);
  const bannerLayout = bannerImage?.banner?.layout;
  const bannerSide = bannerImage?.banner?.side ?? "left";
  const allPageContentImages = images.filter((image) => !image.banner);
  const pageContentImages = allPageContentImages.filter((image) => !image.hidden);
  const pageImageLayerIndices = new Map(
    allPageContentImages.map((image, index) => [image.id, index] as const),
  );
  const pageImageLayerPositions = new Map(
    allPageContentImages.map((image) => [image.id, getPageImageLayerPosition(images, image.id)] as const),
  );
  const mainBannerClass = bannerLayout === "vertical"
    ? " main--banner-vertical" + (bannerSide === "right" ? " main--banner-right" : "")
    : bannerLayout === "horizontal"
      ? " main--banner-horizontal"
      : "";
  const noteBannerClass = bannerLayout ? " note--banner-" + bannerLayout : "";
  const mainBannerStyle = bannerLayout === "vertical" && bannerImage
    ? { "--note-banner-vertical-width": bannerImage.width + "px" } as CSSProperties
    : undefined;

  if (!note) return null;

  const label = title.trim() === "" ? UNTITLED : title;

  const updateImage = (next: NotePageImage) => {
    const current = imagesRef.current.find((image) => image.id === next.id);
    const sameCrop = current && (
      (current.crop?.x ?? 50) === (next.crop?.x ?? 50) &&
      (current.crop?.y ?? 50) === (next.crop?.y ?? 50) &&
      (current.crop?.zoom ?? 1) === (next.crop?.zoom ?? 1)
    );
    const dx = current ? next.x - current.x : 0;
    const dy = current ? next.y - current.y : 0;
    const movingIds = current && selectedImageIds.includes(next.id)
      ? expandPageImageSelection(imagesRef.current, selectedImageIds)
      : current ? expandPageImageSelection(imagesRef.current, [next.id]) : [];
    const isPositionOnlyChange = Boolean(
      current && !current.banner && !next.banner && sameCrop &&
      current.width === next.width && current.height === next.height &&
      (dx !== 0 || dy !== 0) && movingIds.length > 1
    );
    const movingSet = new Set(movingIds);
    const updated = imagesRef.current.map((image) => {
      if (image.id === next.id) return next;
      if (isPositionOnlyChange && movingSet.has(image.id) && !image.locked && !image.banner) {
        return { ...image, x: image.x + dx, y: image.y + dy };
      }
      return image;
    });
    imagesRef.current = updated;
    setImages(updated);
  };

  const selectImage = (id: string, includeGroup = true) => {
    const ids = includeGroup
      ? expandPageImageSelection(imagesRef.current, [id])
      : [id];
    setSelectedImageId(id);
    setSelectedImageIds(ids);
  };

  const handleCanvasImageSelect = (id: string) => {
    if (selectedImageIds.includes(id)) setSelectedImageId(id);
    else selectImage(id);
  };

  const selectImageSet = (ids: string[], activeId: string | null) => {
    const expanded = expandPageImageSelection(imagesRef.current, ids);
    setSelectedImageIds(expanded);
    setSelectedImageId(activeId && expanded.includes(activeId) ? activeId : expanded.at(-1) ?? null);
    setCroppingImageId(null);
  };

  const removeImages = (ids: string[]) => {
    const expanded = expandPageImageSelection(imagesRef.current, ids);
    const removable = new Set(
      imagesRef.current.filter((image) => expanded.includes(image.id) && !image.locked).map((image) => image.id),
    );
    if (removable.size === 0) return;
    const lockedGroups = new Set(
      imagesRef.current.filter((image) => image.locked && image.groupId).map((image) => image.groupId!),
    );
    for (const image of imagesRef.current) {
      if (image.groupId && lockedGroups.has(image.groupId)) removable.delete(image.id);
    }
    const updated = normalizePageImageGroups(imagesRef.current.filter((image) => !removable.has(image.id)));
    imagesRef.current = updated;
    setImages(updated);
    const remainingSelection = selectedImageIds.filter((id) => !removable.has(id));
    setSelectedImageIds(remainingSelection);
    if (selectedImageId && removable.has(selectedImageId)) {
      setSelectedImageId(remainingSelection.at(-1) ?? null);
    }
    if (croppingImageId && removable.has(croppingImageId)) setCroppingImageId(null);
  };

  const removeImage = (id: string) => removeImages([id]);

  const toggleImageHidden = (id: string) => {
    const updated = imagesRef.current.map((image) => image.id === id ? { ...image, hidden: !image.hidden } : image);
    imagesRef.current = updated;
    setImages(updated);
  };

  const toggleImagesLocked = (ids: string[]) => {
    const expanded = expandPageImageSelection(imagesRef.current, ids);
    const targets = imagesRef.current.filter((image) => expanded.includes(image.id));
    if (targets.length === 0) return;
    const nextLocked = !targets.some((image) => image.locked);
    const updated = imagesRef.current.map((image) => expanded.includes(image.id)
      ? { ...image, locked: nextLocked }
      : image);
    imagesRef.current = updated;
    setImages(updated);
    if (nextLocked && croppingImageId && expanded.includes(croppingImageId)) setCroppingImageId(null);
  };

  const groupImages = (ids: string[]) => {
    const groupable = imagesRef.current.filter((image) => ids.includes(image.id) && !image.banner && !image.locked);
    if (groupable.length < 2) return;
    const next = setPageImageGroup(imagesRef.current, groupable.map((image) => image.id), newPageImageId());
    imagesRef.current = next;
    setImages(next);
    selectImageSet(groupable.map((image) => image.id), selectedImageId);
  };

  const ungroupImages = (ids: string[]) => {
    const expanded = expandPageImageSelection(imagesRef.current, ids);
    const next = setPageImageGroup(imagesRef.current, expanded);
    imagesRef.current = next;
    setImages(next);
    setSelectedImageIds(expanded);
  };

  const alignSelectedImages = (alignment: PageImageAlignment) => {
    const next = alignPageImages(imagesRef.current, selectedImageIds, alignment);
    if (next === imagesRef.current) return;
    imagesRef.current = next;
    setImages(next);
  };

  const makeFloatingImage = (image: NotePageImage, offset = 24): NotePageImage => {
    if (!image.banner) return image;
    const scale = Math.min(1, 320 / image.width, 240 / image.height);
    const width = Math.max(32, Math.round(image.width * scale));
    const height = Math.max(32, Math.round(image.height * scale));
    const pageWidth = pageRef.current?.clientWidth ?? width;
    const { groupId: _groupId, ...floatingImage } = image;
    return {
      ...floatingImage,
      banner: undefined,
      x: image.banner.layout === "vertical" && image.banner.side === "right"
        ? Math.max(0, pageWidth - width - offset)
        : offset,
      y: offset,
      width,
      height,
    };
  };

  const setImageBanner = (
    imageId: string,
    banner: NotePageImage["banner"] | null,
  ) => {
    const page = pageRef.current;
    const main = page?.closest<HTMLElement>(".main");
    const current = imagesRef.current.find((image) => image.id === imageId);
    if (!page || !main || !current) return;

    let target = banner === null
      ? makeFloatingImage(current)
      : snapPageImageToZone(
          current,
          banner.layout === "horizontal"
            ? "horizontal"
            : banner.side === "right" ? "vertical-right" : "vertical-left",
          main.clientWidth,
          main.clientHeight,
          window.innerWidth,
        );
    if (banner) {
      const { groupId: _groupId, ...bannerImage } = target;
      target = bannerImage;
    }

    const updated = normalizePageImageGroups(imagesRef.current.map((image) => {
      if (image.id === imageId) return target;
      return image.banner ? makeFloatingImage(image, 48) : image;
    }));
    imagesRef.current = updated;
    setImages(updated);
    selectImage(imageId);
    setCroppingImageId(null);
  };

  const copyImage = (imageId: string) => {
    const source = imagesRef.current.find((image) => image.id === imageId);
    if (!source) return;
    imageClipboardRef.current = {
      ...source,
      crop: source.crop ? { ...source.crop } : undefined,
    };
    setHasCopiedImage(true);
  };

  const pasteImage = (anchorImageId?: string) => {
    const page = pageRef.current;
    const copied = imageClipboardRef.current;
    if (!page || !copied) return;
    if (imagesRef.current.length >= MAX_NOTE_PAGE_IMAGES) {
      setImageError("A note can contain up to " + MAX_NOTE_PAGE_IMAGES + " page images.");
      return;
    }

    const floating = makeFloatingImage(copied);
    const { groupId: _groupId, ...independentCopy } = floating;
    const anchorSource = anchorImageId
      ? imagesRef.current.find((image) => image.id === anchorImageId)
      : undefined;
    const anchor = anchorSource ? makeFloatingImage(anchorSource) : floating;
    const duplicate: NotePageImage = {
      ...independentCopy,
      id: newPageImageId(),
      x: Math.max(0, Math.min(
        Math.max(0, page.clientWidth - floating.width),
        anchor.x + 24,
      )),
      y: Math.min(50_000, Math.max(0, anchor.y + 24)),
      banner: undefined,
      crop: floating.crop ? { ...floating.crop } : undefined,
    };
    const updated = [...imagesRef.current, duplicate];
    imagesRef.current = updated;
    setImages(updated);
    selectImage(duplicate.id, false);
    setCroppingImageId(null);
  };

  const duplicateImage = (imageId: string) => {
    copyImage(imageId);
    pasteImage(imageId);
  };

  const changeImageLayer = (imageId: string, action: PageImageLayerAction) => {
    const next = reorderPageImageLayers(imagesRef.current, imageId, action);
    if (next === imagesRef.current) return;
    imagesRef.current = next;
    setImages(next);
    setSelectedImageId(imageId);
  };

  const readSnapBounds = (): PageImageSnapBounds | null => {
    const main = pageRef.current?.closest<HTMLElement>(".main");
    if (!main) return null;
    const rect = main.getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  };

  const beginPageImageMove = (imageId: string) => {
    setDraggingPageImageId(imageId);
    setActiveSnapZone(null);
    setSnapOverlayBounds(readSnapBounds());
  };

  const updatePageImageSnapTarget = (_imageId: string, clientX: number, clientY: number) => {
    const bounds = readSnapBounds();
    setActiveSnapZone(bounds ? getPageImageSnapZone(clientX, clientY, bounds) : null);
  };

  const finishPageImageMove = (imageId: string, clientX: number, clientY: number) => {
    const page = pageRef.current;
    const main = page?.closest<HTMLElement>(".main");
    const bounds = readSnapBounds();
    const zone = bounds ? getPageImageSnapZone(clientX, clientY, bounds) : null;
    const currentImage = imagesRef.current.find((image) => image.id === imageId);

    if (page && main && zone && currentImage) {
      const snappedBanner = snapPageImageToZone(
        currentImage,
        zone,
        main.clientWidth,
        main.clientHeight,
        window.innerWidth,
      );
      const { groupId: _groupId, ...nextBanner } = snappedBanner;
      const updated = normalizePageImageGroups(imagesRef.current.map((image) => {
        if (image.id === imageId) return nextBanner;
        if (!image.banner) return image;
        const scale = Math.min(1, 320 / image.width, 240 / image.height);
        return {
          ...image,
          banner: undefined,
          x: 24,
          y: 24,
          width: Math.max(32, Math.round(image.width * scale)),
          height: Math.max(32, Math.round(image.height * scale)),
        };
      }));
      imagesRef.current = updated;
      setImages(updated);
      selectImage(imageId);
    }

    setDraggingPageImageId(null);
    setActiveSnapZone(null);
    setSnapOverlayBounds(null);
  };

  const cancelPageImageMove = () => {
    setDraggingPageImageId(null);
    setActiveSnapZone(null);
    setSnapOverlayBounds(null);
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
      if (added[0]) selectImage(added[0].id, false);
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

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c" && selectedImageId) {
      event.preventDefault();
      copyImage(selectedImageId);
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") {
      event.preventDefault();
      if (hasCopiedImage) pasteImage(selectedImageId ?? undefined);
    } else if (event.key === "Escape") {
      if (croppingImageId) setCroppingImageId(null);
      else {
        setSelectedImageId(null);
        setSelectedImageIds([]);
      }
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
      <main className={"main" + mainBannerClass} style={mainBannerStyle}>
        <Breadcrumb folderName={DESIGN_FIXTURE.folderName} title={label} />
        <div
          className={"page" + (dragActive ? " page--drag-active" : "")}
          ref={pageRef}
          data-page-image-count={images.length}
          style={{
            minHeight: Math.max(
              640,
              ...pageContentImages.map((image) => image.y + image.height + 140),
            ),
          }}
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
              setSelectedImageIds([]);
              setCroppingImageId(null);
            }
          }}
          onKeyDown={handlePageKeyDown}
        >
          {images.filter((image) => !image.hidden).map((image) => (
            <PageImageElement
              key={image.id}
              image={image}
              selected={selectedImageId === image.id}
              multiSelected={selectedImageIds.includes(image.id) && selectedImageId !== image.id}
              cropping={croppingImageId === image.id}
              layerIndex={pageImageLayerIndices.get(image.id) ?? 0}
              layerCount={allPageContentImages.length}
              layerUnitIndex={pageImageLayerPositions.get(image.id)?.index}
              layerUnitCount={pageImageLayerPositions.get(image.id)?.count}
              layerUnitLocked={pageImageLayerPositions.get(image.id)?.locked}
              canPaste={hasCopiedImage}
              onSelect={() => handleCanvasImageSelect(image.id)}
              onChange={updateImage}
              onCropToggle={() => setCroppingImageId((current) => current === image.id ? null : image.id)}
              onRemove={() => removeImage(image.id)}
              onDuplicate={() => duplicateImage(image.id)}
              onBannerAction={(banner) => setImageBanner(image.id, banner)}
              onLayerAction={(action) => changeImageLayer(image.id, action)}
              onCopy={() => copyImage(image.id)}
              onPaste={() => pasteImage(image.id)}
              onMoveStart={beginPageImageMove}
              onMovePosition={updatePageImageSnapTarget}
              onMoveEnd={finishPageImageMove}
              onMoveCancel={cancelPageImageMove}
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

          <article className={"note" + noteBannerClass}>
            <div className="note-content">
              <NoteHeader
                title={title}
                images={pageContentImages}
                pageRef={pageRef}
                onTitleChange={setTitle}
                folderNoteLabel={DESIGN_FIXTURE.folderNoteLabel}
                tagLabel={DESIGN_FIXTURE.tagLabel}
              />
              <NoteEditor
                key={note.id}
                initialDoc={note.doc}
                images={pageContentImages}
                pageRef={pageRef}
                layoutVersion={title}
                onChange={setDoc}
              />
            </div>
          </article>
        </div>
      </main>
      {draggingPageImageId && snapOverlayBounds && createPortal(
        <div
          className="page-image-snap-overlay"
          style={{
            left: snapOverlayBounds.left,
            top: snapOverlayBounds.top,
            width: snapOverlayBounds.width,
            height: snapOverlayBounds.height,
          }}
          aria-hidden="true"
        >
          <div className={[
            "page-image-snap-zone",
            "page-image-snap-zone--vertical-left",
            activeSnapZone === "vertical-left" ? "is-active" : "",
          ].filter(Boolean).join(" ")}>
            <span>VERTICAL</span>
          </div>
          <div className={[
            "page-image-snap-zone",
            "page-image-snap-zone--horizontal",
            activeSnapZone === "horizontal" ? "is-active" : "",
          ].filter(Boolean).join(" ")}>
            <span>HORIZONTAL</span>
          </div>
          <div className={[
            "page-image-snap-zone",
            "page-image-snap-zone--vertical-right",
            activeSnapZone === "vertical-right" ? "is-active" : "",
          ].filter(Boolean).join(" ")}>
            <span>VERTICAL</span>
          </div>
        </div>,
        document.body,
      )}
      <button
        type="button"
        className="page-image-layers-toggle"
        aria-expanded={layersOpen}
        aria-controls="page-image-layers-panel"
        onClick={() => setLayersOpen((open) => !open)}
      >
        Layers <span>{images.length}</span>
      </button>
      {layersOpen && (
        <PageImageLayersPanel
          images={images}
          selectedImageIds={selectedImageIds}
          activeImageId={selectedImageId}
          onSelectionChange={selectImageSet}
          onToggleHidden={toggleImageHidden}
          onToggleLocked={toggleImagesLocked}
          onGroup={groupImages}
          onUngroup={ungroupImages}
          onLayerAction={changeImageLayer}
          onAlign={alignSelectedImages}
          onRemove={removeImages}
          onClose={() => setLayersOpen(false)}
        />
      )}
      <RightRail />
    </div>
  );
}
