/**
 * OpenAI provider. OpenAI's API is the chat-completions format the generic adapter already speaks,
 * so this is just the OpenAICompatible adapter with OpenAI's default base URL (overridable, e.g. for
 * Azure OpenAI). No separate wire mapping needed.
 */

import { type OpenAICompatibleConfig, OpenAICompatibleProvider } from "./openai-compatible";

const OPENAI_BASE_URL = "https://api.openai.com/v1";

export function createOpenAIProvider(
  config: Omit<OpenAICompatibleConfig, "baseUrl"> & { baseUrl?: string },
): OpenAICompatibleProvider {
  return new OpenAICompatibleProvider({ ...config, baseUrl: config.baseUrl ?? OPENAI_BASE_URL });
}
