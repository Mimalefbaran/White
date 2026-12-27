import { useCallback, useEffect, useRef, useState } from "react";
import type { PMNode } from "@kos/domain";
import type { NoteDto } from "../shared/ipc";

const AUTOSAVE_DELAY_MS = 800;

export interface NoteState {
  note: NoteDto | null;
  title: string;
  setTitle: (title: string) => void;
  setDoc: (doc: PMNode) => void;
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
  const latest = useRef<{ title: string; doc: PMNode } | null>(null);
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
        latest.current = { title: n.title, doc: n.doc };
        setTitleState(n.title);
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
    inFlight.current = inFlight.current
      .catch(() => undefined)
      .then(() => window.kos.saveNote({ id, title: data.title, doc: data.doc }))
      .then(() => undefined)
      .catch((err: unknown) => {
        dirty.current = true; // keep the edit, retry on the next change or flush
        throw err;
      });
    return inFlight.current;
  }, []);

  const schedule = useCallback(() => {
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void flush().catch((err: unknown) => console.error("Could not autosave the note", err));
    }, AUTOSAVE_DELAY_MS);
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

  useEffect(() => {
    const off = window.kos.onFlushRequest(() => {
      void flush()
        .then(() => window.kos.flushDone())
        .catch((err: unknown) => {
          const message = err instanceof Error ? err.message : "The pending note could not be saved.";
          window.kos.flushFailed(message);
          console.error("Could not flush the note before locking or closing", err);
        });
    });
    const onHide = () => {
      if (document.visibilityState === "hidden") {
        void flush().catch((err: unknown) => console.error("Could not save the note when hiding the window", err));
      }
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      off();
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [flush]);

  return { note, title, setTitle, setDoc };
}
