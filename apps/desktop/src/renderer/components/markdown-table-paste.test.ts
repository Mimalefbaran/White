import { describe, expect, it } from "vitest";
import { parseMarkdownDocumentWithTables } from "./markdown-table-paste";

const SAMPLE_TABLE = `| Parameter   | Sample value | Description                 |
| ----------- | ------------ | --------------------------- |
| Lorem Index | 128.45       | Integer and decimal display |
| Progress    | 75%          | Percentage representation   |
| Quantity    | 1,024        | Thousands separator         |
| Price       | €249.99      | Currency formatting         |
| Date        | 24/12/2026   | Date representation         |
| Time        | 14:35:08     | Time representation         |
| Status      | Active       | Text-based status           |`;

function textContent(node: { text?: string; content?: Array<{ text?: string; content?: unknown[] }> }): string {
  return node.text ?? (node.content ?? []).map((child) =>
    textContent(child as { text?: string; content?: Array<{ text?: string; content?: unknown[] }> }),
  ).join("");
}

describe("Markdown table paste", () => {
  it("converts the complete three-column specimen table into editable table nodes", () => {
    const content = parseMarkdownDocumentWithTables(SAMPLE_TABLE);
    expect(content).not.toBeNull();

    const table = content?.find((node) => node.type === "table");
    expect(table).toBeDefined();

    const rows = table?.content ?? [];
    expect(rows).toHaveLength(8);
    expect(rows[0]?.content?.map(textContent)).toEqual([
      "Parameter",
      "Sample value",
      "Description",
    ]);

    expect(rows.slice(1).map((row) => row.content?.map(textContent))).toEqual([
      ["Lorem Index", "128.45", "Integer and decimal display"],
      ["Progress", "75%", "Percentage representation"],
      ["Quantity", "1,024", "Thousands separator"],
      ["Price", "€249.99", "Currency formatting"],
      ["Date", "24/12/2026", "Date representation"],
      ["Time", "14:35:08", "Time representation"],
      ["Status", "Active", "Text-based status"],
    ]);
    expect(rows[0]?.content?.every((cell) => cell.type === "tableHeader")).toBe(true);
    expect(rows.slice(1).every((row) =>
      row.content?.every((cell) => cell.type === "tableCell"),
    )).toBe(true);
  });

  it("keeps the surrounding Markdown document as structured blocks", () => {
    const content = parseMarkdownDocumentWithTables(`# Report

A paragraph before the table.

| Name | Value |
| ---- | ----- |
| **Total** | \`128.45\` |

## After the table

- First item
- Second item

> A quotation after the table.

[Open website](https://example.com)`);

    expect(content?.map((node) => node.type)).toEqual([
      "heading",
      "paragraph",
      "table",
      "heading",
      "bulletList",
      "blockquote",
      "paragraph",
    ]);

    const table = content?.find((node) => node.type === "table");
    expect(textContent(table?.content?.[1]?.content?.[0]?.content?.[0] ?? {})).toBe("Total");
    expect(table?.content?.[1]?.content?.[0]?.content?.[0]?.content?.[0]?.marks).toEqual([{ type: "bold" }]);
    expect(table?.content?.[1]?.content?.[1]?.content?.[0]?.content?.[0]?.content?.[0]?.marks).toEqual([{ type: "code" }]);

    const link = content?.at(-1)?.content?.[0];
    expect(link?.marks?.[0]).toEqual({
      type: "link",
      attrs: { href: "https://example.com/" },
    });
  });

  it("supports escaped pipe characters and cells wrapped in inline code", () => {
    const content = parseMarkdownDocumentWithTables(`| Label | Value |
| ----- | ----- |
| A\\|B | \`left|right\` |`);
    const table = content?.find((node) => node.type === "table");
    const cells = table?.content?.[1]?.content ?? [];

    expect(cells.map(textContent)).toEqual(["A|B", "left|right"]);
    expect(cells[1]?.content?.[0]?.content?.[0]?.marks).toEqual([{ type: "code" }]);
  });

  it("does not intercept ordinary text or invalid table separators", () => {
    expect(parseMarkdownDocumentWithTables("Just an ordinary paragraph.")).toBeNull();
    expect(parseMarkdownDocumentWithTables("| Name | Value |\n| -- | -- |\n| A | B |")).toBeNull();
  });

  it("does not create unsafe links from Markdown content", () => {
    const content = parseMarkdownDocumentWithTables(`| Name | Link |
| ---- | ---- |
| Unsafe | [click](javascript:alert(1)) |`);
    const cell = content?.find((node) => node.type === "table")?.content?.[1]?.content?.[1];
    const value = cell?.content?.[0]?.content ?? [];

    expect(value.map((node) => node.text).join("")).toBe("[click](javascript:alert(1))");
    expect(value.every((node) => !node.marks?.some((mark) => mark.type === "link"))).toBe(true);
  });
});
