import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type Db } from "./client";
import { backupAndMigrate } from "./migrate";
import { getStudentProfile } from "./profile-repo";
import { enrollments, errorPatterns, languages, skillScores, users } from "./schema";

const dbPath = join(tmpdir(), `luolingo-profile-${Date.now()}.sqlite`);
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
  if (!user || !lang) throw new Error("fixture insert failed");
  const enrollment = db
    .insert(enrollments)
    .values({ userId: user.id, languageId: lang.id, currentLevel: "b1" })
    .returning()
    .get();
  if (!enrollment) throw new Error("fixture insert failed");
  enrollmentId = enrollment.id;

  // writing scores recorded oldest→newest
  const t0 = new Date("2026-01-01T00:00:00Z");
  db.insert(skillScores)
    .values([
      { enrollmentId, skill: "writing", score: 60, recordedAt: new Date(t0.getTime() + 1000) },
      { enrollmentId, skill: "writing", score: 80, recordedAt: new Date(t0.getTime() + 2000) },
      { enrollmentId, skill: "reading", score: 75, recordedAt: new Date(t0.getTime() + 1500) },
    ])
    .run();

  db.insert(errorPatterns)
    .values([
      { enrollmentId, category: "rare", example: "x", frequency: 1, lastSeenAt: t0 },
      { enrollmentId, category: "common", example: "he go", frequency: 9, lastSeenAt: t0 },
    ])
    .run();
});

afterAll(() => {
  close();
  for (const f of [dbPath, `${dbPath}.bak`, `${dbPath}-shm`, `${dbPath}-wal`]) {
    if (existsSync(f)) rmSync(f);
  }
});

describe("getStudentProfile", () => {
  test("returns current level and chronological per-skill scores for all four skills", () => {
    const profile = getStudentProfile(db, enrollmentId);
    expect(profile.currentLevel).toBe("b1");
    expect(profile.scoresBySkill.writing).toEqual([60, 80]); // oldest→newest
    expect(profile.scoresBySkill.reading).toEqual([75]);
    expect(profile.scoresBySkill.speaking).toEqual([]);
    expect(profile.scoresBySkill.listening).toEqual([]);
  });

  test("returns error patterns ordered by frequency, omitting null examples", () => {
    const profile = getStudentProfile(db, enrollmentId);
    expect(profile.errorPatterns[0]).toEqual({
      category: "common",
      example: "he go",
      frequency: 9,
    });
    expect(profile.errorPatterns[1]?.category).toBe("rare");
  });

  test("respects the topErrorPatterns limit", () => {
    const profile = getStudentProfile(db, enrollmentId, { topErrorPatterns: 1 });
    expect(profile.errorPatterns).toHaveLength(1);
    expect(profile.errorPatterns[0]?.category).toBe("common");
  });

  test("respects the recentScoresPerSkill limit (keeps the most recent)", () => {
    const profile = getStudentProfile(db, enrollmentId, { recentScoresPerSkill: 1 });
    expect(profile.scoresBySkill.writing).toEqual([80]); // most recent only
  });

  test("throws on an unknown enrollment", () => {
    expect(() => getStudentProfile(db, 999_999)).toThrow(/Unknown enrollment/);
  });
});
