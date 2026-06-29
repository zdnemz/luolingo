/**
 * Text-to-speech via the vendored Supertonic binary, run as a subprocess (SPEC §10, rule 03).
 *
 * Safety: the binary is invoked with an argv array (never a shell string), text is fed on stdin (never
 * interpolated into args), and `voice` is restricted to a safe token so it can't smuggle extra flags.
 * Output is cached on disk keyed by hash(text+voice) so repeated drill phrases aren't re-synthesized.
 *
 * Binary contract (assumed; the vendoring task pins the real binary and may adjust the argv):
 *   `<bin> --voice <voice>` reads UTF-8 text on stdin and writes WAV bytes to stdout.
 */

import { join } from "node:path";

export interface TtsOptions {
  text: string;
  voice: string;
  /** Path to the vendored Supertonic binary. */
  binPath: string;
  /** Directory for cached WAV output (created if missing). */
  cacheDir: string;
}

const VOICE_RE = /^[a-z0-9_-]+$/i;

function cacheKey(text: string, voice: string): string {
  return new Bun.CryptoHasher("sha256").update(voice).update("\0").update(text).digest("hex");
}

/** Synthesize `text` to a cached WAV file and return its path. Cache hit skips the subprocess. */
export async function synthesize(opts: TtsOptions): Promise<string> {
  if (!opts.text.trim()) throw new Error("tts: text is required");
  if (!VOICE_RE.test(opts.voice)) throw new Error(`tts: invalid voice '${opts.voice}'`);

  const cachePath = join(opts.cacheDir, `${cacheKey(opts.text, opts.voice)}.wav`);
  if (await Bun.file(cachePath).exists()) return cachePath;

  const proc = Bun.spawn({
    cmd: [opts.binPath, "--voice", opts.voice],
    stdin: Buffer.from(opts.text, "utf8"),
    stdout: "pipe",
    stderr: "pipe",
  });

  const audio = await new Response(proc.stdout).arrayBuffer();
  const code = await proc.exited;
  if (code !== 0) {
    const detail = await new Response(proc.stderr).text();
    throw new Error(`tts: synthesis failed (exit ${code}): ${detail.slice(0, 200)}`);
  }
  if (audio.byteLength === 0) throw new Error("tts: synthesis produced no audio");

  await Bun.write(cachePath, audio);
  return cachePath;
}
