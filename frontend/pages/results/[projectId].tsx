import Head from "next/head";
import { useRouter } from "next/router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { downloadDetectionsCsv, downloadInspectionPdf } from "../../lib/exportReport";
import type { ProjectPayload, SeverityLevel } from "../../lib/types";
import { defectLabels } from "../../lib/types";

function severityAccent(severity: SeverityLevel | null | undefined): string {
  switch (severity) {
    case "High":
      return "border-red-400/70 text-red-200 bg-red-500/10";
    case "Medium":
      return "border-safety/70 text-safety bg-safety/10";
    case "Low":
      return "border-field/60 text-emerald-200 bg-field/10";
    default:
      return "border-cream/20 text-cream-muted bg-black/40";
  }
}

export default function ResultsPage() {
  const router = useRouter();
  const { projectId } = router.query as { projectId?: string };

  const [data, setData] = useState<ProjectPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [exportBusy, setExportBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await fetch(`/api/projects/${projectId}`);
        const payload = await res.json();
        if (!res.ok) {
          throw new Error(payload?.error || "Unable to retrieve inspection results.");
        }
        if (!cancelled) {
          setData(payload as ProjectPayload);
        }
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : "Fetch failed.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const totals = useMemo(() => {
    if (!data) return {};
    return data.detections.reduce<Record<string, number>>((acc, row) => {
      acc[row.type] = (acc[row.type] || 0) + 1;
      return acc;
    }, {});
  }, [data]);

  const orderedCategories = useMemo(() => {
    const known = Object.keys(defectLabels);
    const extras = Object.keys(totals).filter((type) => !known.includes(type));
    return [...known, ...extras];
  }, [totals]);

  const handlePdf = useCallback(async () => {
    if (!data) return;
    try {
      setExportBusy("pdf");
      await downloadInspectionPdf(data.project, data.detections);
    } catch (e) {
      alert(e instanceof Error ? e.message : "PDF generation failed.");
    } finally {
      setExportBusy(null);
    }
  }, [data]);

  const handleCsv = useCallback(() => {
    if (!data) return;
    downloadDetectionsCsv(data.project, data.detections);
  }, [data]);

  if (!projectId || loading) {
    return (
      <>
        <Head>
          <title>Inspection results · SlurryBird.ai</title>
        </Head>
        <div className="flex items-center justify-center py-40 text-sm text-cream-muted">
          <span className="flex items-center gap-3">
            <span className="h-8 w-8 animate-spin rounded-full border border-cream/20 border-t-safety" />
            Pulling annotated inspection data…
          </span>
        </div>
      </>
    );
  }

  if (loadError || !data) {
    return (
      <>
        <Head>
          <title>Inspection unavailable · SlurryBird.ai</title>
        </Head>
        <div className="sb-panel mx-auto mt-14 max-w-lg border-red-400/70 bg-red-500/15 text-red-50">
          {loadError || "No inspection record was found."}
          <button
            type="button"
            className="mt-4 underline"
            onClick={() => router.push("/upload")}
          >
            Launch a fresh upload
          </button>
        </div>
      </>
    );
  }

  const title = `${data.project.name} · Inspection · SlurryBird.ai`;

  return (
    <>
      <Head>
        <title>{title}</title>
      </Head>

      <div className="space-y-10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-3">
            <p className="text-xs uppercase tracking-wide text-cream-muted">Inspection report</p>
            <h1 className="text-3xl font-semibold text-cream">{data.project.name}</h1>
            <p className="text-sm text-cream-muted">
              Captured {new Date(data.project.created_at).toLocaleString()} · {data.detections.length} flagged cue
              {data.detections.length === 1 ? "" : "s"}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={Boolean(exportBusy)}
              className="sb-btn-accent px-5 py-2"
              onClick={handlePdf}
            >
              {exportBusy === "pdf" ? "Building PDF…" : "Export PDF"}
            </button>
            <button
              type="button"
              className="sb-btn border border-cream/25 bg-transparent text-cream hover:border-field"
              onClick={handleCsv}
            >
              Export CSV
            </button>
            <button
              type="button"
              className="sb-btn border border-cream/25 bg-transparent text-cream hover:border-field"
              onClick={() => router.push(`/results/${projectId}/map`)}
            >
              Map view
            </button>
            <button
              type="button"
              className="sb-btn border border-cream/25 bg-transparent text-cream hover:border-safety"
              onClick={() => router.push("/upload")}
            >
              New capture
            </button>
          </div>
        </div>

        <section className="grid gap-4 lg:grid-cols-3">
          <div className="sb-panel lg:col-span-2">
            <p className="text-sm font-semibold text-cream">Visual comparison</p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <span className="text-xs uppercase text-cream-muted">Original</span>
                <div className="overflow-hidden rounded-lg border border-cream/15 bg-black/30">
                  {data.project.original_image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={data.project.original_image_url}
                      alt="Original capture"
                      className="h-64 w-full object-cover md:h-80"
                    />
                  ) : (
                    <p className="p-10 text-center text-sm text-cream-muted">Unavailable</p>
                  )}
                </div>
              </div>
              <div className="space-y-2">
                <span className="text-xs uppercase text-cream-muted">Annotated overlay</span>
                <div className="overflow-hidden rounded-lg border border-field/60 bg-black/40">
                  {data.project.annotated_image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={data.project.annotated_image_url}
                      alt="Annotated analysis"
                      className="h-64 w-full object-cover md:h-80"
                    />
                  ) : (
                    <p className="p-10 text-center text-sm text-cream-muted">Unavailable</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          <aside className="space-y-4">
            <div className={`sb-panel border px-5 py-4 ${severityAccent(data.project.severity)}`}>
              <p className="text-xs uppercase tracking-wide opacity-70">Severity</p>
              <p className="mt-3 text-2xl font-semibold">{data.project.severity ?? "Unscored"}</p>
              <p className="mt-4 text-xs leading-snug opacity-80">
                Heuristic/OpenCV-derived score aimed at stakeholder demos—not a calibrated PCI equivalent.
              </p>
            </div>
            <div className="sb-panel space-y-3">
              <p className="text-sm font-semibold text-cream">Defect taxonomy</p>
              <dl className="space-y-2 text-sm">
                {orderedCategories.map((key) => (
                  <div key={key} className="flex items-center justify-between rounded-lg bg-black/30 px-3 py-2">
                    <dt>{defectLabels[key] ?? key}</dt>
                    <dd className="font-semibold text-safety">{totals[key] ?? 0}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </aside>
        </section>

        <section className="sb-panel grid gap-4 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)] md:gap-10">
          <div>
            <p className="text-sm font-semibold text-cream">AI-assisted summary</p>
            <p className="mt-3 text-lg leading-relaxed text-cream-muted">
              {data.project.summary ??
                "The analyzer did not return narrative commentary for this inspection."}
            </p>
          </div>
          <div className="rounded-xl border border-cream/10 bg-black/35 p-4 text-sm leading-relaxed text-cream-muted">
            <p className="font-semibold text-cream">
              Transparency note ·{" "}
              <span className="text-field">engineering preview</span>
            </p>
            <ul className="mt-3 list-disc space-y-2 pl-4">
              <li>Boxes reflect OpenCV morphology heuristics, not trained classifiers.</li>
              <li>Swap in Ultralytics YOLOv8 or Roboflow inside `DetectionProvider` to harden fidelity.</li>
              <li>Never use this MVP verdict alone for contractual acceptance testing.</li>
            </ul>
          </div>
        </section>
      </div>
    </>
  );
}
