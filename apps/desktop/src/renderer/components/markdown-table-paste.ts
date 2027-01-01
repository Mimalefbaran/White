import type { JSONContent } from "@tiptap/core";

type MarkdownMark = {
  type: string;
  attrs?: Record<string, string>;
};

const INLINE_MARKERS = [
  { delimiter: "***", marks: ["bold", "italic"] },
  { delimiter: "___", marks: ["bold", "italic"] },
  { delimiter: "**", marks: ["bold"] },
  { delimiter: "__", marks: ["bold"] },
  { delimiter: "~~", marks: ["strike"] },
  { delimiter: "*", marks: ["italic"] },
  { delimiter: "_", marks: ["italic"] },
] as const;

function isEscaped(value: string, index: number): boolean {
  let slashes = 0;
  for (let cursor = index - 1; cursor >= 0 && value[cursor] === "\\"; cursor -= 1) {
    slashes += 1;
  }
  return slashes % 2 === 1;
}

function findClosingMarker(value: string, marker: string, from: number): number {
  let index = value.indexOf(marker, from);
  while (index >= 0) {
    if (!isEscaped(value, index) && index > from) return index;
    index = value.indexOf(marker, index + marker.length);
  }
  return -1;
}

function safeMarkdownHref(raw: string): string | null {
  try {
    const url = new URL(raw);
    return ["http:", "https:", "mailto:", "tel:"].includes(url.protocol)
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function textNode(value: string, marks: MarkdownMark[]): JSONContent {
  return marks.length > 0
    ? { type: "text", text: value, marks: marks.map((mark) => ({ ...mark })) }
    : { type: "text", text: value };
}

function parseInlineMarkdown(value: string, inheritedMarks: MarkdownMark[] = []): JSONContent[] {
  const result: JSONContent[] = [];
  let plain = "";

  const flush = () => {
    if (plain) result.push(textNode(plain, inheritedMarks));
    plain = "";
  };

  let index = 0;
  while (index < value.length) {
    if (value[index] === "\\" && index + 1 < value.length) {
      plain += value[index + 1];
      index += 2;
      continue;
    }

    if (value[index] === "`") {
      const closing = findClosingMarker(value, "`", index + 1);
      if (closing > index + 1) {
        flush();
        result.push(textNode(value.slice(index + 1, closing), [
          ...inheritedMarks,
          { type: "code" },
        ]));
        index = closing + 1;
        continue;
      }
    }

    if (value[index] === "[") {
      const link = value.slice(index).match(/^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/);
      if (link) {
        const href = safeMarkdownHref(link[2] ?? "");
        if (href) {
          flush();
          result.push(...parseInlineMarkdown(link[1] ?? "", [
            ...inheritedMarks,
            { type: "link", attrs: { href } },
          ]));
          index += link[0].length;
          continue;
        }
      }
    }

    let matched = false;
    for (const item of INLINE_MARKERS) {
      if (!value.startsWith(item.delimiter, index) || isEscaped(value, index)) continue;
      const closing = findClosingMarker(value, item.delimiter, index + item.delimiter.length);
      if (closing <= index + item.delimiter.length) continue;

      flush();
      const nextMarks = [
        ...inheritedMarks,
        ...item.marks.map((type) => ({ type })),
      ];
      result.push(...parseInlineMarkdown(
        value.slice(index + item.delimiter.length, closing),
        nextMarks,
      ));
      index = closing + item.delimiter.length;
      matched = true;
      break;
    }
    if (matched) continue;

    plain += value[index];
    index += 1;
  }

  flush();
  return result;
}

function paragraph(value: string): JSONContent {
  return { type: "paragraph", content: parseInlineMarkdown(value) };
}

function splitTableRow(value: string): string[] {
  let source = value.trim();
  if (source.startsWith("|")) source = source.slice(1);
  if (source.endsWith("|") && !isEscaped(source, source.length - 1)) {
    source = source.slice(0, -1);
  }

  const cells: string[] = [];
  let cell = "";
  let inCode = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index] ?? "";
    if (character === "\\" && source[index + 1] === "|") {
      cell += "|";
      index += 1;
    } else if (character === "`") {
      inCode = !inCode;
      cell += character;
    } else if (character === "|" && !inCode) {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += character;
    }
  }

  cells.push(cell.trim());
  return cells;
}

