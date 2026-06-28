import { app } from "./app";
import { loadSettings, redactedSummary } from "./config/settings";
import { log } from "./logger";

const settings = loadSettings();
log("info", "server.start", redactedSummary(settings));

// Bun reads this default export: { port, fetch } → starts the server.
export default {
  port: settings.port,
  fetch: app.fetch,
};
