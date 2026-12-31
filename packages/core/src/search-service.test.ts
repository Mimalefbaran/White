import { afterEach, describe, expect, it } from "vitest";
import { openReplica } from "./test-helpers.js";

describe("SearchService", () => {
  let active: ReturnType<typeof openReplica> | undefined;
  afterEach(() => { active?.storage.close(); active = undefined; });

  it("indexes note titles and body text, refreshes edited heads, and follows trash restore", () => {
    active = openReplica();
    const { core } = active;
    const note = core.capture.createNote({
      title: "برنامه‌ریزی کانبان",
      doc: {
        type: "doc",
        content: [{
          type: "paragraph",
          content: [{ type: "text", text: "مديريت پروژه و زمان‌بندی هفتگی تیم" }],
        }],
      },
    });

    expect(core.search.searchNotes("مدیریت")).toMatchObject([{ itemId: note.id, title: "برنامه‌ریزی کانبان" }]);
    expect(core.search.searchNotes("زمانبندی")).toHaveLength(1);

    core.capture.saveNote(note.id, {
      title: "بودجهٔ عملیاتی",
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "هزینه‌های جاری" }] }] },
    });
    expect(core.search.searchNotes("مدیریت")).toHaveLength(0);
    expect(core.search.searchNotes("بودجه")).toHaveLength(1);

    expect(core.capture.deleteNote(note.id)).toBe(true);
    expect(core.search.searchNotes("بودجه")).toHaveLength(0);
    expect(core.capture.restoreNote(note.id)).toBe(true);
    expect(core.search.searchNotes("بودجه")).toHaveLength(1);
  });

  it("does not add an index entry for deleted notes during a rebuild", () => {
    active = openReplica();
    const { core } = active;
    const note = core.capture.createNote({
      title: "جلسهٔ محرمانه",
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "موضوع خصوصی" }] }] },
    });
    core.capture.deleteNote(note.id);
    expect(core.search.rebuild()).toBe(0);
    expect(core.search.searchNotes("محرمانه")).toHaveLength(0);
  });
});
