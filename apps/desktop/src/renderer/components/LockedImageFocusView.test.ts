import { describe, expect, it } from "vitest";
import { getTextDirection } from "./LockedImageFocusView.js";

describe("locked image reading direction", () => {
  it("detects left-to-right text from its first letter", () => {
    expect(getTextDirection("Lorem Ipsum")).toBe("ltr");
    expect(getTextDirection("123 — English")).toBe("ltr");
  });

  it("detects right-to-left Persian and Arabic text", () => {
    expect(getTextDirection("فارسی")).toBe("rtl");
    expect(getTextDirection("العربية")).toBe("rtl");
    expect(getTextDirection("  ۱۲۳ متن فارسی")).toBe("rtl");
  });

  it("uses left-to-right for text without letters", () => {
    expect(getTextDirection("123 — …")).toBe("ltr");
  });
});
