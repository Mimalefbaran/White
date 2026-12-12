import type { LucideIcon } from "lucide-react";

interface GlyphProps {
  icon: LucideIcon;
  /** Icon box in CSS px. */
  size?: number;
  /** Stroke width in CSS px (not scaled with size). */
  stroke?: number;
}

/** Lucide icon with a constant on-screen stroke width. */
export function Glyph({ icon: Icon, size = 18, stroke = 2 }: GlyphProps) {
  return <Icon size={size} strokeWidth={stroke} absoluteStrokeWidth aria-hidden="true" focusable="false" />;
}
