import { Plus } from "lucide-react";
import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";

interface HslColor {
  h: number;
  s: number;
  l: number;
  a: number;
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

interface HighlightColorPickerProps {
  value: string;
  onChange: (color: string) => void;
}

const CUSTOM_SWATCH_STORAGE_KEY = "white:highlight-custom-swatches:v1";
const LEGACY_SWATCH_SLOTS = 24;
const TOTAL_SWATCH_SLOTS = 16;

// Two rows of eight colors, matching the compact pink-and-blue palette.
const DEFAULT_SWATCHES = [
  "#F7C8D1", "#F19BAC", "#E96F91", "#D94B7F", "#C52969", "#A91562", "#850D60", "#65094F",
  "#D3F2F9", "#A4E2F3", "#79C9EA", "#56B4E4", "#2597DC", "#1A78C5", "#135DA8", "#0D4385",
];

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

function hslToRgb({ h, s, l }: HslColor): RgbColor {
  const saturation = s / 100;
  const lightness = l / 100;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const hue = (((h % 360) + 360) % 360) / 60;
  const x = chroma * (1 - Math.abs((hue % 2) - 1));
  let red = 0;
  let green = 0;
  let blue = 0;

  if (hue < 1) {
    red = chroma;
    green = x;
  } else if (hue < 2) {
    red = x;
    green = chroma;
  } else if (hue < 3) {
    green = chroma;
    blue = x;
  } else if (hue < 4) {
    green = x;
    blue = chroma;
  } else if (hue < 5) {
    red = x;
    blue = chroma;
  } else {
    red = chroma;
    blue = x;
  }

  const match = lightness - chroma / 2;
  return {
    r: Math.round((red + match) * 255),
    g: Math.round((green + match) * 255),
    b: Math.round((blue + match) * 255),
  };
}

function rgbToHsl({ r, g, b }: RgbColor, a = 1): HslColor {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green);
  const delta = max - min;
  let h = 0;

  if (delta !== 0) {
    if (max === red) h = 60 * (((green - blue) / delta) % 6);
    else if (max === green) h = 60 * ((blue - red) / delta + 2);
    else h = 60 * ((red - green) / delta + 4);
  }

  const l = (max + min) / 2;
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  return {
    h: Math.round((h + 360) % 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
    a,
  };
}

function parseColor(value: string): HslColor {
  const hex = value.match(/^#([\da-f]{3}|[\da-f]{6})$/i);
  const hexValue = hex?.[1];
  if (hexValue) {
    const digits = hexValue.length === 3
      ? hexValue.split("").map((part) => part + part).join("")
      : hexValue;
    return rgbToHsl({
      r: Number.parseInt(digits.slice(0, 2), 16),
      g: Number.parseInt(digits.slice(2, 4), 16),
      b: Number.parseInt(digits.slice(4, 6), 16),
    });
  }

  const rgba = value.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+)%?)?\s*\)$/i);
  if (rgba) {
    const alphaText = rgba[4];
    const alpha = alphaText === undefined
      ? 1
      : clamp(Number(alphaText) / (value.includes("%") ? 100 : 1), 0, 1);
    return rgbToHsl({
      r: clamp(Number(rgba[1]), 0, 255),
      g: clamp(Number(rgba[2]), 0, 255),
      b: clamp(Number(rgba[3]), 0, 255),
    }, alpha);
  }

  return { h: 44, s: 55, l: 54, a: 0.38 };
}

function toHex(color: HslColor): string {
  const { r, g, b } = hslToRgb(color);
  return "#" + [r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("").toUpperCase();
}

function toCssColor(color: HslColor): string {
  const { r, g, b } = hslToRgb(color);
  return `rgba(${r}, ${g}, ${b}, ${Number(color.a.toFixed(2))})`;
}

function readSavedPalette(): string[] {
  if (typeof window === "undefined") return [...DEFAULT_SWATCHES];

  try {
    const raw = window.localStorage.getItem(CUSTOM_SWATCH_STORAGE_KEY)
      ?? window.localStorage.getItem("white:highlight-swatches:v1");
    if (!raw) return [...DEFAULT_SWATCHES];

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_SWATCHES];

    const savedColors = parsed.filter((item): item is string =>
      typeof item === "string" && /^#[\da-f]{6}$/i.test(item),
    ).map((item) => item.toUpperCase());

    // Sixteen entries are the current format and should remain in their exact slots.
    if (savedColors.length === TOTAL_SWATCH_SLOTS) return savedColors;

    // Migrate older 24-slot palettes without showing the removed green row.
    // The old layout was pink (0–7), green (8–15), then blue (16–23).
    // Earlier custom-only palettes occupied the final slots, so keep custom
    // colors only when they map to one of the two rows that remain visible.
    const palette = [...DEFAULT_SWATCHES];
    const legacyStart = Math.max(0, LEGACY_SWATCH_SLOTS - savedColors.length);
    savedColors.slice(0, LEGACY_SWATCH_SLOTS).forEach((swatch, index) => {
      const legacySlot = legacyStart + index;
      if (legacySlot < 8) palette[legacySlot] = swatch;
      else if (legacySlot >= 16) palette[legacySlot - 8] = swatch;
    });
    return palette;
  } catch {
    return [...DEFAULT_SWATCHES];
  }
}

