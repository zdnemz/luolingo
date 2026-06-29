/**
 * HTTP surface for the listening skill (SPEC §12 listening experience, rule 06). Reuses the reading
 * comprehension engine (generateReadingExercise + submitComprehension) but delivers the passage as
 * synthesized audio: the learner listens instead of reads, then answers the same multiple-choice
 * comprehension questions. TTS is injected (`speak`) so the route is testable without the binary and
 * the audio is returned as a base64 data URI (no separate static-file route needed for the MVP).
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

/** Synthesize passage text to WAV bytes — injected so tests don't need the TTS binary. */
export type Speak = (text: string) => Promise<Uint8Array>;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function fail(c: Context, status: 400 | 404 | 502, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

export function listeningRoutes(deps: AgentDeps & { speak: Speak }): Hono {
  const routes = new Hono();

  routes.post("/api/listening/exercise", async (c) => {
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
        kind: "listening",
      });
      const audioBytes = await deps.speak(exercise.passage);
      const audio = `data:audio/wav;base64,${Buffer.from(audioBytes).toString("base64")}`;
      // passage is returned for the submit round-trip; the client keeps it hidden until after answering.
      return c.json({ audio, passage: exercise.passage, questions: exercise.questions });
    } catch (e) {
      log("error", "api.listening_exercise_failed", { cause: (e as Error).message });
      return fail(c, 502, "agent_error", "the tutor could not create an exercise");
    }
  });

  routes.post("/api/listening/submit", async (c) => {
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

    let questions: ReturnType<typeof parseReadingQuestions>;
    try {
      questions = parseReadingQuestions(body.questions);
    } catch {
      return fail(c, 400, "bad_request", "questions are missing or malformed");
    }

    try {
      const result = submitComprehension(deps.db, {
        enrollmentId: body.enrollmentId,
        skill: "listening",
        passage: body.passage,
        questions,
        answers: body.answers as number[],
      });
      return c.json(result);
    } catch (e) {
      log("error", "api.listening_submit_failed", { cause: (e as Error).message });
      return fail(c, 502, "agent_error", "the tutor could not grade the submission");
    }
  });

  return routes;
}
