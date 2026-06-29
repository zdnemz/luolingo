/**
 * Audio binary integrity/existence check (SPEC §10, rule 09). The vendored Supertonic/whisper.cpp
 * binaries + model are pinned in `bin/` (see bin/README.md). At startup we report which are present and
 * executable so a misconfigured install is obvious (rule 08). Audio is optional — a missing binary
 * degrades to "audio off", it does not crash the text-only server.
 */

import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";

export interface BinaryStatus {
  path: string;
  exists: boolean;
  executable: boolean;
}

export interface AudioBinaries {
  ttsBin: string;
  sttBin: string;
  sttModel: string;
}

export interface AudioBinaryReport {
  tts: BinaryStatus;
  stt: BinaryStatus;
  model: { path: string; exists: boolean };
  /** True only when both binaries are executable and the model file is present. */
  ready: boolean;
}

async function checkExecutable(path: string): Promise<BinaryStatus> {
  try {
    await access(path, constants.X_OK);
    return { path, exists: true, executable: true };
  } catch {
    try {
      await stat(path);
      return { path, exists: true, executable: false };
    } catch {
      return { path, exists: false, executable: false };
    }
  }
}

export async function checkAudioBinaries(b: AudioBinaries): Promise<AudioBinaryReport> {
  const [tts, stt, model] = await Promise.all([
    checkExecutable(b.ttsBin),
    checkExecutable(b.sttBin),
    checkExecutable(b.sttModel),
  ]);
  return {
    tts,
    stt,
    model: { path: b.sttModel, exists: model.exists },
    ready: tts.executable && stt.executable && model.exists,
  };
}
