import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { app } from "./app";
import { checkAudioBinaries } from "./audio/binaries";
import { loadSettings, redactedSummary } from "./config/settings";
import { createDb } from "./db/client";
import { backupAndMigrate } from "./db/migrate";
import { createProvider } from "./llm-adapter/provider-factory";
import { log } from "./logger";
import { agentRoutes } from "./routes/agent";
import { audioRoutes } from "./routes/audio";
import { progressRoutes } from "./routes/progress";
import { readingRoutes } from "./routes/reading";
import { writingRoutes } from "./routes/writing";

/** Curriculum lives in the repo's `curriculum/` directory (data read at runtime). */
const CURRICULUM_DIR = "curriculum";
/** Vendored audio binaries + a controlled upload dir (see bin/README.md / getting-started). */
const TTS_BIN = "bin/supertonic";
const STT_BIN = "bin/whisper";
const STT_MODEL = "bin/models/ggml-tiny.bin";
const UPLOAD_DIR = "data/uploads";

const settings = loadSettings();

if (settings.dbPath !== ":memory:") {
  mkdirSync(dirname(settings.dbPath), { recursive: true });
}
const { db } = createDb(settings.dbPath);
backupAndMigrate(db, settings.dbPath);

mkdirSync(UPLOAD_DIR, { recursive: true });

const agentDeps = { provider: createProvider(settings), db, curriculumDir: CURRICULUM_DIR };
app.route("/", agentRoutes(agentDeps));
app.route("/", writingRoutes(agentDeps));
app.route("/", readingRoutes(agentDeps));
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
