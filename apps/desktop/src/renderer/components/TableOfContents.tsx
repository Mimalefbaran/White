import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/core";

interface TableOfContentsHeading {
  id: string;
  level: number;
  label: string;
  pos: number;
}

interface TableOfContentsProps {
  editor: Editor | null;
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
export function TableOfContents({ editor }: TableOfContentsProps) {
  const [headings, setHeadings] = useState<TableOfContentsHeading[]>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);

  useEffect(() => {
    if (!editor || editor.isDestroyed) {
      setHeadings([]);
      setActiveHeadingId(null);
      return;
    }

    const updateHeadings = () => {
      const nextHeadings = readHeadings(editor);
      setHeadings(nextHeadings);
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

    updateActiveHeading();
    scrollContainer.addEventListener("scroll", updateActiveHeading, { passive: true });
    window.addEventListener("resize", updateActiveHeading);

    return () => {
      scrollContainer.removeEventListener("scroll", updateActiveHeading);
      window.removeEventListener("resize", updateActiveHeading);
    };
  }, [editor, headings]);

  if (!editor || headings.length === 0) return null;

  const navigateToHeading = (heading: TableOfContentsHeading) => {
    const element = editor.view.nodeDOM(heading.pos);
    if (!(element instanceof HTMLElement)) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    });
    setActiveHeadingId(heading.id);
  };

  const activeHeadingIndex = Math.max(
    0,
    headings.findIndex((heading) => heading.id === activeHeadingId),
  );

  return (
    <aside className="note-toc">
      <nav className="note-toc__nav" aria-label="Table of contents">
        <ol className="note-toc__list">
          <span
            className="note-toc__indicator"
            aria-hidden="true"
            style={{ transform: `translateY(${activeHeadingIndex * 38}px)` }}
          />
          {headings.map((heading) => (
            <li className="note-toc__item" key={heading.id}>
              <button
                type="button"
                className="note-toc__link"
                data-level={heading.level}
                aria-current={activeHeadingId === heading.id ? "location" : undefined}
                onClick={() => navigateToHeading(heading)}
                title={heading.label}
                dir="auto"
              >
                {heading.label}
              </button>
            </li>
          ))}
        </ol>
      </nav>
    </aside>
  );
}
