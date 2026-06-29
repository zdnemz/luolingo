import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkAudioBinaries } from "./binaries";

let dir: string;
let execBin: string;
let plainFile: string;
let missing: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "bins-"));
  execBin = join(dir, "exec.sh");
  await Bun.write(execBin, "#!/bin/sh\ntrue\n");
  chmodSync(execBin, 0o755);
  plainFile = join(dir, "model.bin");
  await Bun.write(plainFile, "data");
  missing = join(dir, "nope");
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("checkAudioBinaries", () => {
  test("ready when both binaries are executable and the model exists", async () => {
    const r = await checkAudioBinaries({ ttsBin: execBin, sttBin: execBin, sttModel: plainFile });
    expect(r.ready).toBe(true);
    expect(r.tts.executable).toBe(true);
    expect(r.model.exists).toBe(true);
  });

  test("not ready and reports a missing binary", async () => {
    const r = await checkAudioBinaries({ ttsBin: missing, sttBin: execBin, sttModel: plainFile });
    expect(r.ready).toBe(false);
    expect(r.tts).toEqual({ path: missing, exists: false, executable: false });
  });

  test("flags a present-but-not-executable binary", async () => {
    const r = await checkAudioBinaries({ ttsBin: plainFile, sttBin: execBin, sttModel: plainFile });
    expect(r.tts.exists).toBe(true);
    expect(r.tts.executable).toBe(false);
    expect(r.ready).toBe(false);
  });

  test("not ready when the model is missing", async () => {
    const r = await checkAudioBinaries({ ttsBin: execBin, sttBin: execBin, sttModel: missing });
    expect(r.model.exists).toBe(false);
    expect(r.ready).toBe(false);
  });
});
