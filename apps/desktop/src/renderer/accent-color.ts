export const DEFAULT_ACCENT_COLOR = "#8BC99D";
export const ACCENT_COLOR_STORAGE_KEY = "kos-accent-color";

export type AccentTheme = "dark" | "light";
export type AccentColorTokens = Record<string, string>;
type RGB = { r: number; g: number; b: number };

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const DARK_TEXT = "#111111";
const LIGHT_TEXT = "#FFFFFF";

export function normalizeAccentColor(value: string | null | undefined): string {
  return value && HEX_COLOR.test(value) ? value.toUpperCase() : DEFAULT_ACCENT_COLOR;
}

function parseHex(value: string): RGB {
  const normalized = normalizeAccentColor(value);
  return {
    r: Number.parseInt(normalized.slice(1, 3), 16),
    g: Number.parseInt(normalized.slice(3, 5), 16),
    b: Number.parseInt(normalized.slice(5, 7), 16),
  };
}

function toHex({ r, g, b }: RGB): string {
  const channel = (value: number) => Math.round(value).toString(16).padStart(2, "0");
  return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase();
}

function mix(first: RGB, second: RGB, amount: number): RGB {
  return {
    r: first.r + (second.r - first.r) * amount,
    g: first.g + (second.g - first.g) * amount,
    b: first.b + (second.b - first.b) * amount,
  };
}

function linearChannel(value: number): number {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance(value: string): number {
  const color = parseHex(value);
  return 0.2126 * linearChannel(color.r) +
    0.7152 * linearChannel(color.g) +
    0.0722 * linearChannel(color.b);
}

export function getContrastRatio(foreground: string, background: string): number {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function ensureContrast(color: string, background: string, minimumRatio: number): string {
  if (getContrastRatio(color, background) >= minimumRatio) return color;
  const endpoint = getContrastRatio("#000000", background) >= getContrastRatio("#FFFFFF", background)
    ? "#000000"
    : "#FFFFFF";
  const sourceRgb = parseHex(color);
  const endpointRgb = parseHex(endpoint);
  let low = 0;
  let high = 1;
  for (let iteration = 0; iteration < 24; iteration += 1) {
    const middle = (low + high) / 2;
    const candidate = toHex(mix(sourceRgb, endpointRgb, middle));
    if (getContrastRatio(candidate, background) >= minimumRatio) high = middle;
    else low = middle;
  }
  return toHex(mix(sourceRgb, endpointRgb, high));
}

function rgba(value: string, alpha: number): string {
  const { r, g, b } = parseHex(value);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getAccentColorTokens(value: string, theme: AccentTheme): AccentColorTokens {
  const accent = normalizeAccentColor(value);
  const accentText = getContrastRatio(accent, DARK_TEXT) >= getContrastRatio(accent, LIGHT_TEXT)
    ? DARK_TEXT
    : LIGHT_TEXT;
  const blendTarget = accentText === DARK_TEXT ? "#000000" : "#FFFFFF";
  const background = theme === "light" ? "#FFFFFF" : "#030303";
  const focusRing = ensureContrast(accent, background, 3);
  return {
    "--accent": accent,
    "--accent-hover": toHex(mix(parseHex(accent), parseHex(blendTarget), 0.12)),
    "--accent-border": toHex(mix(parseHex(accent), parseHex(blendTarget), 0.2)),
    "--accent-soft": rgba(accent, 0.16),
    "--accent-glow": rgba(accent, 0.3),
    "--accent-text": accentText,
    "--note-link": ensureContrast(accent, background, 4.5),
    "--focus-ring": focusRing,
    "--focus-glow": rgba(focusRing, 0.26),
  };
}

export function applyAccentColor(
  style: Pick<CSSStyleDeclaration, "setProperty">,
  value: string,
  theme: AccentTheme,
): string {
  const accent = normalizeAccentColor(value);
  for (const [property, tokenValue] of Object.entries(getAccentColorTokens(accent, theme))) {
    style.setProperty(property, tokenValue);
  }
  return accent;
}
