/**
 * HTTP surface for the speaking skill (SPEC §12 speaking experience, rule 06). The exercise endpoint
 * generates a prompt and returns it as synthesized audio for playback; the submit endpoint accepts the
 * learner's recorded answer, transcribes it (STT), and grades the transcript with the existing
 * grading pipeline (fluency/accuracy feedback). TTS + STT are injected so the route is testable
 * without the audio binaries, and the upload reuses the shared saveAudioUpload safety policy.
 */

import { rm } from "node:fs/promises";
import type { Context } from "hono";
import { Hono } from "hono";
import { evaluateSubmission } from "../agent/grading";
import type { AgentDeps } from "../agent/runner";
import { generateWritingExercise } from "../agent/writing";
import { loadLevelWindow, loadManifest } from "../curriculum/level";
import { getStudentProfile } from "../db/profile-repo";
import { log } from "../logger";
import { saveAudioUpload, UploadError } from "./audio";
import type { Speak } from "./listening";

/** Transcribe a server-controlled audio file — injected so tests don't need the STT binary. */
export type Transcribe = (audioPath: string) => Promise<string>;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function fail(c: Context, status: 400 | 404 | 413 | 502, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

export function speakingRoutes(
  deps: AgentDeps & { speak: Speak; transcribe: Transcribe; uploadDir: string },
): Hono {
  const routes = new Hono();

  routes.post("/api/speaking/exercise", async (c) => {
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

    const weakPoints = [...new Set(profile.errorPatterns.map((p) => p.category))];

    try {
      const prompt = await generateWritingExercise(deps.provider, {
        levelContent,
        level: profile.currentLevel,
        language: manifest.name,
        weakPoints,
      });
      const audioBytes = await deps.speak(prompt);
      const audio = `data:audio/wav;base64,${Buffer.from(audioBytes).toString("base64")}`;
      return c.json({ prompt, audio });
    } catch (e) {
      log("error", "api.speaking_exercise_failed", { cause: (e as Error).message });
      return fail(c, 502, "agent_error", "the tutor could not create an exercise");
    }
  });

  routes.post("/api/speaking/submit", async (c) => {
    let form: Record<string, string | File>;
    try {
      form = await c.req.parseBody();
    } catch {
      return fail(c, 400, "bad_request", "expected multipart form-data");
    }
    const enrollmentId = Number(form.enrollmentId);
    const prompt = form.prompt;
    if (!Number.isInteger(enrollmentId) || enrollmentId <= 0 || typeof prompt !== "string") {
      return fail(
        c,
        400,
        "bad_request",
        "enrollmentId (number) and prompt (string) fields are required",
      );
    }

    let audioPath: string;
    try {
      audioPath = await saveAudioUpload(form.file, deps.uploadDir);
    } catch (e) {
      if (e instanceof UploadError) return fail(c, e.status, e.code, e.message);
      throw e;
    }

    try {
      const transcript = await deps.transcribe(audioPath);
      if (!transcript) {
        return fail(c, 400, "no_speech", "we couldn't hear any speech — try recording again");
      }
      // Grade the transcript with the existing pipeline (schema-validates untrusted LLM JSON, persists).
      const feedback = await evaluateSubmission(
        { provider: deps.provider, db: deps.db },
        { enrollmentId, skill: "speaking", prompt, response: transcript },
      );
      return c.json({ transcript, feedback });
    } catch (e) {
      log("error", "api.speaking_submit_failed", { cause: (e as Error).message });
      return fail(c, 502, "agent_error", "the tutor could not grade the submission");
    } finally {
      await rm(audioPath, { force: true });
    }
  });

  return routes;
}
