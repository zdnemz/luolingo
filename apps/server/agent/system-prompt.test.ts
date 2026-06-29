import { describe, expect, test } from "bun:test";
import { buildSystemPrompt, type PromptProfile } from "./system-prompt";

const BASE: PromptProfile = {
  language: "English",
  level: "b1",
  errorPatterns: [
    { category: "past tense agreement", example: "he go yesterday" },
    { category: "article omission" },
  ],
  skillScores: [
    { skill: "writing", score: 78 },
    { skill: "reading", score: 72 },
  ],
};

describe("buildSystemPrompt", () => {
  test("includes language, level, weak points, and scores", () => {
    const prompt = buildSystemPrompt(BASE);
    expect(prompt).toContain("tutor for English");
    expect(prompt).toContain("current level: b1");
    expect(prompt).toContain("past tense agreement (e.g. he go yesterday)");
    expect(prompt).toContain("article omission");
  });

  test("renders scores in skill order and marks missing skills n/a", () => {
    const prompt = buildSystemPrompt(BASE);
    expect(prompt).toContain(
      "Recent skill scores: writing 78, speaking n/a, listening n/a, reading 72",
    );
  });

  test("handles no recorded error patterns", () => {
    const prompt = buildSystemPrompt({ ...BASE, errorPatterns: [] });
    expect(prompt).toContain("Known weak points: none recorded yet.");
  });

  test("uses only the top 3 error patterns", () => {
    const prompt = buildSystemPrompt({
      ...BASE,
      errorPatterns: [
        { category: "pat-one" },
        { category: "pat-two" },
        { category: "pat-three" },
        { category: "pat-four" },
      ],
    });
    expect(prompt).toContain("pat-one; pat-two; pat-three");
    expect(prompt).not.toContain("pat-four");
  });

  test("instructs the agent to load curriculum via tools and gate promotion", () => {
    const prompt = buildSystemPrompt(BASE);
    expect(prompt).toContain("never invent level content from memory");
    expect(prompt).toContain("promotion_criteria are met");
  });
});
