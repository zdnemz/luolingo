import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type BunSQLiteDatabase, drizzle } from "drizzle-orm/bun-sqlite";
import * as schema from "./schema";

const MIGRATIONS = join(import.meta.dir, "migrations");

/** Apply the generated migration DDL to a fresh in-memory DB (FK enforcement on). */
function freshDb(): BunSQLiteDatabase<typeof schema> {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  const file = readdirSync(MIGRATIONS).find((f) => f.endsWith(".sql"));
  if (!file) throw new Error("no migration file generated");
  const ddl = readFileSync(join(MIGRATIONS, file), "utf8");
  for (const stmt of ddl.split("--> statement-breakpoint")) {
    const s = stmt.trim();
    if (s) sqlite.exec(s);
  }
  return drizzle(sqlite, { schema });
}

function seedEnrollment(db: BunSQLiteDatabase<typeof schema>) {
  db.insert(schema.users).values({}).run();
  db.insert(schema.languages).values({ code: "en", name: "English" }).run();
  db.insert(schema.enrollments).values({ userId: 1, languageId: 1, currentLevel: "a1" }).run();
}

describe("initial migration", () => {
  let db: BunSQLiteDatabase<typeof schema>;
  beforeEach(() => {
    db = freshDb();
  });

  test("applies cleanly and accepts a valid enrollment + skill score", () => {
    seedEnrollment(db);
    db.insert(schema.skillScores).values({ enrollmentId: 1, skill: "writing", score: 80 }).run();
    expect(db.select().from(schema.skillScores).all().length).toBe(1);
  });

  test("CHECK rejects an invalid skill", () => {
    seedEnrollment(db);
    expect(() =>
      db.insert(schema.skillScores).values({ enrollmentId: 1, skill: "singing", score: 80 }).run(),
    ).toThrow();
  });

  test("CHECK rejects a score out of range", () => {
    seedEnrollment(db);
    expect(() =>
      db.insert(schema.skillScores).values({ enrollmentId: 1, skill: "writing", score: 150 }).run(),
    ).toThrow();
  });

  test("CHECK rejects an invalid CEFR level", () => {
    db.insert(schema.users).values({}).run();
    db.insert(schema.languages).values({ code: "en", name: "English" }).run();
    expect(() =>
      db.insert(schema.enrollments).values({ userId: 1, languageId: 1, currentLevel: "z9" }).run(),
    ).toThrow();
  });

  test("UNIQUE rejects a duplicate enrollment per (user, language)", () => {
    seedEnrollment(db);
    expect(() =>
      db.insert(schema.enrollments).values({ userId: 1, languageId: 1, currentLevel: "a1" }).run(),
    ).toThrow();
  });

  test("FK rejects a skill score for a missing enrollment", () => {
    expect(() =>
      db
        .insert(schema.skillScores)
        .values({ enrollmentId: 999, skill: "writing", score: 50 })
        .run(),
    ).toThrow();
  });
});
