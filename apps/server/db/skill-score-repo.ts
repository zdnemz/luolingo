/**
 * Skill-score persistence (SPEC §7, rule 05). `logSkillScore` records a graded score; passing a stable
 * `recordedAt` makes a retried log idempotent (natural-key dedup, no extra column). `getRecentScores`
 * is a bounded read of the most recent scores for a skill — the rolling-average math lives in
 * `agent/promotion.ts` (the agent composes the two; the db layer stays pure data-access).
 */

import { and, desc, eq } from "drizzle-orm";
import type { Executor } from "./client";
import { SKILLS, type Skill, skillScores } from "./schema";

export interface LogScoreInput {
  enrollmentId: number;
  skill: Skill;
  score: number;
  /** Pass a stable timestamp to dedup a retried log; defaults to now. */
  recordedAt?: Date;
}

function assertValid(skill: Skill, score: number): void {
  if (!SKILLS.includes(skill)) throw new Error(`Invalid skill: ${skill}`);
  if (!Number.isInteger(score) || score < 0 || score > 100) {
    throw new Error(`Score out of range (0..100): ${score}`);
  }
}

export function logSkillScore(db: Executor, input: LogScoreInput): void {
  assertValid(input.skill, input.score);
  const { enrollmentId, skill, score, recordedAt } = input;

  if (recordedAt) {
    // ponytail: idempotent on (enrollment, skill, score, recordedAt) — natural-key dedup, no extra
    // column. Relies on the caller passing a stable recordedAt for a retried submission.
    const existing = db
      .select({ id: skillScores.id })
      .from(skillScores)
      .where(
        and(
          eq(skillScores.enrollmentId, enrollmentId),
          eq(skillScores.skill, skill),
          eq(skillScores.score, score),
          eq(skillScores.recordedAt, recordedAt),
        ),
      )
      .get();
    if (existing) return;
    db.insert(skillScores).values({ enrollmentId, skill, score, recordedAt }).run();
    return;
  }

  db.insert(skillScores).values({ enrollmentId, skill, score }).run();
}

/** Most recent `limit` scores for a skill, oldest→newest (bounded read, rule 06). */
export function getRecentScores(
  db: Executor,
  enrollmentId: number,
  skill: Skill,
  limit = 5,
): number[] {
  const rows = db
    .select({ score: skillScores.score })
    .from(skillScores)
    .where(and(eq(skillScores.enrollmentId, enrollmentId), eq(skillScores.skill, skill)))
    .orderBy(desc(skillScores.recordedAt))
    .limit(limit)
    .all();
  return rows.map((r) => r.score).reverse();
}
