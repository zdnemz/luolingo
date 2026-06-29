/**
 * Anthropic Messages API adapter via raw `fetch` (SPEC §9). Anthropic's wire format differs from
 * OpenAI: a top-level `system` string, `tool_use`/`tool_result` content blocks, an `x-api-key` header,
 * and a required `max_tokens`. The key lives only in the header (never logged); model output is parsed
 * defensively and tool-call arguments are kept as a raw JSON string (rules 03/06).
 */

import type { FinishReason, LLMProvider, LLMResponse, Message, ToolCall, ToolDef } from "./types";

export interface AnthropicConfig {
  apiKey: string;
  model: string;
  /** Default `https://api.anthropic.com`. */
  baseUrl?: string;
  /** Anthropic requires it; default 4096. */
  maxTokens?: number;
  /** `anthropic-version` header; default `2023-06-01`. */
  version?: string;
  timeoutMs?: number;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** Tool-call arguments round-trip through our string model; the source is our own prior message. */
function safeParseObject(raw: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(raw);
    return isRecord(v) ? v : {};
  } catch {
    return {};
  }
}

type Block =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: string };

interface WireMessage {
  role: "user" | "assistant";
  content: string | Block[];
}

interface AnthropicBody {
  model: string;
  max_tokens: number;
  messages: WireMessage[];
  system?: string;
  tools?: { name: string; description: string; input_schema: Record<string, unknown> }[];
}

function toAnthropicBody(messages: Message[], model: string, maxTokens: number): AnthropicBody {
  const systemParts: string[] = [];
  const out: WireMessage[] = [];
  let pendingToolResults: Block[] = [];

  const flush = () => {
    if (pendingToolResults.length > 0) {
      out.push({ role: "user", content: pendingToolResults });
      pendingToolResults = [];
    }
  };

  for (const m of messages) {
    if (m.role === "system") {
      flush();
      systemParts.push(m.content);
      continue;
    }
    if (m.role === "tool") {
      // Consecutive tool results group into one user message (Anthropic shape).
      pendingToolResults.push({
        type: "tool_result",
        tool_use_id: m.toolCallId ?? "",
        content: m.content,
      });
      continue;
    }

    flush();
    if (m.role === "user") {
      out.push({ role: "user", content: m.content });
    } else {
      const blocks: Block[] = [];
      if (m.content) blocks.push({ type: "text", text: m.content });
      for (const tc of m.toolCalls ?? []) {
        blocks.push({
          type: "tool_use",
          id: tc.id,
          name: tc.name,
          input: safeParseObject(tc.arguments),
        });
      }
      out.push({ role: "assistant", content: blocks.length > 0 ? blocks : m.content });
    }
  }
  flush();

  const body: AnthropicBody = { model, max_tokens: maxTokens, messages: out };
  if (systemParts.length > 0) body.system = systemParts.join("\n\n");
  return body;
}

const STOP: Record<string, FinishReason> = {
  end_turn: "stop",
  stop_sequence: "stop",
  max_tokens: "length",
  tool_use: "tool_calls",
};

function parseResponse(json: unknown): LLMResponse {
  if (!isRecord(json) || !Array.isArray(json.content)) {
    throw new Error("Malformed LLM response: missing content");
  }
  const textParts: string[] = [];
  const toolCalls: ToolCall[] = [];
  for (const block of json.content) {
    if (!isRecord(block)) continue;
    if (block.type === "text" && typeof block.text === "string") {
      textParts.push(block.text);
    } else if (block.type === "tool_use") {
      const name = typeof block.name === "string" ? block.name : "";
      if (!name) continue;
      toolCalls.push({
        id: typeof block.id === "string" ? block.id : "",
        name,
        arguments: JSON.stringify(isRecord(block.input) ? block.input : {}),
      });
    }
  }

  const finishReason: FinishReason =
    (typeof json.stop_reason === "string" && STOP[json.stop_reason]) || "stop";

  const res: LLMResponse = { content: textParts.join(""), finishReason };
  if (toolCalls.length > 0) res.toolCalls = toolCalls;

  if (isRecord(json.usage)) {
    const u = json.usage;
    const prompt = typeof u.input_tokens === "number" ? u.input_tokens : 0;
    const completion = typeof u.output_tokens === "number" ? u.output_tokens : 0;
    res.usage = {
      promptTokens: prompt,
      completionTokens: completion,
      totalTokens: prompt + completion,
    };
  }

  return res;
}

export class AnthropicProvider implements LLMProvider {
  private readonly config: Required<Omit<AnthropicConfig, "timeoutMs">> & { timeoutMs: number };

  constructor(config: AnthropicConfig) {
    if (!config.apiKey) throw new Error("AnthropicProvider: missing apiKey");
    if (!config.model) throw new Error("AnthropicProvider: missing model");
    this.config = {
      apiKey: config.apiKey,
      model: config.model,
      baseUrl: config.baseUrl ?? "https://api.anthropic.com",
      maxTokens: config.maxTokens ?? 4096,
      version: config.version ?? "2023-06-01",
      timeoutMs: config.timeoutMs ?? 30_000,
    };
  }

  async chat(messages: Message[], tools?: ToolDef[]): Promise<LLMResponse> {
    const body = toAnthropicBody(messages, this.config.model, this.config.maxTokens);
    if (tools && tools.length > 0) {
      body.tools = tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      }));
    }

    const url = `${this.config.baseUrl.replace(/\/+$/, "")}/v1/messages`;
    let resp: Response;
    try {
      resp = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": this.config.apiKey,
          "anthropic-version": this.config.version,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (err) {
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
