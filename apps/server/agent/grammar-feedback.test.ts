import { describe, expect, test } from "bun:test";
import { parseGrammarFeedback } from "./grammar-feedback";

const VALID = {
  corrected_text: "He goes to school.",
  errors: [
    { span: "he go", type: "subject_verb_agreement", fix: "he goes", explanation: "3rd person -s" },
  ],
  score: 82,
  encouragement: "Nice work — watch verb endings.",
};

describe("parseGrammarFeedback", () => {
  test("parses a valid JSON string into the camelCase domain shape", () => {
    const fb = parseGrammarFeedback(JSON.stringify(VALID));
    expect(fb.correctedText).toBe("He goes to school.");
    expect(fb.score).toBe(82);
    expect(fb.errors[0]).toEqual({
      span: "he go",
      type: "subject_verb_agreement",
      fix: "he goes",
      explanation: "3rd person -s",
    });
  });

  test("accepts an already-parsed object and an empty errors array", () => {
    const fb = parseGrammarFeedback({ ...VALID, errors: [] });
    expect(fb.errors).toEqual([]);
  });

  test("rounds a fractional score", () => {
    expect(parseGrammarFeedback({ ...VALID, score: 85.6 }).score).toBe(86);
  });

  test("rejects non-JSON string", () => {
    expect(() => parseGrammarFeedback("{not json")).toThrow(/not valid JSON/);
  });

  test("rejects a non-object payload", () => {
    expect(() => parseGrammarFeedback("42")).toThrow(/must be a JSON object/);
  });

  test("rejects missing or non-string corrected_text", () => {
    const { corrected_text, ...rest } = VALID;
    void corrected_text;
    expect(() => parseGrammarFeedback(rest)).toThrow(/corrected_text/);
  });

  test("rejects an out-of-range or non-numeric score", () => {
    expect(() => parseGrammarFeedback({ ...VALID, score: 150 })).toThrow(/score/);
    expect(() => parseGrammarFeedback({ ...VALID, score: "80" })).toThrow(/score/);
  });

  test("rejects a non-array errors field", () => {
    expect(() => parseGrammarFeedback({ ...VALID, errors: {} })).toThrow(/errors must be an array/);
  });

  test("rejects an error item missing a field", () => {
    expect(() =>
      parseGrammarFeedback({ ...VALID, errors: [{ span: "x", type: "y", fix: "z" }] }),
    ).toThrow(/errors\[0\]\.explanation/);
  });
});
