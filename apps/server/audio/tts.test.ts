import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { synthesize } from "./tts";

let dir: string;
let okBin: string;
let failBin: string;
let countBin: string;
let countFile: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "tts-"));

  // Stub "binary": reads stdin, emits fake WAV bytes on stdout. Ignores args.
  okBin = join(dir, "ok.sh");
  await Bun.write(okBin, "#!/bin/sh\ncat > /dev/null\nprintf 'FAKEWAV'\n");
  chmodSync(okBin, 0o755);

  // Stub that fails.
  failBin = join(dir, "fail.sh");
  await Bun.write(failBin, "#!/bin/sh\ncat > /dev/null\necho 'boom' >&2\nexit 3\n");
  chmodSync(failBin, 0o755);

  // Stub that appends a line to a file each run, so we can detect cache hits (no re-run).
  countFile = join(dir, "runs.log");
  countBin = join(dir, "count.sh");
  await Bun.write(countBin, `#!/bin/sh\ncat > /dev/null\necho x >> "${countFile}"\nprintf 'WAV'\n`);
  chmodSync(countBin, 0o755);
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("synthesize", () => {
  test("runs the binary and writes a cached WAV file", async () => {
    const out = await synthesize({ text: "hello", voice: "en", binPath: okBin, cacheDir: dir });
    expect(out.endsWith(".wav")).toBe(true);
    expect(await Bun.file(out).text()).toBe("FAKEWAV");
  });

  test("a second call with the same text+voice hits the cache (no re-run)", async () => {
    const opts = { text: "drill phrase", voice: "en", binPath: countBin, cacheDir: dir };
    await synthesize(opts);
    await synthesize(opts);
    const runs = (await Bun.file(countFile).text()).trim().split("\n").length;
    expect(runs).toBe(1); // binary ran once despite two calls
  });

  test("different voice is a different cache entry", async () => {
    const a = await synthesize({ text: "same", voice: "en", binPath: okBin, cacheDir: dir });
    const b = await synthesize({ text: "same", voice: "fr", binPath: okBin, cacheDir: dir });
    expect(a).not.toBe(b);
  });

  test("rejects an unsafe voice (arg-injection guard)", async () => {
    expect(
      synthesize({ text: "x", voice: "--out=/etc/passwd", binPath: okBin, cacheDir: dir }),
    ).rejects.toThrow(/invalid voice/);
  });

  test("rejects empty text", async () => {
    expect(synthesize({ text: "  ", voice: "en", binPath: okBin, cacheDir: dir })).rejects.toThrow(
      /text is required/,
    );
  });

  test("throws with stderr detail on a non-zero exit", async () => {
    expect(synthesize({ text: "x", voice: "en", binPath: failBin, cacheDir: dir })).rejects.toThrow(
      /exit 3/,
    );
  });
});
