import { describe, expect, test } from "bun:test";
import type { CurriculumManifest } from "./manifest";
import {
  extractPromotionCriteria,
  parsePromotionCriteria,
  validateLevelFile,
  validateManifest,
} from "./validator";

const VALID_LEVEL = `# CEFR A1 — English

## Can-do statements
- Can introduce self

## Grammar scope
- Present simple

## Vocabulary scope
- ~500 most frequent words

## Exercise templates (per skill)
writing: short personal description
speaking: read-aloud
listening: short dialogue + questions
reading: short signs/notices

## Promotion criteria
- writing_score >= 75 (last 5 graded, avg)
- speaking_score >= 70
- listening_score >= 75
- reading_score >= 75
- AND no critical grammar gap flagged in last 3 sessions
`;

describe("validateLevelFile", () => {
  test("accepts a well-formed level file", () => {
    expect(validateLevelFile(VALID_LEVEL)).toEqual([]);
  });

  test("flags each missing required section", () => {
    const errors = validateLevelFile("# CEFR A1\n\n## Can-do statements\n- x\n");
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Grammar scope/),
        expect.stringMatching(/Vocabulary scope/),
        expect.stringMatching(/Exercise templates/),
        expect.stringMatching(/Promotion criteria/),
      ]),
    );
  });

  test("flags a skill missing from exercise templates", () => {
    const noReading = VALID_LEVEL.replace("reading: short signs/notices\n", "");
    expect(validateLevelFile(noReading)).toContain("exercise templates missing skill: reading");
  });

  test("flags a missing promotion threshold", () => {
    const noSpeaking = VALID_LEVEL.replace("- speaking_score >= 70\n", "");
    expect(validateLevelFile(noSpeaking)).toContain(
      "promotion criteria missing threshold: speaking",
    );
  });

  test("flags an out-of-range promotion threshold", () => {
    const bad = VALID_LEVEL.replace("writing_score >= 75", "writing_score >= 150");
    expect(validateLevelFile(bad)).toContain(
      "promotion threshold out of range (0..100): writing=150",
    );
  });
});

describe("extractPromotionCriteria", () => {
  test("pulls thresholds from a full level file", () => {
    const { thresholds } = extractPromotionCriteria(VALID_LEVEL);
    expect(thresholds).toEqual({ writing: 75, speaking: 70, listening: 75, reading: 75 });
  });

  test("returns empty thresholds when the section is absent", () => {
    expect(extractPromotionCriteria("# A1\n\n## Grammar scope\n- x\n")).toEqual({
      thresholds: {},
      notes: [],
    });
  });
});

describe("parsePromotionCriteria", () => {
  test("extracts skill thresholds and keeps other lines as notes", () => {
    const { thresholds, notes } = parsePromotionCriteria(
      "- writing_score >= 75 (avg)\n- reading_score >= 80\n- AND no critical grammar gap",
    );
    expect(thresholds.writing).toBe(75);
    expect(thresholds.reading).toBe(80);
    expect(notes).toEqual(["AND no critical grammar gap"]);
  });
});

describe("validateManifest", () => {
  const base = (over: Partial<CurriculumManifest>): CurriculumManifest => ({
    code: "en",
    name: "English",
    levels: ["a1", "a2"],
    levelFiles: { a1: "a1.md", a2: "a2.md" },
    agentInstructions: "",
    ...over,
  });

  test("accepts a complete manifest", () => {
    expect(validateManifest(base({}))).toEqual([]);
  });

  test("flags a level with no file", () => {
    expect(validateManifest(base({ levelFiles: { a1: "a1.md" } }))).toContain(
      "level 'a2' has no entry in level_files",
    );
  });

  test("flags an orphan level_files entry", () => {
    expect(
      validateManifest(base({ levelFiles: { a1: "a1.md", a2: "a2.md", b1: "b1.md" } })),
    ).toContain("level_files entry 'b1' is not in levels");
  });
});
