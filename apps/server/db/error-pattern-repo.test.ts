import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "./client";
import { upsertErrorPattern } from "./error-pattern-repo";
import { backupAndMigrate } from "./migrate";
import { enrollments, errorPatterns, languages, users } from "./schema";

const dbPath = join(tmpdir(), `luolingo-errpat-${Date.now()}.sqlite`);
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

function rowsFor(category: string) {
  return db.select().from(errorPatterns).where(eq(errorPatterns.category, category)).all();
}

describe("upsertErrorPattern", () => {
  test("inserts a new pattern with frequency 1", () => {
    upsertErrorPattern(db, { enrollmentId, category: "article omission", example: "I have car" });
    const rows = rowsFor("article omission");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.frequency).toBe(1);
    expect(rows[0]?.example).toBe("I have car");
  });

  test("bumps frequency and refreshes the example on repeat", () => {
    upsertErrorPattern(db, {
      enrollmentId,
      category: "article omission",
      example: "she buy apple",
    });
    const rows = rowsFor("article omission");
    expect(rows).toHaveLength(1); // still one row, not a duplicate
    expect(rows[0]?.frequency).toBe(2);
    expect(rows[0]?.example).toBe("she buy apple"); // updated to the latest
  });

  test("keeps the old example when none is provided on repeat", () => {
    upsertErrorPattern(db, { enrollmentId, category: "article omission" });
    const rows = rowsFor("article omission");
    expect(rows[0]?.frequency).toBe(3);
    expect(rows[0]?.example).toBe("she buy apple");
  });

  test("a different category is a separate row", () => {
    upsertErrorPattern(db, { enrollmentId, category: "tense agreement" });
    expect(rowsFor("tense agreement")).toHaveLength(1);
  });

  test("rejects an empty category", () => {
    expect(() => upsertErrorPattern(db, { enrollmentId, category: "  " })).toThrow(/category/);
  });
});
