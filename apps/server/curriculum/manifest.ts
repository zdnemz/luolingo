/**
 * Parse a curriculum `skill.md` manifest (SPEC §6). The format is small and fixed, so this is a
 * line-based hand-roll (no YAML dependency): a `# Language: X` title, `code:`/`levels:` keys, a
 * `level_files:` block of `<level>: <file>` lines, and an `## Agent Instructions` section.
 * Deeper validation (every level has a file, etc.) lives in the validator (TASK-03.01.01.03).
 */

export interface CurriculumManifest {
  code: string;
  name: string;
  levels: string[];
  levelFiles: Record<string, string>;
  agentInstructions: string;
}

export function parseManifest(source: string): CurriculumManifest {
  let name = "";
  let code = "";
  let levels: string[] = [];
  const levelFiles: Record<string, string> = {};
  const agentLines: string[] = [];

  let inLevelFiles = false;
  let inAgentInstructions = false;

  for (const raw of source.split(/\r?\n/)) {
    const trimmed = raw.trim();

    if (inAgentInstructions) {
      if (/^##\s+/.test(trimmed) && !/agent instructions/i.test(trimmed)) {
        inAgentInstructions = false; // a different section ends the block
      } else {
        agentLines.push(raw);
        continue;
      }
    }

    const nameMatch = trimmed.match(/^#\s*Language:\s*(.+)$/i);
    if (nameMatch) {
      name = (nameMatch[1] ?? "").trim();
      inLevelFiles = false;
      continue;
    }

    if (/^##\s+Agent Instructions\b/i.test(trimmed)) {
      inAgentInstructions = true;
      inLevelFiles = false;
      continue;
    }

    const codeMatch = trimmed.match(/^code:\s*(.+)$/i);
    if (codeMatch) {
      code = (codeMatch[1] ?? "").trim();
      inLevelFiles = false;
      continue;
    }

    const levelsMatch = trimmed.match(/^levels:\s*\[(.*)\]$/i);
    if (levelsMatch) {
      levels = (levelsMatch[1] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      inLevelFiles = false;
      continue;
    }

    if (/^level_files:\s*$/i.test(trimmed)) {
      inLevelFiles = true;
      continue;
    }

    if (inLevelFiles) {
      if (trimmed === "") continue;
      const kv = trimmed.match(/^([a-z0-9]+):\s*(.+)$/i);
      if (kv) {
        levelFiles[(kv[1] ?? "").trim()] = (kv[2] ?? "").trim();
        continue;
      }
      inLevelFiles = false; // a non key:value line ends the block
    }
  }

  const errors: string[] = [];
  if (!code) errors.push("missing 'code'");
  if (levels.length === 0) errors.push("missing 'levels'");
  if (errors.length > 0) {
    throw new Error(`Invalid curriculum manifest: ${errors.join(", ")}`);
  }

  return { code, name, levels, levelFiles, agentInstructions: agentLines.join("\n").trim() };
}
