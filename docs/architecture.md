---
title: Architecture
description: How Lingolevel's components fit together, and the reasoning behind the design.
---

# Architecture

## Overview

Lingolevel runs as a single backend process that orchestrates four responsibilities: serving the web app, running the tutor agent, calling local audio binaries, and persisting learner state. The only component that runs off-device is the LLM call itself.

```
Browser (Next.js)
      │
      ▼
Bun + Hono backend (single process)
      ├── Tutor Agent Orchestrator (tool-calling loop)
      ├── Curriculum Loader (reads markdown files)
      ├── Progress & Memory Store (SQLite via Drizzle)
      ├── LLM Provider Adapter ──► External LLM API
      └── Audio Engine (subprocess) ──► Supertonic (TTS) / whisper.cpp (STT)
```

## Why a single process

Splitting TTS, STT, and the API into separate services (microservices, or even just separate Docker containers) multiplies idle memory overhead — each runtime has its own baseline footprint. On a 4GB RAM target, that overhead is the difference between "runs fine" and "doesn't start." Audio binaries are invoked as subprocesses from the single backend process instead, keeping memory usage close to what one application actually needs.

## Why subprocess instead of native bindings

Native Node/Bun addons for ML binaries are commonly architecture- and platform-specific, and a crash inside a native addon can take down the whole process. Invoking compiled binaries via stdin/stdout as subprocesses keeps the audio engine: (a) portable across platforms without rebuilding bindings, and (b) isolated — if TTS or STT crashes, it doesn't take the API server down with it.

## Why the LLM is the only non-local component

Running a capable LLM locally on a no-GPU, 4GB RAM machine isn't feasible. Rather than compromising on model quality to fit that constraint, Lingolevel delegates reasoning to an external API and keeps everything else — audio processing, state, the web server — fully local. This also means learners aren't locked into a specific model: any OpenAI-compatible or supported provider can be swapped in via configuration.

## Component responsibilities

| Component                | Responsibility                                                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Tutor Agent Orchestrator | Runs the tool-calling loop: reads curriculum, generates exercises, grades responses, updates memory, decides on level changes |
| Curriculum Loader        | Reads `skill.md` manifests and level files from `curriculum/`, validates structure                                            |
| Progress & Memory Store  | Persists scores, error patterns, and level history in SQLite                                                                  |
| LLM Provider Adapter     | Normalizes requests/responses across supported LLM providers                                                                  |
| Audio Engine             | Wraps Supertonic and whisper.cpp binaries as subprocess calls, handles caching of synthesized audio                           |

See [Agent & Tools Reference](./agent-and-tools.md) for how the orchestrator's tool-calling loop is structured, and [Data Model](./data-model.md) for the underlying schema.
