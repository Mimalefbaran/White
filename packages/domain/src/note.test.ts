import { describe, expect, it } from "vitest";
import { canonicalJson } from "./canonical.js";
import { emptyDoc, ensureBlockIds, hashNoteBody, isNoteBody, parseNoteBody, type PMNode } from "./note.js";

const doc: PMNode = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Hello", marks: [{ type: "bold" }] }, { type: "hardBreak" }] },
    { type: "horizontalRule" },
  ],
};

describe("canonical json", () => {
  it("is independent of key order and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: undefined, e: [3, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"d":2,"e":[3,{"y":2,"z":1}]},"b":1}',
    );
  });
});

describe("ensureBlockIds", () => {
  let n = 0;
  const newId = () => `id-${++n}`;

  it("gives every block an id and leaves inline nodes alone", () => {
    const out = ensureBlockIds(doc, newId);
    expect(out.attrs).toBeUndefined();
    expect(out.content![0]!.attrs?.["id"]).toBeTypeOf("string");
    expect(out.content![1]!.attrs?.["id"]).toBeTypeOf("string");
    expect(out.content![0]!.content![0]!.attrs).toBeUndefined();
    expect(out.content![0]!.content![1]!.attrs).toBeUndefined();
  });

  it("does not assign block ids to inline math expressions", () => {
    const mathDoc: PMNode = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Energy: " },
            { type: "mathExpression", attrs: { latex: "E=mc^2" } },
          ],
        },
      ],
    };

    const out = ensureBlockIds(mathDoc, newId);
    expect(out.content![0]!.attrs?.["id"]).toBeTypeOf("string");
    expect(out.content![0]!.content![1]!.attrs).toEqual({ latex: "E=mc^2" });
  });

  it("keeps existing ids stable and does not mutate its input", () => {
    const once = ensureBlockIds(doc, newId);
    const twice = ensureBlockIds(once, newId);
    expect(twice).toEqual(once);
    expect(doc.content![0]!.attrs).toBeUndefined();
  });

  it("re-issues duplicated ids", () => {
    const dup: PMNode = {
      type: "doc",
      content: [
        { type: "paragraph", attrs: { id: "same" } },
        { type: "paragraph", attrs: { id: "same" } },
      ],
    };
    const out = ensureBlockIds(dup, newId);
    expect(out.content![0]!.attrs!["id"]).toBe("same");
    expect(out.content![1]!.attrs!["id"]).not.toBe("same");
  });
});

describe("note body", () => {
  it("hashes deterministically regardless of key order", () => {
    const a = hashNoteBody({ schema: 1, title: "T", doc });
    const b = hashNoteBody({ doc, title: "T", schema: 1 });
    expect(a).toEqual(b);
    expect(a.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("changes the hash when the title or the content changes", () => {
    const base = hashNoteBody({ schema: 1, title: "T", doc }).contentHash;
    expect(hashNoteBody({ schema: 1, title: "U", doc }).contentHash).not.toBe(base);
    expect(hashNoteBody({ schema: 1, title: "T", doc: emptyDoc() }).contentHash).not.toBe(base);
  });

  it("round-trips and validates", () => {
    const { bodyRef } = hashNoteBody({ schema: 1, title: "T", doc });
    expect(parseNoteBody(bodyRef).title).toBe("T");
    expect(isNoteBody({ schema: 2, title: "T", doc })).toBe(false);
    expect(() => parseNoteBody('{"schema":1}')).toThrow();
  });
});
