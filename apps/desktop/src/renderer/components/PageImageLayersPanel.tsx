import type { MouseEvent } from "react";
import type { NotePageImage } from "@kos/domain";
import type { PageImageAlignment, PageImageLayerAction } from "./page-image-layers";

interface PageImageLayersPanelProps {
  images: NotePageImage[];
  selectedImageIds: string[];
  activeImageId: string | null;
  onSelectionChange: (ids: string[], activeId: string | null) => void;
  onToggleHidden: (imageId: string) => void;
  onToggleLocked: (imageIds: string[]) => void;
  onGroup: (imageIds: string[]) => void;
  onUngroup: (imageIds: string[]) => void;
  onLayerAction: (imageId: string, action: PageImageLayerAction) => void;
  onAlign: (alignment: PageImageAlignment) => void;
  onRemove: (imageIds: string[]) => void;
  onClose: () => void;
}

const ALIGNMENTS: { value: PageImageAlignment; label: string }[] = [
  { value: "left", label: "Left" },
  { value: "center-horizontal", label: "Center horizontally" },
  { value: "right", label: "Right" },
  { value: "top", label: "Top" },
  { value: "center-vertical", label: "Center vertically" },
  { value: "bottom", label: "Bottom" },
];

export function PageImageLayersPanel({
  images,
  selectedImageIds,
  activeImageId,
  onSelectionChange,
  onToggleHidden,
  onToggleLocked,
  onGroup,
  onUngroup,
  onLayerAction,
  onAlign,
  onRemove,
  onClose,
}: PageImageLayersPanelProps) {
  const selected = images.filter((image) => selectedImageIds.includes(image.id));
  const selectedFree = selected.filter((image) => !image.banner);
  const selectedUnitCount = new Set(selectedFree.map((image) => image.groupId ?? image.id)).size;
  const allGrouped = selectedFree.length > 0 && selectedFree.every((image) => image.groupId)
    && new Set(selectedFree.map((image) => image.groupId)).size === 1;
  const anyLocked = selected.length > 0 && selected.some((image) => image.locked);
  const allHidden = selected.length > 0 && selected.every((image) => image.hidden);
  const canArrange = selectedFree.length > 0 && selectedFree.every((image) => !image.locked);
  const ordered = [...images].reverse();
  const orderedFree = [...images.filter((image) => !image.banner)].reverse();
  const layerUnits = orderedFree.filter((image, index) => !image.groupId || orderedFree.findIndex((candidate) => candidate.groupId === image.groupId) === index);
  const active = images.find((image) => image.id === activeImageId);
  const activeUnitKey = active?.groupId ? "group:" + active.groupId : active?.id;
  const activeIndex = activeUnitKey ? layerUnits.findIndex((image) => (image.groupId ? "group:" + image.groupId : image.id) === activeUnitKey) : -1;
  const activeUnitLocked = active?.groupId
    ? images.some((image) => image.groupId === active.groupId && image.locked)
    : Boolean(active?.locked);
  const canMoveForward = Boolean(active && !active.banner && !activeUnitLocked && activeIndex > 0);
  const canMoveBackward = Boolean(active && !active.banner && !activeUnitLocked && activeIndex >= 0 && activeIndex < layerUnits.length - 1);
  const canBringToFront = canMoveForward;
  const canSendToBack = canMoveBackward;

  const selectRow = (event: MouseEvent<HTMLButtonElement>, image: NotePageImage, index: number) => {
    const current = new Set(selectedImageIds);
    if (event.shiftKey && activeImageId) {
      const anchorIndex = ordered.findIndex((item) => item.id === activeImageId);
      const start = Math.min(anchorIndex < 0 ? index : anchorIndex, index);
      const end = Math.max(anchorIndex < 0 ? index : anchorIndex, index);
      const range = ordered.slice(start, end + 1).map((item) => item.id);
      onSelectionChange(Array.from(new Set([...selectedImageIds, ...range])), image.id);
      return;
    }
    if (event.metaKey || event.ctrlKey) {
      const unitIds = !image.banner && image.groupId
        ? ordered.filter((item) => !item.banner && item.groupId === image.groupId).map((item) => item.id)
        : [image.id];
      const isUnitSelected = unitIds.some((id) => current.has(id));
      for (const id of unitIds) {
        if (isUnitSelected) current.delete(id);
        else current.add(id);
      }
      onSelectionChange(Array.from(current), isUnitSelected ? Array.from(current).at(-1) ?? null : image.id);
      return;
    }
    onSelectionChange([image.id], image.id);
  };

  return (
    <aside id="page-image-layers-panel" className="page-image-layers" aria-label="Image layers">
      <header className="page-image-layers__header">
        <div>
          <span className="page-image-layers__eyebrow">CANVAS</span>
          <h2>Layers</h2>
          <p>{images.length} {images.length === 1 ? "image" : "images"}</p>
        </div>
        <button type="button" className="page-image-layers__close" onClick={onClose} aria-label="Close layers panel">×</button>
      </header>

      <div className="page-image-layers__selection">
        <span>{selected.length ? selected.length + " selected" : "Select layers"}</span>
        <div className="page-image-layers__selection-actions">
          <button type="button" disabled={!selected.length} title={allHidden ? "Show selected" : "Hide selected"} onClick={() => selected.forEach((image) => { if (Boolean(image.hidden) !== !allHidden) onToggleHidden(image.id); })}>{allHidden ? "Show" : "Hide"}</button>
          <button type="button" disabled={!selected.length} title={anyLocked ? "Unlock selected" : "Lock selected"} onClick={() => onToggleLocked(selected.map((image) => image.id))}>{anyLocked ? "Unlock" : "Lock"}</button>
        </div>
      </div>

      <div className="page-image-layers__arrange" aria-label="Layer arrangement">
        <button type="button" disabled={!canArrange || !active || !canBringToFront} onClick={() => active && onLayerAction(active.id, "bring-to-front")} title="Bring to front">Top</button>
        <button type="button" disabled={!canMoveForward} onClick={() => active && onLayerAction(active.id, "bring-forward")} title="Bring forward">↑</button>
        <button type="button" disabled={!canMoveBackward} onClick={() => active && onLayerAction(active.id, "send-backward")} title="Send backward">↓</button>
        <button type="button" disabled={!canArrange || !active || !canSendToBack} onClick={() => active && onLayerAction(active.id, "send-to-back")} title="Send to back">Bottom</button>
      </div>

      <div className="page-image-layers__list" role="listbox" aria-label="Image layer list" aria-multiselectable="true">
        {ordered.length === 0 && <p className="page-image-layers__empty">No images on this page.</p>}
        {ordered.map((image, index) => {
          const selectedRow = selectedImageIds.includes(image.id);
          return (
            <div className={["page-image-layer", selectedRow ? "is-selected" : "", image.hidden ? "is-hidden" : "", image.locked ? "is-locked" : ""].filter(Boolean).join(" ")} key={image.id}>
              <button
                type="button"
                role="option"
                aria-selected={selectedRow}
                className="page-image-layer__select"
                onClick={(event) => selectRow(event, image, index)}
                title={image.alt || "Untitled image"}
              >
                <span className="page-image-layer__thumbnail">
                  <img src={image.src} alt="" draggable={false} />
                </span>
                <span className="page-image-layer__details">
                  <span className="page-image-layer__name">{image.alt.trim() || "Untitled image"}</span>
                  <span className="page-image-layer__meta">
                    {image.banner ? (image.banner.layout === "horizontal" ? "Horizontal banner" : "Vertical banner") : image.groupId ? "Grouped image" : "Image"}
                    {image.locked ? " · Locked" : ""}
                    {image.hidden ? " · Hidden" : ""}
                  </span>
                </span>
              </button>
              <div className="page-image-layer__visibility">
                <button type="button" aria-label={image.hidden ? "Show image" : "Hide image"} title={image.hidden ? "Show image" : "Hide image"} onClick={() => onToggleHidden(image.id)}>{image.hidden ? "○" : "◉"}</button>
                <button type="button" aria-label={image.locked ? "Unlock image" : "Lock image"} title={image.locked ? "Unlock image" : "Lock image"} onClick={() => onToggleLocked([image.id])}>{image.locked ? "L" : "⌑"}</button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="page-image-layers__footer">
        <div className="page-image-layers__group-actions">
          <button type="button" disabled={selectedFree.length < (allGrouped ? 1 : 2) || selectedFree.some((image) => image.locked)} onClick={() => allGrouped ? onUngroup(selectedFree.map((image) => image.id)) : onGroup(selectedFree.map((image) => image.id))}>{allGrouped ? "Ungroup" : "Group"}</button>
          <button type="button" className="page-image-layers__delete" disabled={!selected.length || selected.every((image) => image.locked)} onClick={() => onRemove(selected.map((image) => image.id))}>Delete</button>
        </div>
        <label className="page-image-layers__align-label">
          Align selected
          <select disabled={selectedUnitCount < 2 || !canArrange} defaultValue="" onChange={(event) => {
            if (event.target.value) onAlign(event.target.value as PageImageAlignment);
            event.target.value = "";
          }}>
            <option value="" disabled>Choose alignment…</option>
            {ALIGNMENTS.map((alignment) => <option value={alignment.value} key={alignment.value}>{alignment.label}</option>)}
          </select>
        </label>
        <p className="page-image-layers__hint">Tip: Ctrl / ⌘-click or Shift-click to select multiple layers.</p>
      </div>
    </aside>
  );
}
