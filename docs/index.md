---
title: Introduction
description: What Lingolevel is, how it works, and how the documentation is organized.
---

# Introduction

Lingolevel is a self-hosted, AI-agent-driven language tutor. Instead of routing every learner through the same fixed lesson tree, a single LLM-powered agent assesses the learner, tracks performance per skill over time, and decides progression itself based on criteria defined in the curriculum content.

This documentation covers how the system is built, how to configure it, and — most importantly for contributors — how to extend it to new languages without writing any code.

## How the docs are organized

- **[Getting Started](./getting-started.md)** — install, configure, and run an instance.
- **[Architecture](./architecture.md)** — how the pieces fit together and why.
- **[Curriculum Authoring Guide](./curriculum-guide.md)** — the format for `skill.md` and level files; how to add a new language.
- **[Agent & Tools Reference](./agent-and-tools.md)** — the tutor agent's system prompt design and the tools it can call.
- **[LLM Providers](./llm-providers.md)** — supported providers and how to configure them.
- **[Audio Pipeline](./audio-pipeline.md)** — how local text-to-speech and speech-to-text are wired up.
- **[Data Model](./data-model.md)** — database schema reference.
- **[Contributing](./contributing.md)** — how to propose changes, with curriculum contributions as the primary path.

## Design philosophy in one paragraph

Progression is earned, not configured. The application code has no concept of "level 3 unlocks at lesson 10" — that logic doesn't exist anywhere in the codebase. Instead, each level's content file defines its own promotion criteria in plain language, and the agent evaluates a learner's actual tracked performance against those criteria. This keeps the platform's behavior fully editable by anyone who can write markdown, without touching application code.
