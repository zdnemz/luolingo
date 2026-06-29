/**
 * Read-only progress surface for the session shell (SPEC §12.2–12.3, rule 06). Exposes the existing
 * getStudentProfile read — current level, recent per-skill scores, top error patterns — so the home
 * screen can show a check-in and end-of-session recap. Bounded read (the repo caps rows). No writes.
 */

import type { Context } from "hono";
import { Hono } from "hono";
import type { Db } from "../db/client";
import { getStudentProfile } from "../db/profile-repo";
import { log } from "../logger";

function fail(c: Context, status: 400 | 404 | 502, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

export function progressRoutes(deps: { db: Db }): Hono {
  const routes = new Hono();

  routes.get("/api/progress", (c) => {
    const raw = c.req.query("enrollmentId");
    const enrollmentId = Number(raw);
    if (!raw || !Number.isInteger(enrollmentId) || enrollmentId <= 0) {
      return fail(c, 400, "bad_request", "enrollmentId (positive integer) query param is required");
    }

    try {
      const profile = getStudentProfile(deps.db, enrollmentId);
      return c.json({
        currentLevel: profile.currentLevel,
        scoresBySkill: profile.scoresBySkill,
        errorPatterns: profile.errorPatterns,
      });
    } catch (e) {
      // getStudentProfile throws only for an unknown enrollment; anything else is unexpected.
      if ((e as Error).message.startsWith("Unknown enrollment")) {
        return fail(c, 404, "unknown_enrollment", `no enrollment '${enrollmentId}'`);
      }
      log("error", "api.progress_failed", { cause: (e as Error).message });
      return fail(c, 502, "read_error", "could not load your progress");
    }
  });

  return routes;
}
