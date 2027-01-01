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


  it("accepts validated free-positioned page images and rejects invalid image data", () => {
    const image = {
      id: "image-1",
      src: "data:image/webp;base64,AA==",
      alt: "photo.webp",
      x: 20,
      y: 44,
      width: 480,
      height: 320,
      crop: { x: 40, y: 55, zoom: 1.5 },
    };
    expect(parseSaveRequest({ id: ID, title: "T", doc, images: [image] })).toEqual({
      id: ID, title: "T", doc, images: [image],
    });
    expect(() => parseSaveRequest({ id: ID, title: "T", doc, images: [{ ...image, src: "file:///C:/photo.png" }] })).toThrow(/page images/);
    expect(() => parseSaveRequest({ id: ID, title: "T", doc, images: [{ ...image, width: 1 }] })).toThrow(/page images/);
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
