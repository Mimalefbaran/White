/**
 * Values that appear in the reference design but that have no data model yet.
 * They are rendered exactly as designed and are NOT wired to anything: each
 * one becomes real when its feature is designed (folders, properties, tags,
 * calendar, canvas). Nothing here is persisted.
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
