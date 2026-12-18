import type { TranslateTextRequest } from "../../src/shared/ipc";

const MAX_TRANSLATION_TEXT_LENGTH = 800;
const LANGUAGE_CODE = /^(auto|[a-z]{2,3}(?:-[A-Z][A-Z0-9]{1,7})?)$/;

/** Validate a hover-translation request before any network access is attempted. */
export function parseTranslateTextRequest(raw: unknown): TranslateTextRequest {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid translation request");
  }

  const request = raw as Record<string, unknown>;
  if (typeof request.text !== "string") throw new Error("Translation text must be a string");
  const text = request.text.trim();
  if (!text || text.length > MAX_TRANSLATION_TEXT_LENGTH) {
    throw new Error("Translation text must contain 1–800 characters");
  }

  if (typeof request.sourceLang !== "string" || !LANGUAGE_CODE.test(request.sourceLang)) {
    throw new Error("Invalid source language");
  }
  if (
    typeof request.targetLang !== "string" ||
    !LANGUAGE_CODE.test(request.targetLang) ||
    request.targetLang === "auto"
  ) {
    throw new Error("Invalid target language");
  }
  if (request.sourceLang === request.targetLang) {
    throw new Error("Source and target languages must be different");
  }

  return { text, sourceLang: request.sourceLang, targetLang: request.targetLang };
}
