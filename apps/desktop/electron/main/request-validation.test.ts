import { describe, expect, it } from "vitest";
import { parseNoteId, parseSaveRequest, parseSearchQuery } from "./request-validation";

const ID = "01900000-0000-7000-8000-000000000001";
const doc = { type: "doc", content: [{ type: "paragraph" }] };

describe("IPC payload validation", () => {
  it("accepts a well-formed save request", () => {
    expect(parseSaveRequest({ id: ID, title: "T", doc })).toEqual({ id: ID, title: "T", doc });
  });

  it("rejects anything else", () => {
    expect(() => parseSaveRequest(null)).toThrow();
    expect(() => parseSaveRequest("x")).toThrow();
    expect(() => parseSaveRequest({ id: "nope", title: "T", doc })).toThrow(/id/);
    expect(() => parseSaveRequest({ id: ID, title: 1, doc })).toThrow(/title/);
    expect(() => parseSaveRequest({ id: ID, title: "T", doc: { type: "paragraph" } })).toThrow(/document/);
    expect(() => parseSaveRequest({ id: ID, title: "T", doc: { type: "doc", content: "x" } })).toThrow(/document/);
  });

  it("accepts bounded search strings and trims surrounding whitespace", () => {
    expect(parseSearchQuery("  local search  ")).toBe("local search");
    expect(parseSearchQuery("x".repeat(200))).toHaveLength(200);
  });

  it("rejects invalid search payloads and note ids", () => {
    expect(() => parseSearchQuery(null)).toThrow(/search query/);
    expect(() => parseSearchQuery("x".repeat(201))).toThrow(/search query/);
    expect(() => parseNoteId("not-a-uuid")).toThrow(/note id/);
    expect(parseNoteId(ID)).toBe(ID);
  });
});
