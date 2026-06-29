/**
 * Error-pattern persistence (SPEC §7, rule 05). A recurring mistake is keyed by (enrollment, category):
 * the first occurrence inserts with frequency 1; later occurrences bump frequency, refresh
 * `last_seen_at`, and update the example to the latest. Read-then-write runs in a transaction so the
 * increment is atomic under concurrent/retried calls.
 */

import { and, eq } from "drizzle-orm";
import type { Executor } from "./client";
import { errorPatterns } from "./schema";

export interface ErrorPatternInput {
  enrollmentId: number;
  category: string;
  example?: string;
}

export function upsertErrorPattern(db: Executor, input: ErrorPatternInput): void {
  const { enrollmentId, category, example } = input;
  if (!category.trim()) throw new Error("error pattern category is required");

  db.transaction((tx) => {
    const existing = tx
      .select({ id: errorPatterns.id, frequency: errorPatterns.frequency })
      .from(errorPatterns)
      .where(
        and(eq(errorPatterns.enrollmentId, enrollmentId), eq(errorPatterns.category, category)),
      )
      .get();

    if (existing) {
      tx.update(errorPatterns)
        .set({
          frequency: existing.frequency + 1,
          lastSeenAt: new Date(),
          ...(example ? { example } : {}),
        })
        .where(eq(errorPatterns.id, existing.id))
        .run();
      return;
    }

    tx.insert(errorPatterns).values({ enrollmentId, category, example, frequency: 1 }).run();
  });
}
