/**
 * Progression logic (SPEC §8.3): rolling per-skill average + promotion that requires ALL FOUR skill
 * thresholds met simultaneously — so a learner who writes well but can't listen is not promoted.
 * Thresholds come from the active level file's `promotion_criteria` (parsed by the curriculum module).
 * The qualitative "no critical grammar gap" gate is judged conversationally by the agent, not here.
 */

import type { PromotionCriteria } from "../curriculum/validator";
import { SKILLS, type Skill } from "../db/schema";

/** Default rolling window — curriculum criteria are phrased as "last 5 graded submissions, avg". */
export const DEFAULT_WINDOW = 5;

/** Average of the most recent `window` scores; `undefined` when there are no graded items yet. */
export function rollingAverage(scores: number[], window = DEFAULT_WINDOW): number | undefined {
  if (scores.length === 0) return undefined;
  const recent = scores.slice(-window);
  return recent.reduce((sum, s) => sum + s, 0) / recent.length;
}

export interface SkillReadiness {
  skill: Skill;
  average?: number;
  threshold?: number;
  met: boolean;
}

export interface PromotionDecision {
  promotable: boolean;
  perSkill: SkillReadiness[];
}

/**
 * Decide promotion readiness from recent graded scores per skill against a level's criteria.
 * A skill is met only when it has both a threshold and a rolling average that reaches it; promotion
 * needs every skill met (fail-closed — a missing threshold or unscored skill blocks promotion).
 */
export function evaluatePromotion(
  scoresBySkill: Partial<Record<Skill, number[]>>,
  criteria: PromotionCriteria,
  window = DEFAULT_WINDOW,
): PromotionDecision {
  const perSkill: SkillReadiness[] = SKILLS.map((skill) => {
    const average = rollingAverage(scoresBySkill[skill] ?? [], window);
    const threshold = criteria.thresholds[skill];
    const met = threshold !== undefined && average !== undefined && average >= threshold;
    const readiness: SkillReadiness = { skill, met };
    if (average !== undefined) readiness.average = average;
    if (threshold !== undefined) readiness.threshold = threshold;
    return readiness;
  });
  return { promotable: perSkill.every((s) => s.met), perSkill };
}
