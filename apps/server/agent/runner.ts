/**
 * Agent runner (SPEC §8). Assembles a turn: load the learner profile, build the system prompt, expose
 * the agent tools, and drive the bounded tool-call loop to a final reply. The iteration cap (rule 06)
 * comes from the loop; tools are the only side-effect path.
 */

import { loadManifest } from "../curriculum/level";
import type { Db } from "../db/client";
import { getStudentProfile } from "../db/profile-repo";
import { runToolLoop } from "../llm-adapter/tool-loop";
import type { LLMProvider, TokenUsage } from "../llm-adapter/types";
import { rollingAverage } from "./promotion";
import { buildSystemPrompt, type SkillScoreSummary } from "./system-prompt";
import { agentTools, type ToolContext } from "./tools";

export interface AgentDeps {
  provider: LLMProvider;
  db: Db;
  curriculumDir: string;
}

export interface AgentTurnInput {
  enrollmentId: number;
  /** Curriculum directory name for the enrollment's language (e.g. "english"). */
  language: string;
  userMessage: string;
  maxIterations?: number;
}

export interface AgentTurnResult {
  content: string;
  iterations: number;
  usage?: TokenUsage;
}

export async function runAgentTurn(
  deps: AgentDeps,
  input: AgentTurnInput,
): Promise<AgentTurnResult> {
  const ctx: ToolContext = {
    db: deps.db,
    curriculumDir: deps.curriculumDir,
    language: input.language,
    enrollmentId: input.enrollmentId,
    provider: deps.provider,
  };

  const { defs, handlers } = agentTools(ctx);

  // Snapshot the profile for the prompt; the agent can refresh it mid-turn via get_student_profile.
  const manifest = await loadManifest(deps.curriculumDir, input.language);
  const profile = getStudentProfile(deps.db, input.enrollmentId);

  const skillScores: SkillScoreSummary[] = [];
  for (const [skill, scores] of Object.entries(profile.scoresBySkill)) {
    const avg = rollingAverage(scores);
    if (avg !== undefined)
      skillScores.push({ skill: skill as SkillScoreSummary["skill"], score: Math.round(avg) });
  }

  const system = buildSystemPrompt({
    language: manifest.name,
    level: profile.currentLevel,
    errorPatterns: profile.errorPatterns.map((p) => ({ category: p.category, example: p.example })),
    skillScores,
  });

  const result = await runToolLoop(
    deps.provider,
    [
      { role: "system", content: system },
      { role: "user", content: input.userMessage },
    ],
    defs,
    handlers,
    { maxIterations: input.maxIterations },
  );

  return { content: result.content, iterations: result.iterations, usage: result.usage };
}
