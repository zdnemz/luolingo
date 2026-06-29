"use client";

import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  type Enrollment,
  type GrammarFeedback,
  getSpeakingExercise,
  type SpeakingExercise,
  submitSpeaking,
} from "../../lib/api";
import { loadEnrollment } from "../../lib/session";

export default function SpeakingPage() {
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [checked, setChecked] = useState(false);
  const [exercise, setExercise] = useState<SpeakingExercise | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<GrammarFeedback | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const blobRef = useRef<Blob | null>(null);

  useEffect(() => {
    setEnrollment(loadEnrollment());
    setChecked(true);
  }, []);

  async function getExercise() {
    if (!enrollment) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    setTranscript(null);
    setRecordedUrl(null);
    blobRef.current = null;
    try {
      const ex = await getSpeakingExercise(enrollment.enrollmentId, enrollment.language);
      setExercise(ex);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "We couldn't fetch a prompt just now. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function startRecording() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        blobRef.current = blob;
        setRecordedUrl(URL.createObjectURL(blob));
        for (const track of stream.getTracks()) track.stop();
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch {
      setError("We couldn't access your microphone. Check the browser permission and try again.");
    }
  }

  function stopRecording() {
    recorderRef.current?.stop();
    setRecording(false);
  }

  async function submit() {
    if (!enrollment || !exercise || !blobRef.current) return;
    setBusy(true);
    setError(null);
    try {
      const r = await submitSpeaking(enrollment.enrollmentId, exercise.prompt, blobRef.current);
      setTranscript(r.transcript);
      setFeedback(r.feedback);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "We couldn't grade that just now. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-8 px-6 py-12">
      <header className="space-y-2">
        <h1 className="font-display text-3xl text-text-strong">Speaking practice</h1>
        <p className="text-text-muted">
          Listen to the prompt, record your spoken answer, and get feedback on what you said.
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
          <p className="text-text">Let's find your level before you start speaking.</p>
          <a
            href="/onboarding"
            className="inline-block rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong"
          >
            Set up your tutor
          </a>
        </section>
      )}

      {enrollment && !exercise && (
        <section aria-label="Start a prompt" className="space-y-4">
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
            {busy ? "Finding a prompt…" : "Get a speaking prompt"}
          </button>
        </section>
      )}

      {enrollment && exercise && (
        <section aria-label="Speaking prompt" className="space-y-5">
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-md">
            <p className="text-sm text-text-muted">Prompt</p>
            <p className="mt-1 text-text-strong">{exercise.prompt}</p>
            {/* biome-ignore lint/a11y/useMediaCaption: synthesized prompt audio; the prompt text above is the caption */}
            <audio controls src={exercise.audio} className="mt-3 w-full" />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!recording ? (
              <button
                type="button"
                onClick={startRecording}
                disabled={busy}
                className="rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong disabled:opacity-50"
              >
                {recordedUrl ? "Re-record" : "Record answer"}
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                className="rounded-xl bg-danger px-5 py-2.5 font-medium text-white shadow-sm transition-colors"
              >
                Stop recording
              </button>
            )}
            <button
              type="button"
              onClick={getExercise}
              disabled={busy || recording}
              className="rounded-xl border border-border px-5 py-2.5 font-medium text-text transition-colors hover:bg-surface-sunken disabled:opacity-50"
            >
              New prompt
            </button>
          </div>

          {recording && (
            <p className="text-sm text-danger" role="status">
              ● Recording… speak your answer, then stop.
            </p>
          )}

          {recordedUrl && !recording && (
            <div className="space-y-3">
              <p className="text-sm text-text-muted">Your recording</p>
              {/* biome-ignore lint/a11y/useMediaCaption: user's own recording for playback review */}
              <audio controls src={recordedUrl} className="w-full" />
              <button
                type="button"
                onClick={submit}
                disabled={busy}
                className="rounded-xl bg-accent px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-accent-strong disabled:opacity-50"
              >
                {busy ? "Listening to your answer…" : "Get feedback"}
              </button>
              {busy && (
                <p className="text-sm text-text-muted">
                  The tutor is transcribing and checking your answer — about 5–8 seconds.
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {feedback && (
        <section aria-label="Tutor feedback" className="space-y-5">
          {transcript && (
            <div className="rounded-2xl border border-border bg-surface-sunken p-6">
              <p className="text-sm text-text-muted">What we heard</p>
              <p className="mt-1 text-text">{transcript}</p>
            </div>
          )}
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-md">
            <p className="text-sm text-text-muted">Score {feedback.score} / 100</p>
            <p className="mt-2 text-text-strong">{feedback.encouragement}</p>
          </div>
          <div className="rounded-2xl border border-border bg-surface-sunken p-6">
            <p className="text-sm text-text-muted">A clearer version</p>
            <p className="mt-1 text-text">{feedback.correctedText}</p>
          </div>
          {feedback.errors.length === 0 ? (
            <p className="rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-success">
              No corrections needed — nicely spoken.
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
