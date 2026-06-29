/**
 * Writing-exercise generation (SPEC §8.2 `generate_exercise`). The agent produces a level-appropriate
 * writing prompt using the loaded level file as the sole source of difficulty/scope — never invented
 * from memory. Pure generation: one LLM call, no tools, no persistence.
 */

import type { LLMProvider } from "../llm-adapter/types";

export interface WritingExerciseInput {
  /** Active level file content (e.g. from `loadLevelWindow(...).active.content`). */
  levelContent: string;
  level: string;
  language: string;
  /** Optional error categories to target where natural. */
  weakPoints?: string[];
}

export async function generateWritingExercise(
  provider: LLMProvider,
  input: WritingExerciseInput,
): Promise<string> {
  const target =
    input.weakPoints && input.weakPoints.length > 0
      ? `Target these weak points where natural: ${input.weakPoints.join("; ")}.`
      : "";

  const system = [
    `You are a ${input.language} tutor creating a CEFR ${input.level} writing exercise.`,
    "Use ONLY the provided level file as the source of difficulty, vocabulary/grammar scope, and exercise templates.",
    "Produce a single clear writing task the student can answer in a few sentences.",
    target,
  ]
    .filter(Boolean)
    .join("\n");

  const user = `Level file:\n\n${input.levelContent}\n\nGenerate one writing exercise prompt now.`;

  const res = await provider.chat([
    { role: "system", content: system },
    { role: "user", content: user },
  ]);

  const text = res.content.trim();
  if (!text) throw new Error("LLM returned an empty writing exercise");
  return text;
}
