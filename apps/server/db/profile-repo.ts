/**
 * Read-only student-profile access (SPEC §8.1): recent per-skill scores + top error patterns for an
 * enrollment. Feeds the system-prompt builder, the progression logic, and the `get_student_profile`
 * tool. Reads are bounded (rule 06): scores are capped per skill and error patterns are limited.
 */

import { and, desc, eq } from "drizzle-orm";
import type { Db } from "./client";
import { enrollments, errorPatterns, SKILLS, type Skill, skillScores } from "./schema";

export interface ProfileErrorPattern {
  category: string;
  example?: string;
  frequency: number;
}

export interface StudentProfile {
  enrollmentId: number;
  currentLevel: string;
  /** Recent scores per skill, oldest→newest, so a rolling window is the tail. */
  scoresBySkill: Record<Skill, number[]>;
  /** Top error patterns by frequency (then recency). */
  errorPatterns: ProfileErrorPattern[];
}

export interface ProfileOptions {
  /** Max recent scores kept per skill. Default 20. */
  recentScoresPerSkill?: number;
  /** Max error patterns returned. Default 5. */
  topErrorPatterns?: number;
}

export function getStudentProfile(
  db: Db,
  enrollmentId: number,
  options?: ProfileOptions,
): StudentProfile {
  const recentLimit = options?.recentScoresPerSkill ?? 20;
  const topErrors = options?.topErrorPatterns ?? 5;

  const enrollment = db
    .select({ currentLevel: enrollments.currentLevel })
    .from(enrollments)
    .where(eq(enrollments.id, enrollmentId))
    .get();
  if (!enrollment) throw new Error(`Unknown enrollment: ${enrollmentId}`);

  const scoresBySkill = {} as Record<Skill, number[]>;
  for (const skill of SKILLS) {
    const rows = db
      .select({ score: skillScores.score })
      .from(skillScores)
      .where(and(eq(skillScores.enrollmentId, enrollmentId), eq(skillScores.skill, skill)))
      .orderBy(desc(skillScores.recordedAt))
      .limit(recentLimit)
      .all();
    // newest-first from the query; reverse to chronological so slice(-window) is the most recent
    scoresBySkill[skill] = rows.map((r) => r.score).reverse();
  }

  const patternRows = db
    .select({
      category: errorPatterns.category,
      example: errorPatterns.example,
      frequency: errorPatterns.frequency,
    })
    .from(errorPatterns)
    .where(eq(errorPatterns.enrollmentId, enrollmentId))
    .orderBy(desc(errorPatterns.frequency), desc(errorPatterns.lastSeenAt))
    .limit(topErrors)
    .all();

  const patterns: ProfileErrorPattern[] = patternRows.map((r) => {
    const pattern: ProfileErrorPattern = { category: r.category, frequency: r.frequency };
    if (r.example != null) pattern.example = r.example;
    return pattern;
  });

  return {
    enrollmentId,
    currentLevel: enrollment.currentLevel,
    scoresBySkill,
    errorPatterns: patterns,
  };
}
