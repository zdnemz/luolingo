import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AudioRouteDeps, audioRoutes } from "./audio";

let dir: string;
let deps: AudioRouteDeps;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "audio-route-"));
  const bin = join(dir, "whisper.sh");
  await Bun.write(bin, "#!/bin/sh\nprintf 'transcribed text\\n'\n");
  chmodSync(bin, 0o755);
  const model = join(dir, "model.bin");
  await Bun.write(model, "m");
  deps = { sttBinPath: bin, sttModelPath: model, uploadDir: dir };
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

function upload(bytes: string, type: string, filename: string): FormData {
  const fd = new FormData();
  fd.set("file", new File([bytes], filename, { type }));
  return fd;
}

describe("POST /api/transcribe", () => {
  test("transcribes a valid upload and cleans up the temp file", async () => {
    const res = await audioRoutes(deps).request("/api/transcribe", {
      method: "POST",
      body: upload("RIFFfakeaudio", "audio/wav", "evil/../../name.wav"),
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { transcript: string }).transcript).toBe("transcribed text");
    // no leftover upload files (only the stub bin + model remain)
    const left = (await readdir(dir)).filter((f) => f.endsWith(".wav"));
    expect(left).toEqual([]);
  });

  test("rejects an unsupported content type", async () => {
    const res = await audioRoutes(deps).request("/api/transcribe", {
      method: "POST",
      body: upload("x", "application/zip", "clip.dat"),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("unsupported_type");
  });

  test("rejects an empty file", async () => {
    const res = await audioRoutes(deps).request("/api/transcribe", {
      method: "POST",
      body: upload("", "audio/wav", "empty.wav"),
    });
    expect(res.status).toBe(400);
  });

  test("rejects a missing file field", async () => {
    const res = await audioRoutes(deps).request("/api/transcribe", {
      method: "POST",
      body: new FormData(),
    });
    expect(res.status).toBe(400);
  });
});
