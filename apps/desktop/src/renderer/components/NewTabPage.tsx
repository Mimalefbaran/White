import { useState, type ReactNode } from "react";
import { ArrowUpRight, ChevronDown, FileText } from "lucide-react";
import { Glyph } from "./Glyph";

interface RecentSectionProps {
  id: string;
  title: string;
  description: string;
  emptyMessage: string;
  children?: ReactNode;
}

function RecentSection({
  id,
  title,
  description,
  emptyMessage,
  children,
}: RecentSectionProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="new-tab__section" data-section={id}>
      <button
        type="button"
        className={
          expanded
            ? "new-tab__toggle new-tab__toggle--expanded"
            : "new-tab__toggle"
        }
        aria-expanded={expanded}
        aria-controls={"new-tab-" + id}
        onClick={() => setExpanded((current) => !current)}
      >
        <span className="new-tab__copy">
          <span className="new-tab__title">{title}</span>
          <span className="new-tab__description">{description}</span>
        </span>
        <Glyph icon={ChevronDown} size={18} stroke={2.2} />
      </button>
      <div
        id={"new-tab-" + id}
        className="new-tab__content"
        hidden={!expanded}
      >
        {children ?? <p className="new-tab__empty">{emptyMessage}</p>}
      </div>
    </section>
  );
}

interface NewTabPageProps {
  recentFileTitle: string;
  onOpenRecentFile: () => void;
}

/** Empty-tab landing page shown when the New Tab is active. */
export function NewTabPage({
  recentFileTitle,
  onOpenRecentFile,
}: NewTabPageProps) {
  return (
    <div className="new-tab-page">
      <div className="new-tab__sections">
        <RecentSection
          id="files"
          title="Recent files"
          description="Quickly access your recently opened or edited files."
          emptyMessage="No recent files yet."
        >
          <button
            type="button"
            className="new-tab__recent-file"
            dir="auto"
            aria-label={`Open recent file: ${recentFileTitle}`}
            title={recentFileTitle}
            onClick={onOpenRecentFile}
          >
            <span className="new-tab__recent-file-icon" aria-hidden="true">
              <Glyph icon={FileText} size={17} stroke={1.7} />
            </span>
            <span className="new-tab__recent-file-copy">
              <span className="new-tab__recent-file-title" dir="auto">
                {recentFileTitle}
              </span>
              <span className="new-tab__recent-file-hint">Open recent file</span>
            </span>
            <span className="new-tab__recent-file-action" aria-hidden="true">
              <Glyph icon={ArrowUpRight} size={15} stroke={1.8} />
            </span>
          </button>
        </RecentSection>
        <RecentSection
          id="searches"
          title="Recent searches"
          description="View and revisit your recent search queries."
          emptyMessage="No recent searches yet."
        />
        <RecentSection
          id="tabs"
          title="Recent tabs"
          description="Easily return to your recently opened tabs."
          emptyMessage="No recent tabs yet."
        />
        <RecentSection
          id="events"
          title="Recent events"
          description="Review your latest recorded activities and events."
          emptyMessage="No recent events yet."
        />
      </div>
    </div>
  );
}
