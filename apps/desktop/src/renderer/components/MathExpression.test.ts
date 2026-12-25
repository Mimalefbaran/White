import { describe, expect, it } from "vitest";
import { parseLatex } from "./MathExpression";

describe("LaTeX to MathML parser", () => {
  it("parses superscripts and subscripts", () => {
    expect(parseLatex("x_1^2")[0]).toMatchObject({
      tag: "msubsup",
      children: [
        { tag: "mi", text: "x" },
        { tag: "mn", text: "1" },
        { tag: "mn", text: "2" },
      ],
    });
  });

  it("parses fractions with nested groups", () => {
    expect(parseLatex("\\frac{a+b}{c}")[0]).toMatchObject({
      tag: "mfrac",
      children: [
        { tag: "mrow" },
        { tag: "mrow" },
      ],
    });
  });

  it("parses indexed and ordinary square roots", () => {
    expect(parseLatex("\\sqrt{x}")[0]?.tag).toBe("msqrt");
    expect(parseLatex("\\sqrt[3]{x}")[0]?.tag).toBe("mroot");
  });

  it("maps Greek symbols and common operators", () => {
    expect(parseLatex("\\alpha+\\beta").map((item) => item.text)).toEqual([
      "α",
      "+",
      "β",
    ]);
  });

  it("treats input as text tokens rather than executable markup", () => {
    const tokens = parseLatex("<script>alert(1)</script>");
    expect(tokens.every((item) => !["script", "html"].includes(item.tag))).toBe(true);
  });
});
