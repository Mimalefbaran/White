import { useRef, useState, type ChangeEvent } from "react";
import type { NoteBanner, NoteBannerLayout } from "@kos/domain";
import { ChevronDown, FolderClosed, ImagePlus, Plus, Smile, Tag } from "lucide-react";
import { Glyph } from "./Glyph";
import { BannerRepositionDialog } from "./BannerRepositionDialog";

interface NoteHeaderProps {
  title: string;
  onTitleChange: (title: string) => void;
  folderNoteLabel: string;
  tagLabel: string;
  banner: NoteBanner | null;
  onBannerSelect: (banner: NoteBanner) => void;
  onBannerReposition: (banner: NoteBanner) => void;
  onBannerPreview: (banner: NoteBanner | null) => void;
  onCustomizeModeChange: (enabled: boolean) => void;
}

const MAX_PROCESSED_IMAGE_LENGTH = 3_800_000;
const WEBP_QUALITY_STEPS = [0.84, 0.76, 0.68] as const;
const MAX_ENCODE_ATTEMPTS = 15;
const SUPPORTED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);

async function prepareBanner(file: File, layout: NoteBannerLayout, side: NonNullable<NoteBanner["side"]>): Promise<NoteBanner> {
  if (!SUPPORTED_IMAGE_TYPES.has(file.type)) {
    throw new Error("Choose a PNG, JPEG, WebP, GIF or AVIF image.");
  }

  // Do not reject large source files up front. Decode them and let the local
  // WebP pipeline reduce dimensions and quality to the persisted-size limit.
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This image could not be decoded. Try exporting it as PNG, JPEG or WebP.");
  }

  try {
    let scale = Math.min(1, 2048 / bitmap.width, 1600 / bitmap.height);
    const canvas = document.createElement("canvas");

    for (let attempt = 0; attempt < MAX_ENCODE_ATTEMPTS; attempt += 1) {
      // Try several quality levels at each size before reducing dimensions.
      // This preserves detail for ordinary images while still handling very
      // large or high-detail originals without a source-file-size threshold.
      if (attempt > 0 && attempt % WEBP_QUALITY_STEPS.length === 0) {
        scale *= 0.82;
      }

      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare the banner image.");
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const quality = WEBP_QUALITY_STEPS[attempt % WEBP_QUALITY_STEPS.length] ?? 0.68;
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => result ? resolve(result) : reject(new Error("Could not encode the banner image.")),
          "image/webp",
          quality,
        );
      });

      if (blob.size > 0) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error("Could not read the prepared image."));
          reader.onload = () => typeof reader.result === "string"
            ? resolve(reader.result)
            : reject(new Error("Could not read the prepared image."));
          reader.readAsDataURL(blob);
        });

        if (dataUrl.length <= MAX_PROCESSED_IMAGE_LENGTH) {
          return { layout, side, src: dataUrl, alt: file.name.slice(0, 255) };
        }
      }
    }

    throw new Error("The image could not be compressed enough for a banner. Try a smaller or less detailed image.");
  } finally {
    bitmap.close();
  }
}

/** Note title, properties and banner actions. */
export function NoteHeader({
  title,
  onTitleChange,
  folderNoteLabel,
  tagLabel,
  banner,
  onBannerSelect,
  onBannerReposition,
  onBannerPreview,
  onCustomizeModeChange,
}: NoteHeaderProps) {
  const bannerActionLabel = banner ? "Customize Banner" : "Add Banner";
  const fileInput = useRef<HTMLInputElement>(null);
  const pendingLayout = useRef<NoteBannerLayout>("horizontal");
  const pendingSide = useRef<NonNullable<NoteBanner["side"]>>("left");
  const [menuOpen, setMenuOpen] = useState(false);
  const [repositionOpen, setRepositionOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const chooseLayout = (layout: NoteBannerLayout, side: NonNullable<NoteBanner["side"]> = "left") => {
    pendingLayout.current = layout;
    pendingSide.current = side;
    setMenuOpen(false);
    onCustomizeModeChange(false);
    setBannerError(null);
    fileInput.current?.click();
  };

  const changeBanner = () => {
    if (!banner) return;
    chooseLayout(banner.layout, banner.side ?? "left");
  };

  const openReposition = () => {
    setMenuOpen(false);
    onCustomizeModeChange(false);
    setRepositionOpen(true);
  };

  const handleImageChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    void prepareBanner(file, pendingLayout.current, pendingSide.current)
      .then(onBannerSelect)
      .catch((error: unknown) => {
        setBannerError(error instanceof Error ? error.message : "Could not prepare the banner image.");
      });
  };

  return (
    <header className="note-header">
      <div className="note-header__actions">
        <button type="button" className="note-action">
          <Glyph icon={Smile} size={12} stroke={1} />
          <span>Add Icon</span>
        </button>
        <div className="note-banner-picker">
          <button
            type="button"
            className="note-action"
            aria-label={bannerActionLabel}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => {
              const nextOpen = !menuOpen;
              setMenuOpen(nextOpen);
              onCustomizeModeChange(nextOpen);
            }}
          >
            <Glyph icon={ImagePlus} size={12} stroke={1} />
            <span>{bannerActionLabel}</span>
          </button>
          {menuOpen && (
            <div className="note-banner-menu" role="menu" aria-label="Customize banner">
              {banner ? (
                <>
                  <button type="button" role="menuitem" data-banner-action="change" onClick={changeBanner}>
                    Change Banner
                  </button>
                  <button type="button" role="menuitem" data-banner-action="reposition" onClick={openReposition}>
                    Reposition Banner
                  </button>
                </>
              ) : (
                <>
                  <button type="button" role="menuitem" data-banner-layout="horizontal" onClick={() => chooseLayout("horizontal")}>
                    Horizontal Banner
                  </button>
                  <button type="button" role="menuitem" data-banner-layout="vertical" onClick={() => chooseLayout("vertical")}>
                    Vertical Banner
                  </button>
                </>
              )}
            </div>
          )}
          <input
            ref={fileInput}
            className="note-banner-file"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
            aria-label="Choose banner image"
            onChange={handleImageChange}
          />
        </div>
      </div>
      {bannerError && <p className="note-banner-error" role="alert">{bannerError}</p>}

      <input
        className="note-title"
        value={title}
        onChange={(e) => onTitleChange(e.target.value)}
        maxLength={1000}
        spellCheck={false}
        dir="auto"
        aria-label="Title"
      />

      <div className="properties">
        <button type="button" className="properties__toggle" aria-label="Toggle properties">
          <Glyph icon={ChevronDown} size={10} stroke={1.5} />
        </button>
        <div className="chip chip--strong">
          <Glyph icon={FolderClosed} size={10} stroke={1} />
          <span>{folderNoteLabel}</span>
        </div>
        <div className="chip chip--muted">
          <Glyph icon={Tag} size={10} stroke={1} />
          <span>{tagLabel}</span>
        </div>
      </div>

      <button type="button" className="new-property">
        <Glyph icon={Plus} size={10} stroke={1} />
        <span>New Property</span>
      </button>

      {repositionOpen && banner && (
        <BannerRepositionDialog
          banner={banner}
          onPreview={onBannerPreview}
          onCancel={() => { onBannerPreview(null); setRepositionOpen(false); }}
          onSave={(updated) => {
            onBannerReposition(updated);
            onBannerPreview(null);
            setRepositionOpen(false);
          }}
        />
      )}
    </header>
  );
}
