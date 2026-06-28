import { describe, expect, test } from "bun:test";
import { loadSettings, redactedSummary } from "./settings";

const base = {
  LLM_PROVIDER: "openai",
  LLM_API_KEY: "test-key",
  LLM_MODEL: "gpt-test",
};

describe("loadSettings", () => {
  test("loads valid config with defaults", () => {
    const s = loadSettings(base);
    expect(s.llmProvider).toBe("openai");
    expect(s.llmModel).toBe("gpt-test");
    expect(s.port).toBe(3000);
    expect(s.dbPath).toBe("./data/lingolevel.sqlite");
  });

  test("throws listing missing required vars", () => {
    expect(() => loadSettings({})).toThrow(/LLM_PROVIDER/);
  });

  test("rejects an unknown provider", () => {
    expect(() => loadSettings({ ...base, LLM_PROVIDER: "bogus" })).toThrow(/LLM_PROVIDER/);
  });

  test("requires base url for openai-compatible", () => {
    expect(() => loadSettings({ ...base, LLM_PROVIDER: "openai-compatible" })).toThrow(
      /LLM_BASE_URL/,
    );
  });

  test("rejects a non-positive port", () => {
    expect(() => loadSettings({ ...base, PORT: "0" })).toThrow(/PORT/);
  });
});

describe("redactedSummary", () => {
  test("never exposes the api key", () => {
    const summary = redactedSummary(loadSettings(base));
    expect(JSON.stringify(summary)).not.toContain("test-key");
  });
});
