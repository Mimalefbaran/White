import { useCallback, useEffect, useRef, useState } from "react";
import {
  createUuidV7Generator,
  type NoteBanner,
  type NotePageImage,
  type PMNode,
} from "@kos/domain";
import type { NoteDto } from "../shared/ipc";
import { getNoteDirection } from "./note-direction";

const AUTOSAVE_DELAY_MS = 800;
const newPageImageId = createUuidV7Generator({
  nowMs: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
});

export interface NoteState {
  note: NoteDto | null;
  title: string;
  images: NotePageImage[];
  direction: "rtl" | "ltr";
  saveError: string | null;
  retrySave: () => void;
  setTitle: (title: string) => void;
  setDoc: (doc: PMNode) => void;
  setImages: (images: NotePageImage[]) => void;
  openNote: (id: string) => Promise<void>;
}

interface LatestNoteData {
  title: string;
  doc: PMNode;
  images: NotePageImage[];
}

function migrateLegacyBanner(banner: NoteBanner): NotePageImage {
  const width = banner.layout === "vertical" ? (banner.width ?? 233) : 640;
  const height = banner.layout === "vertical" ? 640 : (banner.height ?? 250);
  return {
    id: newPageImageId(),
    src: banner.src,
    alt: banner.alt,
    x: 0,
    y: 0,
    width,
    height,
    crop: banner.crop ?? { x: 50, y: 50, zoom: 1 },
    banner: {
      layout: banner.layout,
      ...(banner.layout === "vertical" ? { side: banner.side ?? "left" } : {}),
    },
  };
}

/**
 * Loads and saves note content through the bridge. Former header banners are
 * migrated once into page-image records with their fixed banner layout metadata,
 * preserving their position, side, frame dimensions and crop across versions.
 */
export function useNote(): NoteState {
  const [note, setNote] = useState<NoteDto | null>(null);
  const [title, setTitleState] = useState("");
  const [images, setImagesState] = useState<NotePageImage[]>([]);
  const [direction, setDirection] = useState<"rtl" | "ltr">("ltr");
  const [saveError, setSaveError] = useState<string | null>(null);
  const closePending = useRef(false);
  const latest = useRef<LatestNoteData | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteId = useRef<string | null>(null);
  const inFlight = useRef<Promise<void>>(Promise.resolve());

  const flush = useCallback((): Promise<void> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const id = noteId.current;
    const data = latest.current;
    if (!dirty.current || !id || !data) return inFlight.current;
    dirty.current = false;
    inFlight.current = inFlight.current
      .catch(() => undefined)
      .then(() => window.kos.saveNote({
        id,
        title: data.title,
        doc: data.doc,
        images: data.images,
      }))
      .then(() => {
        setSaveError(null);
      })
      .catch((err: unknown) => {
        dirty.current = true;
        setSaveError("Could not save your changes. Check your connection or storage, then retry.");
        console.error("Could not save the note", err);
        throw err;
      });
    return inFlight.current;
  }, []);

  const schedule = useCallback(() => {
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush().catch(() => undefined); }, AUTOSAVE_DELAY_MS);
  }, [flush]);

  useEffect(() => {
    let cancelled = false;
    window.kos
      .openNote()
      .then((opened) => {
        if (cancelled) return;
        noteId.current = opened.id;
        const savedImages = opened.images ?? [];
        const migrated = savedImages.length > 0
          ? savedImages
          : opened.banner
            ? [migrateLegacyBanner(opened.banner)]
            : [];

        latest.current = { title: opened.title, doc: opened.doc, images: migrated };
        setTitleState(opened.title);
        setImagesState(migrated);
        setNote({ ...opened, images: migrated });
        setDirection(getNoteDirection(opened.doc));

        // Persist the one-time migration as an ordinary immutable note version.
        if (opened.banner && migrated.length > 0 && savedImages.length === 0) schedule();
      })
      .catch((err: unknown) => console.error("Could not open the note", err));
    return () => {
      cancelled = true;
    };
  }, [schedule]);

  const setTitle = useCallback(
    (next: string) => {
      setTitleState(next);
      if (latest.current) latest.current = { ...latest.current, title: next };
      schedule();
    },
    [schedule],
  );

  const setDoc = useCallback(
    (doc: PMNode) => {
      if (latest.current) latest.current = { ...latest.current, doc };
      // Only a direction change rerenders the shell; ordinary keystrokes do not.
      setDirection(getNoteDirection(doc));
      schedule();
    },
    [schedule],
  );

  const setImages = useCallback(
    (next: NotePageImage[]) => {
      setImagesState(next);
      setNote((current) => current ? { ...current, images: next } : current);
      if (latest.current) latest.current = { ...latest.current, images: next };
      schedule();
    },
    [schedule],
  );

  useEffect(() => {
    const off = window.kos.onFlushRequest(() => {
      void flush().then(() => {
        closePending.current = false;
        window.kos.flushDone();
      }).catch((error: unknown) => {
        // Locking must abort when pending edits cannot be committed.
        closePending.current = true;
        const message = error instanceof Error ? error.message : "The pending note could not be saved.";
        window.kos.flushFailed(message);
      });
    });
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [flush]);

  const openNoteById = useCallback(async (id: string): Promise<void> => {
    await flush();
    if (dirty.current) {
      throw new Error("The current note could not be saved; switching was cancelled.");
    }

    const opened = await window.kos.openNote(id);
    const savedImages = opened.images ?? [];
    const migrated = savedImages.length > 0
      ? savedImages
      : opened.banner
        ? [migrateLegacyBanner(opened.banner)]
        : [];

    noteId.current = opened.id;
    latest.current = { title: opened.title, doc: opened.doc, images: migrated };
    dirty.current = false;
    setTitleState(opened.title);
    setImagesState(migrated);
    setNote({ ...opened, images: migrated });
    setDirection(getNoteDirection(opened.doc));
    setSaveError(null);

    if (opened.banner && migrated.length > 0 && savedImages.length === 0) schedule();
  }, [flush, schedule]);

  const retrySave = useCallback(() => {
    dirty.current = true;
    void flush().then(() => {
      if (closePending.current) {
        closePending.current = false;
        window.kos.flushDone();
      }
    }).catch(() => undefined);
  }, [flush]);

  return { note, title, images, direction, saveError, retrySave, setTitle, setDoc, setImages, openNote: openNoteById };
}
