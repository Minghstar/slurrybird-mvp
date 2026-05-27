import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import type { ProjectPayload } from "../../../lib/types";

type OrthoRow = {
  id: string;
  public_url: string | null;
  annotated_url: string | null;
  bounds_json: {
    west: number;
    south: number;
    east: number;
    north: number;
    crs?: string;
  } | null;
  mosaic_width: number | null;
  mosaic_height: number | null;
};

type MapPayload = ProjectPayload & { orthomosaic?: OrthoRow | null };

export default function ProjectMapPage() {
  const router = useRouter();
  const { projectId } = router.query as { projectId?: string };
  const mapRef = useRef<HTMLDivElement>(null);
  const leafletRef = useRef<unknown>(null);
  const [data, setData] = useState<MapPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    fetch(`/api/projects/${projectId}?include=ortho`)
      .then((r) => r.json())
      .then((payload) => {
        if (payload.error) throw new Error(payload.error);
        setData(payload as MapPayload);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Load failed"));
  }, [projectId]);

  useEffect(() => {
    if (!data?.orthomosaic?.bounds_json || !mapRef.current || typeof window === "undefined") return;

    const loadLeaflet = async () => {
      if (!document.getElementById("leaflet-css")) {
        const link = document.createElement("link");
        link.id = "leaflet-css";
        link.rel = "stylesheet";
        link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
        document.head.appendChild(link);
      }
      if (!(window as unknown as { L?: typeof L }).L) {
        await new Promise<void>((resolve, reject) => {
          const s = document.createElement("script");
          s.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
          s.onload = () => resolve();
          s.onerror = () => reject(new Error("Leaflet failed to load"));
          document.body.appendChild(s);
        });
      }

      type LeafletGlobal = {
        map: (el: HTMLElement) => { fitBounds: (b: number[][]) => void; remove: () => void };
        tileLayer: (url: string, opts: Record<string, string | number>) => { addTo: (m: unknown) => void };
        imageOverlay: (url: string, b: number[][]) => { addTo: (m: unknown) => void };
        rectangle: (b: number[][], opts: Record<string, string | number>) => {
          bindPopup: (t: string) => { addTo: (m: unknown) => void };
        };
      };
      const L = (window as unknown as { L: LeafletGlobal }).L;
      const prev = leafletRef.current as { remove?: () => void } | null;
      if (prev?.remove) {
        prev.remove();
      }

      const b = data.orthomosaic!.bounds_json!;
      const map = L.map(mapRef.current!).fitBounds([
        [b.south, b.west],
        [b.north, b.east],
      ]);
      leafletRef.current = map;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap",
        maxZoom: 20,
      }).addTo(map);

      const imageUrl = data.orthomosaic!.annotated_url || data.orthomosaic!.public_url;
      if (imageUrl) {
        L.imageOverlay(imageUrl, [
          [b.south, b.west],
          [b.north, b.east],
        ]).addTo(map);
      }

      const mosaicDetections = data.detections.filter(
        (d) => (d as { mosaic_bbox_x?: number }).mosaic_bbox_x != null,
      );
      const mw = data.orthomosaic!.mosaic_width || 1;
      const mh = data.orthomosaic!.mosaic_height || 1;

      mosaicDetections.forEach((d) => {
        const row = d as {
          mosaic_bbox_x: number;
          mosaic_bbox_y: number;
          mosaic_bbox_width: number;
          mosaic_bbox_height: number;
        };
        const x1 = row.mosaic_bbox_x / mw;
        const y1 = row.mosaic_bbox_y / mh;
        const x2 = (row.mosaic_bbox_x + row.mosaic_bbox_width) / mw;
        const y2 = (row.mosaic_bbox_y + row.mosaic_bbox_height) / mh;
        const lat1 = b.north - y1 * (b.north - b.south);
        const lat2 = b.north - y2 * (b.north - b.south);
        const lng1 = b.west + x1 * (b.east - b.west);
        const lng2 = b.west + x2 * (b.east - b.west);
        L.rectangle(
          [
            [lat2, lng1],
            [lat1, lng2],
          ],
          { color: "#f2c84b", weight: 2, fillOpacity: 0.1 },
        )
          .bindPopup(`${d.type} ${(d.confidence * 100).toFixed(0)}%`)
          .addTo(map);
      });
    };

    loadLeaflet().catch((e) => setError(e instanceof Error ? e.message : "Map init failed"));
    return () => {
      const m = leafletRef.current as { remove?: () => void } | null;
      m?.remove?.();
      leafletRef.current = null;
    };
  }, [data]);

  if (error) {
    return (
      <p className="rounded-lg border border-red-400/60 bg-red-500/15 px-3 py-2 text-sm text-red-50">{error}</p>
    );
  }

  if (!data) {
    return <p className="text-cream-muted">Loading map…</p>;
  }

  const hasBounds = Boolean(data.orthomosaic?.bounds_json);

  return (
    <>
      <Head>
        <title>{data.project.name} · Map · SlurryBird.ai</title>
        <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
      </Head>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-cream-muted">Bird&apos;s-eye map</p>
            <h1 className="text-2xl font-semibold text-cream">{data.project.name}</h1>
          </div>
          <Link href={`/results/${projectId}`} className="sb-btn btn-ghost border border-cream/20 text-cream">
            ← Inspection report
          </Link>
        </div>

        {!hasBounds ? (
          <div className="sb-panel text-cream-muted">
            <p>No georeferenced orthomosaic for this project yet.</p>
            <p className="mt-2 text-sm">
              Upload a GeoTIFF orthomosaic from drone software, or complete a photogrammetry job (Phase C).
            </p>
            <Link href="/upload" className="sb-btn-primary mt-4 inline-flex">
              Upload orthomosaic
            </Link>
          </div>
        ) : (
          <>
            <div
              ref={mapRef}
              className="h-[min(70vh,560px)] w-full overflow-hidden rounded-xl border border-field/40"
              style={{ background: "#1a202c" }}
            />
            <p className="text-xs text-cream-muted">
              Annotated ortho overlay with defect boxes in map coordinates (Phase B). Requires bounds from GeoTIFF
              EXIF/CRS.
            </p>
          </>
        )}
      </div>
    </>
  );
}
