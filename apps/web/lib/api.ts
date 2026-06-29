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

async function getJson<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`);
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

async function postForm<T>(path: string, form: FormData): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { method: "POST", body: form });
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

// Mirrors the server GrammarFeedback contract (apps/server/agent/grammar-feedback.ts).
export interface GrammarError {
  span: string;
  type: string;
  fix: string;
  explanation: string;
}

export interface GrammarFeedback {
  correctedText: string;
  errors: GrammarError[];
  score: number;
  encouragement: string;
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

export type Skill = "writing" | "speaking" | "listening" | "reading";

export interface Progress {
  currentLevel: string;
  scoresBySkill: Record<Skill, number[]>;
  errorPatterns: { category: string; example?: string; frequency: number }[];
}

export function getProgress(enrollmentId: number): Promise<Progress> {
  return getJson<Progress>(`/api/progress?enrollmentId=${enrollmentId}`);
}

export interface ReadingQuestion {
  prompt: string;
  options: string[];
  answerIndex: number;
}

export interface ReadingExercise {
  passage: string;
  questions: ReadingQuestion[];
}

export interface ReadingResult {
  score: number;
  correctCount: number;
  total: number;
  encouragement: string;
}

export function getReadingExercise(
  enrollmentId: number,
  language: string,
): Promise<ReadingExercise> {
  return postJson<ReadingExercise>("/api/reading/exercise", { enrollmentId, language });
}

export function submitReading(
  enrollmentId: number,
  passage: string,
  questions: ReadingQuestion[],
  answers: number[],
): Promise<ReadingResult> {
  return postJson<ReadingResult>("/api/reading/submit", {
    enrollmentId,
    passage,
    questions,
    answers,
  });
}

export interface ListeningExercise {
  audio: string; // data:audio/wav;base64,...
  passage: string;
  questions: ReadingQuestion[];
}

export function getListeningExercise(
  enrollmentId: number,
  language: string,
): Promise<ListeningExercise> {
  return postJson<ListeningExercise>("/api/listening/exercise", { enrollmentId, language });
}

export function submitListening(
  enrollmentId: number,
  passage: string,
  questions: ReadingQuestion[],
  answers: number[],
): Promise<ReadingResult> {
  return postJson<ReadingResult>("/api/listening/submit", {
    enrollmentId,
    passage,
    questions,
    answers,
  });
}

export interface SpeakingExercise {
  prompt: string;
  audio: string;
}

export function getSpeakingExercise(
  enrollmentId: number,
  language: string,
): Promise<SpeakingExercise> {
  return postJson<SpeakingExercise>("/api/speaking/exercise", { enrollmentId, language });
}

export function submitSpeaking(
  enrollmentId: number,
  prompt: string,
  audio: Blob,
): Promise<{ transcript: string; feedback: GrammarFeedback }> {
  const form = new FormData();
  form.set("enrollmentId", String(enrollmentId));
  form.set("prompt", prompt);
  form.set("file", audio, "answer.webm");
  return postForm<{ transcript: string; feedback: GrammarFeedback }>("/api/speaking/submit", form);
}

export function getWritingExercise(
  enrollmentId: number,
  language: string,
): Promise<{ exercise: string }> {
  return postJson<{ exercise: string }>("/api/writing/exercise", { enrollmentId, language });
}

export function submitWriting(
  enrollmentId: number,
  prompt: string,
  response: string,
): Promise<GrammarFeedback> {
  return postJson<GrammarFeedback>("/api/writing/submit", { enrollmentId, prompt, response });
}
