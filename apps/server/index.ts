import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { app } from "./app";
import { checkAudioBinaries } from "./audio/binaries";
import { transcribe } from "./audio/stt";
import { synthesize } from "./audio/tts";
import { loadSettings, redactedSummary } from "./config/settings";
import { createDb } from "./db/client";
import { backupAndMigrate } from "./db/migrate";
import { createProvider } from "./llm-adapter/provider-factory";
import { log } from "./logger";
import { agentRoutes } from "./routes/agent";
import { audioRoutes } from "./routes/audio";
import { listeningRoutes } from "./routes/listening";
import { progressRoutes } from "./routes/progress";
import { readingRoutes } from "./routes/reading";
import { speakingRoutes } from "./routes/speaking";
import { writingRoutes } from "./routes/writing";

/** Curriculum lives in the repo's `curriculum/` directory (data read at runtime). */
const CURRICULUM_DIR = "curriculum";
/** Vendored audio binaries + a controlled upload dir (see bin/README.md / getting-started). */
const TTS_BIN = "bin/supertonic";
const STT_BIN = "bin/whisper";
const STT_MODEL = "bin/models/ggml-tiny.bin";
const UPLOAD_DIR = "data/uploads";
const TTS_CACHE_DIR = "data/tts-cache";
const TTS_VOICE = "default";

const settings = loadSettings();

if (settings.dbPath !== ":memory:") {
  mkdirSync(dirname(settings.dbPath), { recursive: true });
}
const { db } = createDb(settings.dbPath);
backupAndMigrate(db, settings.dbPath);

mkdirSync(UPLOAD_DIR, { recursive: true });
mkdirSync(TTS_CACHE_DIR, { recursive: true });

const agentDeps = { provider: createProvider(settings), db, curriculumDir: CURRICULUM_DIR };

// Bind the vendored audio wrappers to config; the skill routes depend on these (testable, injectable).
const speak = async (text: string): Promise<Uint8Array> => {
  const wavPath = await synthesize({
    text,
    voice: TTS_VOICE,
    binPath: TTS_BIN,
    cacheDir: TTS_CACHE_DIR,
  });
  return new Uint8Array(await Bun.file(wavPath).arrayBuffer());
};
const transcribeAudio = (audioPath: string): Promise<string> =>
  transcribe({ audioPath, modelPath: STT_MODEL, binPath: STT_BIN });

app.route("/", agentRoutes(agentDeps));
app.route("/", writingRoutes(agentDeps));
app.route("/", readingRoutes(agentDeps));
app.route("/", listeningRoutes({ ...agentDeps, speak }));
app.route(
  "/",
  speakingRoutes({ ...agentDeps, speak, transcribe: transcribeAudio, uploadDir: UPLOAD_DIR }),
);
app.route("/", progressRoutes({ db }));
app.route(
  "/",
  audioRoutes({ sttBinPath: STT_BIN, sttModelPath: STT_MODEL, uploadDir: UPLOAD_DIR }),
);

const audio = await checkAudioBinaries({ ttsBin: TTS_BIN, sttBin: STT_BIN, sttModel: STT_MODEL });
log("info", "audio.binaries", {
  ready: audio.ready,
  tts: audio.tts.executable,
  stt: audio.stt.executable,
  model: audio.model.exists,
});

log("info", "server.start", { ...redactedSummary(settings), migrated: true });

// Bun reads this default export: { port, fetch } → starts the server.
export default {
  port: settings.port,
  fetch: app.fetch,
};
