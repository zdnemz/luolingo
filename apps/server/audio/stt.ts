/**
 * Speech-to-text via the vendored whisper.cpp binary, run as a subprocess (SPEC §10, rule 03).
 *
 * Safety: invoked with an argv array (never a shell string); the audio and model paths are
 * server-controlled (the upload endpoint writes uploads to a controlled path with a generated name —
 * the client filename is never used here). Returns the transcript; empty output means no detected speech.
 *
 * Binary contract (assumed; the vendoring task pins the real binary and may adjust the argv):
 *   `<bin> -m <model> -f <audio> -nt` writes the plain transcript to stdout.
 */

export interface SttOptions {
  /** Server-controlled path to the audio file to transcribe. */
  audioPath: string;
  /** Path to the vendored whisper.cpp model (e.g. ggml-tiny.bin). */
  modelPath: string;
  /** Path to the vendored whisper.cpp binary. */
  binPath: string;
}

export async function transcribe(opts: SttOptions): Promise<string> {
  if (!(await Bun.file(opts.audioPath).exists())) {
    throw new Error(`stt: audio file not found: ${opts.audioPath}`);
  }

  const proc = Bun.spawn({
    cmd: [opts.binPath, "-m", opts.modelPath, "-f", opts.audioPath, "-nt"],
    stdout: "pipe",
    stderr: "pipe",
  });

  const out = await new Response(proc.stdout).text();
  const code = await proc.exited;
  if (code !== 0) {
    const detail = await new Response(proc.stderr).text();
    throw new Error(`stt: transcription failed (exit ${code}): ${detail.slice(0, 200)}`);
  }
  return out.trim();
}
