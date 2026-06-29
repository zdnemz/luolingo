/**
 * HTTP surface for the writing skill (SPEC §12 writing experience, rule 06). Exposes the existing
 * LEG-05 logic — generateWritingExercise + evaluateSubmission — as a structured contract the frontend
 * can consume: an exercise prompt to write against, and grammar feedback (corrections + explanations,
 * not just a score) for a submission. Thin server: validate the body, call the agent logic, map errors
 * to a consistent `{error:{code,message}}` shape without leaking provider/internal detail (rule 06).
 */

import type { Context } from "hono";
import { Hono } from "hono";
import { evaluateSubmission } from "../agent/grading";
import type { AgentDeps } from "../agent/runner";
import { generateWritingExercise } from "../agent/writing";
import { loadLevelWindow, loadManifest } from "../curriculum/level";
import { getStudentProfile } from "../db/profile-repo";
import { log } from "../logger";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function fail(c: Context, status: 400 | 404 | 502, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

export function writingRoutes(deps: AgentDeps): Hono {
  const routes = new Hono();

  routes.post("/api/writing/exercise", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return fail(c, 400, "bad_request", "request body must be JSON");
    }
    if (
      !isRecord(body) ||
      typeof body.enrollmentId !== "number" ||
      typeof body.language !== "string"
    ) {
      return fail(
        c,
        400,
        "bad_request",
        "enrollmentId (number) and language (string) are required",
      );
    }

    // Profile gives the active level + weak points to ground the exercise (unknown enrollment → 404).
    let profile: ReturnType<typeof getStudentProfile>;
    try {
      profile = getStudentProfile(deps.db, body.enrollmentId);
    } catch {
      return fail(c, 404, "unknown_enrollment", `no enrollment '${body.enrollmentId}'`);
    }

    let manifest: Awaited<ReturnType<typeof loadManifest>>;
    let levelContent: string;
    try {
      manifest = await loadManifest(deps.curriculumDir, body.language);
      const window = await loadLevelWindow(deps.curriculumDir, body.language, profile.currentLevel);
      levelContent = window.active.content;
    } catch {
      return fail(c, 404, "unknown_language", `no curriculum for language '${body.language}'`);
    }

    // Dedup error categories into target weak points for the generator.
    const weakPoints = [...new Set(profile.errorPatterns.map((p) => p.category))];

    try {
      const exercise = await generateWritingExercise(deps.provider, {
        levelContent,
        level: profile.currentLevel,
        language: manifest.name,
        weakPoints,
      });
      return c.json({ exercise });
    } catch (e) {
      log("error", "api.writing_exercise_failed", { cause: (e as Error).message });
      return fail(c, 502, "agent_error", "the tutor could not create an exercise");
    }
  });

  routes.post("/api/writing/submit", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return fail(c, 400, "bad_request", "request body must be JSON");
    }
    if (
      !isRecord(body) ||
      typeof body.enrollmentId !== "number" ||
      typeof body.prompt !== "string" ||
      typeof body.response !== "string"
    ) {
      return fail(
        c,
        400,
        "bad_request",
        "enrollmentId (number), prompt and response (strings) are required",
      );
    }

    try {
      // evaluateSubmission schema-validates the untrusted LLM feedback before persisting (rule 03).
      const feedback = await evaluateSubmission(
        { provider: deps.provider, db: deps.db },
        {
          enrollmentId: body.enrollmentId,
          skill: "writing",
          prompt: body.prompt,
          response: body.response,
        },
      );
      return c.json(feedback);
    } catch (e) {
      log("error", "api.writing_submit_failed", { cause: (e as Error).message });
      return fail(c, 502, "agent_error", "the tutor could not grade the submission");
    }
  });

  return routes;
}
