/**
 * Build the configured LLMProvider from runtime settings (SPEC §9). Maps the `LLM_PROVIDER` setting to
 * the matching adapter; the key comes from settings (never hardcoded). The switch is exhaustive over
 * the provider union, so adding a provider is a compile error until handled.
 */

import type { Settings } from "../config/settings";
import { AnthropicProvider } from "./anthropic";
import { GeminiProvider } from "./gemini";
import { createOpenAIProvider } from "./openai";
import { OpenAICompatibleProvider } from "./openai-compatible";
import type { LLMProvider } from "./types";

export function createProvider(settings: Settings): LLMProvider {
  const { llmProvider, llmApiKey, llmBaseUrl, llmModel } = settings;
  switch (llmProvider) {
    case "openai":
      return createOpenAIProvider({ apiKey: llmApiKey, model: llmModel, baseUrl: llmBaseUrl });
    case "anthropic":
      return new AnthropicProvider({ apiKey: llmApiKey, model: llmModel, baseUrl: llmBaseUrl });
    case "gemini":
      return new GeminiProvider({ apiKey: llmApiKey, model: llmModel, baseUrl: llmBaseUrl });
    case "openai-compatible":
      if (!llmBaseUrl) throw new Error("openai-compatible provider requires llmBaseUrl");
      return new OpenAICompatibleProvider({
        apiKey: llmApiKey,
        baseUrl: llmBaseUrl,
        model: llmModel,
      });
  }
}
