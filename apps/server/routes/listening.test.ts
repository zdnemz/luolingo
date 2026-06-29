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
import { listeningRoutes, type Speak } from "./listening";

const MANIFEST = `# Language: English

code: en
levels: [a1, a2, b1]
level_files:
a1: a1.md

## Agent Instructions
- be kind.
`;

const EXERCISE = {
  passage: "The bus arrives at eight every morning.",
  questions: [
    { prompt: "When does the bus arrive?", options: ["eight", "nine"], answer_index: 0 },
    { prompt: "What arrives?", options: ["a train", "a bus", "a car"], answer_index: 1 },
  ],
};

const provider: LLMProvider = {
  async chat() {
    return { content: JSON.stringify(EXERCISE), finishReason: "stop" };
  },
};
const speak: Speak = async () => new Uint8Array([82, 73, 70, 70]); // "RIFF"

let curriculumDir: string;
let dbPath: string;
let db: Db;
let close: () => void;
let enrollmentId: number;
let deps: AgentDeps & { speak: Speak };

function post(app: ReturnType<typeof listeningRoutes>, path: string, body: unknown) {
  return app.request(path, {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

beforeAll(async () => {
  curriculumDir = await mkdtemp(join(tmpdir(), "listening-curr-"));
  await Bun.write(join(curriculumDir, "english", "skill.md"), MANIFEST);
  await Bun.write(join(curriculumDir, "english", "a1.md"), "# A1\nSimple present.");

  dbPath = join(tmpdir(), `luolingo-listening-${Date.now()}.sqlite`);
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
  deps = { provider, db, curriculumDir, speak };
});

afterAll(async () => {
  close();
  await rm(curriculumDir, { recursive: true, force: true });
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`, `${dbPath}.bak`]) {
    await rm(f, { force: true });
  }
});

describe("POST /api/listening/exercise", () => {
  test("returns synthesized audio + comprehension questions", async () => {
    const res = await post(listeningRoutes(deps), "/api/listening/exercise", {
      enrollmentId,
      language: "english",
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { audio: string; passage: string; questions: unknown[] };
    expect(json.audio.startsWith("data:audio/wav;base64,")).toBe(true);
    expect(json.questions.length).toBe(2);
  });

  test("404s for an unknown enrollment", async () => {
    const res = await post(listeningRoutes(deps), "/api/listening/exercise", {
      enrollmentId: 999999,
      language: "english",
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /api/listening/submit", () => {
  test("scores answers and persists under the listening skill", async () => {
    const res = await post(listeningRoutes(deps), "/api/listening/submit", {
      enrollmentId,
      passage: EXERCISE.passage,
      questions: EXERCISE.questions,
      answers: [0, 1],
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { score: number }).score).toBe(100);

    const row = db
      .select({ skill: exerciseLog.skill })
      .from(exerciseLog)
      .where(eq(exerciseLog.enrollmentId, enrollmentId))
      .get();
    expect(row?.skill).toBe("listening");
  });

  test("400s on malformed questions", async () => {
    const res = await post(listeningRoutes(deps), "/api/listening/submit", {
      enrollmentId,
      passage: "p",
      questions: [{ prompt: "q", options: ["one"], answer_index: 0 }],
      answers: [0],
    });
    expect(res.status).toBe(400);
  });
});
