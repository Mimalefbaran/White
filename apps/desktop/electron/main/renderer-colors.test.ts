import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Hue is reserved for calls to action, links and status colours. */
const COLOURED_TOKEN = /^--(accent|note-link|success|warning|danger)(-|$)/;
const LITERAL = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\(\s*\d[^)]*\)/gi;

function isGrey(literal: string): boolean {
  let channels: string[];
  if (literal.startsWith("#")) {
    const hex = literal.length < 6 ? [...literal.slice(1)].map((c) => c + c).join("") : literal.slice(1);
    channels = [hex.slice(0, 2), hex.slice(2, 4), hex.slice(4, 6)];
  } else {
    channels = literal.match(/[\d.]+/g)?.slice(0, 3) ?? [];
  }
  return new Set(channels.map((c) => c.toLowerCase())).size === 1;
}

const styles = join(__dirname, "../../src/renderer/styles");
const read = (name: string) => readFileSync(join(styles, name), "utf8");

describe("greyscale interface", () => {
  it("keeps every neutral theme token a pure grey", () => {
    const tinted = [...read("tokens.css").matchAll(/(--[\w-]+):([^;]+);/g)]
      .filter(([, name]) => !COLOURED_TOKEN.test(name!))
      .flatMap(([, name, value]) =>
        (value!.match(LITERAL) ?? []).filter((c) => !isGrey(c)).map((c) => `${name}: ${c}`));
    expect(tinted).toEqual([]);
  });

  it("hard-codes colour only for highlighter content", () => {
    const colours = readdirSync(styles)
      .filter((file) => file.endsWith(".css") && file !== "tokens.css")
      .flatMap((file) => read(file).match(LITERAL) ?? [])
      .filter((c) => !isGrey(c));
    // The default highlight and the hue strip of the highlight picker.
    expect([...new Set(colours)].sort()).toEqual(
      ["#00f", "#0f0", "#0ff", "#f00", "#f0f", "#ff0", "rgba(204, 169, 79, 0.38)"],
    );
  });
});
