import { describe, expect, test } from "bun:test";
import type { LLMProvider, Message } from "../llm-adapter/types";
import { generateWritingExercise } from "./writing";

function provider(content: string): { provider: LLMProvider; calls: Message[][] } {
  const calls: Message[][] = [];
  return {
    calls,
    provider: {
      async chat(messages) {
        calls.push(messages);
        return { content, finishReason: "stop" };
      },
    },
  };
}

const INPUT = {
  levelContent: "# CEFR B1\n## Exercise templates\nwriting: short opinion essay",
  level: "b1",
  language: "English",
};

describe("generateWritingExercise", () => {
  test("returns the trimmed generated prompt", async () => {
    const { provider: p } = provider("  Write about a memorable trip.  ");
    expect(await generateWritingExercise(p, INPUT)).toBe("Write about a memorable trip.");
  });

  test("grounds the request in the level file and CEFR level", async () => {
    const { provider: p, calls } = provider("ok");
    await generateWritingExercise(p, INPUT);
    const [system, user] = calls[0] as Message[];
    expect(system?.content).toContain("CEFR b1");
    expect(system?.content).toContain("Use ONLY the provided level file");
    expect(user?.content).toContain("short opinion essay");
  });

  test("includes weak points when provided", async () => {
    const { provider: p, calls } = provider("ok");
    await generateWritingExercise(p, { ...INPUT, weakPoints: ["article omission", "tense"] });
    expect(calls[0]?.[0]?.content).toContain("article omission; tense");
  });

  test("throws on empty LLM output", async () => {
    const { provider: p } = provider("   ");
    expect(generateWritingExercise(p, INPUT)).rejects.toThrow(/empty writing exercise/);
  });
});
