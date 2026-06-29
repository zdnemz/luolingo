import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "./client";
import { backupAndMigrate } from "./migrate";
import * as schema from "./schema";

const dbPath = join(tmpdir(), `luolingo-migrate-${Date.now()}.sqlite`);

afterAll(() => {
  for (const f of [dbPath, `${dbPath}.bak`, `${dbPath}-shm`, `${dbPath}-wal`]) {
    if (existsSync(f)) rmSync(f);
  }
});

describe("backupAndMigrate", () => {
  test("creates the schema on a fresh file DB, then is idempotent + writes a backup", () => {
    const { db, sqlite } = createDb(dbPath);

    backupAndMigrate(db, dbPath);
    db.insert(schema.users).values({}).run();
    expect(db.select().from(schema.users).all().length).toBe(1);

    // second run: idempotent (no error, no duplicate work) and backs up the existing file
    backupAndMigrate(db, dbPath);
    expect(existsSync(`${dbPath}.bak`)).toBe(true);
    expect(db.select().from(schema.users).all().length).toBe(1);

    sqlite.close();
  });
});