export function HighlightColorPicker({ value, onChange }: HighlightColorPickerProps) {
  const [color, setColor] = useState<HslColor>(() => parseColor(value));
  const [paletteSwatches, setPaletteSwatches] = useState<string[]>(readSavedPalette);
  const [selectedPaletteSwatch, setSelectedPaletteSwatch] = useState<string | null>(() => {
    const alpha = parseColor(value).a;
    return paletteSwatches.find((swatch) =>
      toCssColor({ ...parseColor(swatch), a: alpha }) === value,
    ) ?? null;
  });
  const [isReplacingColor, setIsReplacingColor] = useState(false);

  useEffect(() => {
    if (isReplacingColor) return;
    const nextColor = parseColor(value);
    setColor(nextColor);
    const matchingSwatch = paletteSwatches.find((swatch) =>
      toCssColor({ ...parseColor(swatch), a: nextColor.a }) === value,
    ) ?? null;
    setSelectedPaletteSwatch(matchingSwatch);
  }, [value, isReplacingColor, paletteSwatches]);

  useEffect(() => {
    try {
      // Persist exactly 16 slots; custom colors replace a chosen palette color.
      window.localStorage.setItem(CUSTOM_SWATCH_STORAGE_KEY, JSON.stringify(paletteSwatches));
    } catch {
      // The palette remains usable when local preference storage is unavailable.
    }
  }, [paletteSwatches]);

  const updateDraft = (next: HslColor) => {
    setSelectedPaletteSwatch(null);
    setColor({
      h: clamp(Math.round(next.h), 0, 359),
      s: clamp(Math.round(next.s), 0, 100),
      l: clamp(Math.round(next.l), 0, 100),
      a: clamp(next.a, 0, 1),
    });
  };

  const updateFromPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    updateDraft({
      ...color,
      s: clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100),
      l: clamp(100 - ((event.clientY - rect.top) / rect.height) * 100, 0, 100),
    });
  };

  const selectPaletteColor = (swatch: string) => {
    if (isReplacingColor) return;

    const selected = { ...parseColor(swatch), a: color.a };
    setSelectedPaletteSwatch(swatch);
    setColor(selected);
    onChange(toCssColor(selected));
  };

  const replacePaletteColor = (index: number) => {
    if (!isReplacingColor) {
      const swatch = paletteSwatches[index];
      if (!swatch) return;
      selectPaletteColor(swatch);
      return;
    }

    const replacement = toHex(color);
    setPaletteSwatches((current) =>
      current.map((swatch, swatchIndex) => swatchIndex === index ? replacement : swatch),
    );
    onChange(toCssColor(color));
    setIsReplacingColor(false);
  };

  return (
    <section
      className={isReplacingColor ? "highlight-picker is-replacing" : "highlight-picker"}
      aria-label="Highlight color palette"
      onMouseDown={(event) => event.stopPropagation()}
    >
      <div className="highlight-picker__custom-editor">
        <div
          className="highlight-picker__field"
          style={{ backgroundColor: `hsl(${color.h} 100% 50%)` }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            updateFromPointer(event);
          }}
          onPointerMove={(event) => {
            if (event.buttons === 1) updateFromPointer(event);
          }}
          role="slider"
          aria-label="Saturation and lightness"
          aria-valuetext={`Saturation ${color.s}%, lightness ${color.l}%`}
          aria-valuemin={0}
          aria-valuemax={100}
          tabIndex={0}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 10 : 1;
            if (event.key === "ArrowRight") updateDraft({ ...color, s: color.s + step });
            else if (event.key === "ArrowLeft") updateDraft({ ...color, s: color.s - step });
            else if (event.key === "ArrowUp") updateDraft({ ...color, l: color.l + step });
            else if (event.key === "ArrowDown") updateDraft({ ...color, l: color.l - step });
          }}
        >
          <span className="highlight-picker__field-white" />
          <span className="highlight-picker__field-black" />
          <span
            className="highlight-picker__handle"
            style={{ left: `${color.s}%`, top: `${100 - color.l}%` }}
          />
        </div>

        <div className="highlight-picker__hue-row">
          <input
            className="highlight-picker__hue"
            type="range"
            min="0"
            max="359"
            value={color.h}
            aria-label="Hue"
            onChange={(event) => updateDraft({ ...color, h: Number(event.target.value) })}
          />
        </div>
      </div>

      <div className="highlight-picker__swatches">
        <h3 aria-live="polite">
          {isReplacingColor ? "Choose a color to replace" : "Color palette"}
        </h3>
        <div className="highlight-picker__swatches-grid">
          {paletteSwatches.map((swatch, index) => {
            const selected = swatch === selectedPaletteSwatch;
            return (
              <button
                key={index}
                type="button"
                className={
                  selected
                    ? "highlight-picker__swatch is-selected"
                    : "highlight-picker__swatch"
                }
                style={{ backgroundColor: swatch }}
                aria-label={
                  isReplacingColor
                    ? `Replace ${swatch} with ${toHex(color)}`
                    : `Use highlight color ${swatch}`
                }
                aria-pressed={selected}
                title={isReplacingColor ? `Replace ${swatch}` : swatch}
                onClick={() => replacePaletteColor(index)}
              />
            );
          })}
        </div>

        <div className="highlight-picker__custom-actions">
          <button
            type="button"
            className="highlight-picker__add-color"
            aria-pressed={isReplacingColor}
            onClick={() => setIsReplacingColor((current) => !current)}
          >
            {isReplacingColor ? null : <Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
            {isReplacingColor ? "Cancel" : "Add color"}
          </button>
        </div>
      </div>
    </section>
  );
}
