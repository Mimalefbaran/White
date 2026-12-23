import { createElement, type ElementType, type ReactNode } from "react";
import { Node, mergeAttributes } from "@tiptap/core";
import type { DOMOutputSpec } from "@tiptap/pm/model";

export interface MathToken {
  tag: string;
  attributes?: Record<string, string>;
  text?: string;
  children?: MathToken[];
}

const greek: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε",
  varepsilon: "ϵ", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ",
  iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ",
  pi: "π", varpi: "ϖ", rho: "ρ", varrho: "ϱ", sigma: "σ",
  varsigma: "ς", tau: "τ", upsilon: "υ", phi: "φ", varphi: "ϕ",
  chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ",
  Pi: "Π", Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};

const operators: Record<string, string> = {
  cdot: "·", times: "×", div: "÷", pm: "±", mp: "∓",
  le: "≤", leq: "≤", ge: "≥", geq: "≥", neq: "≠", ne: "≠",
  approx: "≈", equiv: "≡", sim: "∼", propto: "∝",
  in: "∈", notin: "∉", subset: "⊂", supset: "⊃",
  subseteq: "⊆", supseteq: "⊇", cup: "∪", cap: "∩",
  land: "∧", lor: "∨", neg: "¬", to: "→", rightarrow: "→",
  leftarrow: "←", leftrightarrow: "↔", Rightarrow: "⇒",
  Leftarrow: "⇐", mapsto: "↦", infinity: "∞", partial: "∂",
  nabla: "∇", forall: "∀", exists: "∃", emptyset: "∅",
  infty: "∞", degree: "°", prime: "′", ell: "ℓ",
  sum: "∑", prod: "∏", int: "∫", iint: "∬", oint: "∮",
  ldots: "…", cdots: "⋯", vdots: "⋮", ddots: "⋱",
  angle: "∠", therefore: "∴", because: "∵", permille: "‰",
  ast: "∗", star: "⋆", circ: "∘", bullet: "•",
  langle: "⟨", rangle: "⟩", lbrace: "{", rbrace: "}",
  vert: "|", mid: "∣", parallel: "∥",
};

function token(
  tag: string,
  text?: string,
  children?: MathToken[],
  attributes?: Record<string, string>,
): MathToken {
  return { tag, ...(attributes ? { attributes } : {}), ...(text !== undefined ? { text } : {}), ...(children ? { children } : {}) };
}

function row(children: MathToken[]): MathToken {
  return token("mrow", undefined, children);
}

class LatexParser {
  private index = 0;

  constructor(private readonly source: string) {}

  parse(): MathToken[] {
    return this.parseSequence(false);
  }

  private peek(): string {
    return this.source[this.index] ?? "";
  }

  private consume(): string {
    return this.source[this.index++] ?? "";
  }

  private parseSequence(stopAtBrace: boolean): MathToken[] {
    const result: MathToken[] = [];

    while (this.index < this.source.length) {
      const current = this.peek();

      if (current === "}" && stopAtBrace) {
        this.consume();
        break;
      }
      if (current === "}") {
        this.consume();
        result.push(token("mo", "}"));
        continue;
      }
      if (/\s/.test(current)) {
        this.consume();
        continue;
      }

      let base = this.parseAtom();
      if (!base) continue;

      let subscript: MathToken | undefined;
      let superscript: MathToken | undefined;
      while (this.peek() === "_" || this.peek() === "^") {
        const marker = this.consume();
        const script = this.parseArgument();
        if (marker === "_") subscript = script;
        else superscript = script;
      }

      if (subscript && superscript) {
        base = token("msubsup", undefined, [base, subscript, superscript]);
      } else if (subscript) {
        base = token("msub", undefined, [base, subscript]);
      } else if (superscript) {
        base = token("msup", undefined, [base, superscript]);
      }
      result.push(base);
    }

    return result;
  }

  private parseArgument(): MathToken {
    while (/\s/.test(this.peek())) this.consume();
    if (this.peek() === "{") {
      this.consume();
      return row(this.parseSequence(true));
    }
    return this.parseAtom() ?? token("mrow");
  }

