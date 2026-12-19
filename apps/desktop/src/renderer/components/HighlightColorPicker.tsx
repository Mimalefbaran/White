import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Pipette } from "lucide-react";

type ColorFormat = "HSL" | "HEX" | "RGB";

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

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

function hslToRgb({ h, s, l }: HslColor): RgbColor {
  const saturation = s / 100;
  const lightness = l / 100;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const hue = ((h % 360) + 360) % 360 / 60;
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

function relativeLuminance({ r, g, b }: RgbColor): number {
  const channel = (value: number) => {
    const normalized = value / 255;
    return normalized <= 0.04045
      ? normalized / 12.92
      : Math.pow((normalized + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(first: number, second: number): number {
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function bestContrast(color: HslColor) {
  // The desktop note surface is near-black; calculate the visible color after
  // its transparency has been composited over that surface.
  const rgb = hslToRgb(color);
  const background = {
    r: Math.round(rgb.r * color.a + 9 * (1 - color.a)),
    g: Math.round(rgb.g * color.a + 9 * (1 - color.a)),
    b: Math.round(rgb.b * color.a + 9 * (1 - color.a)),
  };
  const foreground = relativeLuminance(background);
  const white = contrastRatio(1, foreground);
  const black = contrastRatio(foreground, 0);
  return white >= black
    ? { ratio: white, text: "#FFFFFF" }
    : { ratio: black, text: "#000000" };
}

function ColorNumber({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="highlight-picker__channel" title={label}>
      <input
        aria-label={label}
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(clamp(Number(event.target.value), min, max))}
      />
    </label>
  );
}

export function HighlightColorPicker({ value, onChange }: HighlightColorPickerProps) {
  const [color, setColor] = useState<HslColor>(() => parseColor(value));
  const [format, setFormat] = useState<ColorFormat>("HSL");
  const eyeDropper = (window as Window & {
    EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> };
  }).EyeDropper;

  useEffect(() => {
    setColor(parseColor(value));
  }, [value]);

  const update = (next: HslColor) => {
    const normalized = {
      h: clamp(Math.round(next.h), 0, 360),
      s: clamp(Math.round(next.s), 0, 100),
      l: clamp(Math.round(next.l), 0, 100),
      a: clamp(next.a, 0, 1),
    };
    setColor(normalized);
    onChange(toCssColor(normalized));
  };

  const updateFromPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    update({
      ...color,
      s: clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100),
      l: clamp(100 - ((event.clientY - rect.top) / rect.height) * 100, 0, 100),
    });
  };

  const pickScreenColor = () => {
    if (!eyeDropper) return;
    // EyeDropper opens Chromium's native screen sampler, not a second color
    // selection dialog. Escape cancels without changing the current color.
    const sampler = new eyeDropper();
    void sampler
      .open()
      .then((result) => update({ ...parseColor(result.sRGBHex), a: color.a }))
      .catch(() => undefined);
  };

  const rgb = hslToRgb(color);
  const contrast = bestContrast(color);
  const opaqueHex = toHex({ ...color, a: 1 });

  return (
    <section
      className="highlight-picker"
      aria-label="Highlight color picker"
      onMouseDown={(event) => event.stopPropagation()}
    >
      <header className="highlight-picker__header">Solid Fill</header>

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
          if (event.key === "ArrowRight") update({ ...color, s: color.s + step });
          else if (event.key === "ArrowLeft") update({ ...color, s: color.s - step });
          else if (event.key === "ArrowUp") update({ ...color, l: color.l + step });
          else if (event.key === "ArrowDown") update({ ...color, l: color.l - step });
        }}
      >
        <span className="highlight-picker__field-white" />
        <span className="highlight-picker__field-black" />
        <span
          className="highlight-picker__handle"
          style={{ left: `${color.s}%`, top: `${100 - color.l}%` }}
        />
      </div>

      <div className="highlight-picker__controls">
        <button
          type="button"
          className="highlight-picker__eyedropper"
          title={eyeDropper ? "Pick a color from the screen" : "Screen color sampling is not available"}
          aria-label="Pick a color from the screen"
          aria-disabled={!eyeDropper}
          disabled={!eyeDropper}
          onClick={pickScreenColor}
        >
          <Pipette size={22} />
        </button>
        <div className="highlight-picker__sliders">
          <input
            className="highlight-picker__hue"
            type="range"
            min="0"
            max="360"
            value={color.h}
            aria-label="Hue"
            onChange={(event) => update({ ...color, h: Number(event.target.value) })}
          />
          <input
            className="highlight-picker__opacity"
            type="range"
            min="0"
            max="100"
            value={Math.round(color.a * 100)}
            aria-label="Opacity"
            style={{ backgroundImage: `linear-gradient(to right, transparent, ${opaqueHex}), repeating-conic-gradient(#888 0% 25%, #222 0% 50%)` }}
            onChange={(event) => update({ ...color, a: Number(event.target.value) / 100 })}
          />
        </div>

        <div className="highlight-picker__values">
          <select
            value={format}
            aria-label="Color format"
            onChange={(event) => setFormat(event.target.value as ColorFormat)}
          >
            <option value="HSL">HSL</option>
            <option value="HEX">HEX</option>
            <option value="RGB">RGB</option>
          </select>

          {format === "HSL" && (
            <>
              <ColorNumber label="H" value={color.h} min={0} max={360} onChange={(h) => update({ ...color, h })} />
              <ColorNumber label="S" value={color.s} min={0} max={100} onChange={(s) => update({ ...color, s })} />
              <ColorNumber label="L" value={color.l} min={0} max={100} onChange={(l) => update({ ...color, l })} />
            </>
          )}

          {format === "RGB" && (
            <>
              <ColorNumber label="R" value={rgb.r} min={0} max={255} onChange={(r) => update({ ...rgbToHsl({ ...rgb, r }, color.a), a: color.a })} />
              <ColorNumber label="G" value={rgb.g} min={0} max={255} onChange={(g) => update({ ...rgbToHsl({ ...rgb, g }, color.a), a: color.a })} />
              <ColorNumber label="B" value={rgb.b} min={0} max={255} onChange={(b) => update({ ...rgbToHsl({ ...rgb, b }, color.a), a: color.a })} />
            </>
          )}

          {format === "HEX" && (
            <label className="highlight-picker__hex">
              <span>HEX</span>
              <input
                aria-label="Hex color"
                value={opaqueHex}
                onChange={(event) => {
                  const parsed = event.target.value.trim();
                  if (/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(parsed)) {
                    update({ ...parseColor(parsed), a: color.a });
                  }
                }}
              />
            </label>
          )}

          <label className="highlight-picker__alpha" title="Opacity">
            <input
              type="number"
              min="0"
              max="100"
              value={Math.round(color.a * 100)}
              aria-label="Opacity percentage"
              onChange={(event) => update({ ...color, a: Number(event.target.value) / 100 })}
            />
            <span>%</span>
          </label>
        </div>
      </div>

      <footer className="highlight-picker__contrast">
        <span className="highlight-picker__sample" style={{ backgroundColor: toCssColor(color), color: contrast.text }}>A</span>
        <div className="highlight-picker__contrast-copy">
          <span>Contrast Ratio</span>
          <strong>{contrast.ratio.toFixed(2)}</strong>
        </div>
        <span className={contrast.ratio >= 4.5 ? "highlight-picker__badge is-pass" : "highlight-picker__badge"}>
          {contrast.ratio >= 4.5 ? "✓ AA" : "× AA"}
        </span>
        <span className={contrast.ratio >= 7 ? "highlight-picker__badge is-pass" : "highlight-picker__badge"}>
          {contrast.ratio >= 7 ? "✓ AAA" : "× AAA"}
        </span>
      </footer>
    </section>
  );
}
