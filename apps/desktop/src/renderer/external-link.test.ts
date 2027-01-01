import { describe, expect, it } from "vitest";
import { getExternalUrlForModifiedClick, isExternalLinkHref } from "./external-link";

const currentUrl = "file:///app/renderer/index.html";

describe("getExternalUrlForModifiedClick", () => {
  it("does not resolve a link unless the click is modified", () => {
    expect(getExternalUrlForModifiedClick("https://example.com", false, currentUrl)).toBeNull();
  });

  it("classifies external destinations separately from in-app links", () => {
    expect(isExternalLinkHref("https://example.com", currentUrl)).toBe(true);
    expect(isExternalLinkHref("mailto:hello@example.com", currentUrl)).toBe(true);
    expect(isExternalLinkHref("/notes/1", "http://localhost:5173/")).toBe(false);
    expect(isExternalLinkHref("http://localhost:5173/notes/1", "http://localhost:5173/")).toBe(false);
  });

  it("classifies unsupported explicit schemes as external so the editor can block them", () => {
    expect(isExternalLinkHref("javascript:alert(1)", currentUrl)).toBe(true);
    expect(isExternalLinkHref("data:text/html,hello", currentUrl)).toBe(true);
  });

  it("resolves external HTTP links for an explicit modified click", () => {
    expect(getExternalUrlForModifiedClick("https://example.com/path?q=1", true, currentUrl))
      .toBe("https://example.com/path?q=1");
  });

  it("resolves mail and telephone links for an explicit modified click", () => {
    expect(getExternalUrlForModifiedClick("mailto:hello@example.com", true, currentUrl))
      .toBe("mailto:hello@example.com");
    expect(getExternalUrlForModifiedClick("tel:+49123456789", true, currentUrl))
      .toBe("tel:+49123456789");
  });

  it("does not classify same-origin or relative links as external", () => {
    const webOrigin = "http://localhost:5173/note/1";
    expect(getExternalUrlForModifiedClick("/settings", true, webOrigin)).toBeNull();
    expect(getExternalUrlForModifiedClick("http://localhost:5173/note/2", true, webOrigin)).toBeNull();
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
  ])("rejects unsafe or invalid target %s", (href) => {
    expect(getExternalUrlForModifiedClick(href, true, currentUrl)).toBeNull();
  });
});
