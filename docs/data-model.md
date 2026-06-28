---
title: Data Model
description: Database schema reference for Lingolevel's SQLite store.
---

# Data Model

Lingolevel uses SQLite via Drizzle ORM. The schema is intentionally simple — a single-user MVP doesn't need multi-tenant complexity, and SQLite keeps the entire persistence layer to one file with no separate database service.

## Tables

### `users`

Single row in the MVP (single-user deployment).
| Field | Type | Notes |
|---|---|---|
| `id` | integer | Primary key |
| `created_at` | timestamp | |

### `languages`

| Field  | Type    | Notes                           |
| ------ | ------- | ------------------------------- |
| `id`   | integer | Primary key                     |
| `code` | text    | ISO 639-1 code, e.g. `en`, `ja` |
| `name` | text    | Display name                    |

### `enrollments`

A learner's progress in one language.
| Field | Type | Notes |
|---|---|---|
| `id` | integer | Primary key |
| `user_id` | integer | FK → `users` |
| `language_id` | integer | FK → `languages` |
| `current_level` | text | e.g. `a1`, `b2` |
| `placement_completed_at` | timestamp | Nullable until placement test is done |

### `skill_scores`

Time-series of per-skill performance.
| Field | Type | Notes |
|---|---|---|
| `id` | integer | Primary key |
| `enrollment_id` | integer | FK → `enrollments` |
| `skill` | text | `writing` \| `speaking` \| `listening` \| `reading` |
| `score` | integer | 0–100 |
| `recorded_at` | timestamp | |

### `exercise_log`

Every exercise a learner has done, with grading detail.
| Field | Type | Notes |
|---|---|---|
| `id` | integer | Primary key |
| `enrollment_id` | integer | FK → `enrollments` |
| `skill` | text | |
| `prompt` | text | The exercise as presented |
| `response` | text | Learner's submission (or transcript, for speaking) |
| `feedback_json` | text | Structured grading output (see below) |
| `score` | integer | |
| `created_at` | timestamp | |

### `level_history`

Audit trail of every promotion/demotion decision.
| Field | Type | Notes |
|---|---|---|
| `id` | integer | Primary key |
| `enrollment_id` | integer | FK → `enrollments` |
| `from_level` | text | |
| `to_level` | text | |
| `reason` | text | Agent's stated reasoning for the change |
| `decided_at` | timestamp | |

### `error_patterns`

Recurring mistakes, used to bias future exercise generation.
| Field | Type | Notes |
|---|---|---|
| `id` | integer | Primary key |
| `enrollment_id` | integer | FK → `enrollments` |
| `category` | text | e.g. `subject_verb_agreement` |
| `example` | text | A concrete instance of the mistake |
| `frequency` | integer | Times observed |
| `last_seen_at` | timestamp | |

## Structured grading output (`feedback_json`)

Writing and speaking exercises are graded by the LLM into a consistent JSON shape, stored as-is in `exercise_log.feedback_json`:

```json
{
  "corrected_text": "...",
  "errors": [
    {
      "span": "he go",
      "type": "subject_verb_agreement",
      "fix": "he goes",
      "explanation": "..."
    }
  ],
  "score": 0,
  "encouragement": "..."
}
```

## Why `error_patterns` is a separate table

Without it, the agent would have to re-derive a learner's weak points from the full `exercise_log` history on every session — expensive and inconsistent as history grows. A maintained frequency table keeps "what does this learner struggle with" a cheap, direct query, which is what makes persistent personalization practical rather than just a nice idea.
