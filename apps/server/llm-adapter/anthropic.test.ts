import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { AnthropicProvider } from "./anthropic";

const CONFIG = { apiKey: "sk-ant-123", model: "claude-x" };

let captured: { url: string; init: RequestInit }[] = [];
let nextResponse: () => Response;
const realFetch = globalThis.fetch;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  captured = [];
  globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
    captured.push({ url: String(url), init: init ?? {} });
    return Promise.resolve(nextResponse());
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("AnthropicProvider", () => {
  test("rejects incomplete config", () => {
    expect(() => new AnthropicProvider({ ...CONFIG, apiKey: "" })).toThrow(/apiKey/);
    expect(() => new AnthropicProvider({ ...CONFIG, model: "" })).toThrow(/model/);
  });

  test("sends required headers, max_tokens, and lifts system messages out", async () => {
    nextResponse = () =>
      jsonResponse({
        content: [{ type: "text", text: "hi there" }],
        stop_reason: "end_turn",
        usage: { input_tokens: 10, output_tokens: 4 },
      });

    const provider = new AnthropicProvider(CONFIG);
    const res = await provider.chat([
      { role: "system", content: "be kind" },
      { role: "user", content: "hi" },
    ]);

    expect(res.content).toBe("hi there");
    expect(res.finishReason).toBe("stop");
    expect(res.usage).toEqual({ promptTokens: 10, completionTokens: 4, totalTokens: 14 });

    const call = captured[0];
    expect(call?.url).toBe("https://api.anthropic.com/v1/messages");
    const headers = call?.init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-ant-123");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    const body = JSON.parse(String(call?.init.body));
    expect(body.system).toBe("be kind");
    expect(body.max_tokens).toBe(4096);
    expect(body.messages).toEqual([{ role: "user", content: "hi" }]);
  });

  test("maps tool defs and parses tool_use blocks", async () => {
    nextResponse = () =>
      jsonResponse({
        content: [
          { type: "text", text: "let me grade" },
          { type: "tool_use", id: "tu_1", name: "grade", input: { score: 88 } },
        ],
        stop_reason: "tool_use",
      });

    const provider = new AnthropicProvider(CONFIG);
    const res = await provider.chat(
      [{ role: "user", content: "grade" }],
      [{ name: "grade", description: "grade", parameters: { type: "object" } }],
    );

    expect(res.content).toBe("let me grade");
    expect(res.finishReason).toBe("tool_calls");
    expect(res.toolCalls?.[0]).toEqual({ id: "tu_1", name: "grade", arguments: '{"score":88}' });

    const body = JSON.parse(String(captured[0]?.init.body));
    expect(body.tools[0]).toEqual({
      name: "grade",
      description: "grade",
      input_schema: { type: "object" },
    });
  });

  test("maps assistant tool calls and groups tool results into one user message", async () => {
    nextResponse = () =>
      jsonResponse({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
    const provider = new AnthropicProvider(CONFIG);
    await provider.chat([
      { role: "user", content: "grade two" },
      {
        role: "assistant",
        content: "working",
        toolCalls: [
          { id: "a", name: "grade", arguments: '{"x":1}' },
          { id: "b", name: "grade", arguments: '{"x":2}' },
        ],
      },
      { role: "tool", content: "r1", toolCallId: "a" },
      { role: "tool", content: "r2", toolCallId: "b" },
    ]);

    const body = JSON.parse(String(captured[0]?.init.body));
    expect(body.messages[1].content).toEqual([
      { type: "text", text: "working" },
      { type: "tool_use", id: "a", name: "grade", input: { x: 1 } },
      { type: "tool_use", id: "b", name: "grade", input: { x: 2 } },
    ]);
    // both tool results collapse into a single user message
    expect(body.messages[2]).toEqual({
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "a", content: "r1" },
        { type: "tool_result", tool_use_id: "b", content: "r2" },
      ],
    });
    expect(body.messages).toHaveLength(3);
  });

  test("maps max_tokens stop reason to length", async () => {
    nextResponse = () =>
      jsonResponse({ content: [{ type: "text", text: "..." }], stop_reason: "max_tokens" });
    const res = await new AnthropicProvider(CONFIG).chat([{ role: "user", content: "hi" }]);
    expect(res.finishReason).toBe("length");
  });

  test("throws on non-2xx without leaking the key", async () => {
    nextResponse = () => jsonResponse({ error: "overloaded" }, 529);
    const err = await new AnthropicProvider(CONFIG)
      .chat([{ role: "user", content: "hi" }])
      .catch((e: Error) => e);
    expect((err as Error).message).toContain("HTTP 529");
    expect((err as Error).message).not.toContain("sk-ant-123");
  });

  test("throws on malformed response", async () => {
    nextResponse = () => jsonResponse({ not: "messages" });
    expect(new AnthropicProvider(CONFIG).chat([{ role: "user", content: "hi" }])).rejects.toThrow(
      /Malformed LLM response/,
    );
  });
});
