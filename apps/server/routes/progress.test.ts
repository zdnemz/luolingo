import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type Db } from "../db/client";
import { backupAndMigrate } from "../db/migrate";
import { enrollments, languages, users } from "../db/schema";
import { logSkillScore } from "../db/skill-score-repo";
import { progressRoutes } from "./progress";

let dbPath: string;
let db: Db;
let close: () => void;
let enrollmentId: number;

beforeAll(() => {
  dbPath = join(tmpdir(), `luolingo-progress-${Date.now()}.sqlite`);
  const opened = createDb(dbPath);
  db = opened.db;
  close = () => opened.sqlite.close();
  backupAndMigrate(db, dbPath);
  const user = db.insert(users).values({}).returning().get();
  const lang = db.insert(languages).values({ code: "en", name: "English" }).returning().get();
  enrollmentId = db
    .insert(enrollments)
    .values({ userId: user!.id, languageId: lang!.id, currentLevel: "b1" })
    .returning()
    .get()!.id;
  logSkillScore(db, { enrollmentId, skill: "writing", score: 82 });
});

afterAll(async () => {
  const { rm } = await import("node:fs/promises");
  close();
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`, `${dbPath}.bak`]) {
    await rm(f, { force: true });
  }
});

describe("GET /api/progress", () => {
  test("returns current level and recent scores", async () => {
    const res = await progressRoutes({ db }).request(`/api/progress?enrollmentId=${enrollmentId}`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      currentLevel: string;
      scoresBySkill: Record<string, number[]>;
    };
    expect(json.currentLevel).toBe("b1");
    expect(json.scoresBySkill.writing).toEqual([82]);
  });

  test("400s when enrollmentId is missing or non-numeric", async () => {
    const res = await progressRoutes({ db }).request("/api/progress");
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("bad_request");
  });

  test("404s for an unknown enrollment", async () => {
    const res = await progressRoutes({ db }).request("/api/progress?enrollmentId=999999");
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "unknown_enrollment",
    );
  });
});
