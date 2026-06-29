export type LogLevel = "info" | "warn" | "error";

/**
 * Structured single-line JSON log to stdout — grep-able, low overhead.
 * Redaction is the caller's responsibility: never pass secrets in `fields`.
 */
export function log(level: LogLevel, event: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ ts: new Date().toISOString(), level, event, ...fields }));
}
