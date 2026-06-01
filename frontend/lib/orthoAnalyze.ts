import type { SupabaseClient } from "@supabase/supabase-js";
import { explainAnalyzerUnreachable, getBackendAnalyzerUrl } from "./backendConnection";
import {
  mosaicBboxToLatLng,
  type MosaicContentCrop,
  type Wgs84Bounds,
} from "./geo";

export const ORTHO_MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;

/** Supabase Free tier global limit is 50 MB; bucket limits can be lower (e.g. 4 MB). */
const SUPABASE_MAX_OBJECT_BYTES = Math.min(
  ORTHO_MAX_UPLOAD_BYTES,
  Number(process.env.SUPABASE_MAX_OBJECT_BYTES ?? 48 * 1024 * 1024),
);

function storageSizeErrorMessage(raw: string): string {
  if (
    raw.includes("maximum size") ||
    raw.includes("EntityTooLarge") ||
    raw.includes("413") ||
    raw.toLowerCase().includes("too large")
  ) {
    return (
      "Supabase Storage rejected the file (over your plan or bucket size limit). " +
      "MVP stores only the annotated preview PNG. Raise limits in Dashboard → Storage → Settings " +
      "(global limit) and edit the `projects` bucket file size limit, or clip your GeoTIFF smaller."
    );
  }
  return raw;
}

export type OrthoAnalyzeResult = {
  detections: { type: string; confidence: number; bbox: number[] }[];
  summary: string;
  severity: string;
  annotated_image_base64: string;
  mosaic_width: number;
  mosaic_height: number;
  tiles_processed: number;
  bounds?: Wgs84Bounds | null;
  content_bounds?: Wgs84Bounds | null;
  content_crop?: MosaicContentCrop | null;
};

export async function callAnalyzeOrthomosaic(
  geotiffBuffer: Buffer,
  filename: string,
): Promise<{ analysis: OrthoAnalyzeResult } | { error: string; status: number }> {
  const backendUrl = getBackendAnalyzerUrl();
  const body = new FormData();
  body.append(
    "file",
    new Blob([new Uint8Array(geotiffBuffer)], { type: "image/tiff" }),
    filename || "ortho.tif",
  );
  body.append("tile_size", "640");

  let analyzeResp: Response;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30 * 60 * 1000);
    analyzeResp = await fetch(`${backendUrl}/analyze/ortho`, {
      method: "POST",
      body,
      signal: controller.signal,
    });
    clearTimeout(timeout);
  } catch (e) {
    const aborted = typeof e === "object" && e !== null && (e as { name?: string }).name === "AbortError";
    if (aborted) {
      return {
        error:
          "Orthomosaic analysis timed out after 30 minutes. Use a smaller clipped GeoTIFF or increase server resources.",
        status: 504,
      };
    }
    return { error: explainAnalyzerUnreachable(backendUrl, e), status: 503 };
  }

  const analysis = (await analyzeResp.json()) as OrthoAnalyzeResult & { detail?: string };
  if (!analyzeResp.ok) {
    return {
      error: typeof analysis.detail === "string" ? analysis.detail : "Orthomosaic analysis failed",
      status: analyzeResp.status,
    };
  }
  return { analysis };
}

