import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { OpenAICompatibleProvider } from "./openai-compatible";

const CONFIG = { apiKey: "sk-test-123", baseUrl: "https://api.test/v1", model: "gpt-x" };

let captured: { url: string; init: RequestInit }[] = [];
let nextResponse: () => Response;
const realFetch = globalThis.fetch;

function mockFetch() {
  captured = [];
  globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
    captured.push({ url: String(url), init: init ?? {} });
    return Promise.resolve(nextResponse());
  }) as unknown as typeof fetch;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(mockFetch);
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("OpenAICompatibleProvider", () => {
  test("rejects incomplete config", () => {
    expect(() => new OpenAICompatibleProvider({ ...CONFIG, apiKey: "" })).toThrow(/apiKey/);
    expect(() => new OpenAICompatibleProvider({ ...CONFIG, baseUrl: "" })).toThrow(/baseUrl/);
    expect(() => new OpenAICompatibleProvider({ ...CONFIG, model: "" })).toThrow(/model/);
  });

  test("sends a well-formed request and parses content + usage", async () => {
    nextResponse = () =>
      jsonResponse({
        choices: [{ message: { content: "hello" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
      });

    const provider = new OpenAICompatibleProvider(CONFIG);
    const res = await provider.chat([{ role: "user", content: "hi" }]);

    expect(res.content).toBe("hello");
    expect(res.finishReason).toBe("stop");
    expect(res.usage?.totalTokens).toBe(8);

    const call = captured[0];
    expect(call?.url).toBe("https://api.test/v1/chat/completions");
    const headers = call?.init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer sk-test-123");
    const body = JSON.parse(String(call?.init.body));
    expect(body.model).toBe("gpt-x");
    expect(body.messages).toEqual([{ role: "user", content: "hi" }]);
    expect(body.tools).toBeUndefined();
  });

  test("includes tools and parses tool calls", async () => {
    nextResponse = () =>
      jsonResponse({
        choices: [
          {
            message: {
              content: "",
              tool_calls: [
                {
                  id: "call_1",
                  type: "function",
                  function: { name: "grade", arguments: '{"score":80}' },
                },
              ],
            },
            finish_reason: "tool_calls",
          },
        ],
      });

    const provider = new OpenAICompatibleProvider(CONFIG);
    const res = await provider.chat(
      [{ role: "user", content: "grade this" }],
      [{ name: "grade", description: "grade", parameters: { type: "object" } }],
    );

    expect(res.finishReason).toBe("tool_calls");
    expect(res.toolCalls?.[0]).toEqual({ id: "call_1", name: "grade", arguments: '{"score":80}' });

    const body = JSON.parse(String(captured[0]?.init.body));
    expect(body.tools[0].function.name).toBe("grade");
    expect(body.tool_choice).toBe("auto");
  });

  test("maps assistant tool calls and tool results onto the wire", async () => {
    nextResponse = () =>
      jsonResponse({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] });
    const provider = new OpenAICompatibleProvider(CONFIG);
    await provider.chat([
      { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "grade", arguments: "{}" }] },
      { role: "tool", content: "graded", toolCallId: "c1", name: "grade" },
    ]);

    const body = JSON.parse(String(captured[0]?.init.body));
    expect(body.messages[0].tool_calls[0]).toEqual({
      id: "c1",
      type: "function",
      function: { name: "grade", arguments: "{}" },
    });
    expect(body.messages[1]).toEqual({
      role: "tool",
      content: "graded",
      tool_call_id: "c1",
      name: "grade",
    });
  });

  test("throws on a non-2xx response without leaking the key", async () => {
    nextResponse = () => jsonResponse({ error: "rate limited" }, 429);
    const provider = new OpenAICompatibleProvider(CONFIG);
    const err = await provider.chat([{ role: "user", content: "hi" }]).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain("HTTP 429");
    expect((err as Error).message).not.toContain("sk-test-123");
  });

  test("throws on a malformed response body", async () => {
    nextResponse = () => jsonResponse({ not: "a chat response" });
    const provider = new OpenAICompatibleProvider(CONFIG);
    expect(provider.chat([{ role: "user", content: "hi" }])).rejects.toThrow(
      /Malformed LLM response/,
    );
  });

  test("normalizes a trailing slash in baseUrl", async () => {
    nextResponse = () =>
      jsonResponse({ choices: [{ message: { content: "x" }, finish_reason: "stop" }] });
    const provider = new OpenAICompatibleProvider({ ...CONFIG, baseUrl: "https://api.test/v1/" });
    await provider.chat([{ role: "user", content: "hi" }]);
    expect(captured[0]?.url).toBe("https://api.test/v1/chat/completions");
  });
});
