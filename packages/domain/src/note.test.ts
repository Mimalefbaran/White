import { describe, expect, it } from "vitest";
import { canonicalJson } from "./canonical.js";
import { emptyDoc, ensureBlockIds, hashNoteBody, isNoteBody, parseNoteBody, type NoteBanner, type PMNode } from "./note.js";
import type { NotePageImage } from "./page-image.js";

const doc: PMNode = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Hello", marks: [{ type: "bold" }] }, { type: "hardBreak" }] },
    { type: "horizontalRule" },
  ],
};

const banner: NoteBanner = {
  layout: "horizontal",
  src: "data:image/webp;base64,AA==",
  alt: "banner.webp",
};

const repositionedBanner: NoteBanner = {
  ...banner,
  crop: { x: 37, y: 62, zoom: 1.75 },
};

const verticalLeftBanner: NoteBanner = {
  ...banner,
  layout: "vertical",
  side: "left",
};

const verticalRightBanner: NoteBanner = {
  ...banner,
  layout: "vertical",
  side: "right",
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
  const newId = () => "id-" + ++n;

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

  it("accepts a content-addressed blob reference for a legacy banner", () => {
    const body = { schema: 1 as const, title: "T", doc, banner: { ...banner, src: "blob:" + "b".repeat(64) } };
    expect(isNoteBody(body)).toBe(true);
    expect(parseNoteBody(canonicalJson(body)).banner?.src).toBe("blob:" + "b".repeat(64));
    expect(isNoteBody({ ...body, banner: { ...body.banner, src: "blob:invalid" } })).toBe(false);
  });

  it("round-trips an optional banner while accepting existing banner-free notes", () => {
    const legacy = hashNoteBody({ schema: 1, title: "T", doc });
    expect(parseNoteBody(legacy.bodyRef).banner).toBeUndefined();

    const withBanner = hashNoteBody({ schema: 1, title: "T", doc, banner });
    expect(parseNoteBody(withBanner.bodyRef).banner).toEqual(banner);
    expect(isNoteBody({ schema: 1, title: "T", doc, banner })).toBe(true);
    expect(isNoteBody({
      schema: 1,
      title: "T",
      doc,
      banner: { ...banner, layout: "diagonal" },
    })).toBe(false);
  });

  it("round-trips the vertical banner side while treating older banners as left-aligned", () => {
    const legacy = hashNoteBody({ schema: 1, title: "T", doc, banner });
    expect(parseNoteBody(legacy.bodyRef).banner?.side).toBeUndefined();

    const right = hashNoteBody({ schema: 1, title: "T", doc, banner: verticalRightBanner });
    expect(parseNoteBody(right.bodyRef).banner).toEqual(verticalRightBanner);
    expect(isNoteBody({ schema: 1, title: "T", doc, banner: verticalRightBanner })).toBe(true);
    expect(isNoteBody({
      schema: 1,
      title: "T",
      doc,
      banner: { ...verticalRightBanner, side: "center" },
    })).toBe(false);
  });

  it("round-trips precise banner crop controls and rejects out-of-range values", () => {
    const result = hashNoteBody({ schema: 1, title: "T", doc, banner: repositionedBanner });
    expect(parseNoteBody(result.bodyRef).banner?.crop).toEqual({ x: 37, y: 62, zoom: 1.75 });
    expect(isNoteBody({ schema: 1, title: "T", doc, banner: repositionedBanner })).toBe(true);
    expect(isNoteBody({
      schema: 1,
      title: "T",
      doc,
      banner: { ...banner, crop: { x: 101, y: 50, zoom: 1 } },
    })).toBe(false);
    expect(isNoteBody({
      schema: 1,
      title: "T",
      doc,
      banner: { ...banner, crop: { x: 50, y: 50, zoom: 3.1 } },
    })).toBe(false);
  });

  it("rejects malformed or oversized banner image data", () => {
    expect(isNoteBody({
      schema: 1,
      title: "T",
      doc,
      banner: { ...banner, src: "https://example.com/banner.webp" },
    })).toBe(false);
    expect(isNoteBody({
      schema: 1,
      title: "T",
      doc,
      banner: { ...banner, src: "data:image/svg+xml;base64,PHN2Zz4=" },
    })).toBe(false);
    expect(isNoteBody({
      schema: 1,
      title: "T",
      doc,
      banner: { ...banner, src: "data:image/webp;base64," + "A".repeat(3_800_000) },
    })).toBe(false);
  });

  it("round-trips custom banner dimensions and rejects unsafe sizes", () => {
    const horizontal = { ...banner, height: 360 };
    const vertical = { ...verticalRightBanner, width: 312 };

    const horizontalBody = hashNoteBody({ schema: 1, title: "T", doc, banner: horizontal });
    const verticalBody = hashNoteBody({ schema: 1, title: "T", doc, banner: vertical });

    expect(parseNoteBody(horizontalBody.bodyRef).banner).toEqual(horizontal);
    expect(parseNoteBody(verticalBody.bodyRef).banner).toEqual(vertical);
    expect(isNoteBody({ schema: 1, title: "T", doc, banner: horizontal })).toBe(true);
    expect(isNoteBody({ schema: 1, title: "T", doc, banner: vertical })).toBe(true);
    expect(isNoteBody({ schema: 1, title: "T", doc, banner: { ...banner, height: 119 } })).toBe(false);
    expect(isNoteBody({ schema: 1, title: "T", doc, banner: { ...banner, height: 561 } })).toBe(false);
    expect(isNoteBody({ schema: 1, title: "T", doc, banner: { ...vertical, width: 119 } })).toBe(false);
    expect(isNoteBody({ schema: 1, title: "T", doc, banner: { ...vertical, width: 481 } })).toBe(false);
    expect(horizontalBody.contentHash).not.toBe(hashNoteBody({ schema: 1, title: "T", doc, banner }).contentHash);
    expect(verticalBody.contentHash).not.toBe(hashNoteBody({ schema: 1, title: "T", doc, banner: verticalRightBanner }).contentHash);
  });

  it("hashes banner layout, side and crop settings as part of the note version", () => {
    const centered = hashNoteBody({ schema: 1, title: "T", doc, banner });
    const repositioned = hashNoteBody({ schema: 1, title: "T", doc, banner: repositionedBanner });
    const verticalLeft = hashNoteBody({ schema: 1, title: "T", doc, banner: verticalLeftBanner });
    const verticalRight = hashNoteBody({ schema: 1, title: "T", doc, banner: verticalRightBanner });
    expect(repositioned.contentHash).not.toBe(centered.contentHash);
    expect(verticalRight.contentHash).not.toBe(verticalLeft.contentHash);
  });

  it("round-trips and validates", () => {
    const { bodyRef } = hashNoteBody({ schema: 1, title: "T", doc });
    expect(parseNoteBody(bodyRef).title).toBe("T");
    expect(isNoteBody({ schema: 2, title: "T", doc })).toBe(false);
    expect(() => parseNoteBody('{"schema":1}')).toThrow();
  });
});


