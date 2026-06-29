/**
 * Reading-exercise generation + grading (SPEC §8.2, §12). The agent generates a level-appropriate
 * passage with multiple-choice comprehension questions from the loaded level file (never invented from
 * memory). Comprehension is auto-scored server-side (matches / total → 0..100) and persisted to
 * exercise_log + skill_score in one transaction (rule 05). The LLM JSON is untrusted — parsed and
 * schema-validated before use (rule 03), never eval'd, fail-closed on any shape violation.
 *
 * Wire (generator): { passage, questions:[{prompt, options:[string], answer_index}] }.
 *
 * ponytail: MVP keeps the answer key in the exercise payload and re-scores from the client-submitted
 * questions on /submit — fine for the single, honest, self-assessing learner (tampering only
 * self-harms). Upgrade path if it ever matters: persist the pending exercise server-side keyed by id
 * and grade against the stored key instead of trusting the round-tripped one.
 */

import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { exerciseLog, type Skill } from "../db/schema";
import { logSkillScore } from "../db/skill-score-repo";
import type { LLMProvider } from "../llm-adapter/types";

export interface ReadingQuestion {
  prompt: string;
  options: string[];
  answerIndex: number;
}

export interface ReadingExercise {
  passage: string;
  questions: ReadingQuestion[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function asString(v: unknown, field: string): string {
  if (typeof v !== "string" || v.trim() === "") {
    throw new Error(`reading exercise: ${field} must be a non-empty string`);
  }
  return v;
}

/** Validate an array of comprehension questions from untrusted input (LLM output or a submission). */
export function parseReadingQuestions(raw: unknown): ReadingQuestion[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("reading exercise: questions must be a non-empty array");
  }
  return raw.map((q, i) => {
    if (!isRecord(q)) throw new Error(`reading exercise: questions[${i}] must be an object`);
    const options = q.options;
    if (!Array.isArray(options) || options.length < 2) {
      throw new Error(`reading exercise: questions[${i}].options must have at least 2 entries`);
    }
    const opts = options.map((o, j) => asString(o, `questions[${i}].options[${j}]`));
    // answer_index (wire) or answerIndex (already-domain) — accept either so the submit round-trip works.
    const idx = q.answer_index ?? q.answerIndex;
    if (typeof idx !== "number" || !Number.isInteger(idx) || idx < 0 || idx >= opts.length) {
      throw new Error(`reading exercise: questions[${i}].answer_index out of range`);
    }
    return {
      prompt: asString(q.prompt, `questions[${i}].prompt`),
      options: opts,
      answerIndex: idx,
    };
  });
}

/** Parse + validate a full generated reading exercise from raw LLM output. */
export function parseReadingExercise(raw: unknown): ReadingExercise {
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error("reading exercise was not valid JSON");
    }
  }
  if (!isRecord(data)) throw new Error("reading exercise must be a JSON object");
  return {
    passage: asString(data.passage, "passage"),
    questions: parseReadingQuestions(data.questions),
  };
}

export interface ReadingExerciseInput {
  /** Active level file content (e.g. from `loadLevelWindow(...).active.content`). */
  levelContent: string;
  level: string;
  language: string;
  /** Presentation modality — only tweaks the prompt wording; the artifact (passage + MCQ) is the same. */
  kind?: "reading" | "listening";
}

export async function generateReadingExercise(
  provider: LLMProvider,
  input: ReadingExerciseInput,
): Promise<ReadingExercise> {
  const kind = input.kind ?? "reading";
  const passageHint =
    kind === "listening"
      ? "Write a short passage meant to be heard aloud (natural, speakable sentences)"
      : "Write a short passage";
  const system = [
    `You are a ${input.language} tutor creating a CEFR ${input.level} ${kind} exercise.`,
    "Use ONLY the provided level file as the source of difficulty, vocabulary, and grammar scope.",
    `${passageHint}, then 3 multiple-choice comprehension questions, each with 3-4 options.`,
    "Return ONLY a JSON object, no prose, matching exactly:",
    '{"passage": string, "questions": [{"prompt": string, "options": [string], "answer_index": number}]}',
  ].join("\n");
  const user = `Level file:\n\n${input.levelContent}\n\nGenerate one reading exercise now.`;

  const res = await provider.chat([
    { role: "system", content: system },
    { role: "user", content: user },
  ]);
  return parseReadingExercise(res.content);
}

export interface ReadingResult {
  score: number;
  correctCount: number;
  total: number;
  encouragement: string;
}

/** Pure comprehension scoring: a missing/out-of-range answer counts as wrong. */
export function gradeReading(questions: ReadingQuestion[], answers: number[]): ReadingResult {
  const total = questions.length;
  let correctCount = 0;
  for (let i = 0; i < total; i++) {
    if (answers[i] === questions[i]!.answerIndex) correctCount++;
  }
  const score = total === 0 ? 0 : Math.round((correctCount / total) * 100);
  return { score, correctCount, total, encouragement: encouragementFor(score) };
}

function encouragementFor(score: number): string {
  if (score >= 80) return "Strong reading — you caught the key details.";
  if (score >= 50) return "Good effort — a few details slipped past. Worth a re-read.";
  return "This one was tricky. Let's keep practicing reading at this level.";
}

export interface SubmitComprehensionInput {
  enrollmentId: number;
  /** Comprehension skill — reading or listening (same MCQ engine, different modality). */
  skill: Extract<Skill, "reading" | "listening">;
  passage: string;
  questions: ReadingQuestion[];
  answers: number[];
  /** Stable timestamp for idempotent retries; defaults to now. */
  recordedAt?: Date;
}

/** Grade a comprehension submission and persist exercise_log + skill_score atomically (idempotent). */
export function submitComprehension(db: Db, input: SubmitComprehensionInput): ReadingResult {
  const result = gradeReading(input.questions, input.answers);
  const recordedAt = input.recordedAt ?? new Date();

  db.transaction((tx) => {
    const already = tx
      .select({ id: exerciseLog.id })
      .from(exerciseLog)
      .where(
        and(
          eq(exerciseLog.enrollmentId, input.enrollmentId),
          eq(exerciseLog.skill, input.skill),
          eq(exerciseLog.createdAt, recordedAt),
        ),
      )
      .get();
    if (already) return;

    tx.insert(exerciseLog)
      .values({
        enrollmentId: input.enrollmentId,
        skill: input.skill,
        prompt: input.passage,
        response: JSON.stringify(input.answers),
        feedbackJson: JSON.stringify(result),
        score: result.score,
        createdAt: recordedAt,
      })
      .run();

    logSkillScore(tx, {
      enrollmentId: input.enrollmentId,
      skill: input.skill,
      score: result.score,
      recordedAt,
    });
  });

  return result;
}
