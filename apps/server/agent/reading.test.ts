import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "../db/client";
import { backupAndMigrate } from "../db/migrate";
import { enrollments, exerciseLog, languages, skillScores, users } from "../db/schema";
import {
  gradeReading,
  parseReadingExercise,
  type ReadingQuestion,
  submitComprehension,
} from "./reading";

const QS: ReadingQuestion[] = [
  { prompt: "Who?", options: ["a", "b"], answerIndex: 0 },
  { prompt: "Where?", options: ["x", "y", "z"], answerIndex: 2 },
];

describe("parseReadingExercise", () => {
  test("accepts a valid exercise and maps answer_index", () => {
    const ex = parseReadingExercise(
      JSON.stringify({
        passage: "A short story.",
        questions: [{ prompt: "Who?", options: ["a", "b"], answer_index: 1 }],
      }),
    );
    expect(ex.passage).toBe("A short story.");
    expect(ex.questions[0]?.answerIndex).toBe(1);
  });

  test("rejects an out-of-range answer index", () => {
    expect(() =>
      parseReadingExercise({
        passage: "p",
        questions: [{ prompt: "q", options: ["a"], answer_index: 5 }],
      }),
    ).toThrow();
  });

  test("rejects non-JSON / wrong shape", () => {
    expect(() => parseReadingExercise("not json")).toThrow();
    expect(() => parseReadingExercise({ passage: "p", questions: [] })).toThrow();
  });
});

describe("gradeReading", () => {
  test("scores matches over total", () => {
    expect(gradeReading(QS, [0, 2]).score).toBe(100);
    expect(gradeReading(QS, [0, 0]).score).toBe(50);
    expect(gradeReading(QS, [1, 1]).score).toBe(0);
  });

  test("a missing answer counts as wrong", () => {
    const r = gradeReading(QS, [0]);
    expect(r.correctCount).toBe(1);
    expect(r.total).toBe(2);
  });
});

describe("submitReadingExercise", () => {
  let dbPath: string;
  let db: Db;
  let close: () => void;
  let enrollmentId: number;

  beforeAll(() => {
    dbPath = join(tmpdir(), `luolingo-reading-${Date.now()}.sqlite`);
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
  });

  afterAll(async () => {
    const { rm } = await import("node:fs/promises");
    close();
    for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`, `${dbPath}.bak`]) {
      await rm(f, { force: true });
    }
  });

  test("persists exercise_log + skill_score and is idempotent on recordedAt", () => {
    const at = new Date();
    const r1 = submitComprehension(db, {
      enrollmentId,
      skill: "reading",
      passage: "A story.",
      questions: QS,
      answers: [0, 2],
      recordedAt: at,
    });
    expect(r1.score).toBe(100);

    // Retry with the same timestamp must not double-insert.
    submitComprehension(db, {
      enrollmentId,
      skill: "reading",
      passage: "A story.",
      questions: QS,
      answers: [0, 2],
      recordedAt: at,
    });

    const logs = db
      .select({ id: exerciseLog.id })
      .from(exerciseLog)
      .where(eq(exerciseLog.enrollmentId, enrollmentId))
      .all();
    const scores = db
      .select({ score: skillScores.score })
      .from(skillScores)
      .where(eq(skillScores.enrollmentId, enrollmentId))
      .all();
    expect(logs.length).toBe(1);
    expect(scores.length).toBe(1);
    expect(scores[0]?.score).toBe(100);
  });
});
