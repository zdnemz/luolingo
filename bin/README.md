# `bin/` — vendored audio binaries

Local CPU-only audio runs as **subprocesses** over these pinned binaries (SPEC §10). They are **not
committed** (large, platform/arch-specific); each operator/CI fetches them and verifies the hash
recorded in [`versions.json`](./versions.json).

## Required artifacts

| File | What | Pinned in |
|------|------|-----------|
| `bin/supertonic` | Supertonic TTS binary (executable) | `versions.json → supertonic` |
| `bin/whisper` | whisper.cpp binary (executable) | `versions.json → whisper` |
| `bin/models/ggml-tiny.bin` | whisper.cpp quantized model (tiny/base) | `versions.json → whisper-model` |

## Install (per machine / CI)

1. Download the pinned version for your OS/arch from the source in `versions.json`.
2. Verify the SHA-256 matches `versions.json` (reject on mismatch — never run an unverified binary).
3. Place at the `target` path; `chmod +x` the two binaries.
4. Start the server — the startup log line `audio.binaries` reports `ready: true` when all three resolve.

If any are missing the server still boots; audio endpoints return a `502 stt_error` until installed
(text-only features are unaffected).

## Pinning

`versions.json` carries `version` + `sha256` + `source` per artifact. Bump = update both fields in the
same commit and note it in the release notes. Licenses: see `THIRD_PARTY_LICENSES.md`.
