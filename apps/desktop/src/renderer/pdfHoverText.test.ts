import { describe, expect, it } from "vitest";
import { MAX_HOVER_TEXT, joinerBetween, sentenceAt, type HoverSegment, type Joiner } from "./pdfHoverText";

const seg = (text: string, joinBefore: Joiner = "space"): HoverSegment => ({ text, joinBefore });

describe("sentenceAt across line fragments", () => {
  const lines = [seg("The quick brown fox jumps"), seg("over the lazy dog. A second"), seg("sentence ends here.")];

  it("rebuilds a sentence that wraps over several spans, from any span in it", () => {
    const first = "The quick brown fox jumps over the lazy dog.";
    expect(sentenceAt(lines, 0, 4)).toBe(first);
    expect(sentenceAt(lines, 1, 2)).toBe(first);
    expect(sentenceAt(lines, 1, 17)).toBe(first); // on the final period
  });

  it("picks the next sentence when the pointer is past the boundary", () => {
    const second = "A second sentence ends here.";
    expect(sentenceAt(lines, 1, 20)).toBe(second);
    expect(sentenceAt(lines, 2, 3)).toBe(second);
  });

  it("gives the space after a period to the sentence it ends", () => {
    expect(sentenceAt(lines, 1, 18)).toBe("The quick brown fox jumps over the lazy dog.");
  });

  it("returns an empty string for missing segments", () => {
    expect(sentenceAt([], 0, 0)).toBe("");
    expect(sentenceAt(lines, 9, 0)).toBe("");
  });
});

describe("sentenceAt joins", () => {
  it("removes the hyphen of a word split at a line end", () => {
    const parts = [seg("Hover transla-"), seg("tion is hard.", "dehyphen")];
    expect(sentenceAt(parts, 0, 8)).toBe("Hover translation is hard.");
    expect(sentenceAt(parts, 1, 2)).toBe("Hover translation is hard.");
  });

  it("glues runs split mid-word without inserting a space", () => {
    expect(sentenceAt([seg("Hel"), seg("lo world.", "none")], 1, 5)).toBe("Hello world.");
  });

  it("never continues a sentence across a hard break (column, paragraph)", () => {
    const parts = [seg("Chapter One"), seg("It was a dark night.", "break")];
    expect(sentenceAt(parts, 0, 3)).toBe("Chapter One");
    expect(sentenceAt(parts, 1, 3)).toBe("It was a dark night.");
  });
});

describe("sentenceAt boundaries", () => {
  const at = (text: string, word: string) => sentenceAt([seg(text)], 0, text.indexOf(word) + 1);

  it("does not split after abbreviations, initials, decimals or domains", () => {
    expect(at("Dr. Smith went home. He slept.", "Smith")).toBe("Dr. Smith went home.");
    expect(at("Dr. Smith went home. He slept.", "slept")).toBe("He slept.");
    expect(at("Written by J. Smith in 1999. Next one.", "Smith")).toBe("Written by J. Smith in 1999.");
    expect(at("Pi is 3.14 and e is 2.72. Done.", "Pi")).toBe("Pi is 3.14 and e is 2.72.");
    expect(at("See example.com for details. Bye.", "details")).toBe("See example.com for details.");
    expect(at("As shown in Fig. 3 the trend holds. Next.", "trend")).toBe("As shown in Fig. 3 the trend holds.");
  });

  it("keeps going when a period is followed by lowercase text", () => {
    expect(at("We bought apples, etc. and left. Then slept.", "left")).toBe("We bought apples, etc. and left.");
  });

  it("splits on question and exclamation marks and keeps closing quotes", () => {
    expect(at("Really? Yes! Fine.", "Yes")).toBe("Yes!");
    expect(at('He said "stop." Then left.', "stop")).toBe('He said "stop."');
    expect(at('He said "stop." Then left.', "left")).toBe("Then left.");
  });

  it("understands Persian punctuation", () => {
    const text = "این یک جمله است. آیا این جمله دوم است؟ بله!";
    expect(at(text, "دوم")).toBe("آیا این جمله دوم است؟");
    expect(at(text, "بله")).toBe("بله!");
  });

  it("normalizes whitespace", () => {
    expect(at("A   spaced \n out   sentence.", "out")).toBe("A spaced out sentence.");
  });

  it("limits very long sentences to a window around the pointer, on word boundaries", () => {
    const text = Array.from({ length: 300 }, (_, index) => `w${index}`).join(" ") + ".";
    const result = sentenceAt([seg(text)], 0, text.indexOf(" w150 ") + 1);
    expect(result.length).toBeLessThanOrEqual(MAX_HOVER_TEXT);
    expect(result).toContain("w150");
    for (const token of result.split(" ")) expect(token).toMatch(/^w\d+\.?$/);
  });
});

describe("joinerBetween", () => {
  const sameLine = (gap: number) => ({ sameLine: true, gap, verticalDistance: 0, height: 10 });
  const nextLine = (verticalDistance: number) => ({ sameLine: false, gap: 0, verticalDistance, height: 10 });

  it("same line: tiny gap = mid-word, normal gap = space, huge gap = column break", () => {
    expect(joinerBetween("Hel", "lo", sameLine(0.4))).toBe("none");
    expect(joinerBetween("Hello", "world", sameLine(3))).toBe("space");
    expect(joinerBetween("Hello", "world", sameLine(45))).toBe("break");
  });

  it("does not glue spans that already carry their own space", () => {
    expect(joinerBetween("Hello ", "world", sameLine(0.4))).toBe("space");
  });

  it("next line: consecutive lines join, far or out-of-order ones break", () => {
    expect(joinerBetween("first line", "second line", nextLine(12))).toBe("space");
    expect(joinerBetween("first line", "new paragraph", nextLine(40))).toBe("break");
    expect(joinerBetween("bottom of column", "top of next column", nextLine(-300))).toBe("break");
  });

  it("handles line-end hyphens: split words lose it, compounds keep it", () => {
    expect(joinerBetween("transla-", "tion", nextLine(12))).toBe("dehyphen");
    expect(joinerBetween("Anglo-", "Saxon", nextLine(12))).toBe("none");
    expect(joinerBetween("a dash -", "later", nextLine(12))).toBe("space");
  });

  it("attaches closing punctuation and detaches nothing after opening brackets", () => {
    expect(joinerBetween("word", ", next", sameLine(3))).toBe("none");
    expect(joinerBetween("(", "word", sameLine(3))).toBe("none");
    expect(joinerBetween("کلمه", "؟", sameLine(3))).toBe("none");
  });
});
