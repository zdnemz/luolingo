import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type Db } from "./client";
import { backupAndMigrate } from "./migrate";
import { enrollments, languages, skillScores, users } from "./schema";
import { getRecentScores, logSkillScore } from "./skill-score-repo";

const dbPath = join(tmpdir(), `luolingo-score-${Date.now()}.sqlite`);
let db: Db;
let close: () => void;
let enrollmentId: number;

beforeAll(() => {
  const opened = createDb(dbPath);
  db = opened.db;
  close = () => opened.sqlite.close();
  backupAndMigrate(db, dbPath);

  const user = db.insert(users).values({}).returning().get();
  const lang = db.insert(languages).values({ code: "en", name: "English" }).returning().get();
  const enrollment = db
    .insert(enrollments)
    .values({ userId: user!.id, languageId: lang!.id, currentLevel: "b1" })
    .returning()
    .get();
  enrollmentId = enrollment!.id;
});

afterAll(() => {
  close();
  for (const f of [dbPath, `${dbPath}.bak`, `${dbPath}-shm`, `${dbPath}-wal`]) {
    if (existsSync(f)) rmSync(f);
  }
});

function countScores(): number {
  return db.select().from(skillScores).all().length;
}

describe("logSkillScore", () => {
  test("inserts a score that getRecentScores reads back", () => {
    logSkillScore(db, { enrollmentId, skill: "writing", score: 70 });
    logSkillScore(db, { enrollmentId, skill: "writing", score: 80 });
    expect(getRecentScores(db, enrollmentId, "writing")).toEqual([70, 80]);
  });

  test("is idempotent for the same recordedAt (no double insert)", () => {
    const at = new Date("2026-02-02T10:00:00Z");
    const before = countScores();
    logSkillScore(db, { enrollmentId, skill: "reading", score: 75, recordedAt: at });
    logSkillScore(db, { enrollmentId, skill: "reading", score: 75, recordedAt: at });
    expect(countScores()).toBe(before + 1);
  });

  test("a different recordedAt is a distinct row", () => {
    const before = countScores();
    logSkillScore(db, {
      enrollmentId,
      skill: "listening",
      score: 60,
      recordedAt: new Date("2026-03-01T00:00:00Z"),
    });
    logSkillScore(db, {
      enrollmentId,
      skill: "listening",
      score: 60,
      recordedAt: new Date("2026-03-02T00:00:00Z"),
    });
    expect(countScores()).toBe(before + 2);
  });

  test("rejects an out-of-range score and an invalid skill", () => {
    expect(() => logSkillScore(db, { enrollmentId, skill: "writing", score: 150 })).toThrow(
      /range/,
    );
    // @ts-expect-error testing runtime guard on a bad skill
    expect(() => logSkillScore(db, { enrollmentId, skill: "math", score: 50 })).toThrow(
      /Invalid skill/,
    );
  });
});

describe("getRecentScores", () => {
  test("returns the most recent scores, oldest→newest, within the limit", () => {
    const at = (n: number) => new Date(`2026-04-0${n}T00:00:00Z`);
    for (const [i, score] of [50, 60, 70, 80].entries()) {
      logSkillScore(db, { enrollmentId, skill: "speaking", score, recordedAt: at(i + 1) });
    }
    expect(getRecentScores(db, enrollmentId, "speaking", 2)).toEqual([70, 80]);
  });

  test("returns an empty array when there are no scores", () => {
    expect(getRecentScores(db, 999_999, "writing")).toEqual([]);
  });
});
