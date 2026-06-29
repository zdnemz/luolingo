import { copyFileSync, existsSync } from "node:fs";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import type { Db } from "./client";

const MIGRATIONS_FOLDER = `${import.meta.dir}/migrations`;

/**
 * Back up an existing DB file, then apply pending migrations. Idempotent (drizzle tracks applied
 * migrations) and fail-fast: a migration error propagates so a behind/corrupt schema is loud, not silent.
 */
export function backupAndMigrate(db: Db, dbPath: string): void {
  if (dbPath !== ":memory:" && existsSync(dbPath)) {
    copyFileSync(dbPath, `${dbPath}.bak`);
  }
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
}
