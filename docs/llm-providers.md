---
title: LLM Providers
description: Supported LLM providers and how to configure the adapter.
---

# LLM Providers

Lingolevel delegates all reasoning (exercise generation, grading, progression decisions) to an external LLM API. The adapter layer normalizes requests across providers so none of the application logic is provider-specific.

## Supported providers

| Provider                       | `LLM_PROVIDER` value | Notes                                                                          |
| ------------------------------ | -------------------- | ------------------------------------------------------------------------------ |
| OpenAI                         | `openai`             |                                                                                |
| Anthropic                      | `anthropic`          |                                                                                |
| Google Gemini                  | `gemini`             |                                                                                |
| Any OpenAI-compatible endpoint | `openai-compatible`  | Covers OpenRouter, Groq, locally hosted OpenAI-compatible servers, and similar |

## Configuration

Set the following in `.env`:

```bash
LLM_PROVIDER=openai-compatible
LLM_API_KEY=your-api-key
LLM_BASE_URL=https://your-endpoint/v1   # only required for openai-compatible
LLM_MODEL=your-model-id
```

## Adapter interface

Each provider implements the same minimal contract:

```ts
interface LLMProvider {
  chat(messages: Message[], tools?: ToolDef[]): Promise<LLMResponse>;
}
```

Implementations use raw `fetch` calls rather than provider SDKs, keeping the dependency footprint small and avoiding SDK-version churn across providers.

## Choosing a model

The agent relies on tool-calling and structured JSON output for grading. Any model with reliable tool-calling support is suitable; exact model choice is left to the operator based on budget and quality preference, since this is a configuration choice rather than a fixed dependency.

## Adding a new provider

A new provider is added by implementing the `LLMProvider` interface and registering it in the adapter's provider map — no changes to the agent orchestrator or curriculum logic are needed, since both interact only with the normalized interface.
