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
import { writingRoutes } from "./writing";

const MANIFEST = `# Language: English

code: en
levels: [a1, a2, b1]
level_files:
a1: a1.md

## Agent Instructions
- be kind.
`;

let curriculumDir: string;
let dbPath: string;
let db: Db;
let close: () => void;
let enrollmentId: number;
let deps: AgentDeps;

// Disambiguate on the system prompt: the grader asks for JSON feedback; the generator asks for a prompt.
const provider: LLMProvider = {
  async chat(messages) {
    const system = messages[0]?.content ?? "";
    if (system.includes("grader")) {
      return {
        content: JSON.stringify({
          corrected_text: "I went to the store.",
          errors: [
            {
              span: "goed",
              type: "verb-tense",
              fix: "went",
              explanation: "past tense of go is went",
            },
          ],
          score: 82,
          encouragement: "Strong work — watch irregular past tense.",
        }),
        finishReason: "stop",
      };
    }
    return { content: "Write three sentences about your weekend.", finishReason: "stop" };
  },
};

function post(app: ReturnType<typeof writingRoutes>, path: string, body: unknown) {
  return app.request(path, {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

beforeAll(async () => {
  curriculumDir = await mkdtemp(join(tmpdir(), "writing-curr-"));
  await Bun.write(join(curriculumDir, "english", "skill.md"), MANIFEST);
  await Bun.write(join(curriculumDir, "english", "a1.md"), "# A1\nUse simple present and past.");

  dbPath = join(tmpdir(), `luolingo-writing-${Date.now()}.sqlite`);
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

describe("POST /api/writing/exercise", () => {
  test("returns a generated exercise grounded in the active level", async () => {
    const res = await post(writingRoutes(deps), "/api/writing/exercise", {
      enrollmentId,
      language: "english",
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { exercise: string }).exercise.length).toBeGreaterThan(0);
  });

  test("400s on a missing field", async () => {
    const res = await post(writingRoutes(deps), "/api/writing/exercise", { enrollmentId });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("bad_request");
  });

  test("404s for an unknown enrollment", async () => {
    const res = await post(writingRoutes(deps), "/api/writing/exercise", {
      enrollmentId: 999999,
      language: "english",
    });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "unknown_enrollment",
    );
  });

  test("404s for a language with no curriculum", async () => {
    const res = await post(writingRoutes(deps), "/api/writing/exercise", {
      enrollmentId,
      language: "klingon",
    });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("unknown_language");
  });
});

describe("POST /api/writing/submit", () => {
  test("returns structured grammar feedback and persists the exercise", async () => {
    const res = await post(writingRoutes(deps), "/api/writing/submit", {
      enrollmentId,
      language: "english",
      prompt: "Write about your weekend.",
      response: "I goed to the store.",
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      correctedText: string;
      errors: { span: string; explanation: string }[];
      score: number;
    };
    expect(json.score).toBe(82);
    expect(json.errors[0]?.explanation).toContain("past tense");

    const row = db
      .select({ id: exerciseLog.id })
      .from(exerciseLog)
      .where(eq(exerciseLog.enrollmentId, enrollmentId))
      .get();
    expect(row).toBeDefined();
  });

  test("400s on a missing field", async () => {
    const res = await post(writingRoutes(deps), "/api/writing/submit", {
      enrollmentId,
      prompt: "x",
    });
    expect(res.status).toBe(400);
  });

  test("502s with a generic message when grading throws (no detail leak)", async () => {
    const boom: AgentDeps = {
      ...deps,
      provider: {
        async chat() {
          throw new Error("HTTP 500 secret-provider-detail");
        },
      },
    };
    const res = await post(writingRoutes(boom), "/api/writing/submit", {
      enrollmentId,
      language: "english",
      prompt: "x",
      response: "y",
    });
    expect(res.status).toBe(502);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("agent_error");
    expect(JSON.stringify(json)).not.toContain("secret-provider-detail");
  });
});
