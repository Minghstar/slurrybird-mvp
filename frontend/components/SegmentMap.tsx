import { useEffect, useRef, useState } from "react";
import {
  getOrthomosaicContentCrop,
  getOrthomosaicMapBounds,
  isWgs84Bounds,
  type Wgs84Bounds,
} from "../lib/geo";
import type { DetectionRow, OrthomosaicRow } from "../lib/types";

type SegmentMapProps = {
  orthomosaic: OrthomosaicRow | null | undefined;
  detections: DetectionRow[];
  className?: string;
  heightClass?: string;
};

function mosaicBoxToLatLngRect(
  mapBounds: Wgs84Bounds,
  crop: { x: number; y: number; width: number; height: number },
  mx: number,
  my: number,
  mwBox: number,
  mhBox: number,
): [[number, number], [number, number]] {
  const x1 = (mx - crop.x) / crop.width;
  const y1 = (my - crop.y) / crop.height;
  const x2 = (mx + mwBox - crop.x) / crop.width;
  const y2 = (my + mhBox - crop.y) / crop.height;
  const lat1 = mapBounds.north - y1 * (mapBounds.north - mapBounds.south);
  const lat2 = mapBounds.north - y2 * (mapBounds.north - mapBounds.south);
  const lng1 = mapBounds.west + x1 * (mapBounds.east - mapBounds.west);
  const lng2 = mapBounds.west + x2 * (mapBounds.east - mapBounds.west);
  return [
    [lat2, lng1],
    [lat1, lng2],
  ];
}

export function SegmentMap({
  orthomosaic,
  detections,
  className = "",
  heightClass = "h-[min(70vh,560px)]",
}: SegmentMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<import("leaflet").Map | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overlayHint, setOverlayHint] = useState<string | null>(null);

  const mapBounds = orthomosaic ? getOrthomosaicMapBounds(orthomosaic) : null;
  const contentCrop = orthomosaic ? getOrthomosaicContentCrop(orthomosaic) : null;
  const boundsKey = mapBounds
    ? `${mapBounds.south},${mapBounds.west},${mapBounds.north},${mapBounds.east}`
    : "";
  const cropKey = contentCrop ? `${contentCrop.x},${contentCrop.y},${contentCrop.width},${contentCrop.height}` : "";
  const detectionKey = detections.map((d) => d.id).join(",");

  useEffect(() => {
    if (!mapBounds || !mapRef.current || typeof window === "undefined") return;

    let cancelled = false;

    const initMap = async () => {
      const L = (await import("leaflet")).default;

      if (cancelled || !mapRef.current) return;

      mapInstanceRef.current?.remove();
      mapInstanceRef.current = null;

      if (!isWgs84Bounds(mapBounds)) {
        setError(
          "Map bounds are not valid latitude/longitude. Re-upload the GeoTIFF with a supported CRS (backend reprojects to WGS84).",
        );
        return;
      }
      setError(null);
      setOverlayHint(null);

      const latLngBounds: L.LatLngBoundsExpression = [
        [mapBounds.south, mapBounds.west],
        [mapBounds.north, mapBounds.east],
      ];

      const map = L.map(mapRef.current, { maxZoom: 22 });
      mapInstanceRef.current = map;

      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap",
        maxZoom: 19,
      }).addTo(map);

      const imageUrl = orthomosaic?.annotated_url || orthomosaic?.public_url;
      if (imageUrl) {
        L.imageOverlay(imageUrl, latLngBounds, {
          opacity: 0.92,
          zIndex: 200,
          interactive: false,
        }).addTo(map);
      } else {
        setOverlayHint("No preview image URL stored for this segment.");
      }

      const crop =
        contentCrop ??
        ({
          x: 0,
          y: 0,
          width: orthomosaic?.mosaic_width || 1,
          height: orthomosaic?.mosaic_height || 1,
        } as const);

      detections
        .filter((d) => d.mosaic_bbox_x != null)
        .forEach((d) => {
          const mx = d.mosaic_bbox_x ?? 0;
          const my = d.mosaic_bbox_y ?? 0;
          const mwBox = d.mosaic_bbox_width ?? 1;
          const mhBox = d.mosaic_bbox_height ?? 1;
          const rect = mosaicBoxToLatLngRect(mapBounds, crop, mx, my, mwBox, mhBox);
          L.rectangle(rect, { color: "#f2c84b", weight: 2, fillOpacity: 0.15 })
            .bindPopup(`${d.type} · ${(d.confidence * 100).toFixed(0)}%`)
            .addTo(map);
        });

      map.fitBounds(latLngBounds, { padding: [24, 24], maxZoom: 18 });
      const refresh = () => map.invalidateSize();
      requestAnimationFrame(refresh);
      window.setTimeout(refresh, 100);
      window.setTimeout(refresh, 400);
    };

    initMap().catch((e) => setError(e instanceof Error ? e.message : "Map failed to load"));

    return () => {
      cancelled = true;
      mapInstanceRef.current?.remove();
      mapInstanceRef.current = null;
    };
  }, [
    orthomosaic?.id,
    orthomosaic?.annotated_url,
    orthomosaic?.public_url,
    orthomosaic?.mosaic_width,
    orthomosaic?.mosaic_height,
    boundsKey,
    cropKey,
    detectionKey,
    mapBounds,
    contentCrop,
    detections,
    orthomosaic,
  ]);

  if (!orthomosaic?.bounds_json) {
    return (
      <div className={`sb-panel text-sm text-cream-muted ${className}`}>
        No georeferenced orthomosaic is linked to this segment.
      </div>
    );
  }

  if (error) {
    return (
      <div className={`rounded-lg border border-red-400/60 bg-red-500/15 px-3 py-2 text-sm text-red-50 ${className}`}>
        {error}
      </div>
    );
  }

  return (
    <div className={className}>
      <div
        ref={mapRef}
        className={`${heightClass} w-full overflow-hidden rounded-xl border border-field/40`}
        style={{ background: "#1a202c" }}
      />
      {overlayHint && <p className="mt-2 text-xs text-amber-200/90">{overlayHint}</p>}
    </div>
  );
}
