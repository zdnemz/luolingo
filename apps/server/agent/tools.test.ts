import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type Db } from "../db/client";
import { backupAndMigrate } from "../db/migrate";
import { enrollments, languages, skillScores, users } from "../db/schema";
import type { LLMProvider } from "../llm-adapter/types";
import { actionTools, readTools, type ToolContext } from "./tools";

const FEEDBACK = {
  corrected_text: "He goes.",
  errors: [{ span: "he go", type: "subject_verb_agreement", fix: "he goes", explanation: "-s" }],
  score: 80,
  encouragement: "Nice!",
};
const gradeProvider: LLMProvider = {
  async chat() {
    return { content: JSON.stringify(FEEDBACK), finishReason: "stop" };
  },
};

const MANIFEST = `# Language: English

code: en
levels: [a1, a2, b1]
level_files:
a1: a1.md
a2: a2.md
b1: b1.md

## Agent Instructions
- load active + neighbors.
`;

let curriculumDir: string;
let dbPath: string;
let db: Db;
let close: () => void;
let ctx: ToolContext;

beforeAll(async () => {
  curriculumDir = await mkdtemp(join(tmpdir(), "tools-curr-"));
  const en = join(curriculumDir, "english");
  await Bun.write(join(en, "skill.md"), MANIFEST);
  await Bun.write(join(en, "a1.md"), "# A1 content");
  await Bun.write(join(en, "a2.md"), "# A2 content");
  await Bun.write(join(en, "b1.md"), "# B1 content");

  dbPath = join(tmpdir(), `luolingo-tools-${Date.now()}.sqlite`);
  const opened = createDb(dbPath);
  db = opened.db;
  close = () => opened.sqlite.close();
  backupAndMigrate(db, dbPath);
  const user = db.insert(users).values({}).returning().get();
  const lang = db.insert(languages).values({ code: "en", name: "English" }).returning().get();
  const enrollment = db
    .insert(enrollments)
    .values({ userId: user!.id, languageId: lang!.id, currentLevel: "a2" })
    .returning()
    .get();
  db.insert(skillScores)
    .values({ enrollmentId: enrollment!.id, skill: "writing", score: 70 })
    .run();

  ctx = {
    db,
    curriculumDir,
    language: "english",
    enrollmentId: enrollment!.id,
    provider: gradeProvider,
  };
});

afterAll(async () => {
  close();
  await rm(curriculumDir, { recursive: true, force: true });
  await rm(dbPath, { force: true });
  await rm(`${dbPath}-wal`, { force: true });
  await rm(`${dbPath}-shm`, { force: true });
  await rm(`${dbPath}.bak`, { force: true });
});

describe("readTools", () => {
  test("exposes the three read tools with object schemas", () => {
    const { defs } = readTools(ctx);
    expect(defs.map((d) => d.name)).toEqual([
      "get_curriculum_manifest",
      "load_level_file",
      "get_student_profile",
    ]);
    const levelTool = defs.find((d) => d.name === "load_level_file");
    expect((levelTool?.parameters as { required: string[] }).required).toEqual(["level"]);
  });

  test("get_curriculum_manifest returns the parsed manifest", async () => {
    const { handlers } = readTools(ctx);
    const out = JSON.parse(await handlers.get_curriculum_manifest!(undefined));
    expect(out.code).toBe("en");
    expect(out.levels).toEqual(["a1", "a2", "b1"]);
  });

  test("load_level_file returns the active level window", async () => {
    const { handlers } = readTools(ctx);
    const out = JSON.parse(await handlers.load_level_file!({ level: "a2" }));
    expect(out.active.level).toBe("a2");
    expect(out.below.level).toBe("a1");
    expect(out.above.level).toBe("b1");
  });

  test("load_level_file rejects a missing or invalid level (untrusted args)", async () => {
    const { handlers } = readTools(ctx);
    expect(handlers.load_level_file!({})).rejects.toThrow(/requires a 'level'/);
    expect(handlers.load_level_file!({ level: "z9" })).rejects.toThrow(/invalid level/);
  });

  test("get_student_profile reads the bound enrollment", async () => {
    const { handlers } = readTools(ctx);
    const out = JSON.parse(await handlers.get_student_profile!(undefined));
    expect(out.currentLevel).toBe("a2");
    expect(out.scoresBySkill.writing).toEqual([70]);
  });
});

describe("actionTools", () => {
  test("exposes the four action tools", () => {
    expect(actionTools(ctx).defs.map((d) => d.name)).toEqual([
      "log_skill_score",
      "log_error_pattern",
      "evaluate_submission",
      "propose_level_change",
    ]);
  });

  test("log_skill_score persists a score read back via the profile", async () => {
    const { handlers } = actionTools(ctx);
    handlers.log_skill_score!({ skill: "reading", score: 88 });
    const profile = JSON.parse(await readTools(ctx).handlers.get_student_profile!(undefined));
    expect(profile.scoresBySkill.reading).toContain(88);
  });

  test("log_error_pattern persists a pattern surfaced by the profile", async () => {
    const { handlers } = actionTools(ctx);
    handlers.log_error_pattern!({ category: "tense", example: "he go" });
    const profile = JSON.parse(await readTools(ctx).handlers.get_student_profile!(undefined));
    expect(profile.errorPatterns.some((p: { category: string }) => p.category === "tense")).toBe(
      true,
    );
  });

  test("evaluate_submission grades and returns structured feedback", async () => {
    const { handlers } = actionTools(ctx);
    const out = JSON.parse(
      await handlers.evaluate_submission!({ skill: "writing", prompt: "p", response: "he go" }),
    );
    expect(out.score).toBe(80);
    expect(out.correctedText).toBe("He goes.");
  });

  test("propose_level_change moves the learner level", async () => {
    const { handlers } = actionTools(ctx);
    handlers.propose_level_change!({ new_level: "b1", reason: "ready" });
    const profile = JSON.parse(await readTools(ctx).handlers.get_student_profile!(undefined));
    expect(profile.currentLevel).toBe("b1");
  });

  test("rejects an invalid skill (untrusted args)", () => {
    const { handlers } = actionTools(ctx);
    expect(() => handlers.log_skill_score!({ skill: "math", score: 50 })).toThrow(/skill/);
  });
});
