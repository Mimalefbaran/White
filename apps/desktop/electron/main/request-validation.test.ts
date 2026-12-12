import { describe, expect, it } from "vitest";
import { parseSaveRequest } from "./request-validation";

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
});
