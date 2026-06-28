---
title: Curriculum Authoring Guide
description: How curriculum content is structured, and how to add a new language without writing code.
---

# Curriculum Authoring Guide

Curriculum content is the part of Lingolevel designed to be edited by anyone — no code changes required. Each language is a folder of markdown files under `curriculum/`.

## Folder structure

```
curriculum/
└── <language-code>/
    ├── skill.md      # manifest the agent reads first
    ├── a1.md
    ├── a2.md
    ├── b1.md
    ├── b2.md
    ├── c1.md
    └── c2.md
```

## The manifest (`skill.md`)

This file tells the agent what levels exist and how to use them. It is intentionally short — the agent loads it first, then loads only the specific level file(s) it actually needs.

```markdown
# Language: English

code: en
levels: [a1, a2, b1, b2, c1, c2]
level_files:
a1: a1.md
a2: a2.md
b1: b1.md
b2: b2.md
c1: c1.md
c2: c2.md

## Agent Instructions

- Always load only the active level file + one level above/below
  (for placement edge cases), not the whole curriculum.
- Use the "promotion_criteria" section of the active level file
  to decide readiness — never promote on lesson count alone.
- If user requests content outside current level, briefly explain
  why, then offer either a simplified version or a stretch challenge.
```

## Level files (`a1.md`, `b2.md`, etc.)

Each level file is self-contained and must include the following sections:

### `Can-do statements`

Short list of what a learner at this level can actually do, in plain language. Used by the agent to frame feedback and exercises.

### `Grammar scope`

The grammar points in scope for this level. Keep this scoped tightly — the agent uses it as a hard boundary for what to introduce.

### `Vocabulary scope`

A description of vocabulary breadth/frequency band expected at this level (not necessarily an exhaustive word list).

### `Exercise templates (per skill)`

Short descriptions of what writing/speaking/listening/reading exercises should look like at this level. These are templates, not fixed question banks — the agent generates novel exercises following these templates.

### `Promotion criteria`

The conditions the agent checks against tracked performance before promoting a learner to the next level. Example:

```markdown
## Promotion criteria

- writing_score >= 75 (last 5 graded submissions, avg)
- speaking_score >= 70
- listening_score >= 75
- reading_score >= 75
- AND no critical grammar gap flagged in last 3 sessions
```

This section is what makes progression "agent-driven" rather than hardcoded: changing these thresholds changes the agent's actual behavior with no code deployment needed.

## Adding a new language — step by step

1. Pick a language code (ISO 639-1, e.g. `ja` for Japanese).
2. Create `curriculum/<code>/skill.md` following the manifest format above.
3. Create one file per CEFR level (`a1.md` through `c2.md`) following the level file format above.
4. Validate locally — the curriculum loader will flag missing required sections on startup.
5. Open a pull request. No application code changes are needed for a content-only contribution.

## Why CEFR (A1–C2)

Levels follow the standard Common European Framework of Reference for Languages (A1, A2, B1, B2, C1, C2) rather than a custom scale. This keeps curriculum content portable, recognizable to learners already familiar with the standard, and comparable across languages contributed by different authors.
