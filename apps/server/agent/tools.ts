/**
 * Agent tool definitions + handlers (SPEC §8.2). Tools are the only way the agent reaches curriculum
 * and learner data. This file holds the read tools; action tools (log/evaluate/propose) come next.
 *
 * Session-scoped binding: the learner's `enrollmentId` and `language` live in the context, NOT in
 * model-supplied arguments — the model can't point a tool at another learner or language (avoids an
 * IDOR-style read). The model only chooses a `level` for `load_level_file`.
 */

import { loadLevelWindow, loadManifest } from "../curriculum/level";
import type { Db } from "../db/client";
import { getStudentProfile } from "../db/profile-repo";
import { LEVELS } from "../db/schema";
import type { ToolHandler } from "../llm-adapter/tool-loop";
import type { ToolDef } from "../llm-adapter/types";

export interface ToolContext {
  db: Db;
  curriculumDir: string;
  language: string;
  enrollmentId: number;
}

export interface ToolSet {
  defs: ToolDef[];
  handlers: Record<string, ToolHandler>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** Read-only tools: curriculum manifest, a level window, and the learner profile. */
export function readTools(ctx: ToolContext): ToolSet {
  const defs: ToolDef[] = [
    {
      name: "get_curriculum_manifest",
      description:
        "Get the curriculum manifest (code, levels, agent instructions) for the language.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
    {
      name: "load_level_file",
      description:
        "Load a level's content plus one level above/below. Use the active level's content as the source for exercises and grading; never invent level content.",
      parameters: {
        type: "object",
        properties: { level: { type: "string", enum: [...LEVELS] } },
        required: ["level"],
        additionalProperties: false,
      },
    },
    {
      name: "get_student_profile",
      description:
        "Get the learner's current level, recent per-skill scores, and top error patterns.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  ];

  const handlers: Record<string, ToolHandler> = {
    get_curriculum_manifest: async () => {
      return JSON.stringify(await loadManifest(ctx.curriculumDir, ctx.language));
    },
    load_level_file: async (args) => {
      if (!isRecord(args) || typeof args.level !== "string") {
        throw new Error("load_level_file requires a 'level' string");
      }
      if (!(LEVELS as readonly string[]).includes(args.level)) {
        throw new Error(`load_level_file: invalid level '${args.level}'`);
      }
      return JSON.stringify(await loadLevelWindow(ctx.curriculumDir, ctx.language, args.level));
    },
    get_student_profile: () => {
      return JSON.stringify(getStudentProfile(ctx.db, ctx.enrollmentId));
    },
  };

  return { defs, handlers };
}
