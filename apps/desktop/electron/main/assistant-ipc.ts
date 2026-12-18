import { ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import type { Core } from "@kos/core";
import { IPC, type AskAssistantResponse } from "../../src/shared/ipc";
import { extractNoteText, parseAssistantRequest } from "./assistant-context";
import { askLocalAssistant, LocalAssistantError } from "./local-assistant";

const MAX_SELECTED_TEXT_VERIFY_CHARS = 100_000;

function errorResponse(error: unknown): AskAssistantResponse {
  if (error instanceof LocalAssistantError) {
    return { ok: false, code: error.code, message: error.message };
  }
  return {
    ok: false,
    code: "unavailable",
    message: "AI Assist could not complete this request. Check the local model and try again.",
  };
}

export function registerAssistantIpc(
  core: Core,
  trustedContents: () => WebContents | undefined,
): void {
  const trusted = (event: IpcMainInvokeEvent): boolean => {
    const contents = trustedContents();
    return Boolean(contents) && event.sender === contents && event.senderFrame === contents?.mainFrame;
  };

  ipcMain.handle(IPC.askAssistant, async (event, raw: unknown): Promise<AskAssistantResponse> => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    const request = parseAssistantRequest(raw);
    const note = core.capture.getNote(request.noteId);
    if (!note) throw new Error("Note not found");

    const noteText = extractNoteText(note.doc);
    const verifiedNoteText = request.selectedText
      ? extractNoteText(note.doc, MAX_SELECTED_TEXT_VERIFY_CHARS)
      : "";
    const selectedText = request.selectedText && verifiedNoteText.includes(request.selectedText)
      ? request.selectedText
      : undefined;

    try {
      const answer = await askLocalAssistant({
        question: request.question,
        history: request.history,
        noteTitle: note.title,
        noteText,
        ...(selectedText ? { selectedText } : {}),
      });
      return { ok: true, answer: answer.answer, model: answer.model };
    } catch (error) {
      return errorResponse(error);
    }
  });
}
