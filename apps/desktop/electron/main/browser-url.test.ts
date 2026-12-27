import { describe, expect, it } from "vitest";
import { normalizeBrowserUrl, resolveBrowserInput } from "./browser-url";

describe("normalizeBrowserUrl", () => {
  it.each([
    "https://example.com/path?q=1",
    "http://localhost:3000/",
    "https://xn--bcher-kva.example/",
  ])("accepts HTTP(S) URL %s", (value) => {
    expect(normalizeBrowserUrl(value)).toBe(new URL(value).toString());
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,hello",
    "file:///etc/passwd",
    "ftp://example.com/file",
    "https://user:password@example.com/",
    "not a URL",
    "",
    null,
    42,
  ])("rejects unsafe or invalid URL %s", (value) => {
    expect(normalizeBrowserUrl(value)).toBeNull();
  });
});

describe("resolveBrowserInput", () => {
  it("adds HTTPS to a domain entered without a scheme", () => {
    expect(resolveBrowserInput("example.com/docs")).toBe("https://example.com/docs");
  });

  it.each([
    ["localhost:3000/path", "http://localhost:3000/path"],
    ["127.0.0.1:8080/docs", "http://127.0.0.1:8080/docs"],
    ["example.com:8080/docs", "https://example.com:8080/docs"],
  ])("recognizes a host with a port: %s", (input, expected) => {
    expect(resolveBrowserInput(input)).toBe(expected);
  });

  it("turns a search phrase into a DuckDuckGo search URL", () => {
    expect(resolveBrowserInput("electron web contents view")).toBe(
      "https://duckduckgo.com/?q=electron%20web%20contents%20view",
    );
  });

  it("does not reinterpret unsafe explicit schemes as search terms", () => {
    expect(resolveBrowserInput("javascript:alert(1)")).toBeNull();
    expect(resolveBrowserInput("file:///etc/passwd")).toBeNull();
  });

  it("rejects empty and excessively long input", () => {
    expect(resolveBrowserInput("  ")).toBeNull();
    expect(resolveBrowserInput("a".repeat(2049))).toBeNull();
  });
});
