export default function HomePage() {
  return (
    <main style={{ maxWidth: "65ch", margin: "0 auto", padding: "4rem 1.5rem" }}>
      <p style={{ color: "var(--text-muted)", fontSize: "0.875rem", letterSpacing: "0.02em" }}>
        Luolingo
      </p>
      <h1
        style={{
          fontFamily: "var(--font-display), system-ui, sans-serif",
          fontSize: "clamp(2.25rem, 4vw, 3rem)",
          lineHeight: 1.05,
          color: "var(--text-strong)",
          margin: "0.5rem 0 1rem",
        }}
      >
        A tutor that decides your level itself.
      </h1>
      <p style={{ fontSize: "1.125rem", lineHeight: 1.7 }}>
        The workspace is set up. The learning experiences arrive with the skill screens.
      </p>
    </main>
  );
}
