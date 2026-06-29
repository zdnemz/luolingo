/**
 * Audio upload → STT route (SPEC §10, rules 03/06). Accepts an untrusted browser audio upload and
 * transcribes it via the whisper.cpp wrapper. File-upload safety: enforce a size limit and a
 * content-type allowlist, ignore the client-provided filename (generate our own), write to a
 * controlled directory, and always clean up. Errors use the `{error:{code,message}}` shape and never
 * leak internal detail.
 */

import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { Context } from "hono";
import { Hono } from "hono";
import { transcribe } from "../audio/stt";
import { log } from "../logger";

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_TYPES: Record<string, string> = {
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
};

/** Thrown by saveAudioUpload with the HTTP status + code a route should surface. */
export class UploadError extends Error {
  status: 400 | 413;
  code: string;
  constructor(status: 400 | 413, code: string, message: string) {
    super(message);
    this.name = "UploadError";
    this.status = status;
    this.code = code;
  }
}

/**
 * Validate an untrusted browser audio upload and write it to a controlled path (rule 03). Single
 * source of the upload-safety policy (size cap, content-type allowlist, generated filename) reused by
 * every route that accepts audio. Caller owns cleanup of the returned path.
 */
export async function saveAudioUpload(file: unknown, uploadDir: string): Promise<string> {
  if (!(file instanceof File))
    throw new UploadError(400, "bad_request", "a 'file' audio upload is required");
  if (file.size === 0) throw new UploadError(400, "bad_request", "uploaded file is empty");
  if (file.size > MAX_BYTES)
    throw new UploadError(413, "too_large", "audio exceeds the 10MB limit");
  const ext = ALLOWED_TYPES[file.type];
  if (!ext) throw new UploadError(400, "unsupported_type", `unsupported audio type '${file.type}'`);
  // Generate our own name — never trust the client filename.
  const path = join(uploadDir, `${randomUUID()}.${ext}`);
  await Bun.write(path, await file.arrayBuffer());
  return path;
}

export interface AudioRouteDeps {
  sttBinPath: string;
  sttModelPath: string;
  /** Controlled directory for transient uploads. */
  uploadDir: string;
}

function fail(c: Context, status: 400 | 413 | 502, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

export function audioRoutes(deps: AudioRouteDeps): Hono {
  const routes = new Hono();

  routes.post("/api/transcribe", async (c) => {
    let file: unknown;
    try {
      file = (await c.req.parseBody()).file;
    } catch {
      return fail(c, 400, "bad_request", "expected multipart form-data with a 'file' field");
    }

    let audioPath: string;
    try {
      audioPath = await saveAudioUpload(file, deps.uploadDir);
    } catch (e) {
      if (e instanceof UploadError) return fail(c, e.status, e.code, e.message);
      throw e;
    }

    try {
      const transcript = await transcribe({
        audioPath,
        modelPath: deps.sttModelPath,
        binPath: deps.sttBinPath,
      });
      return c.json({ transcript });
    } catch (e) {
      log("error", "api.transcribe_failed", { cause: (e as Error).message });
      return fail(c, 502, "stt_error", "could not transcribe the audio");
    } finally {
      await rm(audioPath, { force: true });
    }
  });

  return routes;
}
