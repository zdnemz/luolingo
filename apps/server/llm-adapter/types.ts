/**
 * Shared LLM adapter types (SPEC §9). One interface, implemented per provider with raw `fetch`.
 * Concrete adapters (OpenAICompatible/OpenAI/Anthropic/Gemini) and the bounded tool-call loop are
 * separate tasks (LEG-04). Model output here is UNTRUSTED: `ToolCall.arguments` is a raw string and
 * must be schema-validated before use (rules 03/06).
 */

export type Role = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: string;
  /** Raw JSON arguments string from the model — untrusted; parse + schema-validate before acting. */
  arguments: string;
}

export interface Message {
  role: Role;
  content: string;
  /** Set on `assistant` messages that request tool calls. */
  toolCalls?: ToolCall[];
  /** Set on `tool` messages: the id of the tool call this result answers. */
  toolCallId?: string;
  /** Tool/function name, used on `tool` messages. */
  name?: string;
}

export interface ToolDef {
  name: string;
  description: string;
  /** JSON Schema describing the tool arguments. */
  parameters: Record<string, unknown>;
}

/** Token counts for cost/latency observability (rule 08). Optional: not every provider returns them. */
export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export type FinishReason = "stop" | "length" | "tool_calls" | "content_filter" | "error";

export interface LLMResponse {
  content: string;
  toolCalls?: ToolCall[];
  finishReason: FinishReason;
  usage?: TokenUsage;
}

export interface LLMProvider {
  chat(messages: Message[], tools?: ToolDef[]): Promise<LLMResponse>;
}
