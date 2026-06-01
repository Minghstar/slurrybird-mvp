import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { SegmentMap } from "../../components/SegmentMap";
import {
  downloadDetectionsCsv,
  downloadDetectionsGeoJson,
  downloadInspectionPdf,
} from "../../lib/exportReport";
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
          throw new Error(payload?.error || "Unable to retrieve segment results.");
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

  const handleGeoJson = useCallback(() => {
    if (!data) return;
    downloadDetectionsGeoJson(data.project, data.detections);
  }, [data]);

  if (!projectId || loading) {
    return (
      <>
        <Head>
          <title>Segment results · SlurryBird.ai</title>
        </Head>
        <div className="flex items-center justify-center py-40 text-sm text-cream-muted">
          <span className="flex items-center gap-3">
            <span className="h-8 w-8 animate-spin rounded-full border border-cream/20 border-t-safety" />
            Loading segment inspection…
          </span>
        </div>
      </>
    );
  }

  if (loadError || !data) {
    return (
      <>
        <Head>
          <title>Segment unavailable · SlurryBird.ai</title>
        </Head>
        <div className="sb-panel mx-auto mt-14 max-w-lg border-red-400/70 bg-red-500/15 text-red-50">
          {loadError || "No segment record was found."}
          <button type="button" className="mt-4 underline" onClick={() => router.push("/upload")}>
            Start a new segment
          </button>
        </div>
      </>
    );
  }

  const title = `${data.project.name} · Segment · SlurryBird.ai`;
  const withCoords = data.detections.filter((d) => d.lat != null && d.lng != null).length;

  return (
    <>
      <Head>
        <title>{title}</title>
      </Head>

      <div className="space-y-8">
        <div className="rounded-xl border border-safety/40 bg-safety/10 px-4 py-3 text-sm text-cream-muted">
          {data.detections.length === 0
            ? "Georeferenced corridor map is ready. Automated distress cues require a trained detection model — none are shown until that is configured."
            : "AI-assisted distress cues on the corridor map. Verify every flag before design or construction decisions."}
        </div>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <p className="text-xs uppercase tracking-wide text-cream-muted">Segment inspection</p>
            <h1 className="text-3xl font-semibold text-cream">{data.project.name}</h1>
            {data.project.location && (
              <p className="text-sm text-cream-muted">{data.project.location}</p>
            )}
            <p className="text-sm text-cream-muted">
              {new Date(data.project.created_at).toLocaleString()} · {data.detections.length} flagged cue
              {data.detections.length === 1 ? "" : "s"}
              {withCoords > 0 && ` · ${withCoords} with map coordinates`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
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
              onClick={handleGeoJson}
            >
              Export GeoJSON
            </button>
            <Link
              href={`/results/${projectId}/map`}
              className="sb-btn border border-cream/25 bg-transparent text-cream hover:border-field inline-flex items-center px-4 py-2"
            >
              Full-screen map
            </Link>
            <button
              type="button"
              className="sb-btn border border-cream/25 bg-transparent text-cream hover:border-safety"
              onClick={() => router.push("/upload")}
            >
              New segment
            </button>
          </div>
        </div>

        <section className="space-y-3">
          <p className="text-sm font-semibold text-cream">Corridor map</p>
          <SegmentMap
            orthomosaic={data.orthomosaic}
            detections={data.detections}
            heightClass="h-[min(50vh,480px)]"
          />
        </section>

        <section className="grid gap-4 lg:grid-cols-3">
          <div className="sb-panel lg:col-span-2 space-y-4">
            <p className="text-sm font-semibold text-cream">Annotated orthomosaic (preview)</p>
            <div className="overflow-hidden rounded-lg border border-field/60 bg-black/40">
              {data.project.annotated_image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={data.project.annotated_image_url}
                  alt="Annotated orthomosaic"
                  className="max-h-[420px] w-full object-contain"
                />
              ) : (
                <p className="p-10 text-center text-sm text-cream-muted">Preview unavailable</p>
              )}
            </div>

            {data.project_images && data.project_images.length > 0 && (
              <div>
                <p className="text-sm font-semibold text-cream">Optional field photos</p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  {data.project_images.map((img) => (
                    <div key={img.id} className="overflow-hidden rounded-lg border border-cream/10">
                      {img.public_url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={img.public_url} alt={img.original_filename ?? "Field photo"} className="h-32 w-full object-cover" />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <aside className="space-y-4">
            <div className={`sb-panel border px-5 py-4 ${severityAccent(data.project.severity)}`}>
              <p className="text-xs uppercase tracking-wide opacity-70">Severity</p>
              <p className="mt-3 text-2xl font-semibold">{data.project.severity ?? "Unscored"}</p>
            </div>
            <div className="sb-panel space-y-3">
              <p className="text-sm font-semibold text-cream">Cue counts</p>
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

        <section className="sb-panel overflow-x-auto">
          <p className="text-sm font-semibold text-cream">Detection list</p>
          {data.detections.length === 0 ? (
            <p className="mt-3 text-sm text-cream-muted">No cues flagged on this segment.</p>
          ) : (
            <table className="mt-4 w-full min-w-[32rem] text-left text-sm">
              <thead className="text-xs uppercase text-cream-muted">
                <tr>
                  <th className="pb-2 pr-4">Type</th>
                  <th className="pb-2 pr-4">Confidence</th>
                  <th className="pb-2 pr-4">Latitude</th>
                  <th className="pb-2">Longitude</th>
                </tr>
              </thead>
              <tbody className="text-cream-muted">
                {data.detections.map((d) => (
                  <tr key={d.id} className="border-t border-cream/10">
                    <td className="py-2 pr-4 text-cream">{defectLabels[d.type] ?? d.type}</td>
                    <td className="py-2 pr-4">{(d.confidence * 100).toFixed(0)}%</td>
                    <td className="py-2 pr-4">{d.lat != null ? d.lat.toFixed(6) : "—"}</td>
                    <td className="py-2">{d.lng != null ? d.lng.toFixed(6) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="sb-panel">
          <p className="text-sm font-semibold text-cream">Summary</p>
          <p className="mt-3 text-lg leading-relaxed text-cream-muted">
            {data.project.summary ?? "No summary returned for this segment."}
          </p>
          {data.project.notes && (
            <p className="mt-4 text-sm text-cream-muted">
              <span className="font-medium text-cream">Notes: </span>
              {data.project.notes}
            </p>
          )}
        </section>
      </div>
    </>
  );
}
