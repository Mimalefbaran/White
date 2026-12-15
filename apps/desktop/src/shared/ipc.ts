import type { CalendarAlert, CalendarBorderStyle, CalendarEventCategory, CalendarItemKind, CalendarPriority, CalendarRepeat, PMNode } from "@kos/domain";

/** IPC contract between the renderer (untrusted) and the core process. */
export const IPC = {
  openNote: "kos:note:open",
  saveNote: "kos:note:save",
  listCalendarEvents: "kos:calendar:list",
  createCalendarEvent: "kos:calendar:create",
  updateCalendarEvent: "kos:calendar:update",
  deleteCalendarEvent: "kos:calendar:delete",
  flushRequest: "kos:flush:request",
  flushDone: "kos:flush:done",
} as const;

export interface NoteDto {
  id: string;
  title: string;
  doc: PMNode;
}
export interface SaveNoteRequest {
  id: string;
  title: string;
  doc: PMNode;
}
export interface SaveNoteResponse {
  changed: boolean;
}

export interface CalendarEventInputDto {
  kind?: CalendarItemKind;
  borderStyle?: CalendarBorderStyle;
  title: string;
  startsAt: string;
  endsAt: string;
  category: CalendarEventCategory;
  description: string;
  allDay: boolean;
  repeat?: CalendarRepeat;
  alert?: CalendarAlert;
  tags?: string[];
  flagged?: boolean;
  priority?: CalendarPriority;
  location?: string;
  reminderAt?: string | null;
}
export interface CalendarEventDto extends CalendarEventInputDto {
  kind: CalendarItemKind;
  repeat: CalendarRepeat;
  alert: CalendarAlert;
  tags: string[];
  flagged: boolean;
  priority: CalendarPriority;
  location: string;
  reminderAt: string | null;
  id: string;
  workspaceId: string;
  createdHlc: string;
  updatedHlc: string;
}
export interface UpdateCalendarEventRequest {
  id: string;
  event: CalendarEventInputDto;
}
export interface SaveCalendarEventResponse {
  event: CalendarEventDto;
  changed: boolean;
}

export interface KosBridge {
  openNote(): Promise<NoteDto>;
  saveNote(request: SaveNoteRequest): Promise<SaveNoteResponse>;
  listCalendarEvents(): Promise<CalendarEventDto[]>;
  createCalendarEvent(event: CalendarEventInputDto): Promise<CalendarEventDto>;
  updateCalendarEvent(request: UpdateCalendarEventRequest): Promise<SaveCalendarEventResponse>;
  deleteCalendarEvent(id: string): Promise<void>;
  onFlushRequest(handler: () => void): () => void;
  flushDone(): void;
}