function isTableDelimiter(value: string): boolean {
  const cells = splitTableRow(value);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function parseTableAt(lines: string[], start: number): { node: JSONContent; next: number } | null {
  const headerLine = lines[start];
  const delimiterLine = lines[start + 1];
  if (!headerLine?.includes("|") || !delimiterLine || !isTableDelimiter(delimiterLine)) {
    return null;
  }

  const header = splitTableRow(headerLine);
  if (header.length === 0) return null;

  const body: string[][] = [];
  let next = start + 2;
  while (next < lines.length) {
    const line = lines[next] ?? "";
    if (!line.trim() || !line.includes("|")) break;
    body.push(splitTableRow(line));
    next += 1;
  }

  const columnCount = Math.max(header.length, ...body.map((row) => row.length));
  const normalizeRow = (cells: string[]) =>
    Array.from({ length: columnCount }, (_, index) => cells[index] ?? "");

  const rows: JSONContent[] = [
    {
      type: "tableRow",
      content: normalizeRow(header).map((cell) => ({
        type: "tableHeader",
        content: [paragraph(cell)],
      })),
    },
    ...body.map((row) => ({
      type: "tableRow",
      content: normalizeRow(row).map((cell) => ({
        type: "tableCell",
        content: [paragraph(cell)],
      })),
    })),
  ];

  return {
    node: { type: "table", content: rows },
    next,
  };
}

interface ListMarker {
  indent: number;
  ordered: boolean;
  start: number;
  text: string;
}

function readListMarker(value: string): ListMarker | null {
  const match = value.match(/^(\s*)([-+*]|(\d+)[.)])\s+(.*)$/);
  if (!match) return null;
  const marker = match[2] ?? "";
  return {
    indent: (match[1] ?? "").replace(/\t/g, "  ").length,
    ordered: /^\d/.test(marker),
    start: Number(match[3] ?? 1),
    text: match[4] ?? "",
  };
}

function parseListAt(
  lines: string[],
  start: number,
  indent: number,
): { node: JSONContent; next: number } | null {
  const firstMarker = readListMarker(lines[start] ?? "");
  if (!firstMarker || firstMarker.indent !== indent) return null;

  const ordered = firstMarker.ordered;
  const items: JSONContent[] = [];
  let index = start;

  while (index < lines.length) {
    const marker = readListMarker(lines[index] ?? "");
    if (!marker || marker.indent !== indent || marker.ordered !== ordered) break;

    const itemContent: JSONContent[] = [paragraph(marker.text)];
    index += 1;

    while (index < lines.length) {
      if (!(lines[index] ?? "").trim()) {
        let nextNonEmpty = index + 1;
        while (nextNonEmpty < lines.length && !(lines[nextNonEmpty] ?? "").trim()) {
          nextNonEmpty += 1;
        }
        const nextMarker = readListMarker(lines[nextNonEmpty] ?? "");
        if (nextMarker && nextMarker.indent > indent) {
          index = nextNonEmpty;
        } else {
          break;
        }
      }

      const nestedMarker = readListMarker(lines[index] ?? "");
      if (nestedMarker && nestedMarker.indent > indent) {
        const nested = parseListAt(lines, index, nestedMarker.indent);
        if (!nested) break;
        itemContent.push(nested.node);
        index = nested.next;
        continue;
      }
      break;
    }

    items.push({ type: "listItem", content: itemContent });
  }

  if (items.length === 0) return null;
  return {
    node: {
      type: ordered ? "orderedList" : "bulletList",
      ...(ordered && firstMarker.start !== 1 ? { attrs: { start: firstMarker.start } } : {}),
      content: items,
    },
    next: index,
  };
}

function isHeading(value: string): RegExpMatchArray | null {
  return value.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
}

function isHorizontalRule(value: string): boolean {
  return /^\s{0,3}(?:-{3,}|_{3,}|\*{3,})\s*$/.test(value);
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  return Boolean(
    isHeading(line) ||
    isHorizontalRule(line) ||
    /^\s*>/.test(line) ||
    readListMarker(line) ||
    parseTableAt(lines, index),
  );
}

function parseMarkdownBlocks(lines: string[]): JSONContent[] {
  const blocks: JSONContent[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const table = parseTableAt(lines, index);
    if (table) {
      blocks.push(table.node);
      index = table.next;
      continue;
    }

    const heading = isHeading(line);
    if (heading) {
      blocks.push({
        type: "heading",
        attrs: { level: (heading[1] ?? "").length },
        content: parseInlineMarkdown(heading[2] ?? ""),
      });
      index += 1;
      continue;
    }

    if (isHorizontalRule(line)) {
      blocks.push({ type: "horizontalRule" });
      index += 1;
      continue;
    }

    if (/^\s*>/.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && /^\s*>/.test(lines[index] ?? "")) {
        quoteLines.push((lines[index] ?? "").replace(/^\s*>\s?/, ""));
        index += 1;
      }
      blocks.push({ type: "blockquote", content: [paragraph(quoteLines.join("\n"))] });
      continue;
    }

    const listMarker = readListMarker(line);
    if (listMarker) {
      const list = parseListAt(lines, index, listMarker.indent);
      if (list) {
        blocks.push(list.node);
        index = list.next;
        continue;
      }
    }

    const paragraphLines: string[] = [];
    while (index < lines.length) {
      const current = lines[index] ?? "";
      if (!current.trim() || (paragraphLines.length > 0 && isBlockStart(lines, index))) break;
      paragraphLines.push(current.replace(/\\\s*$/, ""));
      index += 1;
    }

    if (paragraphLines.length > 0) {
      blocks.push(paragraph(paragraphLines.join("\n")));
    } else {
      index += 1;
    }
  }

  return blocks;
}

/**
 * Converts a pasted Markdown document when it contains at least one GFM table.
 * Other ordinary text paste remains delegated to ProseMirror's native parser.
 */
export function parseMarkdownDocumentWithTables(value: string): JSONContent[] | null {
  const normalized = value.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const hasTable = lines.some((line, index) => parseTableAt(lines, index) !== null);
  if (!hasTable) return null;

  return parseMarkdownBlocks(lines);
}
