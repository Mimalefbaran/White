import { describe, expect, it } from "vitest";
import { getNoteDirection } from "./note-direction";

function docWithText(text: string) {
  return {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  };
}

describe("getNoteDirection", () => {
  it("uses the first strong letter after neutral characters", () => {
    expect(getNoteDirection(docWithText("  123 — سلام"))).toBe("rtl");
    expect(getNoteDirection(docWithText("  123 — Hello"))).toBe("ltr");
  });

  it("follows the first letter when a note mixes writing directions", () => {
    expect(getNoteDirection(docWithText("فارسی and English"))).toBe("rtl");
    expect(getNoteDirection(docWithText("English و فارسی"))).toBe("ltr");
  });

  it("recognizes Hebrew and defaults empty content to LTR", () => {
    expect(getNoteDirection(docWithText("שלום"))).toBe("rtl");
    expect(getNoteDirection(docWithText("  — 123"))).toBe("ltr");
  });
});
