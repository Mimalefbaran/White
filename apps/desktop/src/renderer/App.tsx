import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { NoteBanner } from "@kos/domain";
import {
  NOTE_BANNER_MAX_HORIZONTAL_HEIGHT,
  NOTE_BANNER_MAX_VERTICAL_WIDTH,
  NOTE_BANNER_MIN_HORIZONTAL_HEIGHT,
  NOTE_BANNER_MIN_VERTICAL_WIDTH,
} from "@kos/domain";
import { X } from "lucide-react";
import { Breadcrumb } from "./components/Breadcrumb";
import { BannerFrameImage } from "./components/BannerFrameImage";
import { Glyph } from "./components/Glyph";
import { NoteEditor } from "./components/NoteEditor";
import { NoteHeader } from "./components/NoteHeader";
import { LeftRail, RightRail } from "./components/Rails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";

const DEFAULT_HORIZONTAL_HEIGHT = 250;
const RESIZE_KEY_STEP = 8;
const RESIZE_KEY_LARGE_STEP = 32;

interface BannerResizeState {
  pointerId: number;
  layout: NoteBanner["layout"];
  side: NonNullable<NoteBanner["side"]>;
  startCoordinate: number;
  startSize: number;
  banner: NoteBanner;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function defaultVerticalBannerWidth(): number {
  if (window.innerWidth <= 560) return 120;
  if (window.innerWidth <= 900) return Math.min(200, Math.max(160, window.innerWidth * 0.22));
  return 233;
}

function bannerSize(banner: NoteBanner): number {
  return banner.layout === "horizontal"
    ? banner.height ?? DEFAULT_HORIZONTAL_HEIGHT
    : banner.width ?? defaultVerticalBannerWidth();
}

function bannerSizeLimits(layout: NoteBanner["layout"]): { min: number; max: number } {
  if (layout === "horizontal") {
    return {
      min: NOTE_BANNER_MIN_HORIZONTAL_HEIGHT,
      max: Math.max(
        NOTE_BANNER_MIN_HORIZONTAL_HEIGHT,
        Math.min(NOTE_BANNER_MAX_HORIZONTAL_HEIGHT, window.innerHeight - 120),
      ),
    };
  }

  return {
    min: NOTE_BANNER_MIN_VERTICAL_WIDTH,
    max: Math.max(
      NOTE_BANNER_MIN_VERTICAL_WIDTH,
      Math.min(NOTE_BANNER_MAX_VERTICAL_WIDTH, window.innerWidth - 560),
    ),
  };
}

export function App() {
  const { note, title, banner, setTitle, setDoc, setBanner } = useNote();
  const [bannerPreview, setBannerPreview] = useState<typeof banner>(null);
  const [bannerCustomizeMode, setBannerCustomizeMode] = useState(false);
  const [bannerResizing, setBannerResizing] = useState(false);
  const [bannerResizePreview, setBannerResizePreview] = useState<number | null>(null);
  const bannerResizeRef = useRef<BannerResizeState | null>(null);
  const bannerResizeValueRef = useRef<number | null>(null);

  if (!note) return null;

  const baseDisplayedBanner = bannerPreview ?? banner;
  const displayedBanner = baseDisplayedBanner && bannerResizePreview !== null
    ? baseDisplayedBanner.layout === "horizontal"
      ? { ...baseDisplayedBanner, height: bannerResizePreview }
      : { ...baseDisplayedBanner, width: bannerResizePreview }
    : baseDisplayedBanner;

  const label = title.trim() === "" ? UNTITLED : title;
  const mainBannerClass = displayedBanner
    ? " main--banner-" + displayedBanner.layout + (displayedBanner.layout === "vertical" && displayedBanner.side === "right" ? " main--banner-right" : "")
    : "";
  const noteBannerClass = displayedBanner ? " note--banner-" + displayedBanner.layout : "";
  const mainStyle = {
    ...(displayedBanner?.height === undefined
      ? {}
      : { "--note-banner-horizontal-height": displayedBanner.height + "px" }),
    ...(displayedBanner?.width === undefined
      ? {}
      : { "--note-banner-vertical-width": displayedBanner.width + "px" }),
  } as CSSProperties;

  const removeBannerButton = (
    <button
      type="button"
      className="note-banner__remove"
      aria-label="Remove banner"
      title="Remove banner"
      onClick={() => {
        setBanner(null);
        setBannerCustomizeMode(false);
      }}
    >
      <Glyph icon={X} size={16} stroke={1.5} />
    </button>
  );

  const onBannerResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!bannerCustomizeMode || !banner || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const size = bannerSize(banner);
    bannerResizeRef.current = {
      pointerId: event.pointerId,
      layout: banner.layout,
      side: banner.side ?? "left",
      startCoordinate: banner.layout === "horizontal" ? event.clientY : event.clientX,
      startSize: size,
      banner,
    };
    bannerResizeValueRef.current = size;
    event.currentTarget.setPointerCapture(event.pointerId);
    setBannerResizePreview(size);
    setBannerResizing(true);
  };