const pageImage: NotePageImage = {
  id: "image-01",
  src: "data:image/webp;base64,AA==",
  alt: "portrait.webp",
  x: 84,
  y: 126,
  width: 480,
  height: 720,
  crop: { x: 38, y: 61, zoom: 1.6 },
};

describe("free page images", () => {
  it("round-trips free position, frame size and crop with the note body", () => {
    const result = hashNoteBody({ schema: 1, title: "T", doc, images: [pageImage] });
    expect(parseNoteBody(result.bodyRef).images).toEqual([pageImage]);
    expect(isNoteBody({ schema: 1, title: "T", doc, images: [pageImage] })).toBe(true);
    expect(result.contentHash).not.toBe(hashNoteBody({ schema: 1, title: "T", doc }).contentHash);
  });

  it("rejects unsafe image payloads, invalid geometry and duplicate ids", () => {
    expect(isNoteBody({ schema: 1, title: "T", doc, images: [{ ...pageImage, src: "https://example.com/a.webp" }] })).toBe(false);
    expect(isNoteBody({ schema: 1, title: "T", doc, images: [{ ...pageImage, width: 12 }] })).toBe(false);
    expect(isNoteBody({ schema: 1, title: "T", doc, images: [{ ...pageImage, crop: { x: 101, y: 50, zoom: 1 } }] })).toBe(false);
    expect(isNoteBody({ schema: 1, title: "T", doc, images: [pageImage, pageImage] })).toBe(false);
  });
});
