/**
 * Validate curriculum data shape (SPEC §6), fail-closed. Functions return a list of human-readable
 * errors; an empty list means valid. Consumers (startup, agent wiring, contribution CI) treat a
 * non-empty list as fatal — malformed curriculum must never reach the learner.
 *
 * Covers level-file shape + promotion criteria (TASK-03.01.01.03) and manifest completeness
 * (deferred here by the manifest parser, TASK-03.01.01.01).
 */

import { SKILLS, type Skill } from "../db/schema";
import type { CurriculumManifest } from "./manifest";

export interface PromotionCriteria {
  thresholds: Partial<Record<Skill, number>>;
  notes: string[];
}

/** Split markdown into `## ` sections: lowercased heading -> trimmed body. */
function sectionMap(content: string): Map<string, string> {
  const map = new Map<string, string>();
  let heading: string | null = null;
  let buf: string[] = [];
  const flush = () => {
    if (heading !== null) map.set(heading, buf.join("\n").trim());
  };
  for (const line of content.split(/\r?\n/)) {
    const h = line.match(/^##\s+(.+?)\s*$/);
    if (h) {
      flush();
      heading = (h[1] ?? "").toLowerCase();
      buf = [];
    } else {
      buf.push(line);
    }
  }
  flush();
  return map;
}

/** Parse `<skill>_score >= N` lines from the promotion-criteria body; other lines become notes. */
export function parsePromotionCriteria(body: string): PromotionCriteria {
  const thresholds: Partial<Record<Skill, number>> = {};
  const notes: string[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.replace(/^[-*]\s*/, "").trim();
    if (!line) continue;
    const m = line.match(/^(writing|speaking|listening|reading)_score\s*>=\s*(\d+)/i);
    if (m) thresholds[m[1]?.toLowerCase() as Skill] = Number(m[2]);
    else notes.push(line);
  }
  return { thresholds, notes };
}

/** Pull the parsed promotion criteria out of a full level file (empty thresholds if absent). */
export function extractPromotionCriteria(levelFileContent: string): PromotionCriteria {
  for (const [heading, body] of sectionMap(levelFileContent)) {
    if (/promotion criteria/.test(heading)) return parsePromotionCriteria(body);
  }
  return { thresholds: {}, notes: [] };
}

const REQUIRED_SECTIONS: { label: string; test: RegExp }[] = [
  { label: "Can-do statements", test: /can-?do/ },
  { label: "Grammar scope", test: /grammar/ },
  { label: "Vocabulary scope", test: /vocab/ },
  { label: "Exercise templates", test: /exercise template/ },
  { label: "Promotion criteria", test: /promotion criteria/ },
];

/** Validate one level file's structure + that its promotion criteria are parseable. */
export function validateLevelFile(content: string): string[] {
  const errors: string[] = [];
  const sections = sectionMap(content);
  const headings = [...sections.keys()];
  const find = (re: RegExp) => headings.find((h) => re.test(h));

  for (const { label, test } of REQUIRED_SECTIONS) {
    if (!find(test)) errors.push(`missing section: ${label}`);
  }

  const exHeading = find(/exercise template/);
  if (exHeading) {
    const body = sections.get(exHeading) ?? "";
    for (const s of SKILLS) {
      if (!new RegExp(`\\b${s}\\b`, "i").test(body)) {
        errors.push(`exercise templates missing skill: ${s}`);
      }
    }
  }

  const promoHeading = find(/promotion criteria/);
  if (promoHeading) {
    const { thresholds } = parsePromotionCriteria(sections.get(promoHeading) ?? "");
    for (const s of SKILLS) {
      const v = thresholds[s];
      if (v === undefined) errors.push(`promotion criteria missing threshold: ${s}`);
      else if (v < 0 || v > 100)
        errors.push(`promotion threshold out of range (0..100): ${s}=${v}`);
    }
  }

  return errors;
}

/** Validate manifest completeness: every level maps to a file and no orphan mappings exist. */
export function validateManifest(manifest: CurriculumManifest): string[] {
  const errors: string[] = [];
  for (const level of manifest.levels) {
    if (!manifest.levelFiles[level]) errors.push(`level '${level}' has no entry in level_files`);
  }
  for (const level of Object.keys(manifest.levelFiles)) {
    if (!manifest.levels.includes(level)) {
      errors.push(`level_files entry '${level}' is not in levels`);
    }
  }
  return errors;
}
