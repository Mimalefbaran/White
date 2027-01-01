import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";

interface TableOfContentsHeading {
  id: string;
  level: number;
  label: string;
  pos: number;
}

interface TableOfContentsProps {
  editor: Editor | null;
  direction?: "rtl" | "ltr";
}

function summarizeText(text: string): string {
  const normalized = text.replace(/\s+/gu, " ").trim();
  if (!normalized) return "";

  const sentences = (normalized.match(/[^.!?؟]+(?:[.!?؟]+|$)/gu) ?? [normalized])
    .map((sentence) => sentence.trim())
    .filter(Boolean);

  let selected: string[];
  if (sentences.length <= 2) {
    selected = sentences;
  } else {
    const stopWords = new Set([
      "the", "and", "for", "are", "but", "not", "you", "all", "any", "can",
      "had", "her", "was", "one", "our", "out", "this", "that", "with", "from",
      "have", "has", "its", "into", "than", "then", "them", "they", "their",
    ]);
    const frequencies = new Map<string, number>();
    const sentenceWords = sentences.map((sentence) =>
      sentence.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [],
    );

    for (const words of sentenceWords) {
      for (const word of words) {
        if (!stopWords.has(word)) frequencies.set(word, (frequencies.get(word) ?? 0) + 1);
      }
    }

    selected = sentences
      .map((sentence, index) => {
        const words = (sentenceWords[index] ?? []).filter((word) => !stopWords.has(word));
        const score = words.reduce((sum, word) => sum + (frequencies.get(word) ?? 0), 0);
        return { sentence, index, score: score / Math.sqrt(Math.max(1, words.length)) };
      })
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, 2)
      .sort((a, b) => a.index - b.index)
      .map(({ sentence }) => sentence);
  }

  const summary = selected.join(" ");
  if (summary.length <= 320) return summary;
  const shortened = summary.slice(0, 317);
  const lastSpace = shortened.lastIndexOf(" ");
  return `${shortened.slice(0, lastSpace > 220 ? lastSpace : 317).trimEnd()}…`;
}

function summarizeHeading(
  editor: Editor,
  heading: TableOfContentsHeading,
): string {
  const paragraphs: string[] = [];
  let insideSection = false;

  editor.state.doc.forEach((node, pos) => {
    if (node.type.name === "heading") {
      if (pos === heading.pos) insideSection = true;
      else if (insideSection) insideSection = false;
      return;
    }

    if (!insideSection) return;
    if (!["paragraph", "blockquote", "bulletList", "orderedList", "taskList"].includes(node.type.name)) {
      return;
    }

    const text = node.textContent.replace(/\s+/gu, " ").trim();
    if (text) paragraphs.push(text);
  });

  return summarizeText(paragraphs.join(" "));
}

function readHeadings(editor: Editor): TableOfContentsHeading[] {
  const headings: TableOfContentsHeading[] = [];

  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== "heading") return;

    const label = node.textContent.trim();
    if (!label) return;

    const rawId: unknown = node.attrs.id;
    const id = typeof rawId === "string" && rawId.trim() !== ""
      ? rawId
      : `heading-${pos}`;
    const rawLevel: unknown = node.attrs.level;
    const level = typeof rawLevel === "number"
      ? Math.min(6, Math.max(1, rawLevel))
      : 1;

    headings.push({ id, level, label, pos });
  });

  return headings;
}

