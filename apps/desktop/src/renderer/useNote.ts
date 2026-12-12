import { useCallback, useEffect, useRef, useState } from "react";
import type { NoteBanner, PMNode } from "@kos/domain";
import type { NoteDto } from "../shared/ipc";

const AUTOSAVE_DELAY_MS = 800;

export interface NoteState {
  note: NoteDto | null;
  title: string;
  banner: NoteBanner | null;
  setTitle: (title: string) => void;
  setDoc: (doc: PMNode) => void;
  setBanner: (banner: NoteBanner | null) => void;
}

interface LatestNoteData {
  title: string;
  doc: PMNode;
  banner: NoteBanner | null;
}

/**
 * Loads the open note and saves edits through the bridge.
 * Saves are debounced; a pending edit is flushed when the window asks for it
 * (closing) or loses visibility. Identical content never creates a version
 * (the core de-duplicates by content hash).
 */
export function useNote(): NoteState {
  const [note, setNote] = useState<NoteDto | null>(null);
  const [title, setTitleState] = useState("");
  const [banner, setBannerState] = useState<NoteBanner | null>(null);
  const latest = useRef<LatestNoteData | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteId = useRef<string | null>(null);
  const inFlight = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    window.kos
      .openNote()
      .then((n) => {
        if (cancelled) return;
        noteId.current = n.id;
        latest.current = { title: n.title, doc: n.doc, banner: n.banner ?? null };
        setTitleState(n.title);
        setBannerState(n.banner ?? null);
        setNote(n);
      })
      .catch((err: unknown) => console.error("Could not open the note", err));
    return () => {
      cancelled = true;
    };
  }, []);

  const flush = useCallback((): Promise<void> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const id = noteId.current;
    const data = latest.current;
    if (!dirty.current || !id || !data) return inFlight.current;
    dirty.current = false;
    inFlight.current = inFlight.current.then(() =>
      window.kos
        .saveNote({
          id,
          title: data.title,
          doc: data.doc,
          ...(data.banner ? { banner: data.banner } : {}),
        })
        .then(() => undefined)
        .catch((err: unknown) => {
          dirty.current = true; // keep the edit, retry on the next change or flush
          console.error("Could not save the note", err);
        }),
    );
    return inFlight.current;
  }, []);

  const schedule = useCallback(() => {
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), AUTOSAVE_DELAY_MS);
  }, [flush]);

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
      schedule();
    },
    [schedule],
  );

  const setBanner = useCallback(
    (next: NoteBanner | null) => {
      setBannerState(next);
      setNote((current) => current ? { ...current, banner: next ?? undefined } : current);
      if (latest.current) latest.current = { ...latest.current, banner: next };
      schedule();
    },
    [schedule],
  );

  useEffect(() => {
    const off = window.kos.onFlushRequest(() => {
      void flush().finally(() => window.kos.flushDone());
    });
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [flush]);

  return { note, title, banner, setTitle, setDoc, setBanner };
}
