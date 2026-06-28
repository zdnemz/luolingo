---
title: Audio Pipeline
description: How local text-to-speech and speech-to-text are wired into Lingolevel.
---

# Audio Pipeline

Speaking and listening exercises run entirely on local CPU — no audio data is sent to any external service.

## Text-to-speech: Supertonic

Speaking and listening exercises use [Supertonic](https://github.com/supertone-inc/supertonic), a compact ONNX-based TTS model designed to run efficiently on CPU-only hardware.

- Invoked as a subprocess per request, not as a native binding.
- Output is cached on disk, keyed by a hash of `(text, voice)`, since drills frequently repeat the same phrases — this avoids re-synthesizing identical audio.
- Binaries are vendored under `bin/` per supported platform/architecture.

## Speech-to-text: whisper.cpp

Speaking exercises are evaluated using [whisper.cpp](https://github.com/ggml-org/whisper.cpp) with a quantized tiny/base model.

- The browser records the learner's response and uploads the audio.
- The backend invokes whisper.cpp as a subprocess to produce a transcript.
- The transcript is passed to the LLM alongside the expected response for pronunciation and fluency feedback — the comparison isn't purely string-matching.

## Why subprocess, not native bindings

Both binaries are invoked via stdin/stdout rather than as native Bun/Node addons. This keeps:

- **Portability** — no per-platform native module rebuilds.
- **Isolation** — a crash in the audio binary doesn't take down the main server process.

## Performance expectations

| Stage | Typical latency on a 4GB RAM, no-GPU machine |
|---|---|
| TTS synthesis (one sentence) | Sub-second |
| STT transcription (short utterance) | 1–3 seconds |

This is adequate for turn-based speaking drills (record → evaluate → respond), but not for real-time conversational speech — see the current model's limitations if building features that assume live back-and-forth audio.

## Swapping models

Both the TTS voice and the whisper.cpp model size are configuration choices, not hardcoded. Operators on stronger hardware can substitute a larger whisper.cpp model for better transcription accuracy at the cost of latency; this is a deployment-time tradeoff rather than a code change.