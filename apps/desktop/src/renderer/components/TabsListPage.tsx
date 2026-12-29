import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  MoreVertical,
  Image as ImageIcon,
} from "lucide-react";
import type { NotePageImage, PMNode } from "@kos/domain";
import { Glyph } from "./Glyph";

interface TabsListPageProps {
  noteTitle: string;
  noteDoc: PMNode;
  pageImageCount: number;
  coverImage: NotePageImage | null;
  onSelectNote: () => void;
}

interface TabsListSectionProps {
  id: string;
  title: string;
  metadata?: string;
  defaultExpanded?: boolean;
  children?: ReactNode;
}

function TabsListSection({
  id,
  title,
  metadata,
  defaultExpanded = false,
  children,
}: TabsListSectionProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <section className="tabs-list__section" data-tab-section={id}>
      <button
        type="button"
        className="tabs-list__toggle"
        aria-expanded={expanded}
        aria-controls={"tabs-list-content-" + id}
        onClick={() => setExpanded((current) => !current)}
      >
        <span className="tabs-list__section-copy">
          <span className="tabs-list__section-title">{title}</span>
          {metadata && <span className="tabs-list__section-meta">{metadata}</span>}
        </span>
        <span className={expanded ? "tabs-list__chevron tabs-list__chevron--expanded" : "tabs-list__chevron"}>
          <Glyph icon={ChevronDown} size={18} stroke={2.2} />
        </span>
      </button>
      <div id={"tabs-list-content-" + id} className="tabs-list__content" hidden={!expanded}>
        {children}
      </div>
    </section>
  );
}

function collectText(node: PMNode): string {
  if (typeof node.text === "string") return node.text;
  return (node.content ?? []).map(collectText).filter(Boolean).join(" ");
}

function countImageNodes(node: PMNode): number {
  return (node.type === "image" ? 1 : 0) +
    (node.content ?? []).reduce((count, child) => count + countImageNodes(child), 0);
}

function PreviewCover({ image }: { image: NotePageImage | null }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);

  if (!image || failedSource === image.src) {
    return (
      <div
        className="tabs-list__preview-cover tabs-list__preview-cover--empty"
        aria-hidden="true"
      >
        <Glyph icon={ImageIcon} size={28} stroke={1.35} />
        <span>No cover image</span>
      </div>
    );
  }

  return (
    <div className="tabs-list__preview-cover">
      <img
        src={image.src}
        alt=""
        aria-hidden="true"
        draggable={false}
        loading="eager"
        style={{
          objectPosition: (image.crop?.x ?? 50) + "% " + (image.crop?.y ?? 50) + "%",
        }}
        onError={() => setFailedSource(image.src)}
      />
    </div>
  );
}

/** A compact overview opened from the Tab List control in the top bar. */
export function TabsListPage({ noteTitle, noteDoc, pageImageCount, coverImage, onSelectNote }: TabsListPageProps) {
  const preview = useMemo(() => {
    const text = collectText(noteDoc).replace(/\s+/g, " ").trim().slice(0, 346);
    const words = text ? text.split(/\s+/).length : 0;
    const imageCount = Math.max(1, pageImageCount + countImageNodes(noteDoc));
    return {
      text,
      metadata: words + " words | " + text.length + " characters | " + imageCount + " image" + (imageCount === 1 ? "" : "s"),
    };
  }, [noteDoc, pageImageCount]);

  return (
    <div className="tabs-list">
      <div className="tabs-list__toolbar">
        <div className="tabs-list__history">
          <button type="button" className="tabs-list__toolbar-button" aria-label="Back">
            <Glyph icon={ArrowLeft} size={19} />
          </button>
          <button type="button" className="tabs-list__toolbar-button" aria-label="Forward">
            <Glyph icon={ArrowRight} size={19} />
          </button>
        </div>
        <button type="button" className="tabs-list__toolbar-button" aria-label="More options">
          <Glyph icon={MoreVertical} size={19} />
        </button>
      </div>

      <div className="tabs-list__sections">
        <TabsListSection
          id="note"
          title={noteTitle}
          metadata={preview.metadata}
          defaultExpanded
        >
          <button
            type="button"
            className="tabs-list__preview"
            onClick={onSelectNote}
            aria-label={"Open " + noteTitle}
          >
            <PreviewCover image={coverImage} />
            <span className="tabs-list__preview-body">
              <strong className="tabs-list__preview-title">{noteTitle}</strong>
              <span className="tabs-list__preview-text">{preview.text}</span>
              <span className="tabs-list__preview-divider" />
            </span>
          </button>
        </TabsListSection>

        <TabsListSection
          id="calendar"
          title="Calendar"
          metadata="45 events | 4 tasks | 3 reminders"
        >
          <p className="tabs-list__placeholder">Calendar overview</p>
        </TabsListSection>

        <TabsListSection
          id="canvas"
          title="Canvas"
          metadata="2 notes | 5 citation | 7 ink"
        >
          <p className="tabs-list__placeholder">Canvas overview</p>
        </TabsListSection>
      </div>
    </div>
  );
}
