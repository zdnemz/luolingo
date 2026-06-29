/**
 * Enrollment creation (SPEC §7, §12.1 onboarding). Single-user MVP: each enrollment gets its own user
 * row (no auth). Ensures the language exists, creates the user, and creates the enrollment at a seed
 * level — all in one transaction so a half-made enrollment can't exist.
 */

import { eq } from "drizzle-orm";
import type { Db } from "./client";
import { enrollments, languages, users } from "./schema";

export interface CreateEnrollmentInput {
  languageCode: string;
  languageName: string;
  /** Seed level before placement (e.g. the curriculum's first level). */
  level: string;
}

export interface CreatedEnrollment {
  enrollmentId: number;
  currentLevel: string;
}

export function createEnrollment(db: Db, input: CreateEnrollmentInput): CreatedEnrollment {
  return db.transaction((tx) => {
    let language = tx
      .select({ id: languages.id })
      .from(languages)
      .where(eq(languages.code, input.languageCode))
      .get();
    if (!language) {
      language = tx
        .insert(languages)
        .values({ code: input.languageCode, name: input.languageName })
        .returning({ id: languages.id })
        .get();
    }

    const user = tx.insert(users).values({}).returning({ id: users.id }).get();
    if (!language || !user) throw new Error("createEnrollment: failed to create language/user");

    const enrollment = tx
      .insert(enrollments)
      .values({ userId: user.id, languageId: language.id, currentLevel: input.level })
      .returning({ id: enrollments.id, currentLevel: enrollments.currentLevel })
      .get();
    if (!enrollment) throw new Error("createEnrollment: failed to create enrollment");

    return { enrollmentId: enrollment.id, currentLevel: enrollment.currentLevel };
  });
}
