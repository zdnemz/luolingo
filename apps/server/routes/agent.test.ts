import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentDeps } from "../agent/runner";
import { createDb, type Db } from "../db/client";
import { backupAndMigrate } from "../db/migrate";
import { enrollments, languages, users } from "../db/schema";
import type { LLMProvider } from "../llm-adapter/types";
import { agentRoutes } from "./agent";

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

const provider: LLMProvider = {
  async chat(messages) {
    // Placement asks for JSON; a turn asks for a reply. Disambiguate on the system prompt.
    const system = messages[0]?.content ?? "";
    if (system.includes("placement assessor")) {
      return { content: JSON.stringify({ level: "b1", rationale: "solid" }), finishReason: "stop" };
    }
    return { content: "Hello, ready to practice?", finishReason: "stop" };
  },
};

function post(app: ReturnType<typeof agentRoutes>, path: string, body: unknown) {
  return app.request(path, {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

beforeAll(async () => {
  curriculumDir = await mkdtemp(join(tmpdir(), "routes-curr-"));
  await Bun.write(join(curriculumDir, "english", "skill.md"), MANIFEST);
  await Bun.write(join(curriculumDir, "english", "a1.md"), "# A1");

  dbPath = join(tmpdir(), `luolingo-routes-${Date.now()}.sqlite`);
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

describe("POST /api/turn", () => {
  test("returns the agent reply for a valid body", async () => {
    const res = await post(agentRoutes(deps), "/api/turn", {
      enrollmentId,
      language: "english",
      message: "hi",
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { content: string }).content).toBe("Hello, ready to practice?");
  });

  test("400s on a missing field with the error shape", async () => {
    const res = await post(agentRoutes(deps), "/api/turn", { enrollmentId, language: "english" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("bad_request");
  });

  test("400s on a non-JSON body", async () => {
    const res = await post(agentRoutes(deps), "/api/turn", "{not json");
    expect(res.status).toBe(400);
  });
});

describe("POST /api/enrollments", () => {
  test("creates an enrollment at the curriculum's first level", async () => {
    const res = await post(agentRoutes(deps), "/api/enrollments", { language: "english" });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { enrollmentId: number; currentLevel: string };
    expect(json.enrollmentId).toBeGreaterThan(0);
    expect(json.currentLevel).toBe("a1");
  });

  test("404s for a language with no curriculum", async () => {
    const res = await post(agentRoutes(deps), "/api/enrollments", { language: "klingon" });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("unknown_language");
  });

  test("400s on a missing language", async () => {
    const res = await post(agentRoutes(deps), "/api/enrollments", {});
    expect(res.status).toBe(400);
  });
});

describe("POST /api/placement", () => {
  test("returns the recommended seed level", async () => {
    const res = await post(agentRoutes(deps), "/api/placement", {
      enrollmentId,
      language: "english",
      transcript: "responses...",
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { level: string }).level).toBe("b1");
  });

  test("502s with a generic message when the agent throws (no detail leak)", async () => {
    const boom: AgentDeps = {
      ...deps,
      provider: {
        async chat() {
          throw new Error("HTTP 500 secret-provider-detail");
        },
      },
    };
    const res = await post(agentRoutes(boom), "/api/placement", {
      enrollmentId,
      language: "english",
      transcript: "x",
    });
    expect(res.status).toBe(502);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("agent_error");
    expect(JSON.stringify(json)).not.toContain("secret-provider-detail");
  });
});
