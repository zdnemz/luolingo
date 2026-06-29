import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "./client";
import { applyLevelChange } from "./level-change-repo";
import { backupAndMigrate } from "./migrate";
import { enrollments, languages, levelHistory, users } from "./schema";

const dbPath = join(tmpdir(), `luolingo-levelchg-${Date.now()}.sqlite`);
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

function currentLevel(): string | undefined {
  return db
    .select({ l: enrollments.currentLevel })
    .from(enrollments)
    .where(eq(enrollments.id, enrollmentId))
    .get()?.l;
}

function historyRows() {
  return db.select().from(levelHistory).where(eq(levelHistory.enrollmentId, enrollmentId)).all();
}

describe("applyLevelChange", () => {
  test("records history and moves the enrollment level in one go", () => {
    applyLevelChange(db, { enrollmentId, toLevel: "b2", reason: "all four thresholds met" });
    expect(currentLevel()).toBe("b2");
    const rows = historyRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      fromLevel: "b1",
      toLevel: "b2",
      reason: "all four thresholds met",
    });
  });

  test("rejects an invalid target level before any write", () => {
    const before = historyRows().length;
    expect(() => applyLevelChange(db, { enrollmentId, toLevel: "z9" })).toThrow(/Invalid level/);
    expect(historyRows().length).toBe(before);
  });

  test("rejects a no-op change to the current level", () => {
    expect(() => applyLevelChange(db, { enrollmentId, toLevel: "b2" })).toThrow(/already at level/);
  });

  test("throws on an unknown enrollment and writes nothing", () => {
    const before = db.select().from(levelHistory).all().length;
    expect(() => applyLevelChange(db, { enrollmentId: 999_999, toLevel: "a1" })).toThrow(
      /Unknown enrollment/,
    );
    expect(db.select().from(levelHistory).all().length).toBe(before);
  });
});
