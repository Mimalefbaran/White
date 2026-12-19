import { describe, expect, it, vi } from "vitest";
import type { TranslateTextRequest } from "../../src/shared/ipc";
import { buildGoogleTranslationUrl, parseGoogleTranslationResponse, translateWithGoogle } from "./translation-service";

const request: TranslateTextRequest = { text: "hello world", sourceLang: "auto", targetLang: "fa" };

describe("Google translation service adapter", () => {
  it("builds a fixed Google GTX endpoint request", () => {
    const url = new URL(buildGoogleTranslationUrl(request));
    expect(url.origin).toBe("https://translate.googleapis.com");
    expect(url.pathname).toBe("/translate_a/single");
    expect(url.searchParams.get("client")).toBe("gtx");
    expect(url.searchParams.get("sl")).toBe("auto");
    expect(url.searchParams.get("tl")).toBe("fa");
    expect(url.searchParams.get("q")).toBe("hello world");
    expect(url.searchParams.getAll("dt")).toEqual(["t", "bd", "rm"]);
  });

  it("normalizes translated text, detected language, transliteration and dictionary terms", () => {
    const result = parseGoogleTranslationResponse({
      src: "en",
      sentences: [{ trans: "سلام ", src_translit: "hello" }, { trans: "دنیا" }],
      dict: [{ pos: "noun", terms: ["سلام", "درود", "تحیت", "ignored"] }],
    }, request);
    expect(result).toEqual({
      translation: "سلام دنیا",
      sourceLang: "en",
      targetLang: "fa",
      transliteration: "hello",
      dictionary: [{ partOfSpeech: "noun", terms: ["سلام", "درود", "تحیت"] }],
    });
  });

  it("uses the supplied fetcher and enforces a response check", async () => {
    const fetcher = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ src: "en", sentences: [{ trans: "سلام" }] }),
    }));
    const result = await translateWithGoogle(request, fetcher);
    expect(result.translation).toBe("سلام");
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("rejects empty Google responses and HTTP failures", async () => {
    expect(() => parseGoogleTranslationResponse({}, request)).toThrow("No translation was returned");
    await expect(translateWithGoogle(request, async () => ({
      ok: false, status: 503, json: async () => ({}),
    }))).rejects.toThrow("HTTP 503");
  });

  it("explains connection failures instead of leaking low-level network errors", async () => {
    const offline = async () => { throw new TypeError("net::ERR_INTERNET_DISCONNECTED"); };
    await expect(translateWithGoogle(request, offline)).rejects.toThrow("Translation needs an internet connection.");
    await expect(translateWithGoogle(request, offline)).rejects.not.toThrow(/ERR_INTERNET/);
  });

  it("reports a timeout separately from being offline", async () => {
    const slow = async () => { throw new DOMException("The operation timed out.", "TimeoutError"); };
    await expect(translateWithGoogle(request, slow)).rejects.toThrow("Translation timed out. Try again.");
  });

  it("actually aborts a request that never answers", async () => {
    const hang = (_url: string, init: { signal: AbortSignal }) => new Promise<never>((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason));
    });
    await expect(translateWithGoogle(request, hang, 20)).rejects.toThrow("Translation timed out. Try again.");
  });

  it("tells the reader when the service is rate limiting", async () => {
    await expect(translateWithGoogle(request, async () => ({
      ok: false, status: 429, json: async () => ({}),
    }))).rejects.toThrow("busy");
  });
});
