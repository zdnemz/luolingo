# LingoLevel

![License](https://img.shields.io/badge/license-MIT-blue)
![Runtime](https://img.shields.io/badge/runtime-Bun-f472b6)
![Self-Hosted](https://img.shields.io/badge/self--hosted-yes-success)
![Hardware](https://img.shields.io/badge/runs%20on-4GB%20RAM%2C%20no%20GPU-orange)

> **An AI tutor that decides your level itself — not a flashcard app pretending to be one.**

LingoLevel is an open-source, self-hosted language learning agent. It doesn't route you through a fixed lesson tree. It assesses you, remembers exactly what you struggle with, decides when you've actually earned the next level, and writes new exercises on the spot — the way a real tutor would, not the way a content management system would.

---

## Why this exists

Every popular language app works the same way underneath the gamification: a fixed graph of lessons, the same exercises for everyone at "Unit 4," streaks and hearts standing in for actual assessment. None of it adapts to *you* — it adapts to keeping you opening the app.

LingoLevel removes the fixed graph entirely. There is no lesson tree to "complete." There's an agent that holds a model of where you actually are — across writing, speaking, listening, and reading independently — and teaches accordingly.

## What makes it different

**🧠 The agent decides your level — you don't unlock it, it recognizes it.**
Progression isn't "finish 10 exercises, get a checkmark." The agent tracks your performance across all four skills and only promotes you when every one of them backs it up. No more being "B2" at grammar quizzes while you can barely follow a real conversation.

**📝 Curriculum is just markdown — anyone can teach a new language.**
Every language's content lives in plain `.md` files (`a1.md` through `c2.md`, plus a manifest the agent reads first). Adding Korean, Swahili, or Indonesian to the platform is a pull request of text files — zero code required. This is deliberately built to make community contribution trivial.

**💾 It actually remembers you.**
Your recurring mistakes are logged, not forgotten the moment the session ends. Struggling with subjunctive mood for three weeks straight? The agent knows, and keeps working it into new exercises until it's not a struggle anymore.

**🔒 Your data, your model, your machine.**
Speech-to-text and text-to-speech run entirely on your own device — your voice never leaves your machine. Only text goes out, and only to whichever LLM provider *you* choose and pay for. No vendor lock-in, no mandatory cloud account, no telemetry.

**🪶 Genuinely lightweight — not "lightweight" with an asterisk.**
This isn't a Docker Compose stack of five containers that happens to fit on a laptop. The full stack — backend, database, TTS, STT — runs as a single process designed to be comfortable on 4GB of RAM with no GPU. If you have an old laptop gathering dust, it's enough.

## A full tutor, not a translation quiz

| Skill | What it does |
|---|---|
| **Writing** | Generates prompts at your level, grades submissions, returns structured grammar feedback with explanations — not just a score |
| **Speaking** | Generates spoken prompts (local TTS), records your response, transcribes and evaluates pronunciation/fluency (local STT) |
| **Listening** | Generates audio dialogues and comprehension questions tailored to your current level |
| **Reading** | Generates passages and comprehension checks scoped to your vocabulary and grammar range |
| **Grammar** | Every writing submission gets structured, explained corrections — not a red underline with no context |

## How a session actually feels

1. You open the app. The agent already knows your level, your recent scores, and what you got wrong last time.
2. It picks a skill — or you do — and generates an exercise on the spot, often targeting your known weak points.
3. You respond. It grades you immediately, with specific, human-sounding feedback.
4. When (and only when) your performance across all four skills genuinely supports it, it tells you you've leveled up — and explains why.

## Under the hood

| Layer | Choice |
|---|---|
| Runtime | Bun |
| Backend | Hono |
| Frontend | Next.js |
| Database | SQLite + Drizzle ORM |
| Text-to-speech | Supertonic (local, CPU-only) |
| Speech-to-text | whisper.cpp (local, CPU-only) |
| Reasoning | Any OpenAI-compatible or major LLM provider — your choice |

## Quick start

```bash
git clone https://github.com/zdnemz/lingolevel.git
cd lingolevel
bun install

cp .env.example .env
# add your LLM provider API key in .env

bun run dev
```

Full setup and configuration details live in [`docs/getting-started.md`](./docs/getting-started.md).

## Documentation

Architecture, curriculum authoring, agent design, and provider configuration are all covered in [`/docs`](./docs/index.md) — including the guide to adding a new language, which is the easiest way to contribute.

## Contributing

The fastest way to make an impact on this project doesn't require touching a line of code: **add a language**. See [`docs/curriculum-guide.md`](./docs/curriculum-guide.md) for the format and [`docs/contributing.md`](./docs/contributing.md) for the full process.

## License

MIT for all code in this repository. Bundled model weights (Supertonic) carry their own license terms — see [`THIRD_PARTY_LICENSES.md`](./THIRD_PARTY_LICENSES.md).