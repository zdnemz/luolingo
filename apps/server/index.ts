import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { app } from "./app";
import { loadSettings, redactedSummary } from "./config/settings";
import { createDb } from "./db/client";
import { backupAndMigrate } from "./db/migrate";
import { createProvider } from "./llm-adapter/provider-factory";
import { log } from "./logger";
import { agentRoutes } from "./routes/agent";

/** Curriculum lives in the repo's `curriculum/` directory (data read at runtime). */
const CURRICULUM_DIR = "curriculum";

const settings = loadSettings();

if (settings.dbPath !== ":memory:") {
  mkdirSync(dirname(settings.dbPath), { recursive: true });
}
const { db } = createDb(settings.dbPath);
backupAndMigrate(db, settings.dbPath);

app.route(
  "/",
  agentRoutes({ provider: createProvider(settings), db, curriculumDir: CURRICULUM_DIR }),
);

log("info", "server.start", { ...redactedSummary(settings), migrated: true });

// Bun reads this default export: { port, fetch } → starts the server.
export default {
  port: settings.port,
  fetch: app.fetch,
};
