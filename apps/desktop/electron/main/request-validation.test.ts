import { describe, expect, it } from "vitest";
import { parseSaveRequest } from "./request-validation";

const ID = "01900000-0000-7000-8000-000000000001";
const doc = { type: "doc", content: [{ type: "paragraph" }] };
const banner = { layout: "horizontal", src: "data:image/webp;base64,AA==", alt: "banner.webp" };

describe("IPC payload validation", () => {
  it("accepts a well-formed save request", () => {
    expect(parseSaveRequest({ id: ID, title: "T", doc })).toEqual({ id: ID, title: "T", doc });
  });

  it("accepts a valid optional banner", () => {
    expect(parseSaveRequest({ id: ID, title: "T", doc, banner })).toEqual({ id: ID, title: "T", doc, banner });
    const rightVertical = { ...banner, layout: "vertical", side: "right" };
    expect(parseSaveRequest({ id: ID, title: "T", doc, banner: rightVertical })).toEqual({ id: ID, title: "T", doc, banner: rightVertical });
  });

  it("rejects anything else", () => {
    expect(() => parseSaveRequest(null)).toThrow();
    expect(() => parseSaveRequest("x")).toThrow();
    expect(() => parseSaveRequest({ id: "nope", title: "T", doc })).toThrow(/id/);
    expect(() => parseSaveRequest({ id: ID, title: 1, doc })).toThrow(/title/);
    expect(() => parseSaveRequest({ id: ID, title: "T", doc: { type: "paragraph" } })).toThrow(/document/);
    expect(() => parseSaveRequest({ id: ID, title: "T", doc: { type: "doc", content: "x" } })).toThrow(/document/);
    expect(() => parseSaveRequest({ id: ID, title: "T", doc, banner: { ...banner, layout: "diagonal" } })).toThrow(/banner/);
    expect(() => parseSaveRequest({ id: ID, title: "T", doc, banner: { ...banner, side: "center" } })).toThrow(/banner/);
    expect(() => parseSaveRequest({ id: ID, title: "T", doc, banner: { ...banner, src: "file:///tmp/banner.png" } })).toThrow(/banner/);
    expect(() => parseSaveRequest({ id: ID, title: "T", doc, banner: { ...banner, crop: { x: 120, y: 50, zoom: 1 } } })).toThrow(/banner/);
    expect(() => parseSaveRequest({ id: ID, title: "T", doc, banner: { ...banner, crop: { x: 50, y: 50, zoom: 4 } } })).toThrow(/banner/);
  });
});
