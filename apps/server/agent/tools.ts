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
import { upsertErrorPattern } from "../db/error-pattern-repo";
import { applyLevelChange } from "../db/level-change-repo";
import { getStudentProfile } from "../db/profile-repo";
import { LEVELS, SKILLS, type Skill } from "../db/schema";
import { logSkillScore } from "../db/skill-score-repo";
import type { ToolHandler } from "../llm-adapter/tool-loop";
import type { LLMProvider, ToolDef } from "../llm-adapter/types";
import { evaluateSubmission } from "./grading";

export interface ToolContext {
  db: Db;
  curriculumDir: string;
  language: string;
  enrollmentId: number;
  provider: LLMProvider;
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

function requireSkill(args: unknown): Skill {
  if (
    !isRecord(args) ||
    typeof args.skill !== "string" ||
    !(SKILLS as readonly string[]).includes(args.skill)
  ) {
    throw new Error("tool: 'skill' must be one of writing|speaking|listening|reading");
  }
  return args.skill as Skill;
}

/** Action tools: persist scores/error patterns, grade a submission, change level. */
export function actionTools(ctx: ToolContext): ToolSet {
  const defs: ToolDef[] = [
    {
      name: "log_skill_score",
      description: "Persist a graded score (0-100) for a skill.",
      parameters: {
        type: "object",
        properties: {
          skill: { type: "string", enum: [...SKILLS] },
          score: { type: "number", minimum: 0, maximum: 100 },
        },
        required: ["skill", "score"],
        additionalProperties: false,
      },
    },
    {
      name: "log_error_pattern",
      description: "Record a recurring mistake by category, with an optional example of the error.",
      parameters: {
        type: "object",
        properties: { category: { type: "string" }, example: { type: "string" } },
        required: ["category"],
        additionalProperties: false,
      },
    },
    {
      name: "evaluate_submission",
      description:
        "Grade a student's response to a prompt and persist the result; returns structured feedback.",
      parameters: {
        type: "object",
        properties: {
          skill: { type: "string", enum: [...SKILLS] },
          prompt: { type: "string" },
          response: { type: "string" },
        },
        required: ["skill", "prompt", "response"],
        additionalProperties: false,
      },
    },
    {
      name: "propose_level_change",
      description:
        "Change the learner's level (promotion or soft demotion) with a reason. Only promote when the level's promotion_criteria are met.",
      parameters: {
        type: "object",
        properties: {
          new_level: { type: "string", enum: [...LEVELS] },
          reason: { type: "string" },
        },
        required: ["new_level"],
        additionalProperties: false,
      },
    },
  ];

  const handlers: Record<string, ToolHandler> = {
    log_skill_score: (args) => {
      const skill = requireSkill(args);
      const score = (args as Record<string, unknown>).score;
      if (typeof score !== "number") throw new Error("log_skill_score: 'score' must be a number");
      logSkillScore(ctx.db, { enrollmentId: ctx.enrollmentId, skill, score: Math.round(score) });
      return `logged ${skill} score ${Math.round(score)}`;
    },
    log_error_pattern: (args) => {
      if (!isRecord(args) || typeof args.category !== "string") {
        throw new Error("log_error_pattern requires a 'category' string");
      }
      const example = typeof args.example === "string" ? args.example : undefined;
      upsertErrorPattern(ctx.db, {
        enrollmentId: ctx.enrollmentId,
        category: args.category,
        example,
      });
      return `logged error pattern '${args.category}'`;
    },
    evaluate_submission: async (args) => {
      const skill = requireSkill(args);
      const a = args as Record<string, unknown>;
      if (typeof a.prompt !== "string" || typeof a.response !== "string") {
        throw new Error("evaluate_submission requires 'prompt' and 'response' strings");
      }
      const feedback = await evaluateSubmission(
        { provider: ctx.provider, db: ctx.db },
        { enrollmentId: ctx.enrollmentId, skill, prompt: a.prompt, response: a.response },
      );
      return JSON.stringify(feedback);
    },
    propose_level_change: (args) => {
      if (!isRecord(args) || typeof args.new_level !== "string") {
        throw new Error("propose_level_change requires a 'new_level' string");
      }
      if (!(LEVELS as readonly string[]).includes(args.new_level)) {
        throw new Error(`propose_level_change: invalid level '${args.new_level}'`);
      }
      const reason = typeof args.reason === "string" ? args.reason : undefined;
      applyLevelChange(ctx.db, { enrollmentId: ctx.enrollmentId, toLevel: args.new_level, reason });
      return `level changed to ${args.new_level}`;
    },
  };

  return { defs, handlers };
}

/** The full agent tool set: read + action tools combined. */
export function agentTools(ctx: ToolContext): ToolSet {
  const read = readTools(ctx);
  const action = actionTools(ctx);
  return {
    defs: [...read.defs, ...action.defs],
    handlers: { ...read.handlers, ...action.handlers },
  };
}
