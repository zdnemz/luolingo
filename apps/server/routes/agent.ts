/**
 * HTTP surface for the tutor agent (SPEC §5 thin server, rule 06). Exposes the agent core over Hono.
 * Request bodies are validated before use; errors use a consistent `{error:{code,message}}` shape and
 * never leak provider/internal detail to the client (the real cause is logged server-side, redacted).
 */

import type { Context } from "hono";
import { Hono } from "hono";
import { runPlacement } from "../agent/placement";
import { type AgentDeps, runAgentTurn } from "../agent/runner";
import { loadManifest } from "../curriculum/level";
import { createEnrollment } from "../db/enrollment-repo";
import { log } from "../logger";

/** Hard ceiling on tool-loop iterations a client may request (cost guard, rule 06). */
const MAX_ITERATIONS_CAP = 20;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function fail(c: Context, status: 400 | 404 | 502, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

export function agentRoutes(deps: AgentDeps): Hono {
  const routes = new Hono();

  routes.post("/api/enrollments", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return fail(c, 400, "bad_request", "request body must be JSON");
    }
    if (!isRecord(body) || typeof body.language !== "string") {
      return fail(c, 400, "bad_request", "language (string) is required");
    }
    // Resolve the curriculum to seed the language code/name + starting level.
    let manifest: Awaited<ReturnType<typeof loadManifest>>;
    try {
      manifest = await loadManifest(deps.curriculumDir, body.language);
    } catch {
      return fail(c, 404, "unknown_language", `no curriculum for language '${body.language}'`);
    }
    const created = createEnrollment(deps.db, {
      languageCode: manifest.code,
      languageName: manifest.name,
      level: manifest.levels[0] ?? "a1",
    });
    return c.json({ ...created, language: body.language });
  });

  routes.post("/api/turn", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return fail(c, 400, "bad_request", "request body must be JSON");
    }
    if (
      !isRecord(body) ||
      typeof body.enrollmentId !== "number" ||
      typeof body.language !== "string" ||
      typeof body.message !== "string"
    ) {
      return fail(
        c,
        400,
        "bad_request",
        "enrollmentId (number), language and message (strings) are required",
      );
    }
    const maxIterations =
      typeof body.maxIterations === "number"
        ? Math.min(body.maxIterations, MAX_ITERATIONS_CAP)
        : undefined;

    try {
      const result = await runAgentTurn(deps, {
        enrollmentId: body.enrollmentId,
        language: body.language,
        userMessage: body.message,
        maxIterations,
      });
      return c.json(result);
    } catch (e) {
      log("error", "api.turn_failed", { cause: (e as Error).message });
      return fail(c, 502, "agent_error", "the tutor could not complete the request");
    }
  });

  routes.post("/api/placement", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return fail(c, 400, "bad_request", "request body must be JSON");
    }
    if (
      !isRecord(body) ||
      typeof body.enrollmentId !== "number" ||
      typeof body.language !== "string" ||
      typeof body.transcript !== "string"
    ) {
      return fail(
        c,
        400,
        "bad_request",
        "enrollmentId (number), language and transcript (strings) are required",
      );
    }

    try {
      const result = await runPlacement(deps, {
        enrollmentId: body.enrollmentId,
        language: body.language,
        transcript: body.transcript,
      });
      return c.json(result);
    } catch (e) {
      log("error", "api.placement_failed", { cause: (e as Error).message });
      return fail(c, 502, "agent_error", "placement could not be completed");
    }
  });

  return routes;
}
