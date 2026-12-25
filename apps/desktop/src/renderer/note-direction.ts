const RTL_LETTERS = /[\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufeff]/iu;

function getDocumentText(node: unknown): string {
  if (Array.isArray(node)) return node.map(getDocumentText).join("");
  if (!node || typeof node !== "object") return "";

  const value = node as Record<string, unknown>;
  if (typeof value.text === "string") return value.text;
  return getDocumentText(value.content);
}

/** Infer the note's base direction from its first Unicode letter. */
export function getNoteDirection(doc: unknown): "rtl" | "ltr" {
  const firstLetter = Array.from(getDocumentText(doc)).find((character) =>
    /\\p{L}/u.test(character),
  );

  return firstLetter && RTL_LETTERS.test(firstLetter) ? "rtl" : "ltr";
}
