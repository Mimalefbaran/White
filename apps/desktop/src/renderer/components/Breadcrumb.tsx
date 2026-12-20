import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronRight } from "lucide-react";
import { Glyph } from "./Glyph";

interface BreadcrumbProps {
  folderName: string;
  title: string;
}

export function Breadcrumb({ folderName, title }: BreadcrumbProps) {
  const breadcrumbRef = useRef<HTMLDivElement>(null);
  const [pathAvailable, setPathAvailable] = useState(false);

  useLayoutEffect(() => {
    const breadcrumb = breadcrumbRef.current;
    const row = breadcrumb?.closest<HTMLElement>(".editor-toolbar-row");
    const path = breadcrumb?.querySelector<HTMLElement>(".breadcrumb__path");
    const tools = row?.querySelector<HTMLElement>(".editing-toolbar__tools");
    const firstToolbarButton = tools?.querySelector<HTMLElement>(".editing-toolbar__button");

    if (!breadcrumb || !row || !path || !tools || !firstToolbarButton) {
      setPathAvailable(false);
      return;
    }

    const updatePathAvailability = () => {
      const pathStart = breadcrumb.getBoundingClientRect().left + 72;
      const firstButtonStart = firstToolbarButton.getBoundingClientRect().left;
      const requiredWidth = path.getBoundingClientRect().width;
      const availableWidth = firstButtonStart - pathStart;

      // Keep a small gap between the full breadcrumb path and the first tool.
      setPathAvailable(availableWidth >= requiredWidth + 4);
    };

    const resizeObserver = new ResizeObserver(updatePathAvailability);
    [row, breadcrumb, path, tools, firstToolbarButton].forEach((element) => {
      resizeObserver.observe(element);
    });

    window.addEventListener("resize", updatePathAvailability);
    tools.addEventListener("scroll", updatePathAvailability, { passive: true });
    updatePathAvailability();

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", updatePathAvailability);
      tools.removeEventListener("scroll", updatePathAvailability);
    };
  }, [folderName, title]);

  return (
    <div
      ref={breadcrumbRef}
      className={pathAvailable ? "breadcrumb breadcrumb--path-available" : "breadcrumb"}
    >
      <button type="button" className="icon-btn breadcrumb__nav" aria-label="Back">
        <Glyph icon={ArrowLeft} size={19} />
      </button>
      <button type="button" className="icon-btn breadcrumb__nav" aria-label="Forward">
        <Glyph icon={ArrowRight} size={19} />
      </button>
      <div className="breadcrumb__path">
        <span className="breadcrumb__crumb">{folderName}</span>
        <span className="breadcrumb__sep">
          <Glyph icon={ChevronRight} size={20} />
        </span>
        <span className="breadcrumb__crumb">{title}</span>
      </div>
    </div>
  );
}
