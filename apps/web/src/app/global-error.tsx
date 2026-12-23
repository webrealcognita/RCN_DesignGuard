"use client";

/** Last resort: the root layout or the shell itself failed (e.g. the database is down), so no theme or styles here. */
export default function GlobalError() {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", maxWidth: 560, margin: "15vh auto", padding: 16, lineHeight: 1.5 }}>
        <h1 style={{ fontSize: 24 }}>RDMS Modules is not available right now.</h1>
        <p>Try again in a minute. If it keeps happening, tell an administrator.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ padding: "10px 16px", font: "inherit" }}>
          Try again
        </button>
      </body>
    </html>
  );
}