  const onBannerResizePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = bannerResizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const pointerDelta = drag.layout === "horizontal"
      ? event.clientY - drag.startCoordinate
      : drag.side === "right"
        ? drag.startCoordinate - event.clientX
        : event.clientX - drag.startCoordinate;
    const limits = bannerSizeLimits(drag.layout);
    const nextSize = Math.round(clamp(drag.startSize + pointerDelta, limits.min, limits.max));
    bannerResizeValueRef.current = nextSize;
    setBannerResizePreview(nextSize);
  };

  const finishBannerResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = bannerResizeRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const size = bannerResizeValueRef.current ?? drag.startSize;
    bannerResizeRef.current = null;
    bannerResizeValueRef.current = null;
    setBanner(drag.layout === "horizontal"
      ? { ...drag.banner, height: size }
      : { ...drag.banner, width: size });
    setBannerResizePreview(null);
    setBannerResizing(false);
  };

  const cancelBannerResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (bannerResizeRef.current?.pointerId !== event.pointerId) return;
    bannerResizeRef.current = null;
    bannerResizeValueRef.current = null;
    setBannerResizePreview(null);
    setBannerResizing(false);
  };

  const onBannerResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!bannerCustomizeMode || !banner) return;

    const limits = bannerSizeLimits(banner.layout);
    const currentSize = bannerResizeValueRef.current ?? bannerSize(banner);
    const step = event.shiftKey ? RESIZE_KEY_LARGE_STEP : RESIZE_KEY_STEP;
    let nextSize: number;

    if (event.key === "Home") {
      nextSize = limits.min;
    } else if (event.key === "End") {
      nextSize = limits.max;
    } else if (banner.layout === "horizontal" && event.key === "ArrowDown") {
      nextSize = currentSize + step;
    } else if (banner.layout === "horizontal" && event.key === "ArrowUp") {
      nextSize = currentSize - step;
    } else if (banner.layout === "vertical" && event.key === (banner.side === "right" ? "ArrowLeft" : "ArrowRight")) {
      nextSize = currentSize + step;
    } else if (banner.layout === "vertical" && event.key === (banner.side === "right" ? "ArrowRight" : "ArrowLeft")) {
      nextSize = currentSize - step;
    } else {
      return;
    }

    event.preventDefault();
    const boundedSize = Math.round(clamp(nextSize, limits.min, limits.max));
    setBanner(banner.layout === "horizontal"
      ? { ...banner, height: boundedSize }
      : { ...banner, width: boundedSize });
    setBannerResizePreview(null);
    bannerResizeValueRef.current = null;
  };

  const renderResizeHandle = (target: NoteBanner) => {
    if (!bannerCustomizeMode) return null;
    const limits = bannerSizeLimits(target.layout);
    const value = bannerSize(target);
    const side = target.side ?? "left";

    return (
      <div
        className={
          "note-banner__resize-handle note-banner__resize-handle--" +
          target.layout +
          (target.layout === "vertical" ? " note-banner__resize-handle--" + side : "") +
          (bannerResizing ? " note-banner__resize-handle--resizing" : "")
        }
        role="separator"
        aria-label={target.layout === "horizontal" ? "Resize banner height" : "Resize banner width"}
        aria-orientation={target.layout === "horizontal" ? "horizontal" : "vertical"}
        aria-valuemin={limits.min}
        aria-valuemax={limits.max}
        aria-valuenow={Math.round(value)}
        aria-valuetext={Math.round(value) + " pixels"}
        tabIndex={0}
        data-banner-resize-handle={target.layout}
        onPointerDown={onBannerResizePointerDown}
        onPointerMove={onBannerResizePointerMove}
        onPointerUp={finishBannerResize}
        onPointerCancel={cancelBannerResize}
        onLostPointerCapture={cancelBannerResize}
        onKeyDown={onBannerResizeKeyDown}
      />
    );
  };

  return (
    <div className={[
      "app",
      bannerCustomizeMode ? "app--banner-customize" : "",
      bannerResizing ? "app--banner-resizing" : "",
    ].filter(Boolean).join(" ")}>
      <SidebarToggle />
      <TabStrip noteLabel={label} otherTabs={DESIGN_FIXTURE.otherTabs} />
      <RightSidebarToggle />

      <div className="line line--v-left" />
      <div className="line line--v-right" />
      <div className="line line--h" />

      <LeftRail />
      <main className={"main" + mainBannerClass} style={mainStyle}>
        {displayedBanner?.layout === "vertical" && (
          <div
            className={"note-banner note-banner--fixed note-banner--vertical" + (displayedBanner.side === "right" ? " note-banner--right" : "")}
            data-banner-layout={displayedBanner.layout}
            data-banner-side={displayedBanner.side ?? "left"}
          >
            <BannerFrameImage banner={displayedBanner} />
            {renderResizeHandle(displayedBanner)}
            {removeBannerButton}
          </div>
        )}
        <Breadcrumb folderName={DESIGN_FIXTURE.folderName} title={label} />
        <div className="page">
          {displayedBanner?.layout === "horizontal" && (
            <div className="note-banner note-banner--horizontal" data-banner-layout={displayedBanner.layout}>
              <BannerFrameImage banner={displayedBanner} />
              {renderResizeHandle(displayedBanner)}
              {removeBannerButton}
            </div>
          )}
          <article className={"note" + noteBannerClass}>
            <div className="note-content">
              <NoteHeader
                title={title}
                onTitleChange={setTitle}
                folderNoteLabel={DESIGN_FIXTURE.folderNoteLabel}
                tagLabel={DESIGN_FIXTURE.tagLabel}
                banner={banner}
                onBannerSelect={setBanner}
                onBannerReposition={setBanner}
                onBannerPreview={setBannerPreview}
                onCustomizeModeChange={setBannerCustomizeMode}
              />
              <NoteEditor key={note.id} initialDoc={note.doc} onChange={setDoc} />
            </div>
          </article>
        </div>
      </main>
      <RightRail />
    </div>
  );
}
