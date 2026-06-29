/**
 * HTTP surface for the reading skill (SPEC §12 reading experience, rule 06). Exposes the LEG-07
 * reading logic — generateReadingExercise + submitReadingExercise — as a structured contract: a
 * passage with multiple-choice comprehension questions, and a server-scored result on submit. Thin
 * server: validate the body, call the agent logic, map errors to a consistent `{error:{code,message}}`
 * without leaking provider/internal detail.
 */

import type { Context } from "hono";
import { Hono } from "hono";
import {
  generateReadingExercise,
  parseReadingQuestions,
  submitComprehension,
} from "../agent/reading";
import type { AgentDeps } from "../agent/runner";
import { loadLevelWindow, loadManifest } from "../curriculum/level";
import { getStudentProfile } from "../db/profile-repo";
import { log } from "../logger";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function fail(c: Context, status: 400 | 404 | 502, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

export function readingRoutes(deps: AgentDeps): Hono {
  const routes = new Hono();

  routes.post("/api/reading/exercise", async (c) => {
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

    try {
      const exercise = await generateReadingExercise(deps.provider, {
        levelContent,
        level: profile.currentLevel,
        language: manifest.name,
      });
      return c.json(exercise);
    } catch (e) {
      log("error", "api.reading_exercise_failed", { cause: (e as Error).message });
      return fail(c, 502, "agent_error", "the tutor could not create an exercise");
    }
  });

  routes.post("/api/reading/submit", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return fail(c, 400, "bad_request", "request body must be JSON");
    }
    if (
      !isRecord(body) ||
      typeof body.enrollmentId !== "number" ||
      typeof body.passage !== "string" ||
      !Array.isArray(body.answers) ||
      !body.answers.every((a) => typeof a === "number")
    ) {
      return fail(
        c,
        400,
        "bad_request",
        "enrollmentId (number), passage (string) and answers (number[]) are required",
      );
    }

    // The questions (with the answer key) round-trip from the exercise response; re-validate as
    // untrusted input before scoring (rule 03).
    let questions: ReturnType<typeof parseReadingQuestions>;
    try {
      questions = parseReadingQuestions(body.questions);
    } catch {
      return fail(c, 400, "bad_request", "questions are missing or malformed");
    }

    try {
      const result = submitComprehension(deps.db, {
        enrollmentId: body.enrollmentId,
        skill: "reading",
        passage: body.passage,
        questions,
        answers: body.answers as number[],
      });
      return c.json(result);
    } catch (e) {
      log("error", "api.reading_submit_failed", { cause: (e as Error).message });
      return fail(c, 502, "agent_error", "the tutor could not grade the submission");
    }
  });

  return routes;
}
