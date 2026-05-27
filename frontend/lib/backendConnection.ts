/** Human-readable diagnostics when Next.js can't reach FastAPI from API routes (Node fetch). */

function trimBackendUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

export function getBackendAnalyzerUrl(): string {
  const fromEnv = process.env.BACKEND_URL?.trim();
  return trimBackendUrl(fromEnv || "http://127.0.0.1:8000");
}

export function explainAnalyzerUnreachable(backendUrl: string, err: unknown): string {
  const lines = [
    `Cannot reach the pavement analyzer at ${backendUrl}.`,
    "",
    "Start the FastAPI backend (from repo root):",
    "  cd slurrybird-mvp/backend && source .venv/bin/activate && uvicorn main:app --reload --host 127.0.0.1 --port 8000",
    "",
    "If it already runs on another host/port, set BACKEND_URL in frontend/.env.local and restart npm run dev.",
    "",
  ];

  const isNodeErr = typeof err === "object" && err !== null && "cause" in err;
  const cause = isNodeErr ? (err as { cause?: { code?: string; message?: string } }).cause : undefined;
  const code = cause?.code ?? (typeof err === "object" && err !== null && "code" in err ? String((err as { code: string }).code) : undefined);

  if (err instanceof TypeError && String(err.message).includes("fetch")) {
    lines.push(`Network detail: fetch failed (${code ?? "offline or blocked"})`);
  } else if (err instanceof Error) {
    lines.push(`Detail: ${err.message}`);
  } else {
    lines.push(`Detail: ${String(err)}`);
  }

  return lines.join("\n");
}
