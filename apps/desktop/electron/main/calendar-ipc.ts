import { ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import type { SqliteStorage } from "@kos/adapters-desktop";
import type { CalendarItem } from "../../src/shared/ipc";
import { IPC } from "../../src/shared/ipc";
import { parseCalendarItems } from "./calendar-validation.js";

const CALENDAR_META_KEY = "white.calendar.events.v1";

/** Register calendar storage only while the encrypted workspace is unlocked. */
export function registerCalendarIpc(
  storage: SqliteStorage,
  trustedContents: () => WebContents | undefined,
): void {
  const trusted = (event: IpcMainInvokeEvent): boolean => {
    const contents = trustedContents();
    return Boolean(contents) && event.sender === contents && event.senderFrame === contents?.mainFrame;
  };

  ipcMain.handle(IPC.calendarLoad, (event): CalendarItem[] => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    const raw = storage.readMeta(CALENDAR_META_KEY);
    if (raw === undefined) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      throw new Error("The stored calendar data is damaged; it was left unchanged.");
    }
    return parseCalendarItems(parsed);
  });

  ipcMain.handle(IPC.calendarSave, (event, raw: unknown): void => {
    if (!trusted(event)) throw new Error("Untrusted sender");
    const items = parseCalendarItems(raw);
    storage.writeMeta(CALENDAR_META_KEY, JSON.stringify(items));
  });
}
