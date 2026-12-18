import { describe, expect, it } from "vitest";
import { parseTranslateTextRequest } from "./translation-validation";

describe("parseTranslateTextRequest", () => {
  it("trims text and accepts auto-detected source language", () => {
    expect(parseTranslateTextRequest({
      text: "  hello  ",
      sourceLang: "auto",
      targetLang: "fa",
    })).toEqual({ text: "hello", sourceLang: "auto", targetLang: "fa" });
  });

  it("rejects empty or oversized text", () => {
    expect(() => parseTranslateTextRequest({ text: " ", sourceLang: "auto", targetLang: "fa" })).toThrow();
    expect(() => parseTranslateTextRequest({ text: "x".repeat(801), sourceLang: "auto", targetLang: "fa" })).toThrow();
  });

  it("rejects invalid language codes and same-language requests", () => {
    expect(() => parseTranslateTextRequest({ text: "hello", sourceLang: "../", targetLang: "fa" })).toThrow();
    expect(() => parseTranslateTextRequest({ text: "hello", sourceLang: "auto", targetLang: "auto" })).toThrow();
    expect(() => parseTranslateTextRequest({ text: "hello", sourceLang: "fa", targetLang: "fa" })).toThrow();
  });

  it("rejects non-object payloads", () => {
    expect(() => parseTranslateTextRequest(null)).toThrow();
    expect(() => parseTranslateTextRequest("hello")).toThrow();
  });
});
