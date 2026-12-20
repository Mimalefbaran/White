import type { Editor } from "@tiptap/core";

export interface CommentRange {
  from: number;
  to: number;
}

export interface CommentReply {
  id: string;
  author: string;
  createdAt: string;
  text: string;
}

export interface CommentThread {
  key: string;
  commentId: string | null;
  text: string;
  author: string;
  createdAt: string;
  replies: CommentReply[];
  resolved: boolean;
  excerpt: string;
  ranges: CommentRange[];
}

const replyTimeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

export function readCommentReplies(value: unknown): CommentReply[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((entry): CommentReply[] => {
    if (!entry || typeof entry !== "object") return [];
    const reply = entry as Record<string, unknown>;
    if (
      typeof reply.id !== "string" ||
      typeof reply.author !== "string" ||
      typeof reply.text !== "string" ||
      typeof reply.createdAt !== "string" ||
      !reply.text.trim()
    ) return [];

    return [{
      id: reply.id,
      author: reply.author,
      createdAt: reply.createdAt,
      text: reply.text,
    }];
  });
}

export function formatReplyTime(value: string): string {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "Just now";
  return replyTimeFormatter.format(date);
}

export function initialsFor(name: string): string {
  return name.trim().split(/\\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase() || "U";
}

/**
 * Read comment annotations from the ProseMirror document.
 *
 * This intentionally remains a pure read operation: callers decide when to
 * refresh it. In particular, selection-only transactions should not invoke it.
 */
export function readCommentThreads(editor: Editor | null): CommentThread[] {
  const threads = new Map<string, CommentThread>();

  // The editor can be in the middle of teardown while React effects are
  // cleaning up. Never inspect a destroyed editor or an unavailable document.
  if (!editor || editor.isDestroyed) return [];

  const doc = editor.state?.doc;
  const commentMark = editor.schema?.marks?.comment;
  if (!doc || typeof doc.descendants !== "function" || !commentMark) return [];

  try {
    doc.descendants((node, position) => {
      if (!node.isText || typeof node.text !== "string" || node.text.length === 0) return;
      if (!Array.isArray(node.marks) || node.marks.length === 0) return;

      for (const mark of node.marks) {
        if (mark.type !== commentMark || !mark.attrs) continue;

        const text = String(mark.attrs.comment ?? "").trim();
        if (!text) continue;

        const rawCommentId = mark.attrs.commentId;
        const commentId =
          typeof rawCommentId === "string" && rawCommentId.trim().length > 0
            ? rawCommentId.trim()
            : null;
        const key = commentId ? "id:" + commentId : "legacy:" + text;
        let thread = threads.get(key);

        if (!thread) {
          thread = {
            key,
            commentId,
            text,
            author: typeof mark.attrs.author === "string" ? mark.attrs.author : "You",
            createdAt: typeof mark.attrs.createdAt === "string" ? mark.attrs.createdAt : "",
            replies: readCommentReplies(mark.attrs.replies),
            resolved: mark.attrs.resolved === true || mark.attrs.resolved === "true",
            excerpt: "",
            ranges: [],
          };
          threads.set(key, thread);
        }

        thread.excerpt += node.text;
        thread.ranges.push({ from: position, to: position + node.nodeSize });
      }
    });
  } catch (error) {
    // A malformed/transient document must not take down the whole toolbar.
    console.error("[comment-threads] Failed to read comment threads:", error);
    return [];
  }

  return Array.from(threads.values());
}
