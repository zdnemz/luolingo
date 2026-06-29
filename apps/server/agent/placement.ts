/**
 * Placement (SPEC §8.3, §12.1) — v1, UI-agnostic. Given a transcript of the learner's responses across
 * the four skills, the LLM recommends a single seed CEFR level (not always A1); we validate it and
 * persist it atomically as the enrollment's starting level. Placement runs once per enrollment.
 *
 * DEVIATION (documented): SPEC §8.3 calls for an *adaptive* assessment (difficulty adjusts as you go).
 * v1 is a single recommendation from a pre-collected transcript — the interactive adaptive loop is an
 * onboarding-UI concern (LEG-07) and is deferred. See state/decisions.md.
 */

import { eq } from "drizzle-orm";
import { loadManifest } from "../curriculum/level";
import type { Db } from "../db/client";
import { enrollments, levelHistory } from "../db/schema";
import type { LLMProvider } from "../llm-adapter/types";

export interface PlacementRecommendation {
  level: string;
  rationale: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** Ask the LLM for a seed level; validate its untrusted JSON against the allowed levels (rule 03). */
export async function recommendPlacementLevel(
  provider: LLMProvider,
  args: { languageName: string; levels: string[]; transcript: string },
): Promise<PlacementRecommendation> {
  const system = [
    `You are a CEFR placement assessor for ${args.languageName}.`,
    "From the transcript of the learner's responses across reading, writing, listening, and speaking,",
    "recommend ONE seed level — not always the lowest. Return ONLY JSON, no prose:",
    `{"level": one of [${args.levels.join(", ")}], "rationale": string}`,
  ].join("\n");

  const res = await provider.chat([
    { role: "system", content: system },
    { role: "user", content: args.transcript },
  ]);

  let data: unknown;
  try {
    data = JSON.parse(res.content);
  } catch {
    throw new Error("placement recommendation was not valid JSON");
  }
  if (!isRecord(data) || typeof data.level !== "string") {
    throw new Error("placement recommendation missing 'level'");
  }
  if (!args.levels.includes(data.level)) {
    throw new Error(`placement recommended an invalid level '${data.level}'`);
  }
  return {
    level: data.level,
    rationale: typeof data.rationale === "string" ? data.rationale : "",
  };
}

/** Persist the seed level once: set current_level + placement_completed_at + origin level_history. */
export function applyPlacement(
  db: Db,
  input: { enrollmentId: number; level: string; rationale?: string },
): void {
  db.transaction((tx) => {
    const enrollment = tx
      .select({ placementCompletedAt: enrollments.placementCompletedAt })
      .from(enrollments)
      .where(eq(enrollments.id, input.enrollmentId))
      .get();
    if (!enrollment) throw new Error(`Unknown enrollment: ${input.enrollmentId}`);
    if (enrollment.placementCompletedAt) {
      throw new Error(`Enrollment ${input.enrollmentId} placement already completed`);
    }

    tx.insert(levelHistory)
      .values({
        enrollmentId: input.enrollmentId,
        fromLevel: null,
        toLevel: input.level,
        reason: `placement: ${input.rationale ?? ""}`.trim(),
      })
      .run();
    tx.update(enrollments)
      .set({ currentLevel: input.level, placementCompletedAt: new Date() })
      .where(eq(enrollments.id, input.enrollmentId))
      .run();
  });
}

/** End-to-end placement: recommend a seed level from the transcript and persist it. */
export async function runPlacement(
  deps: { provider: LLMProvider; db: Db; curriculumDir: string },
  input: { enrollmentId: number; language: string; transcript: string },
): Promise<PlacementRecommendation> {
  const manifest = await loadManifest(deps.curriculumDir, input.language);
  const recommendation = await recommendPlacementLevel(deps.provider, {
    languageName: manifest.name,
    levels: manifest.levels,
    transcript: input.transcript,
  });
  applyPlacement(deps.db, {
    enrollmentId: input.enrollmentId,
    level: recommendation.level,
    rationale: recommendation.rationale,
  });
  return recommendation;
}
