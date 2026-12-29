import { Frame, Lasso, MousePointer2, Scan, Square, Type, ZoomIn, ZoomOut, type LucideIcon } from "lucide-react";
import { Breadcrumb } from "./Breadcrumb";
import { Glyph } from "./Glyph";

// Like the other design fixtures, these are not wired yet: canvas behaviour is not designed.
const TOOLS: readonly { label: string; icon: LucideIcon }[] = [
  { label: "Zoom in", icon: ZoomIn },
  { label: "Zoom out", icon: ZoomOut },
  { label: "Select", icon: MousePointer2 },
  { label: "Frame", icon: Frame },
  { label: "Rectangle", icon: Square },
  { label: "Lasso", icon: Lasso },
  { label: "Text", icon: Type },
  { label: "Fit to screen", icon: Scan },
];

export function CanvasView({ onBack }: { onBack: () => void }) {
  return (
    <>
      <main className="canvas" aria-label="Canvas board">
        <div
          className="canvas__nav"
          onClick={(event) => {
            if ((event.target as Element).closest("[aria-label='Back']")) onBack();
          }}
        >
          <Breadcrumb folderName="Canvas" title="Board" />
        </div>
      </main>
      <div className="canvas-tools" role="toolbar" aria-label="Canvas tools" aria-orientation="vertical">
        {TOOLS.map(({ label, icon }) => (
          <button key={label} type="button" className="icon-btn canvas-tools__btn" aria-label={label} title={label}>
            <Glyph icon={icon} />
          </button>
        ))}
      </div>
    </>
  );
}