export async function persistSegmentAnalysis(
  supabase: SupabaseClient,
  projectId: string,
  geotiffBuffer: Buffer,
  analysis: OrthoAnalyzeResult,
): Promise<{ orthomosaicId: string; orthoStored: boolean } | { error: string; status: number }> {
  const annotatedBuffer = Buffer.from(analysis.annotated_image_base64, "base64");
  const previewPath = `${projectId}/ortho-annotated-${Date.now()}.png`;

  const { error: upPreviewErr } = await supabase.storage.from("projects").upload(previewPath, annotatedBuffer, {
    contentType: "image/png",
    upsert: true,
  });
  if (upPreviewErr) {
    return { error: storageSizeErrorMessage(upPreviewErr.message), status: 500 };
  }

  const { data: pubPreview } = supabase.storage.from("projects").getPublicUrl(previewPath);

  let orthoPath = `${projectId}/ortho-${Date.now()}.tif`;
  let orthoPublicUrl: string | null = null;
  let orthoStored = false;

  if (geotiffBuffer.length <= SUPABASE_MAX_OBJECT_BYTES) {
    const { error: upOrthoErr } = await supabase.storage.from("projects").upload(orthoPath, geotiffBuffer, {
      contentType: "image/tiff",
      upsert: true,
    });
    if (!upOrthoErr) {
      orthoStored = true;
      orthoPublicUrl = supabase.storage.from("projects").getPublicUrl(orthoPath).data.publicUrl;
    }
  }

  if (!orthoStored) {
    orthoPath = `${previewPath}#source-not-stored`;
  }

  const { data: orthoRow, error: orthoErr } = await supabase
    .from("orthomosaics")
    .insert({
      project_id: projectId,
      storage_path: orthoPath,
      public_url: orthoPublicUrl ?? pubPreview.publicUrl,
      mosaic_width: analysis.mosaic_width,
      mosaic_height: analysis.mosaic_height,
      bounds_json: analysis.bounds ?? null,
      content_bounds_json: analysis.content_bounds ?? null,
      content_crop_json: analysis.content_crop ?? null,
      annotated_url: pubPreview.publicUrl,
    })
    .select("id")
    .single();

  if (orthoErr) {
    const missingOrthoTable =
      orthoErr.message.includes("orthomosaics") &&
      (orthoErr.message.includes("schema cache") || orthoErr.message.includes("does not exist"));
    return {
      error: missingOrthoTable
        ? "Database missing orthomosaics table. Run supabase/schema_extensions.sql in the Supabase SQL editor, then retry."
        : orthoErr.message,
      status: 500,
    };
  }

  const { error: projUpdateErr } = await supabase
    .from("projects")
    .update({
      orthomosaic_id: orthoRow?.id,
      severity: analysis.severity,
      summary: analysis.summary,
      annotated_image_url: pubPreview.publicUrl,
      capture_source: "ortho_upload",
    })
    .eq("id", projectId);

  if (projUpdateErr) {
    return { error: projUpdateErr.message, status: 500 };
  }

  const mapBounds = analysis.content_bounds ?? analysis.bounds;
  const contentCrop = analysis.content_crop;
  const mw = analysis.mosaic_width;
  const mh = analysis.mosaic_height;

  const detectionRows = analysis.detections.map((d) => {
    const mosaicX = Math.round(d.bbox[0] ?? 0);
    const mosaicY = Math.round(d.bbox[1] ?? 0);
    const mosaicW = Math.max(1, Math.round(d.bbox[2] ?? 1));
    const mosaicH = Math.max(1, Math.round(d.bbox[3] ?? 1));
    let lat: number | null = null;
    let lng: number | null = null;
    if (mapBounds) {
      const centroid = mosaicBboxToLatLng(
        mapBounds,
        mw,
        mh,
        mosaicX,
        mosaicY,
        mosaicW,
        mosaicH,
        contentCrop,
      );
      if (centroid) {
        lat = centroid.lat;
        lng = centroid.lng;
      }
    }
    return {
      project_id: projectId,
      type: d.type,
      confidence: d.confidence,
      bbox_x: 0,
      bbox_y: 0,
      bbox_width: 1,
      bbox_height: 1,
      mosaic_bbox_x: mosaicX,
      mosaic_bbox_y: mosaicY,
      mosaic_bbox_width: mosaicW,
      mosaic_bbox_height: mosaicH,
      lat,
      lng,
    };
  });

  if (detectionRows.length) {
    const { error: detErr } = await supabase.from("detections").insert(detectionRows);
    if (detErr) {
      const missingLat =
        detErr.message.includes("lat") &&
        (detErr.message.includes("column") || detErr.message.includes("schema"));
      return {
        error: missingLat
          ? "Database missing lat/lng columns. Run supabase/schema_segment.sql in Supabase, then retry."
          : detErr.message,
        status: 500,
      };
    }
  }

  return { orthomosaicId: orthoRow!.id, orthoStored };
}
