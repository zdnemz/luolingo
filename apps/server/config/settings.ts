/**
 * Env-driven runtime settings. Grounded in docs/llm-providers.md + docs/getting-started.md.
 * Validates the env contract once at startup; never logs secret values.
 */

export type LlmProvider = "openai" | "anthropic" | "gemini" | "openai-compatible";

export interface Settings {
  llmProvider: LlmProvider;
  llmApiKey: string;
  llmBaseUrl?: string;
  llmModel: string;
  dbPath: string;
  port: number;
}

const PROVIDERS: readonly LlmProvider[] = ["openai", "anthropic", "gemini", "openai-compatible"];

export function loadSettings(env: Record<string, string | undefined> = process.env): Settings {
  const errors: string[] = [];

  const llmProvider = env.LLM_PROVIDER as LlmProvider | undefined;
  if (!llmProvider || !PROVIDERS.includes(llmProvider)) {
    errors.push(`LLM_PROVIDER must be one of: ${PROVIDERS.join(", ")}`);
  }

  const llmApiKey = env.LLM_API_KEY;
  if (!llmApiKey) errors.push("LLM_API_KEY is required");

  const llmModel = env.LLM_MODEL;
  if (!llmModel) errors.push("LLM_MODEL is required");

  const llmBaseUrl = env.LLM_BASE_URL;
  if (llmProvider === "openai-compatible" && !llmBaseUrl) {
    errors.push("LLM_BASE_URL is required when LLM_PROVIDER=openai-compatible");
  }

  const port = env.PORT ? Number(env.PORT) : 3000;
  if (Number.isNaN(port) || port <= 0) errors.push("PORT must be a positive number");

  if (errors.length > 0) {
    // ponytail: list the variable contract only, never echo values — keeps secrets out of logs.
    throw new Error(`Invalid configuration:\n - ${errors.join("\n - ")}`);
  }

  return {
    llmProvider: llmProvider as LlmProvider,
    llmApiKey: llmApiKey as string,
    llmBaseUrl,
    llmModel: llmModel as string,
    dbPath: env.DB_PATH ?? "./data/lingolevel.sqlite",
    port,
  };
}

/** Secret-free summary for startup diagnostics — intentionally excludes the API key. */
export function redactedSummary(s: Settings): Record<string, string | number> {
  return {
    llmProvider: s.llmProvider,
    llmModel: s.llmModel,
    llmBaseUrl: s.llmBaseUrl ?? "(default)",
    dbPath: s.dbPath,
    port: s.port,
  };
}
