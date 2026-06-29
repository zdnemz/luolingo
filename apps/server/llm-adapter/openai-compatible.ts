/**
 * Generic OpenAI-compatible chat adapter via raw `fetch` (SPEC §9). Covers OpenAI, OpenRouter, Groq,
 * local Ollama, etc. — anything exposing `POST {baseUrl}/chat/completions`. The API key lives only in
 * the request header (never logged). Model output is untrusted and parsed defensively; `ToolCall.arguments`
 * is kept as a raw string for the bounded tool-call loop to schema-validate (rules 03/06).
 */

import type { FinishReason, LLMProvider, LLMResponse, Message, ToolCall, ToolDef } from "./types";

export interface OpenAICompatibleConfig {
  apiKey: string;
  /** Base URL up to the version segment, e.g. `https://api.openai.com/v1`. */
  baseUrl: string;
  model: string;
  /** Request timeout in ms (default 30s). LLM round-trips are 1-4s (SPEC §14) but allow margin. */
  timeoutMs?: number;
}

interface WireToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

interface WireMessage {
  role: string;
  content: string;
  tool_calls?: WireToolCall[];
  tool_call_id?: string;
  name?: string;
}

function toWireMessages(messages: Message[]): WireMessage[] {
  return messages.map((m) => {
    const w: WireMessage = { role: m.role, content: m.content };
    if (m.toolCalls?.length) {
      w.tool_calls = m.toolCalls.map((t) => ({
        id: t.id,
        type: "function",
        function: { name: t.name, arguments: t.arguments },
      }));
    }
    if (m.toolCallId) w.tool_call_id = m.toolCallId;
    if (m.name) w.name = m.name;
    return w;
  });
}

function toWireTools(tools: ToolDef[]) {
  return tools.map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
}

const FINISH: Record<string, FinishReason> = {
  stop: "stop",
  length: "length",
  tool_calls: "tool_calls",
  content_filter: "content_filter",
  function_call: "tool_calls",
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function parseToolCalls(raw: unknown): ToolCall[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const calls: ToolCall[] = [];
  for (const item of raw) {
    if (!isRecord(item) || !isRecord(item.function)) continue;
    const fn = item.function;
    const name = typeof fn.name === "string" ? fn.name : "";
    if (!name) continue;
    calls.push({
      id: typeof item.id === "string" ? item.id : "",
      name,
      arguments: typeof fn.arguments === "string" ? fn.arguments : "",
    });
  }
  return calls.length > 0 ? calls : undefined;
}

function parseResponse(json: unknown): LLMResponse {
  if (!isRecord(json) || !Array.isArray(json.choices) || json.choices.length === 0) {
    throw new Error("Malformed LLM response: missing choices");
  }
  const choice = json.choices[0];
  if (!isRecord(choice) || !isRecord(choice.message)) {
    throw new Error("Malformed LLM response: missing message");
  }
  const message = choice.message;
  const finishReason: FinishReason =
    (typeof choice.finish_reason === "string" && FINISH[choice.finish_reason]) || "stop";

  const res: LLMResponse = {
    content: typeof message.content === "string" ? message.content : "",
    finishReason,
  };

  const toolCalls = parseToolCalls(message.tool_calls);
  if (toolCalls) res.toolCalls = toolCalls;

  if (isRecord(json.usage)) {
    const u = json.usage;
    res.usage = {
      promptTokens: typeof u.prompt_tokens === "number" ? u.prompt_tokens : 0,
      completionTokens: typeof u.completion_tokens === "number" ? u.completion_tokens : 0,
      totalTokens: typeof u.total_tokens === "number" ? u.total_tokens : 0,
    };
  }

  return res;
}

export class OpenAICompatibleProvider implements LLMProvider {
  private readonly config: OpenAICompatibleConfig;

  constructor(config: OpenAICompatibleConfig) {
    if (!config.apiKey) throw new Error("OpenAICompatibleProvider: missing apiKey");
    if (!config.baseUrl) throw new Error("OpenAICompatibleProvider: missing baseUrl");
    if (!config.model) throw new Error("OpenAICompatibleProvider: missing model");
    this.config = config;
  }

  async chat(messages: Message[], tools?: ToolDef[]): Promise<LLMResponse> {
    const body: Record<string, unknown> = {
      model: this.config.model,
      messages: toWireMessages(messages),
    };
    if (tools && tools.length > 0) {
      body.tools = toWireTools(tools);
      body.tool_choice = "auto";
    }

    const url = `${this.config.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    let resp: Response;
    try {
      resp = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 30_000),
      });
    } catch (err) {
      // Network/timeout. Message never contains the key (key is header-only).
      throw new Error(`LLM request failed: ${(err as Error).message}`);
    }

    if (!resp.ok) {
      const detail = await resp.text().catch(() => "");
      throw new Error(`LLM request failed: HTTP ${resp.status} ${detail.slice(0, 500)}`);
    }

    let json: unknown;
    try {
      json = await resp.json();
    } catch {
      throw new Error("LLM response was not valid JSON");
    }
    return parseResponse(json);
  }
}
