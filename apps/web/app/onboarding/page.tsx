"use client";

import { useState } from "react";
import {
  ApiError,
  createEnrollment,
  type Enrollment,
  type Placement,
  runPlacement,
} from "../../lib/api";
import { saveEnrollment } from "../../lib/session";

// MVP ships one language; the picker is ready for more.
const LANGUAGES = [{ id: "english", label: "English" }];

// A short multi-skill self-assessment whose answers become the placement transcript (SPEC §12.1).
const PROMPTS = [
  { key: "intro", label: "Tell us about yourself in your target language — a sentence or two." },
  { key: "reading", label: "Describe something you read recently (in any language)." },
  {
    key: "listening",
    label: "What kinds of things can you follow when listening — songs, news, chats?",
  },
  { key: "goal", label: "What do you want to use this language for?" },
];

type Step = "pick" | "assess" | "result";

export default function OnboardingPage() {
  const [step, setStep] = useState<Step>("pick");
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(language: string) {
    setBusy(true);
    setError(null);
    try {
      const e = await createEnrollment(language);
      setEnrollment(e);
      setStep("assess");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "We couldn't start your session. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function assess() {
    if (!enrollment) return;
    setBusy(true);
    setError(null);
    try {
      const transcript = PROMPTS.map((p) => `${p.label}\n${answers[p.key] ?? ""}`).join("\n\n");
      const result = await runPlacement(enrollment.enrollmentId, enrollment.language, transcript);
      // Persist the placed level as the active enrollment so the skill screens have context.
      saveEnrollment({ ...enrollment, currentLevel: result.level });
      setPlacement(result);
      setStep("result");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "We couldn't place you just now. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const allAnswered = PROMPTS.every((p) => (answers[p.key] ?? "").trim().length > 0);

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-8 px-6 py-12">
      <header className="space-y-2">
        <h1 className="font-display text-3xl text-text-strong">Welcome to Luolingo</h1>
        <p className="text-text-muted">
          A tutor that figures out your level — no endless beginner drills.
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

      {step === "pick" && (
        <section aria-label="Choose a language" className="space-y-4">
          <h2 className="font-display text-xl text-text-strong">
            Which language are you learning?
          </h2>
          <div className="flex flex-wrap gap-3">
            {LANGUAGES.map((lang) => (
              <button
                key={lang.id}
                type="button"
                onClick={() => pick(lang.id)}
                disabled={busy}
                className="rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong disabled:opacity-50"
              >
                {busy ? "Starting…" : lang.label}
              </button>
            ))}
          </div>
        </section>
      )}

      {step === "assess" && (
        <section aria-label="Quick placement" className="space-y-5">
          <h2 className="font-display text-xl text-text-strong">A few quick questions</h2>
          <p className="text-text-muted">
            Answer in whatever you can — this is how the tutor finds your starting level, not a
            test.
          </p>
          {PROMPTS.map((p) => (
            <label key={p.key} className="block space-y-1.5">
              <span className="text-sm text-text">{p.label}</span>
              <textarea
                value={answers[p.key] ?? ""}
                onChange={(ev) => setAnswers((a) => ({ ...a, [p.key]: ev.target.value }))}
                rows={2}
                className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-text-strong outline-none focus-visible:border-accent"
              />
            </label>
          ))}
          <button
            type="button"
            onClick={assess}
            disabled={busy || !allAnswered}
            className="rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong disabled:opacity-50"
          >
            {busy ? "Finding your level…" : "Find my level"}
          </button>
          {busy && (
            <p className="text-sm text-text-muted">
              The tutor is reading your answers — about 5 seconds.
            </p>
          )}
        </section>
      )}

      {step === "result" && placement && (
        <section aria-label="Your starting level" className="space-y-4">
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-md">
            <p className="text-text-muted">Your starting level</p>
            <p className="mt-1 font-display text-4xl uppercase text-accent">{placement.level}</p>
            <p className="mt-4 text-text">{placement.rationale}</p>
          </div>
          <a
            href="/"
            className="inline-block rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong"
          >
            Start learning
          </a>
        </section>
      )}
    </main>
  );
}
