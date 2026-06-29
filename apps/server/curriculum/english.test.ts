/** Integration: the shipped English curriculum loads and validates (LEG-03 definition of done). */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { loadLevelWindow } from "./level";
import { parseManifest } from "./manifest";
import { validateLevelFile, validateManifest } from "./validator";

const CURRICULUM_DIR = join(import.meta.dir, "../../../curriculum");

describe("English seed curriculum", () => {
  test("manifest parses and is complete", async () => {
    const source = await Bun.file(join(CURRICULUM_DIR, "english", "skill.md")).text();
    const manifest = parseManifest(source);
    expect(manifest.code).toBe("en");
    expect(manifest.levels).toEqual(["a1", "a2", "b1", "b2", "c1", "c2"]);
    expect(validateManifest(manifest)).toEqual([]);
  });

  test("every level file loads as active and validates", async () => {
    for (const level of ["a1", "a2", "b1", "b2", "c1", "c2"]) {
      const window = await loadLevelWindow(CURRICULUM_DIR, "english", level);
      expect(validateLevelFile(window.active.content)).toEqual([]);
    }
  });

  test("a mid-curriculum level resolves both neighbors", async () => {
    const window = await loadLevelWindow(CURRICULUM_DIR, "english", "b1");
    expect(window.below?.level).toBe("a2");
    expect(window.above?.level).toBe("b2");
  });
});
