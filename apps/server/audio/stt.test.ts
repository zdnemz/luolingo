import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transcribe } from "./stt";

let dir: string;
let okBin: string;
let failBin: string;
let audioPath: string;
let modelPath: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "stt-"));

  // Stub: echoes a fixed transcript to stdout regardless of args.
  okBin = join(dir, "ok.sh");
  await Bun.write(okBin, "#!/bin/sh\nprintf 'hello world\\n'\n");
  chmodSync(okBin, 0o755);

  failBin = join(dir, "fail.sh");
  await Bun.write(failBin, "#!/bin/sh\necho 'model missing' >&2\nexit 2\n");
  chmodSync(failBin, 0o755);

  audioPath = join(dir, "clip.wav");
  await Bun.write(audioPath, "RIFFfake");
  modelPath = join(dir, "ggml-tiny.bin");
  await Bun.write(modelPath, "model");
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("transcribe", () => {
  test("returns the trimmed transcript from the binary", async () => {
    expect(await transcribe({ audioPath, modelPath, binPath: okBin })).toBe("hello world");
  });

  test("throws when the audio file is missing", async () => {
    expect(
      transcribe({ audioPath: join(dir, "nope.wav"), modelPath, binPath: okBin }),
    ).rejects.toThrow(/audio file not found/);
  });

  test("throws with stderr detail on a non-zero exit", async () => {
    expect(transcribe({ audioPath, modelPath, binPath: failBin })).rejects.toThrow(/exit 2/);
  });
});
