import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "./client";
import { createEnrollment } from "./enrollment-repo";
import { backupAndMigrate } from "./migrate";
import { enrollments, languages } from "./schema";

const dbPath = join(tmpdir(), `luolingo-enroll-${Date.now()}.sqlite`);
let db: Db;
let close: () => void;

beforeAll(() => {
  const opened = createDb(dbPath);
  db = opened.db;
  close = () => opened.sqlite.close();
  backupAndMigrate(db, dbPath);
});

afterAll(() => {
  close();
  for (const f of [dbPath, `${dbPath}.bak`, `${dbPath}-shm`, `${dbPath}-wal`]) {
    if (existsSync(f)) rmSync(f);
  }
});

describe("createEnrollment", () => {
  test("creates a language, user, and enrollment at the seed level", () => {
    const r = createEnrollment(db, { languageCode: "en", languageName: "English", level: "a1" });
    expect(r.enrollmentId).toBeGreaterThan(0);
    expect(r.currentLevel).toBe("a1");

    const enr = db.select().from(enrollments).where(eq(enrollments.id, r.enrollmentId)).get();
    expect(enr?.currentLevel).toBe("a1");
    expect(enr?.placementCompletedAt).toBeNull();
  });

  test("reuses an existing language row by code", () => {
    createEnrollment(db, { languageCode: "en", languageName: "English", level: "a1" });
    const langs = db.select().from(languages).where(eq(languages.code, "en")).all();
    expect(langs).toHaveLength(1); // not duplicated across enrollments
  });
});
