import Head from "next/head";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { UploadZone } from "../components/UploadZone";

type AnalyzerHealth = { ok: boolean; backendUrl: string; message?: string };

export default function UploadPage() {
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [projectName, setProjectName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previews, setPreviews] = useState<string[]>([]);
  const [analyzerHealth, setAnalyzerHealth] = useState<AnalyzerHealth | null>(null);

  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/health-backend")
      .then((r) => r.json() as Promise<AnalyzerHealth>)
      .then((data) => {
        if (!cancelled) setAnalyzerHealth(data);
      })
      .catch(() => {
        if (!cancelled) setAnalyzerHealth({ ok: false, backendUrl: "unknown", message: "Could not check analyzer status." });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async () => {
    setError(null);
    if (!projectName.trim()) {
      setError("Add a descriptive project name so reports stay organized.");
      return;
    }
    if (!files.length) {
      setError("Upload at least one JPG or PNG before analyzing.");
      return;
    }
    try {
      setBusy(true);
      const body = new FormData();
      body.append("name", projectName.trim());
      body.append("image", files[0]);
      let res: Response;
      try {
        res = await fetch("/api/projects", { method: "POST", body });
      } catch {
        setError(
          "Could not reach the SlurryBird server (network error). Is Next.js still running on this page’s host?",
        );
        return;
      }

      const raw = await res.text();
      let payload: { error?: string; projectId?: string };
      try {
        payload = JSON.parse(raw) as { error?: string; projectId?: string };
      } catch {
        setError(
          `Server returned a non-JSON response (HTTP ${res.status}). Check the terminal running Next.js for stack traces.`,
        );
        return;
      }

      if (!res.ok) {
        throw new Error(payload.error || "Could not analyze the pavement imagery.");
      }
      if (!payload.projectId) {
        throw new Error("Missing projectId in server response.");
      }
      await router.push(`/results/${payload.projectId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected failure");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Head>
        <title>New inspection upload · SlurryBird.ai</title>
      </Head>
      <div className="space-y-8">
        <div>
          <p className="text-sm uppercase tracking-wide text-cream-muted">Field capture ingestion</p>
          <h1 className="mt-3 text-3xl font-semibold text-cream">Attach pavement imagery</h1>
          <p className="mt-2 max-w-2xl text-base text-cream-muted">
            The MVP analyzes the <span className="text-safety">first image</span> in your batch; additional previews keep
            your field roll organized until multi-image ingestion ships.
          </p>
        </div>

        {analyzerHealth && !analyzerHealth.ok && (
          <div className="rounded-xl border border-safety/60 bg-safety/10 px-4 py-3 text-sm text-cream">
            <p className="font-semibold text-safety">Analyzer not reachable</p>
            <p className="mt-1 whitespace-pre-wrap text-cream-muted">{analyzerHealth.message}</p>
            <p className="mt-2 text-xs text-cream-muted">
              Configured backend: <code className="rounded bg-black/30 px-1 py-0.5">{analyzerHealth.backendUrl}</code>
            </p>
          </div>
        )}

        <div className="sb-panel grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <div className="space-y-4">
            <label className="block text-sm font-medium text-cream">
              Project name
              <input
                disabled={busy}
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="e.g. HWY-18 Northbound KM 142"
                className="mt-2 w-full rounded-lg border border-cream/15 bg-charcoal-deep/80 px-3 py-2 text-base text-cream outline-none ring-1 ring-transparent focus:ring-field"
              />
            </label>
            <UploadZone disabled={busy} files={files} onChange={setFiles} />

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={submit}
                className="sb-btn-primary px-8 py-3 text-base"
              >
                {busy ? "Analyzing…" : "Analyze Pavement"}
              </button>
              {busy && (
                <div className="flex flex-col gap-1 text-sm text-cream-muted">
                  <span className="flex items-center gap-2">
                    <span className="h-4 w-4 animate-spin rounded-full border border-cream/30 border-t-safety" />
                    Detecting pavement defects…
                  </span>
                  <span className="pl-6 text-xs">Generating inspection summary + saving to Supabase…</span>
                </div>
              )}
            </div>
            {error && (
              <p className="whitespace-pre-wrap rounded-lg border border-red-400/60 bg-red-500/15 px-3 py-2 text-sm text-red-50">
                {error}
              </p>
            )}
          </div>

          <div className="space-y-3">
            <p className="text-sm font-semibold text-cream">Preview strip</p>
            {previews.length === 0 && (
              <div className="rounded-lg border border-dashed border-cream/20 p-6 text-sm text-cream-muted">
                Previews appear here so you can verify framing and lighting before analysis.
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {previews.map((src, idx) => (
                <div key={src} className="overflow-hidden rounded-xl border border-cream/10 bg-black/40">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={`Preview ${idx + 1}`} className="h-48 w-full object-cover" />
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="sb-panel mt-8 border-field/30">
          <p className="text-sm font-semibold text-cream">Bird&apos;s-eye orthomosaic (Phase B)</p>
          <p className="mt-2 text-sm text-cream-muted">
            Upload a georeferenced GeoTIFF from Pix4D, DJI Terra, or OpenDroneMap. Detections are tiled across the mosaic
            and viewable on the map after analysis.
          </p>
          <OrthoUploadPanel disabled={busy} />
        </div>
      </div>
    </>
  );
}

function OrthoUploadPanel({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [projectId, setProjectId] = useState("");
  const [orthoFile, setOrthoFile] = useState<File | null>(null);
  const [orthoBusy, setOrthoBusy] = useState(false);
  const [orthoError, setOrthoError] = useState<string | null>(null);

  const submitOrtho = async () => {
    setOrthoError(null);
    if (!projectId.trim()) {
      setOrthoError("Enter the project ID from a completed inspection (results URL).");
      return;
    }
    if (!orthoFile) {
      setOrthoError("Select a .tif / .tiff orthomosaic.");
      return;
    }
    try {
      setOrthoBusy(true);
      const body = new FormData();
      body.append("ortho", orthoFile);
      const res = await fetch(`/api/projects/${projectId.trim()}/ortho`, { method: "POST", body });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Orthomosaic analysis failed");
      await router.push(`/results/${projectId.trim()}/map`);
    } catch (e) {
      setOrthoError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setOrthoBusy(false);
    }
  };

  return (
    <div className="mt-4 space-y-3">
      <label className="block text-sm text-cream">
        Project ID
        <input
          disabled={disabled || orthoBusy}
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          placeholder="UUID from /results/…"
          className="mt-1 w-full rounded-lg border border-cream/15 bg-charcoal-deep/80 px-3 py-2 text-cream"
        />
      </label>
      <label className="block text-sm text-cream">
        GeoTIFF file
        <input
          type="file"
          accept=".tif,.tiff"
          disabled={disabled || orthoBusy}
          className="mt-1 block w-full text-sm text-cream-muted"
          onChange={(e) => setOrthoFile(e.target.files?.[0] ?? null)}
        />
      </label>
      <button type="button" disabled={disabled || orthoBusy} className="sb-btn-primary" onClick={submitOrtho}>
        {orthoBusy ? "Tiling & analyzing…" : "Analyze orthomosaic"}
      </button>
      {orthoError && (
        <p className="rounded-lg border border-red-400/60 bg-red-500/15 px-3 py-2 text-sm text-red-50">{orthoError}</p>
      )}
    </div>
  );
}
