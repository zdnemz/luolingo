"use client";

import { useEffect, useState } from "react";
import {
  ApiError,
  type Enrollment,
  getListeningExercise,
  type ListeningExercise,
  type ReadingResult,
  submitListening,
} from "../../lib/api";
import { loadEnrollment } from "../../lib/session";

export default function ListeningPage() {
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [checked, setChecked] = useState(false);
  const [exercise, setExercise] = useState<ListeningExercise | null>(null);
  const [answers, setAnswers] = useState<number[]>([]);
  const [result, setResult] = useState<ReadingResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEnrollment(loadEnrollment());
    setChecked(true);
  }, []);

  async function getExercise() {
    if (!enrollment) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const ex = await getListeningExercise(enrollment.enrollmentId, enrollment.language);
      setExercise(ex);
      setAnswers(new Array(ex.questions.length).fill(-1));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "We couldn't fetch a clip just now. Try again.",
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
      const r = await submitListening(
        enrollment.enrollmentId,
        exercise.passage,
        exercise.questions,
        answers,
      );
      setResult(r);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "We couldn't grade that just now. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const allAnswered = exercise != null && answers.every((a) => a >= 0);

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-8 px-6 py-12">
      <header className="space-y-2">
        <h1 className="font-display text-3xl text-text-strong">Listening practice</h1>
        <p className="text-text-muted">
          Listen to a short clip at your level, then answer a few comprehension questions.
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

      {checked && !enrollment && (
        <section aria-label="Set up first" className="space-y-4">
          <p className="text-text">Let's find your level before you start listening.</p>
          <a
            href="/onboarding"
            className="inline-block rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong"
          >
            Set up your tutor
          </a>
        </section>
      )}

      {enrollment && !exercise && (
        <section aria-label="Start a clip" className="space-y-4">
          <p className="text-text">
            Ready when you are. Your level:{" "}
            <span className="font-display uppercase text-accent">{enrollment.currentLevel}</span>.
          </p>
          <button
            type="button"
            onClick={getExercise}
            disabled={busy}
            className="rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong disabled:opacity-50"
          >
            {busy ? "Finding a clip…" : "Get a listening clip"}
          </button>
        </section>
      )}

      {enrollment && exercise && (
        <section aria-label="Listening clip" className="space-y-5">
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-md">
            <p className="text-sm text-text-muted">Listen</p>
            {/* biome-ignore lint/a11y/useMediaCaption: synthesized audio; transcript revealed after answering */}
            <audio controls src={exercise.audio} className="mt-2 w-full" />
          </div>

          <ol className="space-y-5">
            {exercise.questions.map((q, qi) => (
              <li key={`${qi}-${q.prompt}`} className="space-y-2">
                <p className="text-text-strong">{q.prompt}</p>
                <div className="space-y-1.5">
                  {q.options.map((opt, oi) => {
                    const isCorrect = result != null && oi === q.answerIndex;
                    const isChosenWrong =
                      result != null && answers[qi] === oi && oi !== q.answerIndex;
                    return (
                      <label
                        key={`${qi}-${oi}-${opt}`}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${
                          isCorrect
                            ? "border-success/40 bg-success/10"
                            : isChosenWrong
                              ? "border-danger/40 bg-danger/10"
                              : "border-border bg-surface"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`q-${qi}`}
                          checked={answers[qi] === oi}
                          disabled={busy || result != null}
                          onChange={() =>
                            setAnswers((a) => {
                              const next = [...a];
                              next[qi] = oi;
                              return next;
                            })
                          }
                        />
                        <span className="text-text">{opt}</span>
                        {isCorrect && (
                          <span className="ml-auto text-sm text-success">Correct answer</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </li>
            ))}
          </ol>

          {!result && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={submit}
                disabled={busy || !allAnswered}
                className="rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong disabled:opacity-50"
              >
                {busy ? "Checking your answers…" : "Check my answers"}
              </button>
              <button
                type="button"
                onClick={getExercise}
                disabled={busy}
                className="rounded-xl border border-border px-5 py-2.5 font-medium text-text transition-colors hover:bg-surface-sunken disabled:opacity-50"
              >
                New clip
              </button>
            </div>
          )}
        </section>
      )}

      {result && exercise && (
        <section aria-label="Your result" className="space-y-4">
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-md">
            <p className="text-sm text-text-muted">
              Score {result.score} / 100 — {result.correctCount} of {result.total} correct
            </p>
            <p className="mt-2 text-text-strong">{result.encouragement}</p>
          </div>
          <div className="rounded-2xl border border-border bg-surface-sunken p-6">
            <p className="text-sm text-text-muted">What you heard</p>
            <p className="mt-1 whitespace-pre-line text-text">{exercise.passage}</p>
          </div>
          <button
            type="button"
            onClick={getExercise}
            disabled={busy}
            className="rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong disabled:opacity-50"
          >
            {busy ? "Finding a clip…" : "Another clip"}
          </button>
        </section>
      )}
    </main>
  );
}
