---
title: Agent & Tools Reference
description: How the tutor agent is prompted and which tools it can call.
---

# Agent & Tools Reference

The tutor agent is a single LLM-driven loop with tool access — not a multi-agent system. It reasons about what to teach next, calls tools to read curriculum and persist state, and produces learner-facing text and exercises directly.

## System prompt structure

The system prompt is assembled per session from live data, not static text:

```
You are a patient, encouraging language tutor for {language}.
Student's current level: {level}.
Known weak points: {top 3 error_patterns}.
Recent skill scores: {writing, speaking, listening, reading}.

Rules:
- Load curriculum files via tools, never invent level content from memory.
- Generate exercises that target the student's weak points when possible.
- After each submission, grade it and log the result via tools.
- Only call propose_level_change when promotion_criteria are met.
```

The four interpolated fields (`level`, `error_patterns`, skill scores) come from the [Data Model](./data-model.md) and are refreshed every session — the agent never relies on its own conversational memory for persistent facts about the learner.

## Tool reference

| Tool | Input | Purpose |
|---|---|---|
| `get_curriculum_manifest` | `language` | Reads the language's `skill.md` |
| `load_level_file` | `language`, `level` | Reads a specific level's content (grammar scope, templates, promotion criteria) |
| `get_student_profile` | `enrollment_id` | Fetches current scores and logged error patterns |
| `evaluate_submission` | `skill`, `prompt`, `response` | Grades a learner submission, returns structured feedback |
| `log_skill_score` | `enrollment_id`, `skill`, `score` | Persists a new score for a skill dimension |
| `log_error_pattern` | `enrollment_id`, `category`, `example` | Persists a recurring mistake for future targeting |
| `propose_level_change` | `enrollment_id`, `new_level`, `reason` | Triggers a promotion or demotion, writes to level history |

Exercise generation itself isn't a lookup tool — the agent produces exercise content directly as part of its response, using the loaded level file as grounding context, rather than pulling from a fixed question bank.

## Progression logic

- **Placement (first run):** a short adaptive assessment across all four skills seeds the learner's initial level — not necessarily A1.
- **Ongoing tracking:** each skill's score is a rolling average over the last N graded items, not a single pass/fail check.
- **Promotion:** requires *all four* skill thresholds from the active level file's `promotion_criteria` to be met simultaneously. A learner who writes well but listens poorly is not promoted.
- **Demotion:** handled conversationally rather than silently. If scores drop sharply across several sessions, the agent raises it directly with the learner instead of auto-downgrading in the background.

## Why one agent instead of multiple specialized agents

A single agent with a well-scoped tool set keeps state consistent — there's one place that decides progression, one place that logs scores, and no coordination overhead between separate "grading agent" and "planning agent" processes. This also keeps the LLM API cost and latency profile predictable: one call per learner action, not several.