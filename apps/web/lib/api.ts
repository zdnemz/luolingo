/**
 * Typed client for the tutor backend (SPEC §6 API contract). Same-origin by default; set
 * NEXT_PUBLIC_API_BASE_URL when the API is served elsewhere in dev. Server errors arrive as
 * `{error:{code,message}}` (rule 06) and are surfaced as ApiError for tutor-tone UI handling.
 */

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";

export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

function isErrorBody(v: unknown): v is { error: { code: string; message: string } } {
  return (
    typeof v === "object" &&
    v !== null &&
    "error" in v &&
    typeof (v as { error?: { code?: unknown } }).error?.code === "string"
  );
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError("network", "Couldn't reach the tutor. Check your connection and try again.");
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    if (isErrorBody(data)) throw new ApiError(data.error.code, data.error.message);
    throw new ApiError("unknown", "Something went wrong on our side. Please try again.");
  }
  return data as T;
}

export interface Enrollment {
  enrollmentId: number;
  currentLevel: string;
  language: string;
}

export interface Placement {
  level: string;
  rationale: string;
}

export interface Turn {
  content: string;
  iterations: number;
}

export function createEnrollment(language: string): Promise<Enrollment> {
  return postJson<Enrollment>("/api/enrollments", { language });
}

export function runPlacement(
  enrollmentId: number,
  language: string,
  transcript: string,
): Promise<Placement> {
  return postJson<Placement>("/api/placement", { enrollmentId, language, transcript });
}

export function sendTurn(enrollmentId: number, language: string, message: string): Promise<Turn> {
  return postJson<Turn>("/api/turn", { enrollmentId, language, message });
}
