/**
 * Bounded tool-call loop (SPEC §9, rules 03/06). Drives an LLMProvider through tool calls until it
 * returns a final answer, with two hard safety properties:
 *
 *  1. Cost/abuse guard: at most `maxIterations` provider calls; exceeding it throws (never loops forever).
 *  2. Untrusted-output safety: each tool call's `arguments` is JSON-parsed in a try/catch (never eval'd);
 *     malformed JSON, unknown tool names, and handler exceptions are turned into error tool-results fed
 *     back to the model rather than crashing the loop.
 *
 * Per-field argument schema validation is each tool handler's responsibility (the handler receives the
 * parsed value as `unknown` and must validate before acting).
 */

import type { LLMProvider, Message, TokenUsage, ToolDef } from "./types";

export type ToolHandler = (args: unknown) => Promise<string> | string;

export interface ToolLoopOptions {
  /** Max provider calls before giving up (cost guard). Default 8. */
  maxIterations?: number;
}

export interface ToolLoopResult {
  content: string;
  /** Full transcript including assistant tool-call turns and tool results. */
  messages: Message[];
  /** Number of provider calls made. */
  iterations: number;
  /** Summed token usage across calls (rule 08), when any provider reported it. */
  usage?: TokenUsage;
}

function addUsage(
  acc: TokenUsage | undefined,
  next: TokenUsage | undefined,
): TokenUsage | undefined {
  if (!next) return acc;
  if (!acc) return { ...next };
  return {
    promptTokens: acc.promptTokens + next.promptTokens,
    completionTokens: acc.completionTokens + next.completionTokens,
    totalTokens: acc.totalTokens + next.totalTokens,
  };
}

export async function runToolLoop(
  provider: LLMProvider,
  messages: Message[],
  tools: ToolDef[],
  handlers: Record<string, ToolHandler>,
  options?: ToolLoopOptions,
): Promise<ToolLoopResult> {
  const maxIterations = options?.maxIterations ?? 8;
  if (maxIterations < 1) throw new RangeError("maxIterations must be >= 1");

  const convo: Message[] = [...messages];
  let iterations = 0;
  let usage: TokenUsage | undefined;

  while (true) {
    if (iterations >= maxIterations) {
      throw new Error(`Tool-call loop exceeded ${maxIterations} iterations`);
    }

    const res = await provider.chat(convo, tools);
    iterations++;
    usage = addUsage(usage, res.usage);

    if (!res.toolCalls || res.toolCalls.length === 0) {
      convo.push({ role: "assistant", content: res.content });
      return { content: res.content, messages: convo, iterations, usage };
    }

    convo.push({ role: "assistant", content: res.content, toolCalls: res.toolCalls });

    for (const call of res.toolCalls) {
      convo.push({
        role: "tool",
        content: await runTool(handlers, call.name, call.arguments),
        toolCallId: call.id,
        name: call.name,
      });
    }
  }
}

async function runTool(
  handlers: Record<string, ToolHandler>,
  name: string,
  rawArgs: string,
): Promise<string> {
  const handler = handlers[name];
  if (!handler) return `Error: unknown tool '${name}'`;

  let args: unknown;
  try {
    args = rawArgs ? JSON.parse(rawArgs) : {};
  } catch {
    return `Error: arguments for '${name}' were not valid JSON`;
  }

  try {
    return await handler(args);
  } catch (err) {
    return `Error: tool '${name}' failed: ${(err as Error).message}`;
  }
}
