import { describe, expect, test } from "bun:test";
import { detectSoftDemotion } from "./demotion";

describe("detectSoftDemotion", () => {
  test("no signal for stable scores", () => {
    const signal = detectSoftDemotion({
      writing: [80, 82, 78, 81, 79, 80],
      speaking: [70, 72, 71, 70, 69, 71],
      listening: [75, 76, 74, 75, 75, 76],
      reading: [75, 74, 76, 75, 75, 74],
    });
    expect(signal.suggest).toBe(false);
    expect(signal.drops).toEqual([]);
  });

  test("flags a sharp sustained drop in one skill", () => {
    const signal = detectSoftDemotion({
      writing: [85, 84, 86, 60, 58, 62], // prior ~85 -> recent ~60
    });
    expect(signal.suggest).toBe(true);
    const drop = signal.drops.find((d) => d.skill === "writing");
    expect(drop?.priorAverage).toBe(85);
    expect(drop?.recentAverage).toBe(60);
    expect(drop?.drop).toBe(25);
  });

  test("ignores a drop smaller than the threshold", () => {
    const signal = detectSoftDemotion({ writing: [80, 80, 80, 72, 73, 71] }); // ~8 drop
    expect(signal.suggest).toBe(false);
  });

  test("needs a baseline (2 * window scores) before signalling", () => {
    const signal = detectSoftDemotion({ writing: [90, 90, 40] }); // only 3 with window 3
    expect(signal.suggest).toBe(false);
  });

  test("no signal once scores recover", () => {
    const signal = detectSoftDemotion({ writing: [40, 42, 41, 80, 82, 81] }); // recent higher
    expect(signal.suggest).toBe(false);
  });

  test("respects custom window and threshold", () => {
    const signal = detectSoftDemotion({ writing: [90, 70] }, { window: 1, dropThreshold: 15 });
    expect(signal.suggest).toBe(true);
    expect(signal.drops[0]?.drop).toBe(20);
  });
});
