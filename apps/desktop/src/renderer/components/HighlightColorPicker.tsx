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
const CUSTOM_SWATCH_LIMIT = 18;
const TOTAL_SWATCH_SLOTS = 24;

// Six soft primary hues chosen to work well as text highlights.
const PRESET_SWATCHES = [
  "#FF9A8B", // Red
  "#FFC078", // Orange
  "#FFE08A", // Yellow
  "#91D69A", // Green
  "#91B5FF", // Blue
  "#D7A7FA", // Purple
];

const LEGACY_PRESET_SWATCHES = [
  "#1708FF",
  "#000000",
  "#FFFFFF",
  "#FFC400",
  "#FF4B00",
  "#E100F4",
  "#00DDEB",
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
  const min = Math.min(red, green, blue);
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

function readSavedCustomSwatches(): string[] {
  if (typeof window === "undefined") return [];
  try {
    // Migrate custom colors from the previous 24-slot palette.
    const raw = window.localStorage.getItem(CUSTOM_SWATCH_STORAGE_KEY)
      ?? window.localStorage.getItem("white:highlight-swatches:v1");
    if (!raw) return [];

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const excluded = new Set([...PRESET_SWATCHES, ...LEGACY_PRESET_SWATCHES]);
    const colors = parsed.filter((item): item is string =>
      typeof item === "string" && /^#[\da-f]{6}$/i.test(item),
    ).map((item) => item.toUpperCase());

    return [...new Set(colors.filter((item) => !excluded.has(item)))].slice(0, CUSTOM_SWATCH_LIMIT);
  } catch {
    return [];
  }
}

export function HighlightColorPicker({ value, onChange }: HighlightColorPickerProps) {
  const [color, setColor] = useState<HslColor>(() => parseColor(value));
  const [hexDraft, setHexDraft] = useState(() => toHex(parseColor(value)));
  const [customSwatches, setCustomSwatches] = useState<string[]>(readSavedCustomSwatches);
  const [isAddingColor, setIsAddingColor] = useState(false);

  useEffect(() => {
    if (isAddingColor) return;
    const next = parseColor(value);
    setColor(next);
    setHexDraft(toHex(next));
  }, [value, isAddingColor]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_SWATCH_STORAGE_KEY, JSON.stringify(customSwatches));
    } catch {
      // The palette remains usable when local preference storage is unavailable.
    }
  }, [customSwatches]);

  const updateDraft = (next: HslColor) => {
    const normalized = {
      h: clamp(Math.round(next.h), 0, 359),
      s: clamp(Math.round(next.s), 0, 100),
      l: clamp(Math.round(next.l), 0, 100),
      a: clamp(next.a, 0, 1),
    };
    setColor(normalized);
    setHexDraft(toHex(normalized));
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

  const selectSwatch = (swatch: string) => {
    const selected = { ...parseColor(swatch), a: color.a };
    setColor(selected);
    setHexDraft(toHex(selected));
    onChange(toCssColor(selected));
    setIsAddingColor(false);
  };

  const openCustomColor = () => {
    const current = parseColor(value);
    setColor(current);
    setHexDraft(toHex(current));
    setIsAddingColor(true);
  };

  const cancelCustomColor = () => {
    const current = parseColor(value);
    setColor(current);
    setHexDraft(toHex(current));
    setIsAddingColor(false);
  };

  const addCustomColor = () => {
    const hex = toHex(color);
    if (!PRESET_SWATCHES.includes(hex)) {
      setCustomSwatches((current) => {
        if (current.includes(hex)) return current;
        return [...current, hex].slice(0, CUSTOM_SWATCH_LIMIT);
      });
    }
    onChange(toCssColor(color));
    setIsAddingColor(false);
  };

  return (
    <section
      className="highlight-picker"
      aria-label="Highlight color palette"
      onMouseDown={(event) => event.stopPropagation()}
    >
      {isAddingColor && (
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

          <div className="highlight-picker__custom-footer">
            <div className="highlight-picker__hex-row">
              <span className="highlight-picker__hex-label">Hex</span>
              <label className="highlight-picker__hex-input-wrap">
                <span className="highlight-picker__hex-preview" style={{ backgroundColor: toHex(color) }} />
                <input
                className="highlight-picker__hex-input"
                value={hexDraft}
                spellCheck={false}
                maxLength={7}
                aria-label="Hex color"
                onChange={(event) => {
                  const next = event.target.value.toUpperCase();
                  setHexDraft(next);
                  if (/^#[\da-f]{6}$/i.test(next)) {
                    updateDraft({ ...parseColor(next), a: color.a });
                  }
                }}
                onBlur={() => setHexDraft(toHex(color))}
                onKeyDown={(event) => {
                  if (event.key === "Enter") addCustomColor();
                  if (event.key === "Escape") cancelCustomColor();
                }}
                />
              </label>
            </div>
            <div className="highlight-picker__custom-actions">
              <button type="button" className="is-secondary" onClick={cancelCustomColor}>Cancel</button>
              <button type="button" onClick={addCustomColor}>Add color</button>
            </div>
          </div>
        </div>
      )}

      <div className="highlight-picker__swatches">
        <h3>Swatches</h3>
        <div className="highlight-picker__swatches-grid">
          {PRESET_SWATCHES.concat(customSwatches).map((swatch) => (
            <button
              key={swatch}
              type="button"
              className={
                swatch === toHex(color)
                  ? "highlight-picker__swatch is-selected"
                  : "highlight-picker__swatch"
              }
              style={{ backgroundColor: swatch }}
              aria-label={`Use highlight color ${swatch}`}
              aria-pressed={swatch === toHex(color)}
              title={swatch}
              onClick={() => selectSwatch(swatch)}
            />
          ))}
          {Array.from(
            { length: Math.max(0, TOTAL_SWATCH_SLOTS - PRESET_SWATCHES.length - customSwatches.length) },
            (_, index) => (
              <button
                key={`empty-${index}`}
                type="button"
                className="highlight-picker__swatch highlight-picker__swatch--empty"
                aria-label="Add a custom highlight color"
                title="Add a custom color"
                onClick={openCustomColor}
              >
                <Plus size={24} strokeWidth={1.5} aria-hidden="true" />
              </button>
            ),
          )}
        </div>
      </div>
    </section>
  );
}
