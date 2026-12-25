import type { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import {
  formatReplyTime,
  initialsFor,
  readCommentReplies,
  readCommentThreads,
} from "./comment-threads";

const commentMark = {};

type TestNode = {
  isText?: boolean;
  text?: string;
  nodeSize: number;
  marks?: Array<{ type: unknown; attrs?: Record<string, unknown> }>;
};

function editorWith(nodes: Array<{ node: TestNode; position: number }>): Editor {
  const doc = {
    descendants: (visit: (node: TestNode, position: number) => void) => {
      nodes.forEach(({ node, position }) => visit(node, position));
    },
  };
  return {
    isDestroyed: false,
    state: { doc },
    schema: { marks: { comment: commentMark } },
  } as unknown as Editor;
}

describe("comment thread utilities", () => {
  it("filters malformed replies and keeps valid reply data", () => {
    expect(readCommentReplies([
      null,
      { id: "bad", author: "A", text: " ", createdAt: "now" },
      { id: "r1", author: "Ada", text: "Looks good", createdAt: "2026-12-20T12:00:00.000Z" },
    ])).toEqual([
      { id: "r1", author: "Ada", text: "Looks good", createdAt: "2026-12-20T12:00:00.000Z" },
    ]);
  });

  it("groups text ranges that share a comment id", () => {
    const attrs = {
      commentId: "thread-1",
      comment: "Review this",
      author: "Ada",
      createdAt: "2026-12-20T12:00:00.000Z",
      replies: [],
      resolved: true,
    };
    const editor = editorWith([
      {
        position: 2,
        node: { isText: true, text: "first", nodeSize: 5, marks: [{ type: commentMark, attrs }] },
      },
      {
        position: 9,
        node: { isText: true, text: "second", nodeSize: 6, marks: [{ type: commentMark, attrs }] },
      },
    ]);

    expect(readCommentThreads(editor)).toEqual([{
      key: "id:thread-1",
      commentId: "thread-1",
      text: "Review this",
      author: "Ada",
      createdAt: "2026-12-20T12:00:00.000Z",
      replies: [],
      resolved: true,
      excerpt: "firstsecond",
      ranges: [{ from: 2, to: 7 }, { from: 9, to: 15 }],
    }]);
  });

  it("ignores non-text descendants and annotations without comment text", () => {
    const editor = editorWith([
      {
        position: 0,
        node: { isText: false, nodeSize: 4, marks: [{ type: commentMark, attrs: { comment: "hidden" } }] },
      },
      {
        position: 4,
        node: { isText: true, text: "plain", nodeSize: 5, marks: [{ type: commentMark, attrs: { comment: " " } }] },
      },
    ]);

    expect(readCommentThreads(editor)).toEqual([]);
  });

  it("formats valid times and safely falls back for invalid values", () => {
    expect(formatReplyTime("not-a-date")).toBe("Just now");
    expect(formatReplyTime("2026-12-20T12:00:00.000Z")).not.toBe("Just now");
  });

  it("derives initials and has a fallback for an empty author", () => {
    expect(initialsFor("Ada Lovelace")).toBe("AL");
    expect(initialsFor("")).toBe("U");
  });
});
