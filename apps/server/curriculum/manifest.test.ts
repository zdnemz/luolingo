import { describe, expect, test } from "bun:test";
import { parseManifest } from "./manifest";

const SAMPLE = `# Language: English

code: en
levels: [a1, a2, b1, b2, c1, c2]
level_files:
a1: a1.md
a2: a2.md
b1: b1.md

## Agent Instructions

- Always load only the active level file + one level above/below.
- Use the promotion_criteria section to decide readiness.
`;

describe("parseManifest", () => {
  test("parses code, name, levels, level files, and agent instructions", () => {
    const m = parseManifest(SAMPLE);
    expect(m.code).toBe("en");
    expect(m.name).toBe("English");
    expect(m.levels).toEqual(["a1", "a2", "b1", "b2", "c1", "c2"]);
    expect(m.levelFiles.a1).toBe("a1.md");
    expect(m.levelFiles.b1).toBe("b1.md");
    expect(m.agentInstructions).toContain("promotion_criteria");
  });

  test("throws when 'code' is missing", () => {
    expect(() => parseManifest("# Language: X\nlevels: [a1]\n")).toThrow(/code/);
  });

  test("throws when 'levels' is missing", () => {
    expect(() => parseManifest("# Language: X\ncode: x\n")).toThrow(/levels/);
  });

  test("agent instructions block ends at a new section", () => {
    const m = parseManifest(
      "# Language: X\ncode: x\nlevels: [a1]\n\n## Agent Instructions\n- do this\n\n## Other\nignored\n",
    );
    expect(m.agentInstructions).toContain("do this");
    expect(m.agentInstructions).not.toContain("ignored");
  });
});
