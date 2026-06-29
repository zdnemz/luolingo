"use client";

export default function ErrorBoundary({ reset }: { error: Error; reset: () => void }) {
  return (
    <main style={{ maxWidth: "65ch", margin: "0 auto", padding: "4rem 1.5rem" }}>
      <h1
        style={{
          fontFamily: "var(--font-display), system-ui, sans-serif",
          color: "var(--text-strong)",
        }}
      >
        Something interrupted us.
      </h1>
      <p style={{ color: "var(--text-muted)" }}>That’s on us, not on you. Let’s try again.</p>
      <button
        type="button"
        onClick={reset}
        style={{
          marginTop: "1rem",
          borderRadius: "9999px",
          border: "none",
          background: "var(--accent)",
          color: "#fff",
          padding: "0.625rem 1.25rem",
          fontSize: "15px",
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        Try again
      </button>
    </main>
  );
}
