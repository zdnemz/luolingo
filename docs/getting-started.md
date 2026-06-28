---
title: Getting Started
description: How to install, configure, and run a Lingolevel instance.
---

# Getting Started

## Requirements

- [Bun](https://bun.sh) (latest stable)
- An API key from at least one supported LLM provider (see [LLM Providers](./llm-providers.md))
- ~4GB RAM, no GPU required — Lingolevel is designed to run comfortably on modest hardware

## Installation

```bash
git clone https://github.com/<your-org>/lingolevel.git
cd lingolevel
bun install
```

## Configuration

Copy the example environment file and fill in your values:

```bash
cp .env.example .env
```

Key variables:

| Variable       | Description                                                                                     |
| -------------- | ----------------------------------------------------------------------------------------------- |
| `LLM_PROVIDER` | Which adapter to use: `openai`, `anthropic`, `gemini`, or `openai-compatible`                   |
| `LLM_API_KEY`  | API key for the selected provider                                                               |
| `LLM_BASE_URL` | Only required for `openai-compatible` (e.g. OpenRouter, Groq, a local OpenAI-compatible server) |
| `LLM_MODEL`    | Model identifier to use for agent reasoning                                                     |
| `DB_PATH`      | Path to the SQLite database file (created automatically if missing)                             |

## Running locally

```bash
bun run dev
```

This starts the backend (Hono on Bun) and the Next.js frontend. On first run, the database is initialized automatically and the onboarding flow will guide you through your first placement assessment.

## Running in production

```bash
bun run build
bun run start
```

A single Bun process serves both the API and the built frontend. No reverse proxy or separate services are required for a basic single-user deployment, though placing it behind a reverse proxy (e.g. Caddy, Nginx) for TLS is recommended if exposing it beyond localhost.

## Verifying the audio pipeline

Lingolevel vendors the Supertonic (TTS) and whisper.cpp (STT) binaries under `bin/`. On first run, the server checks that both binaries are present and executable for your platform/architecture. If a binary is missing for your platform, consult [Audio Pipeline](./audio-pipeline.md) for build/download instructions.
