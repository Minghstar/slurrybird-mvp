import Head from "next/head";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";

type AnalyzerHealth = { ok: boolean; backendUrl: string; rasterio?: boolean; message?: string };

export default function UploadPage() {
  const router = useRouter();
  const [projectName, setProjectName] = useState("");
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [orthoFile, setOrthoFile] = useState<File | null>(null);
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analyzerHealth, setAnalyzerHealth] = useState<AnalyzerHealth | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/health-backend")
      .then((r) => r.json() as Promise<AnalyzerHealth>)
      .then((data) => {
        if (!cancelled) setAnalyzerHealth(data);
      })
      .catch(() => {
        if (!cancelled) {
          setAnalyzerHealth({ ok: false, backendUrl: "unknown", message: "Could not check analyzer status." });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async () => {
    setError(null);
    if (!projectName.trim()) {
      setError("Add a segment name (e.g. Ohlone Pkwy — Main St to Loma Vista).");
      return;
    }
    if (!orthoFile) {
      setError("Upload a georeferenced GeoTIFF (.tif / .tiff) for this road segment.");
      return;
    }
    try {
      setBusy(true);
      const body = new FormData();
      body.append("name", projectName.trim());
      if (location.trim()) body.append("location", location.trim());
      if (notes.trim()) body.append("notes", notes.trim());
      body.append("ortho", orthoFile);
      photoFiles.forEach((f) => body.append("photos", f));

      const res = await fetch("/api/projects", { method: "POST", body });
      const raw = await res.text();
      let payload: { error?: string; projectId?: string };
      try {
        payload = JSON.parse(raw) as { error?: string; projectId?: string };
      } catch {
        setError(`Server returned non-JSON (HTTP ${res.status}). Check the Next.js terminal.`);
        return;
      }
      if (!res.ok) throw new Error(payload.error || "Segment analysis failed.");
      if (!payload.projectId) throw new Error("Missing projectId in response.");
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
        <title>New segment inspection · SlurryBird.ai</title>
      </Head>
      <div className="space-y-8">
        <div>
          <p className="text-sm uppercase tracking-wide text-cream-muted">Segment inspection</p>
          <h1 className="mt-3 text-3xl font-semibold text-cream">Upload corridor orthomosaic</h1>
          <p className="mt-2 max-w-2xl text-base text-cream-muted">
            Provide a georeferenced GeoTIFF from drone photogrammetry (Pix4D, ODM, DJI Terra) or a clipped public
            ortho for demos. SlurryBird tiles the mosaic, flags pavement distress cues, and places them on a map for
            engineer review.
          </p>
        </div>

        <div className="rounded-xl border border-safety/50 bg-safety/10 px-4 py-3 text-sm text-cream">
          <p className="font-semibold text-safety">AI-assisted · engineer verification required</p>
          <p className="mt-1 text-cream-muted">
            Detections are demo-grade until a trained model is configured. Never use outputs alone for construction
            decisions.
          </p>
        </div>

        {analyzerHealth && !analyzerHealth.ok && (
          <div className="rounded-xl border border-safety/60 bg-safety/10 px-4 py-3 text-sm text-cream">
            <p className="font-semibold text-safety">Analyzer not reachable</p>
            <p className="mt-1 whitespace-pre-wrap text-cream-muted">{analyzerHealth.message}</p>
            <p className="mt-2 text-xs text-cream-muted">
              Backend: <code className="rounded bg-black/30 px-1 py-0.5">{analyzerHealth.backendUrl}</code>
            </p>
          </div>
        )}

        {analyzerHealth?.ok && analyzerHealth.rasterio === false && (
          <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-cream">
            <p className="font-semibold text-amber-200">Geo libraries missing on backend</p>
            <p className="mt-1 text-cream-muted">
              Install <code className="rounded bg-black/30 px-1">pip install -r requirements-geo.txt</code> and restart
              uvicorn before analyzing GeoTIFFs.
            </p>
          </div>
        )}

        <div className="sb-panel space-y-5">
          <label className="block text-sm font-medium text-cream">
            Segment name <span className="text-safety">*</span>
            <input
              disabled={busy}
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="e.g. Ohlone Pkwy — Main St to Loma Vista"
              className="mt-2 w-full rounded-lg border border-cream/15 bg-charcoal-deep/80 px-3 py-2 text-base text-cream outline-none ring-1 ring-transparent focus:ring-field"
            />
          </label>

          <label className="block text-sm font-medium text-cream">
            Location (optional)
            <input
              disabled={busy}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="City, county, or route ID"
              className="mt-2 w-full rounded-lg border border-cream/15 bg-charcoal-deep/80 px-3 py-2 text-base text-cream outline-none focus:ring-field"
            />
          </label>

          <label className="block text-sm font-medium text-cream">
            Notes (optional)
            <textarea
              disabled={busy}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Treatment type, lane closures, survey date…"
              className="mt-2 w-full rounded-lg border border-cream/15 bg-charcoal-deep/80 px-3 py-2 text-base text-cream outline-none focus:ring-field"
            />
          </label>

          <label className="block text-sm font-medium text-cream">
            Georeferenced orthomosaic <span className="text-safety">*</span>
            <input
              type="file"
              accept=".tif,.tiff,image/tiff"
              disabled={busy}
              className="mt-2 block w-full text-sm text-cream-muted"
              onChange={(e) => setOrthoFile(e.target.files?.[0] ?? null)}
            />
            <span className="mt-1 block text-xs text-cream-muted">
              GeoTIFF up to 2 GB for analysis · RGB required · only the annotated preview is saved to cloud storage
              (Supabase free tier: 50 MB max per file)
            </span>
          </label>

          <label className="block text-sm font-medium text-cream">
            Optional close-up photos
            <input
              type="file"
              accept=".jpg,.jpeg,.png,image/jpeg,image/png"
              multiple
              disabled={busy}
              className="mt-2 block w-full text-sm text-cream-muted"
              onChange={(e) => setPhotoFiles(Array.from(e.target.files ?? []))}
            />
            <span className="mt-1 block text-xs text-cream-muted">
              Stored for reference; analysis runs on the orthomosaic.
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button type="button" disabled={busy} onClick={submit} className="sb-btn-primary px-8 py-3 text-base">
              {busy ? "Tiling & analyzing…" : "Analyze segment"}
            </button>
            {busy && (
              <span className="flex items-center gap-2 text-sm text-cream-muted">
                <span className="h-4 w-4 animate-spin rounded-full border border-cream/30 border-t-safety" />
                Large orthos may take several minutes…
              </span>
            )}
          </div>

          {error && (
            <p className="whitespace-pre-wrap rounded-lg border border-red-400/60 bg-red-500/15 px-3 py-2 text-sm text-red-50">
              {error}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
