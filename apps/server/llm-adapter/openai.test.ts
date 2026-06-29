import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createOpenAIProvider } from "./openai";

let captured: { url: string }[] = [];
const realFetch = globalThis.fetch;

beforeEach(() => {
  captured = [];
  globalThis.fetch = ((url: string | URL | Request) => {
    captured.push({ url: String(url) });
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

describe("createOpenAIProvider", () => {
  test("defaults to the OpenAI base URL", async () => {
    const provider = createOpenAIProvider({ apiKey: "sk-x", model: "gpt-4o" });
    await provider.chat([{ role: "user", content: "hi" }]);
    expect(captured[0]?.url).toBe("https://api.openai.com/v1/chat/completions");
  });

  test("allows a base URL override (e.g. Azure/proxy)", async () => {
    const provider = createOpenAIProvider({
      apiKey: "sk-x",
      model: "gpt-4o",
      baseUrl: "https://my-azure/v1",
    });
    await provider.chat([{ role: "user", content: "hi" }]);
    expect(captured[0]?.url).toBe("https://my-azure/v1/chat/completions");
  });
});
