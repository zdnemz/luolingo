import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "../db/client";
import { backupAndMigrate } from "../db/migrate";
import {
  enrollments,
  errorPatterns,
  exerciseLog,
  languages,
  skillScores,
  users,
} from "../db/schema";
import type { LLMProvider } from "../llm-adapter/types";
import { evaluateSubmission } from "./grading";

const dbPath = join(tmpdir(), `luolingo-grading-${Date.now()}.sqlite`);
let db: Db;
let close: () => void;
let enrollmentId: number;

const FEEDBACK = {
  corrected_text: "He goes to school.",
  errors: [{ span: "he go", type: "subject_verb_agreement", fix: "he goes", explanation: "-s" }],
  score: 78,
  encouragement: "Good effort!",
};

/** Provider that returns the grading JSON as content. */
const gradeProvider: LLMProvider = {
  async chat() {
    return { content: JSON.stringify(FEEDBACK), finishReason: "stop" };
  },
};

beforeAll(() => {
  const opened = createDb(dbPath);
  db = opened.db;
  close = () => opened.sqlite.close();
  backupAndMigrate(db, dbPath);
  const user = db.insert(users).values({}).returning().get();
  const lang = db.insert(languages).values({ code: "en", name: "English" }).returning().get();
  const enrollment = db
    .insert(enrollments)
    .values({ userId: user!.id, languageId: lang!.id, currentLevel: "b1" })
    .returning()
    .get();
  enrollmentId = enrollment!.id;
});

afterAll(() => {
  close();
  for (const f of [dbPath, `${dbPath}.bak`, `${dbPath}-shm`, `${dbPath}-wal`]) {
    if (existsSync(f)) rmSync(f);
  }
});

const rows = {
  log: () => db.select().from(exerciseLog).where(eq(exerciseLog.enrollmentId, enrollmentId)).all(),
  scores: () =>
    db.select().from(skillScores).where(eq(skillScores.enrollmentId, enrollmentId)).all(),
  patterns: () =>
    db.select().from(errorPatterns).where(eq(errorPatterns.enrollmentId, enrollmentId)).all(),
};

describe("evaluateSubmission", () => {
  const at = new Date("2026-05-01T00:00:00Z");

  test("grades and persists exercise log, skill score, and error patterns in one go", async () => {
    const feedback = await evaluateSubmission(
      { provider: gradeProvider, db },
      {
        enrollmentId,
        skill: "writing",
        prompt: "Describe your day",
        response: "he go",
        recordedAt: at,
      },
    );

    expect(feedback.score).toBe(78);
    expect(feedback.correctedText).toBe("He goes to school.");

    const log = rows.log();
    expect(log).toHaveLength(1);
    expect(log[0]?.score).toBe(78);
    expect(JSON.parse(log[0]?.feedbackJson ?? "{}").correctedText).toBe("He goes to school.");

    expect(rows.scores().map((s) => s.score)).toEqual([78]);
    expect(rows.patterns()[0]).toMatchObject({
      category: "subject_verb_agreement",
      example: "he go",
    });
  });

  test("is idempotent for the same recordedAt (no duplicate persistence)", async () => {
    await evaluateSubmission(
      { provider: gradeProvider, db },
      {
        enrollmentId,
        skill: "writing",
        prompt: "Describe your day",
        response: "he go",
        recordedAt: at,
      },
    );
    expect(rows.log()).toHaveLength(1); // unchanged
    expect(rows.scores()).toHaveLength(1);
    expect(rows.patterns()[0]?.frequency).toBe(1); // not bumped twice
  });

  test("rejects malformed grader output and persists nothing", async () => {
    const badProvider: LLMProvider = {
      async chat() {
        return { content: "not json", finishReason: "stop" };
      },
    };
    const before = rows.log().length;
    expect(
      evaluateSubmission(
        { provider: badProvider, db },
        { enrollmentId, skill: "reading", prompt: "p", response: "r" },
      ),
    ).rejects.toThrow(/not valid JSON/);
    expect(rows.log().length).toBe(before);
  });
});
