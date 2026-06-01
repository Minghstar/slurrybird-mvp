import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { SegmentMap } from "../../../components/SegmentMap";
import type { ProjectPayload } from "../../../lib/types";

export default function ProjectMapPage() {
  const router = useRouter();
  const { projectId } = router.query as { projectId?: string };
  const [data, setData] = useState<ProjectPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    fetch(`/api/projects/${projectId}`)
      .then((r) => r.json())
      .then((payload) => {
        if (payload.error) throw new Error(payload.error);
        setData(payload as ProjectPayload);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Load failed"));
  }, [projectId]);

  if (error) {
    return (
      <p className="rounded-lg border border-red-400/60 bg-red-500/15 px-3 py-2 text-sm text-red-50">{error}</p>
    );
  }

  if (!data) {
    return <p className="text-cream-muted">Loading map…</p>;
  }

  return (
    <>
      <Head>
        <title>{data.project.name} · Map · SlurryBird.ai</title>
      </Head>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-cream-muted">Full-screen corridor map</p>
            <h1 className="text-2xl font-semibold text-cream">{data.project.name}</h1>
          </div>
          <Link href={`/results/${projectId}`} className="sb-btn border border-cream/20 text-cream px-4 py-2">
            ← Segment report
          </Link>
        </div>
        <SegmentMap orthomosaic={data.orthomosaic} detections={data.detections} />
      </div>
    </>
  );
}