/** A live, scroll-aware outline generated from the note's actual heading nodes. */
export function TableOfContents({ editor, direction = "ltr" }: TableOfContentsProps) {
  const [headings, setHeadings] = useState<TableOfContentsHeading[]>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [summaryHeadingId, setSummaryHeadingId] = useState<string | null>(null);
  const [indicatorGeometry, setIndicatorGeometry] = useState({ top: 0, height: 34, duration: 260 });
  const tocListRef = useRef<HTMLOListElement | null>(null);
  const navigationTargetRef = useRef<string | null>(null);
  const navigationTimerRef = useRef<number | null>(null);
  const finishNavigationRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!editor || editor.isDestroyed) {
      setHeadings([]);
      setActiveHeadingId(null);
      return;
    }

    const updateHeadings = () => {
      const nextHeadings = readHeadings(editor);
      setHeadings(nextHeadings);
      setSummaryHeadingId((current) =>
        nextHeadings.some((heading) => heading.id === current) ? current : null,
      );
      setActiveHeadingId((current) =>
        nextHeadings.some((heading) => heading.id === current)
          ? current
          : nextHeadings[0]?.id ?? null,
      );
    };

    updateHeadings();
    editor.on("update", updateHeadings);
    return () => {
      editor.off("update", updateHeadings);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || headings.length === 0) return;

    const scrollContainer = document.querySelector(".main");
    if (!(scrollContainer instanceof HTMLElement)) return;

    const updateActiveHeading = () => {
      if (navigationTargetRef.current) return;

      const maxScrollTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
      const isAtBottom = maxScrollTop > 2 && scrollContainer.scrollTop >= maxScrollTop - 2;

      // The final heading may never cross the activation line because scrolling
      // is clamped at the bottom of the document. Treat the bottom boundary as
      // belonging to the final section so it cannot leave the previous title active.
      if (isAtBottom) {
        setActiveHeadingId(headings[headings.length - 1]?.id ?? null);
        return;
      }

      const rootTop = scrollContainer.getBoundingClientRect().top;
      const activationLine = rootTop + Math.min(220, scrollContainer.clientHeight * 0.28);
      let activeId = headings[0]?.id ?? null;

      for (const heading of headings) {
        const element = editor.view.nodeDOM(heading.pos);
        if (!(element instanceof HTMLElement)) continue;

        if (element.getBoundingClientRect().top <= activationLine) {
          activeId = heading.id;
        } else {
          break;
        }
      }

      setActiveHeadingId(activeId);
    };

    const finishNavigation = () => {
      if (navigationTimerRef.current !== null) {
        window.clearTimeout(navigationTimerRef.current);
        navigationTimerRef.current = null;
      }
      // Keep the clicked destination active after smooth scrolling completes.
      // Manual scrolling will resume normal position-based section tracking.
      navigationTargetRef.current = null;
    };
    finishNavigationRef.current = finishNavigation;

    const handleScroll = () => {
      // While a TOC click is animating, keep its destination selected. Re-reading
      // the activation line on every animation frame made the marker jump back
      // to earlier headings and then chase the destination down the page.
      if (navigationTargetRef.current) {
        if (navigationTimerRef.current !== null) {
          window.clearTimeout(navigationTimerRef.current);
        }
        navigationTimerRef.current = window.setTimeout(finishNavigation, 500);
        return;
      }

      updateActiveHeading();
    };

    const handleScrollEnd = () => {
      // Keep the clicked destination active briefly after scrollend as Chromium
      // may still deliver a trailing scroll event. Unlocking in the scrollend
      // handler itself let that final event immediately select the prior heading.
      if (!navigationTargetRef.current) return;
      if (navigationTimerRef.current !== null) {
        window.clearTimeout(navigationTimerRef.current);
      }
      navigationTimerRef.current = window.setTimeout(finishNavigation, 500);
    };

    const handleManualScrollIntent = (event: Event) => {
      // Pointer events from a TOC link are part of heading navigation, not a
      // request to interrupt it. In particular, the second pointerdown of a
      // double-click must not release the destination lock mid-scroll.
      if (
        event.target instanceof Element &&
        event.target.closest(".note-toc__link")
      ) {
        return;
      }

      if (!navigationTargetRef.current) return;
      finishNavigation();
      updateActiveHeading();
    };

    updateActiveHeading();
    scrollContainer.addEventListener("scroll", handleScroll, { passive: true });
    scrollContainer.addEventListener("scrollend", handleScrollEnd);
    scrollContainer.addEventListener("wheel", handleManualScrollIntent, { passive: true });
    scrollContainer.addEventListener("touchstart", handleManualScrollIntent, { passive: true });
    scrollContainer.addEventListener("pointerdown", handleManualScrollIntent, { passive: true });
    window.addEventListener("resize", updateActiveHeading);

    return () => {
      scrollContainer.removeEventListener("scroll", handleScroll);
      scrollContainer.removeEventListener("scrollend", handleScrollEnd);
      scrollContainer.removeEventListener("wheel", handleManualScrollIntent);
      scrollContainer.removeEventListener("touchstart", handleManualScrollIntent);
      scrollContainer.removeEventListener("pointerdown", handleManualScrollIntent);
      window.removeEventListener("resize", updateActiveHeading);
      if (navigationTimerRef.current !== null) {
        window.clearTimeout(navigationTimerRef.current);
        navigationTimerRef.current = null;
      }
      navigationTargetRef.current = null;
      finishNavigationRef.current = () => {};
    };
  }, [editor, headings]);

  useLayoutEffect(() => {
    const list = tocListRef.current;
    if (!list) return;

    const activeLink = Array.from(
      list.querySelectorAll<HTMLButtonElement>(".note-toc__link"),
    ).find((link) => link.getAttribute("aria-current") === "location");
    const activeItem = activeLink?.closest<HTMLElement>(".note-toc__item");
    if (!activeItem) return;

    const listRect = list.getBoundingClientRect();
    const itemRect = activeItem.getBoundingClientRect();
    const nextGeometry = {
      top: itemRect.top - listRect.top,
      height: itemRect.height,
    };

    setIndicatorGeometry((current) => {
      if (
        Math.abs(current.top - nextGeometry.top) < 0.25 &&
        Math.abs(current.height - nextGeometry.height) < 0.25
      ) {
        return current;
      }

      // Keep a steady visual pace: longer jumps receive proportionally more
      // time, with sensible bounds for short and very long outlines.
      const distance = Math.abs(current.top - nextGeometry.top);
      const duration = Math.min(1000, Math.max(260, Math.round(distance * 2)));
      return { ...nextGeometry, duration };
    });
  }, [activeHeadingId, headings]);

  if (!editor || headings.length === 0) return null;

  const navigateToHeading = (heading: TableOfContentsHeading) => {
    const element = editor.view.nodeDOM(heading.pos);
    if (!(element instanceof HTMLElement)) return;

    navigationTargetRef.current = heading.id;
    setActiveHeadingId(heading.id);

    if (navigationTimerRef.current !== null) {
      window.clearTimeout(navigationTimerRef.current);
    }
    // A fallback also covers browsers that do not emit scroll events when the
    // target is already in view. Real scrolling resets this timer until it stops.
    navigationTimerRef.current = window.setTimeout(() => {
      finishNavigationRef.current();
    }, 2000);

    const reducedMotion =
      document.documentElement.dataset.reducedMotion === "true" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    });
  };
  const summaryHeading = headings.find((heading) => heading.id === summaryHeadingId) ?? null;
  const summary = summaryHeading && editor ? summarizeHeading(editor, summaryHeading) : "";

  return (
    <aside className="note-toc" dir={direction}>
      <nav className="note-toc__nav" aria-label="Table of contents">
        <ol className="note-toc__list" ref={tocListRef} dir={direction}>
          <span
            className="note-toc__indicator"
            aria-hidden="true"
            style={{
              height: `${indicatorGeometry.height}px`,
              transform: `translateY(${indicatorGeometry.top}px)`,
              transitionDuration: `${indicatorGeometry.duration}ms`,
            }}
          />
          {headings.map((heading) => (
            <li className="note-toc__item" key={heading.id}>
              <button
                type="button"
                className="note-toc__link"
                data-level={heading.level}
                aria-current={activeHeadingId === heading.id ? "location" : undefined}
                onClick={() => navigateToHeading(heading)}
                onDoubleClick={() => setSummaryHeadingId(heading.id)}
                aria-expanded={summaryHeadingId === heading.id}
                title="Double-click to show a summary"
              >
                {heading.label}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      {summaryHeading && (
        <section className="note-toc__summary" aria-label={`Summary: ${summaryHeading.label}`}>
          <div className="note-toc__summary-header">
            <span className="note-toc__summary-title">Summary</span>
            <button
              type="button"
              className="note-toc__summary-close"
              aria-label="Close summary"
              onClick={() => setSummaryHeadingId(null)}
            >
              ×
            </button>
          </div>
          <p className="note-toc__summary-heading" dir={direction}>{summaryHeading.label}</p>
          <p className="note-toc__summary-text" dir={direction}>
            {summary || "No paragraph under this heading yet."}
          </p>
        </section>
      )}
    </aside>
  );
}
