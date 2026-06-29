/**
 * Grading pipeline (SPEC §8.2 `evaluate_submission`, §11). Grades a submission with one LLM call,
 * schema-validates the untrusted feedback (rule 03), then persists the exercise log, the skill score,
 * and each error pattern in ONE transaction (rule 05) so a graded submission is recorded atomically.
 * Idempotent on a stable `recordedAt`: a retried grade with the same timestamp persists once.
 */

import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { upsertErrorPattern } from "../db/error-pattern-repo";
import { exerciseLog, type Skill } from "../db/schema";
import { logSkillScore } from "../db/skill-score-repo";
import type { LLMProvider } from "../llm-adapter/types";
import { type GrammarFeedback, parseGrammarFeedback } from "./grammar-feedback";

export interface EvaluateSubmissionInput {
  enrollmentId: number;
  skill: Skill;
  prompt: string;
  response: string;
  /** Stable timestamp for idempotent retries; defaults to now. */
  recordedAt?: Date;
}

function gradingSystemPrompt(skill: Skill): string {
  return [
    `You are a precise but encouraging ${skill} grader for a language learner.`,
    "Grade the student's response to the given prompt.",
    "Return ONLY a JSON object, no prose, matching exactly:",
    '{"corrected_text": string, "errors": [{"span": string, "type": string, "fix": string, "explanation": string}], "score": number (0-100), "encouragement": string}',
  ].join("\n");
}

export async function evaluateSubmission(
  deps: { provider: LLMProvider; db: Db },
  input: EvaluateSubmissionInput,
): Promise<GrammarFeedback> {
  // 1. Grade via the LLM (network I/O stays outside the db transaction).
  const res = await deps.provider.chat([
    { role: "system", content: gradingSystemPrompt(input.skill) },
    { role: "user", content: `Prompt:\n${input.prompt}\n\nStudent response:\n${input.response}` },
  ]);
  const feedback = parseGrammarFeedback(res.content);

  // 2. Persist atomically; idempotent on (enrollment, skill, createdAt).
  const recordedAt = input.recordedAt ?? new Date();
  deps.db.transaction((tx) => {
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
        prompt: input.prompt,
        response: input.response,
        feedbackJson: JSON.stringify(feedback),
        score: feedback.score,
        createdAt: recordedAt,
      })
      .run();

    logSkillScore(tx, {
      enrollmentId: input.enrollmentId,
      skill: input.skill,
      score: feedback.score,
      recordedAt,
    });

    for (const err of feedback.errors) {
      upsertErrorPattern(tx, {
        enrollmentId: input.enrollmentId,
        category: err.type,
        example: err.span,
      });
    }
  });

  return feedback;
}
