/**
 * Load curriculum level content for the agent (SPEC §6). The manifest's agent rule is to load only
 * the active level file + one level above/below (placement edge cases), never the whole curriculum —
 * this keeps memory low. The active level is mandatory (fail-closed); neighbors are best-effort
 * context: at a CEFR boundary, or for a level that isn't authored yet, the neighbor is simply omitted.
 */

import { join } from "node:path";
import { type CurriculumManifest, parseManifest } from "./manifest";

export interface LoadedLevel {
  level: string;
  file: string;
  content: string;
}

export interface LevelWindow {
  active: LoadedLevel;
  below?: LoadedLevel;
  above?: LoadedLevel;
}

/** Reject path traversal in untrusted names (language param, community-authored level filenames). */
function assertSafeSegment(label: string, value: string): void {
  if (value.includes("/") || value.includes("\\") || value.includes("..")) {
    throw new Error(`Unsafe curriculum ${label}: '${value}'`);
  }
}

async function readActive(
  dir: string,
  manifest: CurriculumManifest,
  level: string,
): Promise<LoadedLevel> {
  const file = manifest.levelFiles[level];
  if (!file) throw new Error(`Curriculum '${manifest.code}': no file mapped for level '${level}'`);
  assertSafeSegment("level file", file);
  const path = join(dir, file);
  const f = Bun.file(path);
  if (!(await f.exists())) {
    throw new Error(`Curriculum '${manifest.code}': level file not found: ${path}`);
  }
  return { level, file, content: await f.text() };
}

/** Neighbor context: missing mapping or unauthored file → omit (undefined), never throw. */
async function readNeighbor(
  dir: string,
  manifest: CurriculumManifest,
  level: string,
): Promise<LoadedLevel | undefined> {
  const file = manifest.levelFiles[level];
  if (!file) return undefined;
  assertSafeSegment("level file", file);
  const f = Bun.file(join(dir, file));
  if (!(await f.exists())) return undefined;
  return { level, file, content: await f.text() };
}

/** Load + parse `<curriculumDir>/<language>/skill.md`. Fail-closed: missing manifest throws. */
export async function loadManifest(
  curriculumDir: string,
  language: string,
): Promise<CurriculumManifest> {
  assertSafeSegment("language", language);
  const manifestPath = join(curriculumDir, language, "skill.md");
  const manifestFile = Bun.file(manifestPath);
  if (!(await manifestFile.exists())) {
    throw new Error(`Curriculum manifest not found: ${manifestPath}`);
  }
  return parseManifest(await manifestFile.text());
}

/**
 * Load the active level plus one level above and below from `<curriculumDir>/<language>/`.
 * Fail-closed: missing manifest, unknown level, or a missing active level file throws.
 */
export async function loadLevelWindow(
  curriculumDir: string,
  language: string,
  level: string,
): Promise<LevelWindow> {
  const manifest = await loadManifest(curriculumDir, language);
  const langDir = join(curriculumDir, language);

  const i = manifest.levels.indexOf(level);
  if (i === -1) {
    throw new Error(
      `Curriculum '${manifest.code}': unknown level '${level}' (levels: ${manifest.levels.join(", ")})`,
    );
  }

  const window: LevelWindow = { active: await readActive(langDir, manifest, level) };

  const below =
    i > 0 ? await readNeighbor(langDir, manifest, manifest.levels[i - 1] ?? "") : undefined;
  if (below) window.below = below;

  const above =
    i < manifest.levels.length - 1
      ? await readNeighbor(langDir, manifest, manifest.levels[i + 1] ?? "")
      : undefined;
  if (above) window.above = above;

  return window;
}
