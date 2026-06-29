import { Database } from "bun:sqlite";
import { type BunSQLiteDatabase, drizzle } from "drizzle-orm/bun-sqlite";
import * as schema from "./schema";

export type Db = BunSQLiteDatabase<typeof schema>;

/** Open the app SQLite DB (creating the file if needed) with FK enforcement + WAL. */
export function createDb(dbPath: string): { db: Db; sqlite: Database } {
  const sqlite = new Database(dbPath, { create: true });
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec("PRAGMA journal_mode = WAL;");
  return { db: drizzle(sqlite, { schema }), sqlite };
}
