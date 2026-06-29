import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Settings } from "../config/settings";
import { AnthropicProvider } from "./anthropic";
import { GeminiProvider } from "./gemini";
import { OpenAICompatibleProvider } from "./openai-compatible";
import { createProvider } from "./provider-factory";

function settings(over: Partial<Settings>): Settings {
  return {
    llmProvider: "openai",
    llmApiKey: "k",
    llmModel: "m",
    dbPath: ":memory:",
    port: 3000,
    ...over,
  };
}

let captured: string[] = [];
const realFetch = globalThis.fetch;
beforeEach(() => {
  captured = [];
  globalThis.fetch = ((url: string | URL | Request) => {
    captured.push(String(url));
    return Promise.resolve(
      new Response(
        JSON.stringify({ choices: [{ message: { content: "x" }, finish_reason: "stop" }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      ),
    );
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("createProvider", () => {
  test("anthropic and gemini map to their adapters", () => {
    expect(createProvider(settings({ llmProvider: "anthropic" }))).toBeInstanceOf(
      AnthropicProvider,
    );
    expect(createProvider(settings({ llmProvider: "gemini" }))).toBeInstanceOf(GeminiProvider);
  });

  test("openai uses the OpenAI default base URL", async () => {
    const p = createProvider(settings({ llmProvider: "openai", llmModel: "gpt-4o" }));
    expect(p).toBeInstanceOf(OpenAICompatibleProvider);
    await p.chat([{ role: "user", content: "hi" }]);
    expect(captured[0]).toBe("https://api.openai.com/v1/chat/completions");
  });

  test("openai-compatible uses the configured base URL", async () => {
    const p = createProvider(
      settings({ llmProvider: "openai-compatible", llmBaseUrl: "https://openrouter.ai/api/v1" }),
    );
    await p.chat([{ role: "user", content: "hi" }]);
    expect(captured[0]).toBe("https://openrouter.ai/api/v1/chat/completions");
  });

  test("openai-compatible without a base URL throws", () => {
    expect(() => createProvider(settings({ llmProvider: "openai-compatible" }))).toThrow(/base/i);
  });
});
