import { describe, expect, test } from "bun:test";
import { getTableConfig } from "drizzle-orm/sqlite-core";
import {
  enrollments,
  errorPatterns,
  exerciseLog,
  LEVELS,
  languages,
  levelHistory,
  SKILLS,
  skillScores,
  users,
} from "./schema";

describe("schema constants", () => {
  test("skills + CEFR levels match SPEC", () => {
    expect(SKILLS).toEqual(["writing", "speaking", "listening", "reading"]);
    expect(LEVELS).toEqual(["a1", "a2", "b1", "b2", "c1", "c2"]);
  });
});

describe("schema tables (SPEC §7)", () => {
  test("all seven tables present with expected names", () => {
    const names = [
      users,
      languages,
      enrollments,
      skillScores,
      exerciseLog,
      levelHistory,
      errorPatterns,
    ].map((t) => getTableConfig(t).name);
    expect(names).toEqual([
      "users",
      "languages",
      "enrollments",
      "skill_scores",
      "exercise_log",
      "level_history",
      "error_patterns",
    ]);
  });

  test("languages.code is unique", () => {
    const code = getTableConfig(languages).columns.find((c) => c.name === "code");
    expect(code?.isUnique).toBe(true);
  });

  test("enrollments: 2 FKs, unique(user,language), level CHECK", () => {
    const cfg = getTableConfig(enrollments);
    expect(cfg.foreignKeys.length).toBe(2);
    expect(cfg.uniqueConstraints.length).toBeGreaterThanOrEqual(1);
    expect(cfg.checks.length).toBeGreaterThanOrEqual(1);
  });

  test("skill_scores enforces skill + score CHECK and one FK", () => {
    const cfg = getTableConfig(skillScores);
    expect(cfg.checks.map((c) => c.name).sort()).toEqual([
      "ck_skill_scores_score",
      "ck_skill_scores_skill",
    ]);
    expect(cfg.foreignKeys.length).toBe(1);
  });

  test("all enrollment-child tables carry a foreign key", () => {
    for (const t of [skillScores, exerciseLog, levelHistory, errorPatterns]) {
      expect(getTableConfig(t).foreignKeys.length).toBeGreaterThanOrEqual(1);
    }
  });
});
