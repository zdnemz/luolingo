/**
 * Google Gemini adapter via raw `fetch` (SPEC §9). Gemini's wire format: `contents` with `user`/`model`
 * roles, a separate `systemInstruction`, and `functionCall`/`functionResponse` parts. The key is sent in
 * the `x-goog-api-key` header (not the URL, so it can't leak via request logs) and never logged. Model
 * output is parsed defensively; tool-call arguments are kept as a raw JSON string (rules 03/06).
 *
 * Gemini matches tool results to calls by function name, not id, so `ToolCall.id` is left empty.
 */

import type { FinishReason, LLMProvider, LLMResponse, Message, ToolCall, ToolDef } from "./types";

export interface GeminiConfig {
  apiKey: string;
  model: string;
  /** Default `https://generativelanguage.googleapis.com`. */
  baseUrl?: string;
  timeoutMs?: number;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function safeParseObject(raw: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(raw);
    return isRecord(v) ? v : {};
  } catch {
    return {};
  }
}

type Part =
  | { text: string }
  | { functionCall: { name: string; args: Record<string, unknown> } }
  | { functionResponse: { name: string; response: Record<string, unknown> } };

interface WireContent {
  role: "user" | "model";
  parts: Part[];
}

interface GeminiBody {
  contents: WireContent[];
  systemInstruction?: { parts: { text: string }[] };
  tools?: { functionDeclarations: { name: string; description: string; parameters: unknown }[] }[];
}

function toGeminiBody(messages: Message[]): GeminiBody {
  const systemParts: string[] = [];
  const contents: WireContent[] = [];
  let pending: Part[] = [];

  const flush = () => {
    if (pending.length > 0) {
      contents.push({ role: "user", parts: pending });
      pending = [];
    }
  };

  for (const m of messages) {
    if (m.role === "system") {
      flush();
      systemParts.push(m.content);
      continue;
    }
    if (m.role === "tool") {
      pending.push({
        functionResponse: { name: m.name ?? "", response: { content: m.content } },
      });
      continue;
    }

    flush();
    if (m.role === "user") {
      contents.push({ role: "user", parts: [{ text: m.content }] });
    } else {
      const parts: Part[] = [];
      if (m.content) parts.push({ text: m.content });
      for (const tc of m.toolCalls ?? []) {
        parts.push({ functionCall: { name: tc.name, args: safeParseObject(tc.arguments) } });
      }
      contents.push({ role: "model", parts: parts.length > 0 ? parts : [{ text: m.content }] });
    }
  }
  flush();

  const body: GeminiBody = { contents };
  if (systemParts.length > 0)
    body.systemInstruction = { parts: [{ text: systemParts.join("\n\n") }] };
  return body;
}

const FINISH: Record<string, FinishReason> = {
  STOP: "stop",
  MAX_TOKENS: "length",
  SAFETY: "content_filter",
  RECITATION: "content_filter",
};

function parseResponse(json: unknown): LLMResponse {
  if (!isRecord(json) || !Array.isArray(json.candidates) || json.candidates.length === 0) {
    throw new Error("Malformed LLM response: missing candidates");
  }
  const cand = json.candidates[0];
  if (!isRecord(cand) || !isRecord(cand.content) || !Array.isArray(cand.content.parts)) {
    throw new Error("Malformed LLM response: missing content parts");
  }

  const textParts: string[] = [];
  const toolCalls: ToolCall[] = [];
  for (const part of cand.content.parts) {
    if (!isRecord(part)) continue;
    if (typeof part.text === "string") {
      textParts.push(part.text);
    } else if (isRecord(part.functionCall)) {
      const fc = part.functionCall;
      const name = typeof fc.name === "string" ? fc.name : "";
      if (!name) continue;
      toolCalls.push({
        id: "",
        name,
        arguments: JSON.stringify(isRecord(fc.args) ? fc.args : {}),
      });
    }
  }

  const finishReason: FinishReason =
    toolCalls.length > 0
      ? "tool_calls"
      : (typeof cand.finishReason === "string" && FINISH[cand.finishReason]) || "stop";

  const res: LLMResponse = { content: textParts.join(""), finishReason };
  if (toolCalls.length > 0) res.toolCalls = toolCalls;

  if (isRecord(json.usageMetadata)) {
    const u = json.usageMetadata;
    res.usage = {
      promptTokens: typeof u.promptTokenCount === "number" ? u.promptTokenCount : 0,
      completionTokens: typeof u.candidatesTokenCount === "number" ? u.candidatesTokenCount : 0,
      totalTokens: typeof u.totalTokenCount === "number" ? u.totalTokenCount : 0,
    };
  }

  return res;
}

export class GeminiProvider implements LLMProvider {
  private readonly config: Required<Omit<GeminiConfig, "timeoutMs">> & { timeoutMs: number };

  constructor(config: GeminiConfig) {
    if (!config.apiKey) throw new Error("GeminiProvider: missing apiKey");
    if (!config.model) throw new Error("GeminiProvider: missing model");
    this.config = {
      apiKey: config.apiKey,
      model: config.model,
      baseUrl: config.baseUrl ?? "https://generativelanguage.googleapis.com",
      timeoutMs: config.timeoutMs ?? 30_000,
    };
  }

  async chat(messages: Message[], tools?: ToolDef[]): Promise<LLMResponse> {
    const body = toGeminiBody(messages);
    if (tools && tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          })),
        },
      ];
    }

    const base = this.config.baseUrl.replace(/\/+$/, "");
    const url = `${base}/v1beta/models/${this.config.model}:generateContent`;
    let resp: Response;
    try {
      resp = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": this.config.apiKey,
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
