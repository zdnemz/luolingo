import { describe, expect, test } from "bun:test";
import type { PromotionCriteria } from "../curriculum/validator";
import { DEFAULT_WINDOW, evaluatePromotion, rollingAverage } from "./promotion";

const FULL_CRITERIA: PromotionCriteria = {
  thresholds: { writing: 75, speaking: 70, listening: 75, reading: 75 },
  notes: [],
};

describe("rollingAverage", () => {
  test("returns undefined with no scores", () => {
    expect(rollingAverage([])).toBeUndefined();
  });

  test("averages all when fewer than the window", () => {
    expect(rollingAverage([80, 90])).toBe(85);
  });

  test("averages only the most recent window", () => {
    // window 5: drops the early low scores
    expect(rollingAverage([0, 0, 80, 80, 80, 80, 80])).toBe(80);
    expect(rollingAverage([90, 90], 1)).toBe(90);
  });

  test("default window is 5", () => {
    expect(DEFAULT_WINDOW).toBe(5);
  });
});

describe("evaluatePromotion", () => {
  test("promotable when all four rolling averages meet their thresholds", () => {
    const decision = evaluatePromotion(
      {
        writing: [76, 80],
        speaking: [70, 72],
        listening: [78],
        reading: [75, 75, 75],
      },
      FULL_CRITERIA,
    );
    expect(decision.promotable).toBe(true);
    expect(decision.perSkill.every((s) => s.met)).toBe(true);
  });

  test("not promotable when one skill is below threshold", () => {
    const decision = evaluatePromotion(
      { writing: [80], speaking: [60], listening: [80], reading: [80] },
      FULL_CRITERIA,
    );
    expect(decision.promotable).toBe(false);
    expect(decision.perSkill.find((s) => s.skill === "speaking")?.met).toBe(false);
  });

  test("not promotable when a skill has no graded scores", () => {
    const decision = evaluatePromotion(
      { writing: [80], speaking: [80], listening: [80] },
      FULL_CRITERIA,
    );
    expect(decision.promotable).toBe(false);
    const reading = decision.perSkill.find((s) => s.skill === "reading");
    expect(reading?.met).toBe(false);
    expect(reading?.average).toBeUndefined();
  });

  test("not promotable when the criteria omit a skill threshold (fail-closed)", () => {
    const decision = evaluatePromotion(
      { writing: [90], speaking: [90], listening: [90], reading: [90] },
      { thresholds: { writing: 75, speaking: 70, listening: 75 }, notes: [] },
    );
    expect(decision.promotable).toBe(false);
    expect(decision.perSkill.find((s) => s.skill === "reading")?.threshold).toBeUndefined();
  });

  test("uses the rolling window so old failures stop blocking once recovered", () => {
    const decision = evaluatePromotion(
      {
        writing: [10, 10, 80, 80, 80, 80, 80],
        speaking: [80],
        listening: [80],
        reading: [80],
      },
      FULL_CRITERIA,
    );
    expect(decision.perSkill.find((s) => s.skill === "writing")?.average).toBe(80);
    expect(decision.promotable).toBe(true);
  });
});
