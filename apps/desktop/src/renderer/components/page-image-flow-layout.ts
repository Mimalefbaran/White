import type { NotePageImage } from "@kos/domain";
import type { EditorView } from "@tiptap/pm/view";
import {
  calculatePageImageTextWraps,
  type PageFlowRect,
  type PageImageTextWrap,
} from "./page-image-text-flow";

export const FLOW_PROBE_ID = "page-image-flow-probe";

/** A block that cannot wrap around an image, so it must sit fully above or below it. */
interface Barrier {
  end: number;
  element: HTMLElement;
  /** A divider may shorten beside a side image; only a full-width one displaces it. */
  divider: boolean;
}

function findBarriers(view: EditorView): Barrier[] {
  const barriers: Barrier[] = [];
  view.state.doc.forEach((node, offset) => {
    const element = view.nodeDOM(offset);
    if (!(element instanceof HTMLElement)) return;
    const style = getComputedStyle(element);
    if (
      /table|flex|grid|flow-root/.test(style.display) ||
      style.overflowY !== "visible" ||
      element.querySelector("table, hr")
    ) {
      barriers.push({ end: offset + node.nodeSize, element, divider: element.tagName === "HR" });
    }
  });
  return barriers;
}

/**
 * Places image exclusions section by section. Tables and dividers split the note:
 * images starting above one share a float before it (which pushes the block below
 * them), and images starting under it get their own float after it.
 *
 * `apply` must update the DOM synchronously, because each step measures it.
 */
export function layoutPageImageFlow(
  view: EditorView,
  images: readonly NotePageImage[],
  page: PageFlowRect,
  apply: (wraps: PageImageTextWrap[]) => void,
): void {
  const textRoot = view.dom;
  const pending = [...images].sort((a, b) => a.y - b.y);
  const placed: PageImageTextWrap[] = [];
  let position = 0;
  let start = 0;

  const wrapsFor = (members: readonly NotePageImage[]): PageImageTextWrap[] => {
    const { left, top, width, height } = textRoot.getBoundingClientRect();
    return calculatePageImageTextWraps(members, page, { left, top: top + start, width, height })
      .map((wrap) => ({ ...wrap, id: `${wrap.id}:${position}`, position }));
  };

  const root = textRoot.getBoundingClientRect();
  const hasFullWidthImage = images.some((image) =>
    calculatePageImageTextWraps([image], page, root)
      .reduce((sum, wrap) => sum + wrap.width, 0) >= root.width - 1);
  const barriers = images.length > 0
    ? findBarriers(view).filter((barrier) => !barrier.divider || hasFullWidthImage)
    : [];

  for (const barrier of barriers) {
    if (pending.length === 0) break;
    const members: NotePageImage[] = [];
    let wraps: PageImageTextWrap[] = [];

    // Top to bottom: each image is compared with the block as laid out by the
    // higher ones only, so an image dragged past a table really lands after it.
    for (let next = pending[0]; next; next = pending[0]) {
      apply([...placed, ...wraps]);
      const floatBottom = textRoot.getBoundingClientRect().top + start +
        Math.max(0, ...wraps.map((wrap) => wrap.height));
      const boundary = Math.max(barrier.element.getBoundingClientRect().bottom, floatBottom);
      if (page.top + next.y >= boundary - 0.5) break;
      members.push(next);
      pending.shift();
      wraps = wrapsFor(members);
    }

    placed.push(...wraps);
    position = barrier.end;
    // Measure where a float inserted after this block would naturally begin.
    apply([...placed, {
      id: FLOW_PROBE_ID, side: "left", position, width: 0, height: 0, shapeOutside: "none",
    }]);
    const probe = textRoot.querySelector(`[data-flow-wrap="${FLOW_PROBE_ID}"]`);
    if (probe) start = probe.getBoundingClientRect().top - textRoot.getBoundingClientRect().top;
  }

  apply([...placed, ...wrapsFor(pending)]);
}
