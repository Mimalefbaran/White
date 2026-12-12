/**
 * Values that appear in the reference design but that have no data model yet.
 * Folder/property/tag labels and the Canvas placeholder are presentation-only.
 * The Calendar tab now opens its weekly view; calendar events remain fixtures.
 */
export const DESIGN_FIXTURE = {
  folderName: "Folder Name",
  folderNoteLabel: "Folder Note",
  tagLabel: "Lorem Ipsum",
  otherTabs: [
    { kind: "calendar", label: "Calendar" },
    { kind: "canvas", label: "Canvas" },
  ],
} as const;

/** Shown in the tab and the breadcrumb when a note has no title. */
export const UNTITLED = "Untitled";