  private parseRawArgument(): string {
    if (this.peek() !== "{") {
      return this.consume();
    }
    this.consume();
    const start = this.index;
    let depth = 1;
    while (this.index < this.source.length && depth > 0) {
      const character = this.consume();
      if (character === "{") depth += 1;
      if (character === "}") depth -= 1;
    }
    return this.source.slice(start, depth === 0 ? this.index - 1 : this.index);
  }

  private parseAtom(): MathToken | null {
    const current = this.consume();
    if (!current) return null;

    if (current === "{") return row(this.parseSequence(true));

    if (current === "\\") {
      let command = "";
      if (/[A-Za-z]/.test(this.peek())) {
        while (/[A-Za-z]/.test(this.peek())) command += this.consume();
      } else {
        command = this.consume();
      }
      return this.parseCommand(command);
    }

    if (/[0-9]/.test(current)) {
      let number = current;
      while (/[0-9.,]/.test(this.peek())) number += this.consume();
      return token("mn", number);
    }

    if (/[A-Za-z]/.test(current)) return token("mi", current);

    if ("+-=<>[](),|".includes(current)) return token("mo", current);
    if (current === "/") return token("mo", "/");
    return token("mo", current);
  }

  private parseCommand(command: string): MathToken {
    if (greek[command]) return token("mi", greek[command]);
    if (operators[command]) return token("mo", operators[command]);

    switch (command) {
      case "frac":
      case "dfrac":
      case "tfrac": {
        const numerator = this.parseArgument();
        const denominator = this.parseArgument();
        return token("mfrac", undefined, [numerator, denominator]);
      }
      case "sqrt": {
        let index: MathToken | null = null;
        if (this.peek() === "[") {
          this.consume();
          const contents: MathToken[] = [];
          while (this.index < this.source.length && this.peek() !== "]") {
            const atom = this.parseAtom();
            if (atom) contents.push(atom);
          }
          if (this.peek() === "]") this.consume();
          index = row(contents);
        }
        const radicand = this.parseArgument();
        return index
          ? token("mroot", undefined, [radicand, index])
          : token("msqrt", undefined, [radicand]);
      }
      case "text":
      case "textrm":
        return token("mtext", this.parseRawArgument());
      case "mathrm":
        return token("mi", this.parseRawArgument(), undefined, { mathvariant: "normal" });
      case "mathbf":
        return token("mi", this.parseRawArgument(), undefined, { mathvariant: "bold" });
      case "mathit":
        return token("mi", this.parseRawArgument(), undefined, { mathvariant: "italic" });
      case "overline":
      case "bar":
        return token("mover", undefined, [
          this.parseArgument(),
          token("mo", "¯", undefined, { accent: "true" }),
        ]);
      case "underline":
        return token("munder", undefined, [
          this.parseArgument(),
          token("mo", "‾", undefined, { accentunder: "true" }),
        ]);
      case "hat":
        return token("mover", undefined, [
          this.parseArgument(),
          token("mo", "^", undefined, { accent: "true" }),
        ]);
      case "vec":
        return token("mover", undefined, [
          this.parseArgument(),
          token("mo", "→", undefined, { accent: "true" }),
        ]);
      case "left":
      case "right": {
        const delimiter = this.consume();
        return token("mo", delimiter === "." ? "" : delimiter);
      }
      case "operatorname":
        return token("mi", this.parseRawArgument(), undefined, { mathvariant: "normal" });
      case "sin":
      case "cos":
      case "tan":
      case "cot":
      case "sec":
      case "csc":
      case "log":
      case "ln":
      case "lim":
      case "max":
      case "min":
      case "det":
      case "exp":
        return token("mi", command, undefined, { mathvariant: "normal" });
      case "{":
        return token("mo", "{");
      case "}":
        return token("mo", "}");
      case "_":
      case "^":
      case "%":
      case "&":
      case "#":
        return token("mo", command);
      case ",":
      case ";":
      case ":":
        return token("mspace", undefined, undefined, {
          width: command === "," ? "0.167em" : command === ";" ? "0.278em" : "0.222em",
        });
      case " ":
        return token("mspace", undefined, undefined, { width: "0.25em" });
      default:
        return token("mi", command);
    }
  }
}

