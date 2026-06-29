# Third-Party Licenses

Luolingo bundles/vendors third-party components at runtime. Their licenses are listed here (SPEC §17,
rule 09). Vendored audio binaries are fetched per `bin/README.md`; bundled model weights carry their
own terms — confirm them when pinning a version.

## Audio (vendored in `bin/`, not committed)

| Component | Use | Project / License |
|-----------|-----|-------------------|
| Supertonic | Text-to-speech binary | https://github.com/supertone-inc/supertonic — confirm the upstream license for the pinned release |
| whisper.cpp | Speech-to-text binary | https://github.com/ggerganov/whisper.cpp — MIT |
| ggml whisper model (`ggml-tiny`) | STT model weights | https://huggingface.co/ggerganov/whisper.cpp — model weights carry their own terms; verify before redistribution |

> When pinning a new version in `bin/versions.json`, re-confirm each component's license and update this
> table. Do not redistribute model weights without checking their terms.
