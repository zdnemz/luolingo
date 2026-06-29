import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import type { AgentDeps } from "../agent/runner";
import { createDb, type Db } from "../db/client";
import { backupAndMigrate } from "../db/migrate";
import { enrollments, exerciseLog, languages, users } from "../db/schema";
import type { LLMProvider } from "../llm-adapter/types";
import { readingRoutes } from "./reading";

const MANIFEST = `# Language: English

code: en
levels: [a1, a2, b1]
level_files:
a1: a1.md

## Agent Instructions
- be kind.
`;

const EXERCISE = {
  passage: "Sam went to the market and bought apples.",
  questions: [
    { prompt: "Where did Sam go?", options: ["home", "the market"], answer_index: 1 },
    { prompt: "What did Sam buy?", options: ["apples", "bread", "milk"], answer_index: 0 },
  ],
};

const provider: LLMProvider = {
  async chat() {
    return { content: JSON.stringify(EXERCISE), finishReason: "stop" };
  },
};

let curriculumDir: string;
let dbPath: string;
let db: Db;
let close: () => void;
let enrollmentId: number;
let deps: AgentDeps;

function post(app: ReturnType<typeof readingRoutes>, path: string, body: unknown) {
  return app.request(path, {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

beforeAll(async () => {
  curriculumDir = await mkdtemp(join(tmpdir(), "reading-curr-"));
  await Bun.write(join(curriculumDir, "english", "skill.md"), MANIFEST);
  await Bun.write(join(curriculumDir, "english", "a1.md"), "# A1\nSimple present and past.");

  dbPath = join(tmpdir(), `luolingo-reading-route-${Date.now()}.sqlite`);
  const opened = createDb(dbPath);
  db = opened.db;
  close = () => opened.sqlite.close();
  backupAndMigrate(db, dbPath);
  const user = db.insert(users).values({}).returning().get();
  const lang = db.insert(languages).values({ code: "en", name: "English" }).returning().get();
  enrollmentId = db
    .insert(enrollments)
    .values({ userId: user!.id, languageId: lang!.id, currentLevel: "a1" })
    .returning()
    .get()!.id;
  deps = { provider, db, curriculumDir };
});

afterAll(async () => {
  close();
  await rm(curriculumDir, { recursive: true, force: true });
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`, `${dbPath}.bak`]) {
    await rm(f, { force: true });
  }
});

describe("POST /api/reading/exercise", () => {
  test("returns a passage with comprehension questions", async () => {
    const res = await post(readingRoutes(deps), "/api/reading/exercise", {
      enrollmentId,
      language: "english",
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { passage: string; questions: unknown[] };
    expect(json.passage.length).toBeGreaterThan(0);
    expect(json.questions.length).toBe(2);
  });

  test("400s on a missing field", async () => {
    const res = await post(readingRoutes(deps), "/api/reading/exercise", { enrollmentId });
    expect(res.status).toBe(400);
  });

  test("404s for an unknown enrollment", async () => {
    const res = await post(readingRoutes(deps), "/api/reading/exercise", {
      enrollmentId: 999999,
      language: "english",
    });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "unknown_enrollment",
    );
  });
});

describe("POST /api/reading/submit", () => {
  test("scores the answers server-side and persists the exercise", async () => {
    const res = await post(readingRoutes(deps), "/api/reading/submit", {
      enrollmentId,
      passage: EXERCISE.passage,
      questions: EXERCISE.questions,
      answers: [1, 0],
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { score: number; correctCount: number; total: number };
    expect(json.score).toBe(100);
    expect(json.correctCount).toBe(2);

    const row = db
      .select({ id: exerciseLog.id })
      .from(exerciseLog)
      .where(eq(exerciseLog.enrollmentId, enrollmentId))
      .get();
    expect(row).toBeDefined();
  });

  test("400s when questions are malformed", async () => {
    const res = await post(readingRoutes(deps), "/api/reading/submit", {
      enrollmentId,
      passage: "p",
      questions: [{ prompt: "q", options: ["only-one"], answer_index: 0 }],
      answers: [0],
    });
    expect(res.status).toBe(400);
  });

  test("400s on a non-numeric answers array", async () => {
    const res = await post(readingRoutes(deps), "/api/reading/submit", {
      enrollmentId,
      passage: "p",
      questions: EXERCISE.questions,
      answers: ["nope"],
    });
    expect(res.status).toBe(400);
  });
});
