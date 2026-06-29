import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "../db/client";
import { backupAndMigrate } from "../db/migrate";
import { enrollments, languages, levelHistory, users } from "../db/schema";
import type { LLMProvider } from "../llm-adapter/types";
import { applyPlacement, recommendPlacementLevel, runPlacement } from "./placement";

const MANIFEST = `# Language: English

code: en
levels: [a1, a2, b1, b2, c1, c2]
level_files:
a1: a1.md

## Agent Instructions
- assess.
`;

function provider(content: string): LLMProvider {
  return {
    async chat() {
      return { content, finishReason: "stop" };
    },
  };
}

let curriculumDir: string;
let dbPath: string;
let db: Db;
let close: () => void;
let langId: number;

beforeAll(async () => {
  curriculumDir = await mkdtemp(join(tmpdir(), "placement-curr-"));
  await Bun.write(join(curriculumDir, "english", "skill.md"), MANIFEST);

  dbPath = join(tmpdir(), `luolingo-placement-${Date.now()}.sqlite`);
  const opened = createDb(dbPath);
  db = opened.db;
  close = () => opened.sqlite.close();
  backupAndMigrate(db, dbPath);
  langId = db.insert(languages).values({ code: "en", name: "English" }).returning().get()!.id;
});

afterAll(async () => {
  close();
  await rm(curriculumDir, { recursive: true, force: true });
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`, `${dbPath}.bak`]) {
    await rm(f, { force: true });
  }
});

function newEnrollment(): number {
  // fresh user each time — enrollments are unique per (user, language)
  const uid = db.insert(users).values({}).returning().get()!.id;
  return db
    .insert(enrollments)
    .values({ userId: uid, languageId: langId, currentLevel: "a1" })
    .returning()
    .get()!.id;
}

describe("recommendPlacementLevel", () => {
  const args = { languageName: "English", levels: ["a1", "a2", "b1", "b2", "c1", "c2"] };

  test("validates and returns the recommended level", async () => {
    const p = provider(JSON.stringify({ level: "b1", rationale: "fluent paragraphs" }));
    const rec = await recommendPlacementLevel(p, { ...args, transcript: "..." });
    expect(rec).toEqual({ level: "b1", rationale: "fluent paragraphs" });
  });

  test("rejects a level outside the curriculum", async () => {
    const p = provider(JSON.stringify({ level: "z9", rationale: "x" }));
    expect(recommendPlacementLevel(p, { ...args, transcript: "..." })).rejects.toThrow(
      /invalid level/,
    );
  });

  test("rejects non-JSON output", async () => {
    expect(recommendPlacementLevel(provider("nope"), { ...args, transcript: "." })).rejects.toThrow(
      /not valid JSON/,
    );
  });
});

describe("applyPlacement", () => {
  test("sets level + placement timestamp + origin history once", () => {
    const id = newEnrollment();
    applyPlacement(db, { enrollmentId: id, level: "b2", rationale: "strong" });

    const e = db.select().from(enrollments).where(eq(enrollments.id, id)).get();
    expect(e?.currentLevel).toBe("b2");
    expect(e?.placementCompletedAt).toBeInstanceOf(Date);

    const hist = db.select().from(levelHistory).where(eq(levelHistory.enrollmentId, id)).all();
    expect(hist[0]).toMatchObject({ fromLevel: null, toLevel: "b2" });
    expect(hist[0]?.reason).toContain("placement");
  });

  test("refuses to place twice", () => {
    const id = newEnrollment();
    applyPlacement(db, { enrollmentId: id, level: "a2" });
    expect(() => applyPlacement(db, { enrollmentId: id, level: "b1" })).toThrow(
      /already completed/,
    );
  });
});

describe("runPlacement", () => {
  test("recommends from the manifest levels and persists the seed", async () => {
    const id = newEnrollment();
    const rec = await runPlacement(
      { provider: provider(JSON.stringify({ level: "b1", rationale: "ok" })), db, curriculumDir },
      { enrollmentId: id, language: "english", transcript: "responses..." },
    );
    expect(rec.level).toBe("b1");
    expect(db.select().from(enrollments).where(eq(enrollments.id, id)).get()?.currentLevel).toBe(
      "b1",
    );
  });
});
