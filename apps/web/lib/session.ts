/**
 * Minimal client-side enrollment context. Single-user MVP has no auth/session backend, so the active
 * enrollment (set at onboarding) is remembered in localStorage for the skill screens to read. The
 * session shell (TASK-07.03.01.01) will build the fuller session flow on top of this primitive.
 */

import type { Enrollment } from "./api";

const KEY = "luolingo.enrollment";

export function saveEnrollment(e: Enrollment): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(e));
  } catch {
    // localStorage unavailable (private mode / SSR) — non-fatal; the screen falls back to its empty state.
  }
}

export function loadEnrollment(): Enrollment | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (
      typeof v === "object" &&
      v !== null &&
      typeof (v as Enrollment).enrollmentId === "number" &&
      typeof (v as Enrollment).currentLevel === "string" &&
      typeof (v as Enrollment).language === "string"
    ) {
      return v as Enrollment;
    }
    return null;
  } catch {
    return null;
  }
}
