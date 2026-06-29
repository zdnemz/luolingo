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
import type { Speak } from "./listening";
import { speakingRoutes, type Transcribe } from "./speaking";

const MANIFEST = `# Language: English

code: en
levels: [a1, a2, b1]
level_files:
a1: a1.md

## Agent Instructions
- be kind.
`;

const provider: LLMProvider = {
  async chat(messages) {
    const system = messages[0]?.content ?? "";
    if (system.includes("grader")) {
      return {
        content: JSON.stringify({
          corrected_text: "I went to the park yesterday.",
          errors: [],
          score: 90,
          encouragement: "Clear and fluent — nicely done.",
        }),
        finishReason: "stop",
      };
    }
    return { content: "Tell me about your weekend.", finishReason: "stop" };
  },
};
const speak: Speak = async () => new Uint8Array([82, 73, 70, 70]);

let curriculumDir: string;
let uploadDir: string;
let dbPath: string;
let db: Db;
let close: () => void;
let enrollmentId: number;
let baseDeps: AgentDeps & { speak: Speak; transcribe: Transcribe; uploadDir: string };

function makeDeps(transcribe: Transcribe) {
  return speakingRoutes({ ...baseDeps, transcribe });
}

beforeAll(async () => {
  curriculumDir = await mkdtemp(join(tmpdir(), "speaking-curr-"));
  await Bun.write(join(curriculumDir, "english", "skill.md"), MANIFEST);
  await Bun.write(join(curriculumDir, "english", "a1.md"), "# A1\nSimple past.");
  uploadDir = await mkdtemp(join(tmpdir(), "speaking-up-"));

  dbPath = join(tmpdir(), `luolingo-speaking-${Date.now()}.sqlite`);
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
  baseDeps = {
    provider,
    db,
    curriculumDir,
    speak,
    uploadDir,
    transcribe: async () => "I went to the park yesterday.",
  };
});

afterAll(async () => {
  close();
  await rm(curriculumDir, { recursive: true, force: true });
  await rm(uploadDir, { recursive: true, force: true });
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`, `${dbPath}.bak`]) {
    await rm(f, { force: true });
  }
});

function audioForm(fields: Record<string, string>, withFile = true): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  if (withFile)
    fd.set("file", new File([new Uint8Array([1, 2, 3])], "x.wav", { type: "audio/wav" }));
  return fd;
}

describe("POST /api/speaking/exercise", () => {
  test("returns a prompt with synthesized audio", async () => {
    const res = await makeDeps(async () => "").request("/api/speaking/exercise", {
      method: "POST",
      body: JSON.stringify({ enrollmentId, language: "english" }),
      headers: { "content-type": "application/json" },
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { prompt: string; audio: string };
    expect(json.prompt.length).toBeGreaterThan(0);
    expect(json.audio.startsWith("data:audio/wav;base64,")).toBe(true);
  });
});

describe("POST /api/speaking/submit", () => {
  test("transcribes, grades, and persists under the speaking skill", async () => {
    const res = await makeDeps(async () => "I went to the park yesterday.").request(
      "/api/speaking/submit",
      {
        method: "POST",
        body: audioForm({ enrollmentId: String(enrollmentId), prompt: "Weekend?" }),
      },
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { transcript: string; feedback: { score: number } };
    expect(json.transcript).toContain("park");
    expect(json.feedback.score).toBe(90);

    const row = db
      .select({ skill: exerciseLog.skill })
      .from(exerciseLog)
      .where(eq(exerciseLog.enrollmentId, enrollmentId))
      .get();
    expect(row?.skill).toBe("speaking");
  });

  test("400s when no speech is detected", async () => {
    const res = await makeDeps(async () => "").request("/api/speaking/submit", {
      method: "POST",
      body: audioForm({ enrollmentId: String(enrollmentId), prompt: "Weekend?" }),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("no_speech");
  });

  test("400s when the prompt field is missing", async () => {
    const res = await makeDeps(async () => "hi").request("/api/speaking/submit", {
      method: "POST",
      body: audioForm({ enrollmentId: String(enrollmentId) }),
    });
    expect(res.status).toBe(400);
  });

  test("400s when the audio type is not allowed", async () => {
    const fd = new FormData();
    fd.set("enrollmentId", String(enrollmentId));
    fd.set("prompt", "Weekend?");
    fd.set("file", new File([new Uint8Array([1])], "x.txt", { type: "text/plain" }));
    const res = await makeDeps(async () => "hi").request("/api/speaking/submit", {
      method: "POST",
      body: fd,
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("unsupported_type");
  });
});