export function parseLatex(latex: string): MathToken[] {
  const safeSource = latex.slice(0, 1000);
  return new LatexParser(safeSource).parse();
}

function toDOMOutputSpec(item: MathToken): DOMOutputSpec {
  const attributes = item.attributes ?? {};
  if (item.text !== undefined) return [item.tag, attributes, item.text];
  const children = (item.children ?? []).map(toDOMOutputSpec);
  return [item.tag, attributes, ...children] as DOMOutputSpec;
}

export function mathMLDOMOutputSpec(latex: string): DOMOutputSpec {
  return [
    "math",
    {
      xmlns: "http://www.w3.org/1998/Math/MathML",
      display: "inline",
      "aria-label": latex,
    },
    ["mrow", {}, ...parseLatex(latex).map(toDOMOutputSpec)],
  ] as DOMOutputSpec;
}

const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";

function createMathMLTokenElement(item: MathToken): Element {
  const element = document.createElementNS(MATHML_NAMESPACE, item.tag);
  for (const [name, value] of Object.entries(item.attributes ?? {})) {
    element.setAttribute(name, value);
  }

  if (item.text !== undefined) {
    element.appendChild(document.createTextNode(item.text));
  } else {
    for (const child of item.children ?? []) {
      element.appendChild(createMathMLTokenElement(child));
    }
  }
  return element;
}

/** Creates MathML in the MathML namespace for the live editor NodeView. */
export function createMathMLDOM(latex: string): Element {
  const math = document.createElementNS(MATHML_NAMESPACE, "math");
  math.setAttribute("display", "inline");
  math.setAttribute("aria-label", latex);

  const expression = document.createElementNS(MATHML_NAMESPACE, "mrow");
  for (const item of parseLatex(latex)) {
    expression.appendChild(createMathMLTokenElement(item));
  }
  math.appendChild(expression);
  return math;
}

function renderMathToken(item: MathToken, key: number): ReactNode {
  const children = item.text !== undefined
    ? item.text
    : item.children?.map((child, index) => renderMathToken(child, index));
  return createElement(
    item.tag as ElementType,
    { ...(item.attributes ?? {}), key },
    children,
  );
}

export function MathPreview({ latex }: { latex: string }) {
  const tokens = parseLatex(latex);
  return createElement(
    "math" as ElementType,
    {
      className: "math-preview__math",
      xmlns: MATHML_NAMESPACE,
      display: "inline",
      "aria-label": latex,
    },
    createElement(
      "mrow" as ElementType,
      null,
      tokens.map((item, index) => renderMathToken(item, index)),
    ),
  );
}

export const MathExpression = Node.create({
  name: "mathExpression",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      latex: {
        default: "",
        parseHTML: (element: HTMLElement) => element.getAttribute("data-latex") ?? "",
        renderHTML: (attributes: { latex?: string }) => ({
          "data-latex": attributes.latex ?? "",
        }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-math-expression]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const latex = String(node.attrs.latex ?? "");
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        class: "note-math",
        "data-math-expression": "true",
        "data-latex": latex,
      }),
      mathMLDOMOutputSpec(latex),
    ];
  },
  addNodeView() {
    return ({ node }) => {
      let currentNode = node;
      const dom = document.createElement("span");
      dom.className = "note-math";
      dom.contentEditable = "false";
      dom.setAttribute("role", "math");

      const render = (latex: string) => {
        dom.dataset.mathExpression = "true";
        dom.dataset.latex = latex;
        dom.title = latex;
        dom.replaceChildren(createMathMLDOM(latex));
      };

      render(String(currentNode.attrs.latex ?? ""));

      return {
        dom,
        update(updatedNode) {
          if (updatedNode.type !== currentNode.type) return false;
          currentNode = updatedNode;
          render(String(currentNode.attrs.latex ?? ""));
          return true;
        },
      };
    };
  },
});
