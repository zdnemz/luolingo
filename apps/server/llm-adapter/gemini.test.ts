import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { GeminiProvider } from "./gemini";

const CONFIG = { apiKey: "goog-key-123", model: "gemini-2.0" };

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

describe("GeminiProvider", () => {
  test("rejects incomplete config", () => {
    expect(() => new GeminiProvider({ ...CONFIG, apiKey: "" })).toThrow(/apiKey/);
    expect(() => new GeminiProvider({ ...CONFIG, model: "" })).toThrow(/model/);
  });

  test("sends key in header, builds generateContent URL, lifts system instruction", async () => {
    nextResponse = () =>
      jsonResponse({
        candidates: [{ content: { role: "model", parts: [{ text: "hi" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 2, totalTokenCount: 9 },
      });

    const res = await new GeminiProvider(CONFIG).chat([
      { role: "system", content: "be kind" },
      { role: "user", content: "hello" },
    ]);

    expect(res.content).toBe("hi");
    expect(res.finishReason).toBe("stop");
    expect(res.usage).toEqual({ promptTokens: 7, completionTokens: 2, totalTokens: 9 });

    const call = captured[0];
    expect(call?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0:generateContent",
    );
    const headers = call?.init.headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe("goog-key-123");
    expect(call?.url).not.toContain("goog-key-123"); // key never in the URL
    const body = JSON.parse(String(call?.init.body));
    expect(body.systemInstruction).toEqual({ parts: [{ text: "be kind" }] });
    expect(body.contents).toEqual([{ role: "user", parts: [{ text: "hello" }] }]);
  });

  test("maps tool defs and parses functionCall into a tool call", async () => {
    nextResponse = () =>
      jsonResponse({
        candidates: [
          {
            content: {
              role: "model",
              parts: [{ functionCall: { name: "grade", args: { score: 90 } } }],
            },
            finishReason: "STOP",
          },
        ],
      });

    const res = await new GeminiProvider(CONFIG).chat(
      [{ role: "user", content: "grade" }],
      [{ name: "grade", description: "grade", parameters: { type: "object" } }],
    );

    expect(res.finishReason).toBe("tool_calls");
    expect(res.toolCalls?.[0]).toEqual({ id: "", name: "grade", arguments: '{"score":90}' });

    const body = JSON.parse(String(captured[0]?.init.body));
    expect(body.tools[0].functionDeclarations[0].name).toBe("grade");
  });

  test("maps model function calls and grouped function responses", async () => {
    nextResponse = () =>
      jsonResponse({
        candidates: [
          { content: { role: "model", parts: [{ text: "done" }] }, finishReason: "STOP" },
        ],
      });

    await new GeminiProvider(CONFIG).chat([
      { role: "user", content: "grade two" },
      {
        role: "assistant",
        content: "",
        toolCalls: [
          { id: "", name: "grade", arguments: '{"x":1}' },
          { id: "", name: "grade", arguments: '{"x":2}' },
        ],
      },
      { role: "tool", content: "r1", name: "grade" },
      { role: "tool", content: "r2", name: "grade" },
    ]);

    const body = JSON.parse(String(captured[0]?.init.body));
    expect(body.contents[1]).toEqual({
      role: "model",
      parts: [
        { functionCall: { name: "grade", args: { x: 1 } } },
        { functionCall: { name: "grade", args: { x: 2 } } },
      ],
    });
    expect(body.contents[2]).toEqual({
      role: "user",
      parts: [
        { functionResponse: { name: "grade", response: { content: "r1" } } },
        { functionResponse: { name: "grade", response: { content: "r2" } } },
      ],
    });
  });

  test("maps MAX_TOKENS to length", async () => {
    nextResponse = () =>
      jsonResponse({
        candidates: [
          { content: { role: "model", parts: [{ text: "..." }] }, finishReason: "MAX_TOKENS" },
        ],
      });
    const res = await new GeminiProvider(CONFIG).chat([{ role: "user", content: "hi" }]);
    expect(res.finishReason).toBe("length");
  });

  test("throws on non-2xx without leaking the key", async () => {
    nextResponse = () => jsonResponse({ error: "quota" }, 429);
    const err = await new GeminiProvider(CONFIG)
      .chat([{ role: "user", content: "hi" }])
      .catch((e: Error) => e);
    expect((err as Error).message).toContain("HTTP 429");
    expect((err as Error).message).not.toContain("goog-key-123");
  });

  test("throws on malformed response", async () => {
    nextResponse = () => jsonResponse({ candidates: [{ content: {} }] });
    expect(new GeminiProvider(CONFIG).chat([{ role: "user", content: "hi" }])).rejects.toThrow(
      /Malformed LLM response/,
    );
  });
});
