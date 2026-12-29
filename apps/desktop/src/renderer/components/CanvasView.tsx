import { useRef, type CSSProperties, type Dispatch, type SetStateAction } from "react";
import { Frame, Lasso, MousePointer2, Scan, Square, Type, ZoomIn, ZoomOut, type LucideIcon } from "lucide-react";
import { Breadcrumb } from "./Breadcrumb";
import { Glyph } from "./Glyph";

export interface Viewport { x: number; y: number; scale: number }
export const HOME_VIEWPORT: Viewport = { x: 0, y: 0, scale: 1 };

/** Scales around a point (canvas coordinates) so that point stays put. */
function zoomAt(view: Viewport, factor: number, px: number, py: number): Viewport {
  const scale = Math.min(3, Math.max(0.5, view.scale * factor));
  const k = scale / view.scale;
  return { scale, x: px - (px - view.x) * k, y: py - (py - view.y) * k };
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [48, 0], ArrowRight: [-48, 0], ArrowUp: [0, 48], ArrowDown: [0, -48],
};

// Only zoom and fit are wired; the drawing tools need a canvas data model first.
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

interface CanvasViewProps {
  viewport: Viewport;
  onViewportChange: Dispatch<SetStateAction<Viewport>>;
  onBack: () => void;
}

export function CanvasView({ viewport, onViewportChange, onBack }: CanvasViewProps) {
  const canvasRef = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const pan = (dx: number, dy: number) => onViewportChange((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  const zoomCentre = (factor: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (rect) onViewportChange((v) => zoomAt(v, factor, rect.width / 2, rect.height / 2));
  };
  const actions: Record<string, () => void> = {
    "Zoom in": () => zoomCentre(1.25),
    "Zoom out": () => zoomCentre(0.8),
    "Fit to screen": () => onViewportChange(HOME_VIEWPORT),
  };

  return (
    <>
      <main
        ref={canvasRef}
        className="canvas"
        aria-label="Canvas board"
        tabIndex={0}
        data-pan={`${viewport.x},${viewport.y}`}
        style={{ "--pan-x": `${viewport.x}px`, "--pan-y": `${viewport.y}px`, "--zoom": viewport.scale } as CSSProperties}
        onPointerDown={(event) => {
          if (event.button > 1 || (event.target as Element).closest(".canvas__nav")) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        }}
        onPointerMove={(event) => {
          const last = drag.current;
          if (last?.id !== event.pointerId) return;
          drag.current = { id: last.id, x: event.clientX, y: event.clientY };
          pan(event.clientX - last.x, event.clientY - last.y);
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onWheel={(event) => {
          if (event.ctrlKey || event.metaKey) {
            const rect = event.currentTarget.getBoundingClientRect();
            const factor = Math.exp(-Math.max(-50, Math.min(50, event.deltaY)) * 0.005);
            const px = event.clientX - rect.left;
            const py = event.clientY - rect.top;
            onViewportChange((v) => zoomAt(v, factor, px, py));
          } else if (event.shiftKey && !event.deltaX) pan(-event.deltaY, 0);
          else pan(-event.deltaX, -event.deltaY);
        }}
        onKeyDown={(event) => {
          const step = ARROWS[event.key];
          if (!step || event.target !== event.currentTarget) return;
          event.preventDefault();
          pan(...step);
        }}
      >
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
          <button key={label} type="button" className="icon-btn canvas-tools__btn" aria-label={label} title={label} onClick={actions[label]}>
            <Glyph icon={icon} />
          </button>
        ))}
      </div>
    </>
  );
}
