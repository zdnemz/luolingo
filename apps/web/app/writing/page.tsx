"use client";

import { useEffect, useState } from "react";
import {
  ApiError,
  type Enrollment,
  type GrammarFeedback,
  getWritingExercise,
  submitWriting,
} from "../../lib/api";
import { loadEnrollment } from "../../lib/session";

export default function WritingPage() {
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [checked, setChecked] = useState(false);
  const [exercise, setExercise] = useState<string | null>(null);
  const [response, setResponse] = useState("");
  const [feedback, setFeedback] = useState<GrammarFeedback | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Active enrollment is set at onboarding; read it once on mount (client-only).
  useEffect(() => {
    setEnrollment(loadEnrollment());
    setChecked(true);
  }, []);

  async function getPrompt() {
    if (!enrollment) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    setResponse("");
    try {
      const { exercise: ex } = await getWritingExercise(
        enrollment.enrollmentId,
        enrollment.language,
      );
      setExercise(ex);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "We couldn't fetch a prompt just now. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!enrollment || !exercise) return;
    setBusy(true);
    setError(null);
    try {
      const result = await submitWriting(enrollment.enrollmentId, exercise, response);
      setFeedback(result);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "We couldn't grade that just now. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const canSubmit = response.trim().length > 0 && !busy;

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-8 px-6 py-12">
      <header className="space-y-2">
        <h1 className="font-display text-3xl text-text-strong">Writing practice</h1>
        <p className="text-text-muted">
          Write against a prompt at your level — the tutor sends back gentle, specific corrections.
        </p>
      </header>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-danger"
        >
          {error}
        </p>
      )}

      {/* Empty: no active enrollment — send them to onboarding first. */}
      {checked && !enrollment && (
        <section aria-label="Set up first" className="space-y-4">
          <p className="text-text">Let's find your level before you start writing.</p>
          <a
            href="/onboarding"
            className="inline-block rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong"
          >
            Set up your tutor
          </a>
        </section>
      )}

      {/* Empty: enrolled but no prompt yet. */}
      {enrollment && !exercise && (
        <section aria-label="Start a prompt" className="space-y-4">
          <p className="text-text">
            Ready when you are. Your level:{" "}
            <span className="font-display uppercase text-accent">{enrollment.currentLevel}</span>.
          </p>
          <button
            type="button"
            onClick={getPrompt}
            disabled={busy}
            className="rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong disabled:opacity-50"
          >
            {busy ? "Finding a prompt…" : "Get a writing prompt"}
          </button>
        </section>
      )}

      {enrollment && exercise && (
        <section aria-label="Your writing prompt" className="space-y-5">
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-md">
            <p className="text-sm text-text-muted">Your prompt</p>
            <p className="mt-1 text-text-strong">{exercise}</p>
          </div>

          <label className="block space-y-1.5">
            <span className="text-sm text-text">Your response</span>
            <textarea
              value={response}
              onChange={(ev) => setResponse(ev.target.value)}
              rows={6}
              disabled={busy}
              placeholder="Write your answer here…"
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-text-strong outline-none focus-visible:border-accent disabled:opacity-60"
            />
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit}
              className="rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong disabled:opacity-50"
            >
              {busy && !feedback ? "Reading your writing…" : "Get feedback"}
            </button>
            <button
              type="button"
              onClick={getPrompt}
              disabled={busy}
              className="rounded-xl border border-border px-5 py-2.5 font-medium text-text transition-colors hover:bg-surface-sunken disabled:opacity-50"
            >
              New prompt
            </button>
          </div>
          {busy && !feedback && (
            <p className="text-sm text-text-muted">
              The tutor is checking your writing — about 5–8 seconds.
            </p>
          )}
        </section>
      )}

      {feedback && (
        <section aria-label="Tutor feedback" className="space-y-5">
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-md">
            <p className="text-sm text-text-muted">Score {feedback.score} / 100</p>
            <p className="mt-2 text-text-strong">{feedback.encouragement}</p>
          </div>

          <div className="rounded-2xl border border-border bg-surface-sunken p-6">
            <p className="text-sm text-text-muted">Corrected version</p>
            <p className="mt-1 text-text">{feedback.correctedText}</p>
          </div>

          {feedback.errors.length === 0 ? (
            <p className="rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-success">
              No corrections needed — nicely done.
            </p>
          ) : (
            <div className="space-y-3">
              <h2 className="font-display text-xl text-text-strong">Corrections</h2>
              <ul className="space-y-3">
                {feedback.errors.map((err, i) => (
                  <li
                    key={`${err.span}-${i}`}
                    className="rounded-xl border border-border bg-surface p-4 shadow-sm"
                  >
                    <p className="text-sm uppercase tracking-wide text-text-muted">{err.type}</p>
                    <p className="mt-1 text-text-strong">
                      <span className="line-through decoration-danger/60">{err.span}</span>{" "}
                      <span aria-hidden="true">→</span>{" "}
                      <span className="text-accent">{err.fix}</span>
                    </p>
                    <p className="mt-1 text-text">{err.explanation}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
