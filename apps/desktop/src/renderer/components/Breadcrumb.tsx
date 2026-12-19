import { ArrowLeft, ArrowRight, ChevronRight } from "lucide-react";
import { Glyph } from "./Glyph";

interface BreadcrumbProps {
  folderName: string;
  title: string;
}

export function Breadcrumb({ folderName, title }: BreadcrumbProps) {
  return (
    <div className="breadcrumb">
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
