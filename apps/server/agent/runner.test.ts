import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type Db } from "../db/client";
import { backupAndMigrate } from "../db/migrate";
import { enrollments, languages, skillScores, users } from "../db/schema";
import type { LLMProvider, LLMResponse, Message } from "../llm-adapter/types";
import { runAgentTurn } from "./runner";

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

function scripted(responses: LLMResponse[]): { provider: LLMProvider; calls: Message[][] } {
  const calls: Message[][] = [];
  let i = 0;
  return {
    calls,
    provider: {
      async chat(messages) {
        calls.push(structuredClone(messages));
        const r = responses[i++];
        if (!r) throw new Error("out of scripted responses");
        return r;
      },
    },
  };
}

beforeAll(async () => {
  curriculumDir = await mkdtemp(join(tmpdir(), "runner-curr-"));
  await Bun.write(join(curriculumDir, "english", "skill.md"), MANIFEST);
  await Bun.write(join(curriculumDir, "english", "a1.md"), "# A1");

  dbPath = join(tmpdir(), `luolingo-runner-${Date.now()}.sqlite`);
  const opened = createDb(dbPath);
  db = opened.db;
  close = () => opened.sqlite.close();
  backupAndMigrate(db, dbPath);
  const user = db.insert(users).values({}).returning().get();
  const lang = db.insert(languages).values({ code: "en", name: "English" }).returning().get();
  const enrollment = db
    .insert(enrollments)
    .values({ userId: user!.id, languageId: lang!.id, currentLevel: "a2" })
    .returning()
    .get();
  enrollmentId = enrollment!.id;
  db.insert(skillScores)
    .values([
      { enrollmentId, skill: "writing", score: 70 },
      { enrollmentId, skill: "writing", score: 80 },
    ])
    .run();
});

afterAll(async () => {
  close();
  await rm(curriculumDir, { recursive: true, force: true });
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`, `${dbPath}.bak`]) {
    await rm(f, { force: true });
  }
});

describe("runAgentTurn", () => {
  test("builds a profile-grounded system prompt and returns the reply", async () => {
    const { provider, calls } = scripted([
      { content: "Hello! Ready to practice?", finishReason: "stop" },
    ]);
    const result = await runAgentTurn(
      { provider, db, curriculumDir },
      { enrollmentId, language: "english", userMessage: "hi" },
    );

    expect(result.content).toBe("Hello! Ready to practice?");
    expect(result.iterations).toBe(1);

    const system = calls[0]?.[0];
    expect(system?.role).toBe("system");
    expect(system?.content).toContain("tutor for English");
    expect(system?.content).toContain("current level: a2");
    expect(system?.content).toContain("writing 75"); // rolling avg of [70, 80]
    expect(calls[0]?.[1]).toEqual({ role: "user", content: "hi" });
  });

  test("drives tool calls through the loop and aggregates usage", async () => {
    const { provider } = scripted([
      {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [{ id: "c1", name: "get_student_profile", arguments: "{}" }],
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
      },
      {
        content: "You're at a2 with solid writing.",
        finishReason: "stop",
        usage: { promptTokens: 8, completionTokens: 4, totalTokens: 12 },
      },
    ]);

    const result = await runAgentTurn(
      { provider, db, curriculumDir },
      { enrollmentId, language: "english", userMessage: "how am I doing?" },
    );

    expect(result.iterations).toBe(2);
    expect(result.content).toContain("a2");
    expect(result.usage).toEqual({ promptTokens: 18, completionTokens: 9, totalTokens: 27 });
  });
});
