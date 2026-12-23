import { describe, expect, it } from "vitest";
import { normalizeExternalUrl } from "./external-url";

describe("normalizeExternalUrl", () => {
  it.each([
    "https://example.com/path?q=1",
    "http://example.com/",
    "mailto:hello@example.com",
    "tel:+49123456789",
  ])("allows explicitly supported URL %s", (value) => {
    expect(normalizeExternalUrl(value)).toBe(new URL(value).toString());
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,hello",
    "file:///etc/passwd",
    "ftp://example.com/file",
    "https://user:password@example.com/",
    "",
    "not a URL",
    null,
    42,
  ])("rejects unsafe or invalid URL %s", (value) => {
    expect(normalizeExternalUrl(value)).toBeNull();
  });

  it("rejects excessively long input", () => {
    expect(normalizeExternalUrl("https://example.com/" + "a".repeat(4096))).toBeNull();
  });
});
