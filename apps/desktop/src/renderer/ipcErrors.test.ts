import { describe, expect, it } from "vitest";
import { describeIpcError } from "./ipcErrors";

describe("describeIpcError", () => {
  it("strips Electron's remote-method prefix and the inner error name", () => {
    const error = new Error("Error invoking remote method 'kos:translation:translate': Error: Translation needs an internet connection.");
    expect(describeIpcError(error, "x")).toBe("Translation needs an internet connection.");
  });

  it("strips a bare error-name prefix and keeps ordinary messages intact", () => {
    expect(describeIpcError(new Error("TypeError: fetch failed"), "x")).toBe("fetch failed");
    expect(describeIpcError(new Error("Text recognition timed out"), "x")).toBe("Text recognition timed out");
    expect(describeIpcError("Plain string failure", "x")).toBe("Plain string failure");
  });

  it("does not eat a colon that belongs to the message", () => {
    expect(describeIpcError(new Error("Page 3: could not render"), "x")).toBe("Page 3: could not render");
  });

  it("falls back for empty or non-error values", () => {
    expect(describeIpcError(new Error(""), "fallback")).toBe("fallback");
    expect(describeIpcError(undefined, "fallback")).toBe("fallback");
    expect(describeIpcError({ code: 1 }, "fallback")).toBe("fallback");
  });
});
