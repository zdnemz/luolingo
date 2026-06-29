/**
 * Level-change persistence (SPEC §7, rule 05). Promotion/demotion must be atomic: record the change in
 * `level_history` AND move the enrollment's `current_level` in a single transaction, so the audit trail
 * and the live level never disagree. Backs `propose_level_change`.
 */

import { eq } from "drizzle-orm";
import type { Db } from "./client";
import { enrollments, LEVELS, type Level, levelHistory } from "./schema";

export interface LevelChangeInput {
  enrollmentId: number;
  toLevel: string;
  reason?: string;
}

export function applyLevelChange(db: Db, input: LevelChangeInput): void {
  const { enrollmentId, toLevel, reason } = input;
  if (!LEVELS.includes(toLevel as Level)) throw new Error(`Invalid level: ${toLevel}`);

  db.transaction((tx) => {
    const enrollment = tx
      .select({ currentLevel: enrollments.currentLevel })
      .from(enrollments)
      .where(eq(enrollments.id, enrollmentId))
      .get();
    if (!enrollment) throw new Error(`Unknown enrollment: ${enrollmentId}`);
    if (enrollment.currentLevel === toLevel) {
      throw new Error(`Enrollment ${enrollmentId} is already at level ${toLevel}`);
    }

    tx.insert(levelHistory)
      .values({ enrollmentId, fromLevel: enrollment.currentLevel, toLevel, reason })
      .run();
    tx.update(enrollments)
      .set({ currentLevel: toLevel })
      .where(eq(enrollments.id, enrollmentId))
      .run();
  });
}
