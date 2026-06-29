import { describe, expect, test } from "bun:test";
import type { LLMProvider, LLMResponse, Message, ToolDef } from "./types";

// A trivial in-memory provider proves the interface + types compose into a usable shape.
const echoProvider: LLMProvider = {
  async chat(messages: Message[], tools?: ToolDef[]): Promise<LLMResponse> {
    const last = messages.at(-1);
    return {
      content: last?.content ?? "",
      finishReason: tools && tools.length > 0 ? "tool_calls" : "stop",
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
    };
  },
};

describe("LLM adapter types", () => {
  test("a provider can implement the interface and return a response", async () => {
    const tools: ToolDef[] = [
      { name: "grade", description: "grade a submission", parameters: { type: "object" } },
    ];
    const res = await echoProvider.chat([{ role: "user", content: "hi" }], tools);
    expect(res.content).toBe("hi");
    expect(res.finishReason).toBe("tool_calls");
    expect(res.usage?.totalTokens).toBe(2);
  });
});
