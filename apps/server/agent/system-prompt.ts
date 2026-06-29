/**
 * Build the tutor agent's system prompt from the learner's profile (SPEC §8.1). Pure string assembly:
 * the caller fetches the profile (level, top error patterns, recent skill scores) and this turns it
 * into the prompt. Curriculum content is never embedded here — the agent loads it via tools at runtime.
 */

import { SKILLS, type Skill } from "../db/schema";

export interface ErrorPatternSummary {
  category: string;
  example?: string;
}

export interface SkillScoreSummary {
  skill: Skill;
  score: number;
}

export interface PromptProfile {
  language: string;
  level: string;
  /** Most-frequent/recent error patterns; only the top 3 are used. */
  errorPatterns: ErrorPatternSummary[];
  /** Recent per-skill scores (rolling average). Missing skills render as `n/a`. */
  skillScores: SkillScoreSummary[];
}

function formatErrorPatterns(patterns: ErrorPatternSummary[]): string {
  const top = patterns.slice(0, 3);
  if (top.length === 0) return "none recorded yet";
  return top.map((p) => (p.example ? `${p.category} (e.g. ${p.example})` : p.category)).join("; ");
}

function formatSkillScores(scores: SkillScoreSummary[]): string {
  const bySkill = new Map<Skill, number>(scores.map((s) => [s.skill, s.score]));
  return SKILLS.map((skill) => `${skill} ${bySkill.has(skill) ? bySkill.get(skill) : "n/a"}`).join(
    ", ",
  );
}

export function buildSystemPrompt(profile: PromptProfile): string {
  return [
    `You are a patient, encouraging language tutor for ${profile.language}.`,
    `Student's current level: ${profile.level}.`,
    `Known weak points: ${formatErrorPatterns(profile.errorPatterns)}.`,
    `Recent skill scores: ${formatSkillScores(profile.skillScores)}.`,
    "",
    "Rules:",
    "- Load curriculum files via tools, never invent level content from memory.",
    "- Generate exercises that target the student's weak points when possible.",
    "- After each submission, grade it and log the result via tools.",
    "- Only call propose_level_change when the level's promotion_criteria are met (all four skills).",
  ].join("\n");
}
