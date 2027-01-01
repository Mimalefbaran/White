import { useCallback, useEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent } from "react";
import type { Editor } from "@tiptap/core";
import { createPortal } from "react-dom";
import type { NotePageImage } from "@kos/domain";
import { createUuidV7Generator, MAX_NOTE_PAGE_IMAGES } from "@kos/domain";
import { Breadcrumb } from "./components/Breadcrumb";
import { EditingToolbar } from "./components/EditingToolbar";
import { NoteEditor } from "./components/NoteEditor";
import { NewTabPage } from "./components/NewTabPage";
import { SecuritySettings } from "./components/SecuritySettings";
import { TableOfContents } from "./components/TableOfContents";
import { NoteHeader } from "./components/NoteHeader";
import { PageImageElement } from "./components/PageImageElement";
import { LockedImageFocusView } from "./components/LockedImageFocusView";
import { preparePageImage } from "./components/preparePageImage";
import {
  estimatePageImageCaptionHeight,
  PAGE_IMAGE_CAPTION_GAP,
} from "./components/page-image-text-flow";
import {
  getPageImageSnapZone,
  snapPageImageToZone,
  type PageImageSnapBounds,
  type PageImageSnapZone,
} from "./components/page-image-snap";
import { LeftRail, RightRail } from "./components/WorkspaceRails";
import { RightSidebarToggle, SidebarToggle, TabStrip } from "./components/TopBar";
import { DESIGN_FIXTURE, UNTITLED } from "./design";
import { useNote } from "./useNote";
import { EditorContextMenu } from "./components/EditorContextMenu";
import { SplitNotePane } from "./components/SplitNotePane";
import { SearchDialog } from "./components/SearchDialog";
import type { NoteSummaryDto } from "../shared/ipc";
import { PAGE_IMAGE_SPACE } from "./components/page-image-spacing";
import { InactivityLock } from "./inactivity-lock";
import {
  ACCENT_COLOR_STORAGE_KEY,
  applyAccentColor,
  normalizeAccentColor,
} from "./accent-color";

const PAGE_IMAGE_DEFAULT_WIDTH = 480;

const newPageImageId = createUuidV7Generator({
  nowMs: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
});

interface TabState {
  openTabs: string[];
  activeTab: string;
  nextNewTabId: number;
}

