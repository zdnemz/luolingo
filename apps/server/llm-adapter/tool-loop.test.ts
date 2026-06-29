import { describe, expect, test } from "bun:test";
import { runToolLoop, type ToolHandler } from "./tool-loop";
import type { LLMProvider, LLMResponse, Message, ToolDef } from "./types";

const TOOLS: ToolDef[] = [{ name: "grade", description: "grade", parameters: { type: "object" } }];

/** Provider that replays a scripted queue of responses and records the messages it was called with. */
function scriptedProvider(responses: LLMResponse[]): {
  provider: LLMProvider;
  calls: Message[][];
} {
  const calls: Message[][] = [];
  let i = 0;
  const provider: LLMProvider = {
    async chat(messages) {
      calls.push(structuredClone(messages));
      const res = responses[i];
      i++;
      if (!res) throw new Error("scriptedProvider ran out of responses");
      return res;
    },
  };
  return { provider, calls };
}

describe("runToolLoop", () => {
  test("returns immediately when the model makes no tool calls", async () => {
    const { provider } = scriptedProvider([{ content: "all done", finishReason: "stop" }]);
    const result = await runToolLoop(provider, [{ role: "user", content: "hi" }], TOOLS, {});
    expect(result.content).toBe("all done");
    expect(result.iterations).toBe(1);
    expect(result.messages.at(-1)).toEqual({ role: "assistant", content: "all done" });
  });

  test("executes a tool call and feeds the result back to the model", async () => {
    const { provider, calls } = scriptedProvider([
      {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [{ id: "c1", name: "grade", arguments: '{"text":"hello"}' }],
      },
      { content: "score is 80", finishReason: "stop" },
    ]);
    const handlers: Record<string, ToolHandler> = {
      grade: (args) => `graded ${(args as { text: string }).text}`,
    };

    const result = await runToolLoop(
      provider,
      [{ role: "user", content: "grade hello" }],
      TOOLS,
      handlers,
    );

    expect(result.content).toBe("score is 80");
    expect(result.iterations).toBe(2);
    // second provider call sees the assistant tool-call turn + the tool result
    const second = calls[1];
    expect(second?.find((m) => m.role === "tool")).toEqual({
      role: "tool",
      content: "graded hello",
      toolCallId: "c1",
      name: "grade",
    });
  });

  test("aggregates token usage across calls", async () => {
    const { provider } = scriptedProvider([
      {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [{ id: "c1", name: "grade", arguments: "{}" }],
        usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 },
      },
      {
        content: "done",
        finishReason: "stop",
        usage: { promptTokens: 5, completionTokens: 3, totalTokens: 8 },
      },
    ]);
    const result = await runToolLoop(provider, [{ role: "user", content: "x" }], TOOLS, {
      grade: () => "ok",
    });
    expect(result.usage).toEqual({ promptTokens: 15, completionTokens: 5, totalTokens: 20 });
  });

  test("feeds back an error for an unknown tool without crashing", async () => {
    const { provider, calls } = scriptedProvider([
      {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [{ id: "c1", name: "nope", arguments: "{}" }],
      },
      { content: "recovered", finishReason: "stop" },
    ]);
    const result = await runToolLoop(provider, [{ role: "user", content: "x" }], TOOLS, {});
    expect(result.content).toBe("recovered");
    const toolMsg = calls[1]?.find((m) => m.role === "tool");
    expect(toolMsg?.content).toContain("unknown tool 'nope'");
  });

  test("feeds back an error for malformed JSON arguments", async () => {
    const { provider, calls } = scriptedProvider([
      {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [{ id: "c1", name: "grade", arguments: "{not json" }],
      },
      { content: "ok", finishReason: "stop" },
    ]);
    let handlerCalled = false;
    await runToolLoop(provider, [{ role: "user", content: "x" }], TOOLS, {
      grade: () => {
        handlerCalled = true;
        return "ok";
      },
    });
    expect(handlerCalled).toBe(false); // never reached the handler with bad JSON
    expect(calls[1]?.find((m) => m.role === "tool")?.content).toContain("not valid JSON");
  });

  test("captures a handler exception as a tool error result", async () => {
    const { provider, calls } = scriptedProvider([
      {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [{ id: "c1", name: "grade", arguments: "{}" }],
      },
      { content: "ok", finishReason: "stop" },
    ]);
    await runToolLoop(provider, [{ role: "user", content: "x" }], TOOLS, {
      grade: () => {
        throw new Error("db down");
      },
    });
    expect(calls[1]?.find((m) => m.role === "tool")?.content).toContain("db down");
  });

  test("throws when the iteration cap is exceeded (runaway cost guard)", async () => {
    // Always asks for a tool — would loop forever without the cap.
    const provider: LLMProvider = {
      async chat() {
        return {
          content: "",
          finishReason: "tool_calls",
          toolCalls: [{ id: "c1", name: "grade", arguments: "{}" }],
        };
      },
    };
    expect(
      runToolLoop(
        provider,
        [{ role: "user", content: "x" }],
        TOOLS,
        { grade: () => "ok" },
        {
          maxIterations: 3,
        },
      ),
    ).rejects.toThrow(/exceeded 3 iterations/);
  });

  test("rejects a non-positive iteration cap", () => {
    const { provider } = scriptedProvider([]);
    expect(runToolLoop(provider, [], TOOLS, {}, { maxIterations: 0 })).rejects.toThrow(
      /maxIterations/,
    );
  });
});
