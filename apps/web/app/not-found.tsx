import Link from "next/link";

export default function NotFound() {
  return (
    <main style={{ maxWidth: "65ch", margin: "0 auto", padding: "4rem 1.5rem" }}>
      <h1
        style={{
          fontFamily: "var(--font-display), system-ui, sans-serif",
          color: "var(--text-strong)",
        }}
      >
        Nothing here.
      </h1>
      <p style={{ color: "var(--text-muted)" }}>
        <Link href="/" style={{ color: "var(--accent)" }}>
          Back to start
        </Link>
      </p>
    </main>
  );
}