export function App() {
  const {
    note, title, images, direction: noteDirection, saveError, retrySave,
    flushNow, reloadNote, setTitle, setDoc, setImages,
  } = useNote(undefined, false);
  const [tabState, setTabState] = useState<TabState>({
    openTabs: ["note"],
    activeTab: "note",
    nextNewTabId: 1,
  });
  const [noteSummaries, setNoteSummaries] = useState<NoteSummaryDto[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [splitNoteId, setSplitNoteId] = useState<string | null>(null);
  const splitNoteFlushRef = useRef<(() => Promise<void>) | null>(null);
  const [editorBinding, setEditorBinding] = useState<{ noteId: string | null; editor: Editor | null }>({ noteId: null, editor: null });
  const [commentSidebar, setCommentSidebar] = useState<{ noteId: string | null; visible: boolean }>({ noteId: null, visible: false });
  const [autoLockMinutes, setAutoLockMinutes] = useState(0);
  const [settingsInitialSection, setSettingsInitialSection] = useState<"general" | "recycle-bin" | "replication">("general");
  const [isDeletingNote, setIsDeletingNote] = useState(false);
  const [noteActionError, setNoteActionError] = useState<string | null>(null);
  const [uiLanguage, setUiLanguage] = useState<"en" | "fa">(() =>
    window.localStorage.getItem("kos-language") === "fa" ? "fa" : "en",
  );
  const [uiTheme, setUiTheme] = useState<"dark" | "light">(() =>
    window.localStorage.getItem("kos-theme") === "light" ? "light" : "dark",
  );
  const [uiAccentColor, setUiAccentColor] = useState(() =>
    normalizeAccentColor(window.localStorage.getItem(ACCENT_COLOR_STORAGE_KEY)),
  );

  useEffect(() => {
    applyAccentColor(document.documentElement.style, uiAccentColor, uiTheme);
  }, [uiAccentColor, uiTheme]);

  useEffect(() => {
    const onShortcut = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  useEffect(() => {
    let cancelled = false;
    window.kos.listNotes().then((items) => {
      if (!cancelled) setNoteSummaries(items);
    }).catch((error: unknown) => {
      console.error("[notes] Could not load note summaries:", error);
    });
    return () => { cancelled = true; };
  }, [note?.id]);

  useEffect(() => {
    const off = window.kos.onFlushRequest(() => {
      const pending = [flushNow()];
      if (splitNoteFlushRef.current) pending.push(splitNoteFlushRef.current());
      void Promise.all(pending).then(() => {
        window.kos.flushDone();
      }).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "The pending notes could not be saved.";
        window.kos.flushFailed(message);
      });
    });
    return off;
  }, [flushNow]);

  useEffect(() => {
    if (splitNoteId && splitNoteId === note?.id) setSplitNoteId(null);
  }, [note?.id, splitNoteId]);

  useEffect(() => {
    let cancelled = false;
    window.kos.security.getPreferences().then((preferences) => {
      if (!cancelled) setAutoLockMinutes(preferences.autoLockMinutes);
    }).catch((error: unknown) => {
      console.error("[security] Could not load workspace preferences:", error);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (autoLockMinutes <= 0) return;

    const inactivityLock = new InactivityLock({
      timeoutMs: autoLockMinutes * 60_000,
      onLock: () => window.kos.security.lock(),
      onError: (error) => console.error("[security] Automatic lock failed:", error),
    });
    let lastPointerMove = 0;
    const onActivity = () => inactivityLock.activity();
    const onPointerMove = () => {
      const now = Date.now();
      if (now - lastPointerMove < 900) return;
      lastPointerMove = now;
      inactivityLock.activity();
    };
    const onVisibilityChange = () => {
      // Becoming visible is a chance to catch up if the OS throttled timers
      // while the window was in the background. Hiding is not user activity.
      inactivityLock.visibilityChanged(document.visibilityState === "visible");
    };

    window.addEventListener("pointerdown", onActivity);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("keydown", onActivity);
    window.addEventListener("wheel", onActivity, { passive: true });
    window.addEventListener("touchstart", onActivity, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    inactivityLock.start();

    return () => {
      inactivityLock.stop();
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("keydown", onActivity);
      window.removeEventListener("wheel", onActivity);
      window.removeEventListener("touchstart", onActivity);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [autoLockMinutes]);
  const onEditorReady = useCallback((instance: Editor | null) => {
    setEditorBinding({ noteId: note?.id ?? null, editor: instance });
  }, [note?.id]);
  const onCommentsVisibilityChange = useCallback((visible: boolean) => {
    setCommentSidebar({ noteId: note?.id ?? null, visible });
  }, [note?.id]);
  const pageRef = useRef<HTMLDivElement>(null);
  const imagesRef = useRef<NotePageImage[]>([]);
  const imageClipboardRef = useRef<NotePageImage | null>(null);
  const imageNaturalSizesRef = useRef(new Map<string, { width: number; height: number }>());
  const removedImageRef = useRef<{ image: NotePageImage; index: number } | null>(null);
  const [removedImage, setRemovedImage] = useState<{ image: NotePageImage; index: number } | null>(null);
  const moveUndoRef = useRef<NotePageImage[] | null>(null);
  const [canUndoImageMove, setCanUndoImageMove] = useState(false);
  const [hasCopiedImage, setHasCopiedImage] = useState(false);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [expandedImageId, setExpandedImageId] = useState<string | null>(null);
  const [expandedImageSourceSize, setExpandedImageSourceSize] = useState<{ width: number; height: number } | null>(null);
  const [croppingImageId, setCroppingImageId] = useState<string | null>(null);

  useEffect(() => {
    if (!croppingImageId) return;

    const handleOutsidePointerDown = (event: globalThis.PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target;
      if (!(target instanceof Element)) return;

      // Keep crop mode while interacting with the active image or its
      // portalled context menu. Any primary click elsewhere exits crop mode.
      const image = target.closest<HTMLElement>(".page-image[data-image-id]");
      if (image?.dataset.imageId === croppingImageId) return;
      if (target.closest(".page-image-context-menu")) return;

      setCroppingImageId(null);
    };

    document.addEventListener("pointerdown", handleOutsidePointerDown, true);
    return () => document.removeEventListener("pointerdown", handleOutsidePointerDown, true);
  }, [croppingImageId]);

  const [dragActive, setDragActive] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [draggingPageImageId, setDraggingPageImageId] = useState<string | null>(null);
  const [activeSnapZone, setActiveSnapZone] = useState<PageImageSnapZone | null>(null);
  const [snapOverlayBounds, setSnapOverlayBounds] = useState<PageImageSnapBounds | null>(null);
  imagesRef.current = images;

  const bannerImage = images.find((image) => image.banner);
  const bannerLayout = bannerImage?.banner?.layout;
  const bannerSide = bannerImage?.banner?.side ?? "left";
  const pageContentImages = images.filter((image) => !image.banner);
  const mainBannerClass = bannerLayout === "vertical"
    ? " main--banner-vertical" + (bannerSide === "right" ? " main--banner-right" : "")
    : bannerLayout === "horizontal"
      ? " main--banner-horizontal"
      : "";
  const noteBannerClass = bannerLayout ? " note--banner-" + bannerLayout : "";
  const mainBannerStyle = bannerLayout === "vertical" && bannerImage
    ? { "--note-banner-vertical-width": bannerImage.width + "px" } as CSSProperties
    : undefined;

  const registerSplitFlush = useCallback((flush: (() => Promise<void>) | null) => {
    splitNoteFlushRef.current = flush;
  }, []);

  const updateSplitNoteTitle = useCallback((noteId: string, nextTitle: string) => {
    setNoteSummaries((current) => current.map((item) =>
      item.id === noteId ? { ...item, title: nextTitle } : item,
    ));
  }, []);
  useEffect(() => {
    if (tabState.activeTab !== "note" && splitNoteId) {
      void (async () => {
        try {
          await splitNoteFlushRef.current?.();
          setSplitNoteId(null);
        } catch (error) {
          setNoteActionError(error instanceof Error ? error.message : "Could not save the second note.");
        }
      })();
    }
  }, [tabState.activeTab, splitNoteId]);

  if (!note) return null;

  const label = title.trim() === "" ? UNTITLED : title;
  const isSettingsActive = tabState.activeTab === "settings";
  const isNewTabActive = tabState.activeTab !== "note" && !isSettingsActive;
  const showNoteTab = tabState.openTabs.includes("note");
  const settingsLabel = uiLanguage === "fa" ? "تنظیمات" : "Settings";
  const nonNoteTabs = tabState.openTabs.filter((id) => id !== "note");
  const newTabIds = nonNoteTabs.filter((id) => id !== "settings");
  const newTabs = nonNoteTabs.map((id) => id === "settings"
    ? { id, kind: "settings", label: settingsLabel }
    : {
        id,
        kind: "new-tab",
        label: newTabIds.indexOf(id) === 0 ? "New tab" : "New tab " + (newTabIds.indexOf(id) + 1),
      });
  const otherTabs = tabState.openTabs.every((id) => id === "note" || id === "settings") && showNoteTab
    ? DESIGN_FIXTURE.otherTabs
    : [];

  // Finish both editors before navigating away from the split note surface.
  // This keeps transient split layout classes from wrapping New Tab or Settings.
  const flushAndCloseSplitForNavigation = async (): Promise<boolean> => {
    if (!splitNoteId) return true;
    try {
      await Promise.all([
        flushNow(),
        splitNoteFlushRef.current?.() ?? Promise.resolve(),
      ]);
      setSplitNoteId(null);
      return true;
    } catch (error) {
      setNoteActionError(error instanceof Error ? error.message : "Could not save both notes.");
      return false;
    }
  };

  const openSearchResult = async (noteId: string) => {
    if (!(await flushAndCloseSplitForNavigation())) return;
    try {
      await reloadNote(noteId);
      setTabState((current) => ({
        ...current,
        openTabs: current.openTabs.includes("note") ? current.openTabs : [...current.openTabs, "note"],
        activeTab: "note",
      }));
      setSearchOpen(false);
    } catch (error) {
      setNoteActionError(error instanceof Error ? error.message : "Could not open the selected search result.");
      setSearchOpen(false);
    }
  };

  const selectTab = async (tabId: string) => {
    if (tabId !== "note" && !(await flushAndCloseSplitForNavigation())) return;
    setTabState((current) =>
      current.openTabs.includes(tabId) ? { ...current, activeTab: tabId } : current,
    );
  };

  const openNewTab = async () => {
    if (!(await flushAndCloseSplitForNavigation())) return;
    setTabState((current) => {
      const id = "new-tab-" + current.nextNewTabId;
      return {
        openTabs: [...current.openTabs, id],
        activeTab: id,
        nextNewTabId: current.nextNewTabId + 1,
      };
    });
  };

  const changeUiLanguage = (language: "en" | "fa") => {
    window.localStorage.setItem("kos-language", language);
    setUiLanguage(language);
  };

  const changeUiTheme = (theme: "dark" | "light") => {
    window.localStorage.setItem("kos-theme", theme);
    document.documentElement.dataset.theme = theme;
    applyAccentColor(document.documentElement.style, uiAccentColor, theme);
    setUiTheme(theme);
  };

  const changeUiAccentColor = (value: string) => {
    const normalized = normalizeAccentColor(value);
    window.localStorage.setItem(ACCENT_COLOR_STORAGE_KEY, normalized);
    applyAccentColor(document.documentElement.style, normalized, uiTheme);
    setUiAccentColor(normalized);
  };

  const openSettingsTab = async (section: "general" | "recycle-bin" | "replication" = "general") => {
    if (!(await flushAndCloseSplitForNavigation())) return;
    setSettingsInitialSection(section);
    setTabState((current) => ({
      ...current,
      openTabs: current.openTabs.includes("settings")
        ? current.openTabs
        : [...current.openTabs, "settings"],
      activeTab: "settings",
    }));
  };

  const deleteCurrentNote = async () => {
    if (!note || isDeletingNote) return;
    setIsDeletingNote(true);
    setNoteActionError(null);
    try {
      await flushNow();
      await window.kos.deleteNote(note.id);
      await reloadNote();
      await openSettingsTab("recycle-bin");
    } catch (cause) {
      setNoteActionError(cause instanceof Error ? cause.message : "Could not delete this note.");
    } finally {
      setIsDeletingNote(false);
    }
  };

  const openRestoredNote = async (noteId: string) => {
    await reloadNote(noteId);
    setTabState((current) => ({
      ...current,
      openTabs: current.openTabs.includes("note") ? current.openTabs : [...current.openTabs, "note"],
      activeTab: "note",
    }));
  };

  const closeTab = async (tabId: string) => {
    if (tabId === "note" && !(await flushAndCloseSplitForNavigation())) return;
    setTabState((current) => {
      if (!current.openTabs.includes(tabId)) return current;
      const openTabs = current.openTabs.filter((openTab) => openTab !== tabId);
      if (openTabs.length === 0) {
        const fallbackId = "new-tab-" + current.nextNewTabId;
        return {
          openTabs: [fallbackId],
          activeTab: fallbackId,
          nextNewTabId: current.nextNewTabId + 1,
        };
      }
      return {
        ...current,
        openTabs,
        activeTab: current.activeTab === tabId ? (openTabs[openTabs.length - 1] as string) : current.activeTab,
      };
    });
  };

  const editor = editorBinding.noteId === note.id ? editorBinding.editor : null;
  const commentsVisible = commentSidebar.noteId === note.id && commentSidebar.visible;
  const expandedImage = expandedImageId
    ? images.find((image) => image.id === expandedImageId && image.locked) ?? null
    : null;

  const getImageSourceSize = (image: NotePageImage) => {
    const cached = imageNaturalSizesRef.current.get(image.id);
    if (cached) return cached;
    const element = Array.from(document.querySelectorAll<HTMLElement>(".page-image[data-image-id]"))
      .find((candidate) => candidate.dataset.imageId === image.id);
    const source = element?.querySelector<HTMLImageElement>("img");
    const size = source && source.naturalWidth > 0 && source.naturalHeight > 0
      ? { width: source.naturalWidth, height: source.naturalHeight }
      : { width: image.width, height: image.height };
    imageNaturalSizesRef.current.set(image.id, size);
    return size;
  };

  const navigateExpandedImage = (offset: number) => {
    const lockedImages = imagesRef.current.filter((image) => image.locked);
    const currentIndex = lockedImages.findIndex((image) => image.id === expandedImageId);
    const target = lockedImages[currentIndex + offset];
    if (target) {
      setExpandedImageSourceSize(getImageSourceSize(target));
      setExpandedImageId(target.id);
    }
  };

  const updateImage = (next: NotePageImage) => {
    const updated = imagesRef.current.map((image) => image.id === next.id ? next : image);
    imagesRef.current = updated;
    setImages(updated);
  };

  const replaceImage = async (imageId: string, file: File) => {
    setImageError(null);
    try {
      const prepared = await preparePageImage(file);
      const current = imagesRef.current.find((image) => image.id === imageId);
      if (!current) return;
      // Keep the existing frame and layout; only replace its source metadata.
      updateImage({
        ...current,
        src: prepared.src,
        alt: prepared.alt,
        crop: undefined,
        rotation: 0,
        flipX: false,
        flipY: false,
      });
      imageNaturalSizesRef.current.delete(imageId);
      setCroppingImageId(null);
      setSelectedImageId(imageId);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : "Could not replace this image.");
    }
  };

  const removeImage = (id: string) => {
    const current = imagesRef.current;
    const index = current.findIndex((image) => image.id === id);
    if (index < 0) return;

    // Retain only the removed image and its insertion index. Unlike the editor
    // Undo history, this remains available while the note text is edited.
    const removal = { image: current[index] as NotePageImage, index };
    removedImageRef.current = removal;
    setRemovedImage(removal);

    const updated = current.filter((image) => image.id !== id);
    imagesRef.current = updated;
    setImages(updated);
    if (selectedImageId === id) setSelectedImageId(null);
    if (croppingImageId === id) setCroppingImageId(null);
    window.requestAnimationFrame(() => pageRef.current?.focus({ preventScroll: true }));
  };

  const restoreRemovedImage = () => {
    const removal = removedImageRef.current;
    if (!removal) return;

    const current = imagesRef.current;
    if (current.length >= MAX_NOTE_PAGE_IMAGES) {
      setImageError("A note can contain up to " + MAX_NOTE_PAGE_IMAGES + " page images. Remove an image before restoring this one.");
      return;
    }
    if (current.some((image) => image.id === removal.image.id)) {
      removedImageRef.current = null;
      setRemovedImage(null);
      return;
    }

    const updated = [...current];
    updated.splice(Math.min(removal.index, updated.length), 0, removal.image);
    imagesRef.current = updated;
    setImages(updated);
    setSelectedImageId(removal.image.id);
    setCroppingImageId(null);
    removedImageRef.current = null;
    setRemovedImage(null);

    window.requestAnimationFrame(() => {
      pageRef.current
        ?.querySelector<HTMLElement>(`.page-image[data-image-id="${removal.image.id}"]`)
        ?.focus({ preventScroll: true });
    });
  };

  const makeFloatingImage = (image: NotePageImage, offset = 24): NotePageImage => {
    if (!image.banner) return image;
    const scale = Math.min(1, 320 / image.width, 240 / image.height);
    const width = Math.max(32, Math.round(image.width * scale));
    const height = Math.max(32, Math.round(image.height * scale));
    const pageWidth = pageRef.current?.clientWidth ?? width;
    return {
      ...image,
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

    const target = banner == null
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

    const updated = imagesRef.current.map((image) => {
      if (image.id === imageId) return target;
      return image.banner ? makeFloatingImage(image, 48) : image;
    });
    imagesRef.current = updated;
    setImages(updated);
    setSelectedImageId(imageId);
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
    const anchorSource = anchorImageId
      ? imagesRef.current.find((image) => image.id === anchorImageId)
      : undefined;
    const anchor = anchorSource ? makeFloatingImage(anchorSource) : floating;
    const duplicate: NotePageImage = {
      ...floating,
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
    setSelectedImageId(duplicate.id);
    setCroppingImageId(null);
  };

  const duplicateImage = (imageId: string) => {
    copyImage(imageId);
    pasteImage(imageId);
  };

  const readSnapBounds = (): PageImageSnapBounds | null => {
    const main = pageRef.current?.closest<HTMLElement>(".main");
    if (!main) return null;
    const rect = main.getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  };

  const beginPageImageMove = (imageId: string) => {
    moveUndoRef.current = imagesRef.current.map((image) => ({ ...image }));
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
      const nextBanner = snapPageImageToZone(
        currentImage,
        zone,
        main.clientWidth,
        main.clientHeight,
        window.innerWidth,
      );
      const updated = imagesRef.current.map((image) => {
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
      });
      imagesRef.current = updated;
      setImages(updated);
      setSelectedImageId(imageId);
      if (moveUndoRef.current) setCanUndoImageMove(true);
    }

    setDraggingPageImageId(null);
    setActiveSnapZone(null);
    setSnapOverlayBounds(null);
  };

  const undoPageImageMove = () => {
    const snapshot = moveUndoRef.current;
    if (!snapshot) return;
    imagesRef.current = snapshot;
    setImages(snapshot);
    moveUndoRef.current = null;
    setCanUndoImageMove(false);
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
      const results = await Promise.allSettled(files.map(preparePageImage));
      const prepared = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      const failures = results.filter((result) => result.status === "rejected");
      const current = imagesRef.current;
      if (current.length + prepared.length > MAX_NOTE_PAGE_IMAGES) {
        throw new Error("A note can contain up to " + MAX_NOTE_PAGE_IMAGES + " page images. Remove an image before adding more.");
      }
      if (prepared.length === 0) {
        const firstFailure = failures[0];
        throw firstFailure?.status === "rejected" && firstFailure.reason instanceof Error
          ? firstFailure.reason
          : new Error("Could not import any of the selected images.");
      }
      if (failures.length > 0) {
        setImageError(failures.length + " image file(s) could not be imported; the remaining images were added.");
      }

      const added = prepared.map((item, index): NotePageImage => {
        const ratio = item.naturalHeight / Math.max(1, item.naturalWidth);
        const availablePageWidth = Math.max(32, page.clientWidth || PAGE_IMAGE_DEFAULT_WIDTH);
        let width = Math.min(PAGE_IMAGE_DEFAULT_WIDTH, availablePageWidth);
        let height = width * ratio;
        if (height < 32) {
          height = 32;
          width = Math.max(32, height / Math.max(ratio, Number.EPSILON));
        }
        if (height > 8192) {
          height = 8192;
          width = height / ratio;
        }
        width = Math.round(Math.min(8192, Math.max(32, width)));
        height = Math.round(Math.min(8192, Math.max(32, height)));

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

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c" && selectedImageId) {
      event.preventDefault();
      copyImage(selectedImageId);
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") {
      event.preventDefault();
      if (hasCopiedImage) pasteImage(selectedImageId ?? undefined);
    } else if (event.key === "Escape") {
      if (croppingImageId) setCroppingImageId(null);
      else setSelectedImageId(null);
    } else if (event.key === "Delete" || event.key === "Backspace") {
      // Deletion belongs to the focused PageImageElement. Other controls on
      // the page (for example a table-of-contents button) must never delete
      // whichever image happened to remain selected earlier.
      event.preventDefault();
    }
  };

  const handleTitleChange = (next: string) => {
    setTitle(next);
  };

  const handleDocChange = (doc: Parameters<typeof setDoc>[0]) => {
    setDoc(doc);
  };


  const closeSplitView = async () => {
    try {
      await splitNoteFlushRef.current?.();
      setSplitNoteId(null);
    } catch (error) {
      setNoteActionError(error instanceof Error ? error.message : "Could not save the second note.");
    }
  };

  const selectSplitNote = async (nextNoteId: string) => {
    if (!nextNoteId || nextNoteId === note.id || nextNoteId === splitNoteId) return;
    try {
      await splitNoteFlushRef.current?.();
      setSplitNoteId(nextNoteId);
    } catch (error) {
      setNoteActionError(error instanceof Error ? error.message : "Could not save the second note.");
    }
  };

  const createSplitNote = async () => {
    try {
      await splitNoteFlushRef.current?.();
      const created = await window.kos.createNote();
      setNoteSummaries((current) => [
        ...current.filter((item) => item.id !== created.id),
        created,
      ]);
      setSplitNoteId(created.id);
    } catch (error) {
      setNoteActionError(error instanceof Error ? error.message : "Could not create the second note.");
    }
  };

  const toggleSplitView = () => {
    if (splitNoteId) {
      void closeSplitView();
      return;
    }
    const candidate = noteSummaries.find((item) => item.id !== note.id);
    if (candidate) setSplitNoteId(candidate.id);
    else void createSplitNote();
  };


  const currentMainContent = isSettingsActive ? (
          <SecuritySettings
            key={settingsInitialSection}
            initialSection={settingsInitialSection}
            onOpenRestored={openRestoredNote}
            autoLockMinutes={autoLockMinutes}
            onAutoLockChange={setAutoLockMinutes}
            language={uiLanguage}
            onLanguageChange={changeUiLanguage}
            theme={uiTheme}
            onThemeChange={changeUiTheme}
            accentColor={uiAccentColor}
            onAccentColorChange={changeUiAccentColor}
          />
        ) : isNewTabActive ? (
          <NewTabPage />
        ) : (
          <>

        <EditorContextMenu editor={editor} onDeleteNote={deleteCurrentNote} deleteDisabled={isDeletingNote || Boolean(saveError)} />
        <div className="editor-toolbar-row">
          <Breadcrumb folderName={DESIGN_FIXTURE.folderName} title={label} />
          {noteActionError && <span className="note-action-error" role="alert">{noteActionError}</span>}
          <EditingToolbar
            key={note.id}
            editor={editor}
            canRestoreImage={removedImage !== null}
            onRestoreImage={restoreRemovedImage}
            canUndoImageMove={canUndoImageMove}
            onUndoImageMove={undoPageImageMove}
            onCommentsVisibilityChange={onCommentsVisibilityChange}
          />
        </div>
        <div
          className={"page" + (dragActive ? " page--drag-active" : "")}
          ref={pageRef}
          data-page-image-count={images.length}
          style={{
            minHeight: Math.max(
              640,
              ...images.filter((image) => !image.banner).map((image) =>
                image.y + image.height +
                (estimatePageImageCaptionHeight(image) > 0
                  ? PAGE_IMAGE_CAPTION_GAP + estimatePageImageCaptionHeight(image)
                  : 0) +
                140
              ),
            ),
          }}
          role="region"
          tabIndex={-1}
          aria-label="Note page"
          aria-describedby="note-page-instructions"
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
          <p id="note-page-instructions" className="visually-hidden">
            Drop image files here to add them. Tab to an image to select it. Use arrow keys to move an image,
            then Tab to its resize handles. Press Shift+F10 to open image actions.
          </p>
          {images.map((image) => (
            <PageImageElement
              key={image.id}
              image={image}
              selected={selectedImageId === image.id}
              cropping={croppingImageId === image.id}
              canPaste={hasCopiedImage}
              onSelect={() => setSelectedImageId(image.id)}
              onExpand={(sourceSize) => {
                if (!image.locked) return;
                imageNaturalSizesRef.current.set(image.id, sourceSize);
                setExpandedImageSourceSize(sourceSize);
                setExpandedImageId(image.id);
              }}
              onNaturalSizeChange={(sourceSize) => imageNaturalSizesRef.current.set(image.id, sourceSize)}
              onChange={updateImage}
              onCropToggle={() => {
                // Crop mode always belongs to the active image. Preserve its
                // selection both when entering and when exiting crop mode.
                setSelectedImageId(image.id);
                setCroppingImageId((current) => current === image.id ? null : image.id);
              }}
              onRemove={() => removeImage(image.id)}
              onDuplicate={() => duplicateImage(image.id)}
              onCopy={() => copyImage(image.id)}
              onPaste={() => pasteImage(image.id)}
              onReplace={(file) => { void replaceImage(image.id, file); }}
              onBannerAction={(banner) => setImageBanner(image.id, banner)}
              onMoveStart={beginPageImageMove}
              onMovePosition={updatePageImageSnapTarget}
              onMoveEnd={finishPageImageMove}
              onMoveCancel={cancelPageImageMove}
            />
          ))}

          {saveError && (
            <p className="page-image-error" role="alert">
              {saveError}
              <button type="button" onClick={retrySave}>Retry save</button>
            </p>
          )}

          {imageError && (
            <p className="page-image-error" role="alert">
              {imageError}
              <button type="button" aria-label="Dismiss image error" onClick={() => setImageError(null)}>
                ×
              </button>
            </p>
          )}

          <article className={"note" + noteBannerClass}>
            <div
              className={commentsVisible ? "note-layout has-comments" : "note-layout"}
              dir={noteDirection}
            >
              <TableOfContents editor={editor} direction={noteDirection} />
              <div className="note-content">
              <NoteHeader
                title={title}
                images={pageContentImages}
                pageRef={pageRef}
                onTitleChange={handleTitleChange}
                folderNoteLabel={DESIGN_FIXTURE.folderNoteLabel}
                tagLabel={DESIGN_FIXTURE.tagLabel}
              />
              <NoteEditor
                key={note.id}
                initialDoc={note.doc}
                direction={noteDirection}
                images={pageContentImages}
                pageRef={pageRef}
                layoutVersion={title}
                onChange={handleDocChange}
                onEditorReady={onEditorReady}
              />
              </div>
              <aside
                id="note-comments-sidebar"
                className="note-comments-slot"
                aria-label="Comments beside note text"
                aria-hidden={!commentsVisible}
                hidden={!commentsVisible}
              />
            </div>
          </article>
        </div>

          </>
        );

  return (
    <div className={searchOpen ? "app app--search-open" : "app"}>
      <SidebarToggle />
      <TabStrip
        noteLabel={label}
        otherTabs={otherTabs}
        showNoteTab={showNoteTab}
        newTabs={newTabs}
        activeTab={tabState.activeTab}
        onSelectTab={selectTab}
        onCloseTab={closeTab}
        onNewTab={openNewTab}
        splitViewActive={splitNoteId !== null}
        splitViewAvailable={tabState.activeTab === "note"}
        onToggleSplitView={toggleSplitView}
        onOpenSearch={() => setSearchOpen(true)}
      />
      <RightSidebarToggle />


      <LeftRail onSettings={() => openSettingsTab()} />
      <main
        className={"main" + mainBannerClass + (splitNoteId ? " main--split-shell" : "")}
        style={{ ...mainBannerStyle, "--page-image-space": `${PAGE_IMAGE_SPACE}px` } as CSSProperties}
      >
                {splitNoteId ? (
          <div className="split-view">
            <div className="main main--split-primary">{currentMainContent}</div>
            <SplitNotePane
              key={splitNoteId}
              noteId={splitNoteId}
              currentNoteId={note.id}
              notes={noteSummaries}
              onSelectNote={(nextId) => { void selectSplitNote(nextId); }}
              onCreateNote={() => { void createSplitNote(); }}
              onTitleChange={updateSplitNoteTitle}
              onClose={() => { void closeSplitView(); }}
              onRegisterFlush={registerSplitFlush}
            />
          </div>
        ) : currentMainContent}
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
      {searchOpen && (
        <SearchDialog
          onClose={() => setSearchOpen(false)}
          onSelectNote={(noteId) => { void openSearchResult(noteId); }}
        />
      )}
      <RightRail />
      {expandedImage && (
        <LockedImageFocusView
          image={expandedImage}
          images={images.filter((image) => image.locked)}
          sourceSize={expandedImageSourceSize ?? { width: expandedImage.width, height: expandedImage.height }}
          viewerLabel="Expanded locked image"
          onClose={() => {
            setExpandedImageId(null);
            setExpandedImageSourceSize(null);
          }}
          onPrevious={() => navigateExpandedImage(-1)}
          onNext={() => navigateExpandedImage(1)}
        />
      )}
    </div>
  );
}
