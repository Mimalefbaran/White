import type { TranslateTextRequest, TranslateTextResponse } from "../../src/shared/ipc";

type GoogleSentence = { trans?: unknown; src_translit?: unknown };
type GoogleDictionaryEntry = { pos?: unknown; terms?: unknown };
type GooglePayload = {
  sentences?: unknown;
  src?: unknown;
  dict?: unknown;
};

export interface GoogleFetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type GoogleFetch = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<GoogleFetchResponse>;

/** Build the same Google GTX dictionary request used by the reference plugin. */
export function buildGoogleTranslationUrl(request: TranslateTextRequest): string {
  const params = new URLSearchParams({
    client: "gtx",
    sl: request.sourceLang || "auto",
    tl: request.targetLang,
    dj: "1",
    hl: request.targetLang,
    q: request.text,
  });
  params.append("dt", "t");
  params.append("dt", "bd");
  params.append("dt", "rm");
  return `https://translate.googleapis.com/translate_a/single?${params.toString()}`;
}

/** Normalize the Google dictionary response into a small, typed renderer DTO. */
export function parseGoogleTranslationResponse(
  raw: unknown,
  request: TranslateTextRequest,
): TranslateTextResponse {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("The translation service returned an invalid response");
  }
  const payload = raw as GooglePayload;
  const sentences = Array.isArray(payload.sentences) ? payload.sentences as GoogleSentence[] : [];
  const translation = sentences
    .map((sentence) => typeof sentence.trans === "string" ? sentence.trans : "")
    .filter(Boolean)
    .join("")
    .replace(/\n /g, "\n")
    .trim();
  if (!translation) throw new Error("No translation was returned");

  const transliteration = sentences
    .map((sentence) => typeof sentence.src_translit === "string" ? sentence.src_translit : "")
    .filter(Boolean)
    .join(" ")
    .trim();

  const dictionary = Array.isArray(payload.dict)
    ? (payload.dict as GoogleDictionaryEntry[])
        .filter((entry) => Array.isArray(entry.terms) && entry.terms.length > 0)
        .slice(0, 4)
        .map((entry) => ({
          partOfSpeech: typeof entry.pos === "string" ? entry.pos : "",
          terms: (entry.terms as unknown[]).filter((term): term is string => typeof term === "string").slice(0, 3),
        }))
        .filter((entry) => entry.terms.length > 0)
    : [];

  return {
    translation,
    sourceLang: typeof payload.src === "string" ? payload.src : request.sourceLang,
    targetLang: request.targetLang,
    ...(transliteration ? { transliteration } : {}),
    ...(dictionary.length ? { dictionary } : {}),
  };
}

export async function translateWithGoogle(
  request: TranslateTextRequest,
  fetcher: GoogleFetch,
): Promise<TranslateTextResponse> {
  const response = await fetcher(buildGoogleTranslationUrl(request), {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`The translation service returned HTTP ${response.status}`);
  }
  const payload = await response.json();
  return parseGoogleTranslationResponse(payload, request);
}
