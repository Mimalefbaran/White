import { isUuidV7, type PMNode } from "@kos/domain";
import type { AssistantHistoryMessage, AskAssistantRequest } from "../../src/shared/ipc";
import {
  MAX_ASSISTANT_HISTORY_CHARS,
  MAX_ASSISTANT_HISTORY_ITEMS,
  MAX_ASSISTANT_NOTE_CHARS,
  MAX_ASSISTANT_QUESTION_CHARS,
  MAX_ASSISTANT_SELECTION_CHARS,
} from "./local-assistant";

const MAX_HISTORY_MESSAGE_CHARS = 4_000;

/** Text is derived from the canonical ProseMirror body, never from renderer-supplied note content. */
export function extractNoteText(doc: PMNode, maxChars = MAX_ASSISTANT_NOTE_CHARS): string {
  if (!Number.isSafeInteger(maxChars) || maxChars < 1) {
    throw new RangeError("maxChars must be a positive integer");
  }

  const parts: string[] = [];
  let length = 0;
  const append = (value: string): void => {
    if (length >= maxChars || value.length === 0) return;
    const bounded = value.slice(0, maxChars - length);
    parts.push(bounded);
    length += bounded.length;
  };

  const visit = (node: PMNode): void => {
    if (length >= maxChars) return;
    if (node.type === "text") {
      append(node.text ?? "");
      return;
    }
    if (node.type === "hardBreak") {
      append("\n");
      return;
    }
    if (node.type === "horizontalRule") {
      append("---");
      return;
    }

    const children = node.content ?? [];
    children.forEach((child, index) => {
      if (index > 0 && node.type === "doc") append("\n\n");
      visit(child);
    });
  };

  visit(doc);
  return parts.join("")
    .replace(/\r\n?/gu, "\n")
    .replace(/[ \t]+\n/gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim()
    .slice(0, maxChars);
}

/** The renderer is not trusted: accept only bounded user/assistant history and a real note id. */
export function parseAssistantRequest(raw: unknown): AskAssistantRequest {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid assistant request");
  }
  const value = raw as Record<string, unknown>;
  if (!isUuidV7(value["noteId"])) throw new Error("Invalid note id");
  if (
    typeof value["question"] !== "string" ||
    value["question"].trim().length === 0 ||
    value["question"].length > MAX_ASSISTANT_QUESTION_CHARS
  ) {
    throw new Error("Invalid assistant question");
  }

  const selectedText = value["selectedText"];
  if (
    selectedText !== undefined &&
    (typeof selectedText !== "string" || selectedText.length > MAX_ASSISTANT_SELECTION_CHARS)
  ) {
    throw new Error("Invalid selected text");
  }

  const historyValue = value["history"] ?? [];
  if (!Array.isArray(historyValue) || historyValue.length > MAX_ASSISTANT_HISTORY_ITEMS) {
    throw new Error("Invalid assistant history");
  }
  let historyChars = 0;
  const history: AssistantHistoryMessage[] = historyValue.map((item): AssistantHistoryMessage => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Invalid assistant history item");
    }
    const message = item as Record<string, unknown>;
    if (
      (message["role"] !== "user" && message["role"] !== "assistant") ||
      typeof message["content"] !== "string" ||
      message["content"].length > MAX_HISTORY_MESSAGE_CHARS
    ) {
      throw new Error("Invalid assistant history item");
    }
    historyChars += message["content"].length;
    return { role: message["role"], content: message["content"] };
  });
  if (historyChars > MAX_ASSISTANT_HISTORY_CHARS) {
    throw new Error("Assistant history is too large");
  }

  return {
    noteId: value["noteId"],
    question: value["question"].trim(),
    history,
    ...(typeof selectedText === "string" && selectedText.length > 0 ? { selectedText } : {}),
  };
}
