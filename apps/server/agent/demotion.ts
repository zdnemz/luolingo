/**
 * Soft-demotion detection (SPEC §8.3). Demotion is never automatic: if a skill's recent scores drop
 * sharply and stay down across several graded items, this returns a *signal* the agent can surface
 * conversationally ("want to review B1 grammar first?"). It never changes the learner's level itself.
 */

import { SKILLS, type Skill } from "../db/schema";

export interface DemotionOptions {
  /** Items per comparison window; needs `2 * window` scores to compare recent vs prior. Default 3. */
  window?: number;
  /** Minimum drop (prior avg − recent avg) to count as sharp. Default 15. */
  dropThreshold?: number;
}

export interface SkillDrop {
  skill: Skill;
  recentAverage: number;
  priorAverage: number;
  drop: number;
}

export interface DemotionSignal {
  suggest: boolean;
  drops: SkillDrop[];
}

function mean(scores: number[]): number {
  return scores.reduce((sum, s) => sum + s, 0) / scores.length;
}

/**
 * Flag skills whose recent rolling average dropped sharply versus the immediately prior window.
 * Requires `2 * window` graded items per skill (a baseline plus a sustained recent window) so a
 * single bad day doesn't trigger it.
 */
export function detectSoftDemotion(
  scoresBySkill: Partial<Record<Skill, number[]>>,
  options?: DemotionOptions,
): DemotionSignal {
  const window = options?.window ?? 3;
  const dropThreshold = options?.dropThreshold ?? 15;

  const drops: SkillDrop[] = [];
  for (const skill of SKILLS) {
    const scores = scoresBySkill[skill] ?? [];
    if (scores.length < window * 2) continue;
    const recentAverage = mean(scores.slice(-window));
    const priorAverage = mean(scores.slice(-window * 2, -window));
    const drop = priorAverage - recentAverage;
    if (drop >= dropThreshold) drops.push({ skill, recentAverage, priorAverage, drop });
  }

  return { suggest: drops.length > 0, drops };
}
