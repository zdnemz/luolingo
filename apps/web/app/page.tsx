"use client";

import { useEffect, useState } from "react";
import { ApiError, type Enrollment, getProgress, type Progress, type Skill } from "../lib/api";
import { loadEnrollment } from "../lib/session";

const SKILLS: { id: Skill; label: string; href: string; ready: boolean }[] = [
  { id: "writing", label: "Writing", href: "/writing", ready: true },
  { id: "speaking", label: "Speaking", href: "/speaking", ready: true },
  { id: "listening", label: "Listening", href: "/listening", ready: true },
  { id: "reading", label: "Reading", href: "/reading", ready: true },
];

function latest(scores: number[] | undefined): number | null {
  return scores && scores.length > 0 ? scores[scores.length - 1]! : null;
}

export default function HomePage() {
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [checked, setChecked] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const e = loadEnrollment();
    setEnrollment(e);
    setChecked(true);
    if (!e) return;
    setBusy(true);
    getProgress(e.enrollmentId)
      .then(setProgress)
      .catch((err) =>
        setError(
          err instanceof ApiError ? err.message : "We couldn't load your progress just now.",
        ),
      )
      .finally(() => setBusy(false));
  }, []);

  // Not yet onboarded — welcome + entry point.
  if (checked && !enrollment) {
    return (
      <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-6 px-6 py-12">
        <header className="space-y-2">
          <p className="text-sm uppercase tracking-wide text-text-muted">Luolingo</p>
          <h1 className="font-display text-4xl text-text-strong">
            A tutor that decides your level itself.
          </h1>
          <p className="text-lg text-text">
            Answer a few questions and start practicing at the right level — no endless beginner
            drills.
          </p>
        </header>
        <a
          href="/onboarding"
          className="inline-block w-fit rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong"
        >
          Get started
        </a>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-8 px-6 py-12">
      <header className="space-y-2">
        <p className="text-sm uppercase tracking-wide text-text-muted">Welcome back</p>
        <h1 className="font-display text-3xl text-text-strong">Ready for today's session?</h1>
        {progress && (
          <p className="text-text">
            You're working at{" "}
            <span className="font-display uppercase text-accent">{progress.currentLevel}</span>.
            Pick a skill to practice.
          </p>
        )}
        {busy && <p className="text-sm text-text-muted">Loading your progress…</p>}
      </header>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-danger"
        >
          {error}
        </p>
      )}

      <section aria-label="Choose a skill" className="space-y-3">
        <h2 className="font-display text-xl text-text-strong">Practice</h2>
        <ul className="grid grid-cols-2 gap-3">
          {SKILLS.map((skill) => {
            const score = latest(progress?.scoresBySkill[skill.id]);
            return (
              <li key={skill.id}>
                {skill.ready ? (
                  <a
                    href={skill.href}
                    className="flex h-full flex-col gap-1 rounded-2xl border border-border bg-surface p-5 shadow-sm transition-colors hover:bg-surface-sunken"
                  >
                    <span className="font-display text-lg text-text-strong">{skill.label}</span>
                    <span className="text-sm text-text-muted">
                      {score === null ? "Not practiced yet" : `Last score ${score}/100`}
                    </span>
                  </a>
                ) : (
                  <div
                    aria-disabled="true"
                    className="flex h-full cursor-not-allowed flex-col gap-1 rounded-2xl border border-border bg-surface p-5 opacity-60"
                  >
                    <span className="font-display text-lg text-text-strong">{skill.label}</span>
                    <span className="text-sm text-text-muted">Coming soon</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* End-of-session recap: what's weak right now (SPEC §12.3). */}
      {progress && progress.errorPatterns.length > 0 && (
        <section aria-label="Worth practicing" className="space-y-3">
          <h2 className="font-display text-xl text-text-strong">Worth practicing</h2>
          <ul className="space-y-2">
            {progress.errorPatterns.map((p) => (
              <li
                key={p.category}
                className="rounded-xl border border-border bg-surface px-4 py-3 text-text"
              >
                <span className="text-text-strong">{p.category}</span>
                {p.example && <span className="text-text-muted"> — e.g. {p.example}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
