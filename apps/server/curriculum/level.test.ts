import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadLevelWindow } from "./level";

const MANIFEST = `# Language: English

code: en
levels: [a1, a2, b1, b2, c1, c2]
level_files:
a1: a1.md
a2: a2.md
b1: b1.md
b2: b2.md
c1: c1.md

## Agent Instructions
- load active level + one above/below.
`;

let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "curr-"));
  const en = join(root, "english");
  await Bun.write(join(en, "skill.md"), MANIFEST);
  await Bun.write(join(en, "a1.md"), "# A1 content");
  await Bun.write(join(en, "a2.md"), "# A2 content");
  await Bun.write(join(en, "b1.md"), "# B1 content");
  await Bun.write(join(en, "b2.md"), "# B2 content");
  // c1/c2 are in `levels` but intentionally unauthored (no file on disk).
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("loadLevelWindow", () => {
  test("loads active + one above + one below", async () => {
    const w = await loadLevelWindow(root, "english", "b1");
    expect(w.active.level).toBe("b1");
    expect(w.active.content).toContain("B1");
    expect(w.below?.level).toBe("a2");
    expect(w.above?.level).toBe("b2");
  });

  test("low boundary: no below", async () => {
    const w = await loadLevelWindow(root, "english", "a1");
    expect(w.active.level).toBe("a1");
    expect(w.below).toBeUndefined();
    expect(w.above?.level).toBe("a2");
  });

  test("omits a neighbor whose file is unauthored (b2 -> above c1 missing)", async () => {
    const w = await loadLevelWindow(root, "english", "b2");
    expect(w.active.level).toBe("b2");
    expect(w.below?.level).toBe("b1");
    expect(w.above).toBeUndefined(); // c1 listed but no file on disk
  });

  test("throws on unknown level", async () => {
    expect(loadLevelWindow(root, "english", "z9")).rejects.toThrow(/unknown level/);
  });

  test("throws when the active level file is missing on disk", async () => {
    // c1 is mapped (c1.md) but the file isn't on disk — as the active target that must fail closed.
    expect(loadLevelWindow(root, "english", "c1")).rejects.toThrow(/level file not found/);
  });

  test("throws when the manifest is missing", async () => {
    expect(loadLevelWindow(root, "klingon", "a1")).rejects.toThrow(/manifest not found/);
  });

  test("rejects path traversal in the language segment", async () => {
    expect(loadLevelWindow(root, "../../etc", "a1")).rejects.toThrow(/Unsafe curriculum language/);
  });

  test("rejects path traversal in a level filename", async () => {
    const evil = join(root, "evil");
    await Bun.write(
      join(evil, "skill.md"),
      "# Language: X\ncode: x\nlevels: [a1]\nlevel_files:\na1: ../../../etc/passwd\n",
    );
    expect(loadLevelWindow(root, "evil", "a1")).rejects.toThrow(/Unsafe curriculum level file/);
  });
});
