import type { NextApiRequest, NextApiResponse } from "next";
import formidable, { type File as FormidableFile } from "formidable";
import fs from "fs/promises";
import { explainAnalyzerUnreachable, getBackendAnalyzerUrl } from "../../../../lib/backendConnection";
import { getServiceSupabase } from "../../../../lib/supabase/admin";

export const config = { api: { bodyParser: false } };

type OrthoAnalyzeResult = {
  detections: { type: string; confidence: number; bbox: number[] }[];
  summary: string;
  severity: string;
  annotated_image_base64: string;
  mosaic_width: number;
  mosaic_height: number;
  tiles_processed: number;
  bounds?: { west: number; south: number; east: number; north: number; crs: string } | null;
};

function extractFile(files: formidable.Files): FormidableFile | undefined {
  const c = files.ortho ?? files.file;
  if (!c) return undefined;
  return Array.isArray(c) ? c[0] : (c as FormidableFile);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const projectId = typeof req.query.projectId === "string" ? req.query.projectId : null;
  if (!projectId) {
    return res.status(400).json({ error: "Missing project id" });
  }

  const backendUrl = getBackendAnalyzerUrl();
  const form = formidable({ maxFileSize: 500 * 1024 * 1024 });
  let tempPath: string | undefined;

  try {
    const [, files] = await new Promise<[formidable.Fields, formidable.Files]>((resolve, reject) => {
      form.parse(req, (err, f, fl) => (err ? reject(err) : resolve([f, fl])));
    });

    const uploaded = extractFile(files);
    if (!uploaded?.filepath) {
      return res.status(400).json({ error: "GeoTIFF file required (.tif / .tiff)" });
    }
    tempPath = uploaded.filepath;
    const buf = await fs.readFile(uploaded.filepath);

    const body = new FormData();
    body.append("file", new Blob([new Uint8Array(buf)], { type: "image/tiff" }), uploaded.originalFilename || "ortho.tif");
    body.append("tile_size", "640");

    let analyzeResp: Response;
    try {
      analyzeResp = await fetch(`${backendUrl}/analyze/ortho`, { method: "POST", body });
    } catch (e) {
      return res.status(503).json({ error: explainAnalyzerUnreachable(backendUrl, e) });
    }

    const analysis = (await analyzeResp.json()) as OrthoAnalyzeResult & { detail?: string };
    if (!analyzeResp.ok) {
      return res.status(analyzeResp.status).json({
        error: typeof analysis.detail === "string" ? analysis.detail : "Orthomosaic analysis failed",
      });
    }

    const supabase = getServiceSupabase();
    const annotatedBuffer = Buffer.from(analysis.annotated_image_base64, "base64");
    const orthoPath = `${projectId}/ortho-${Date.now()}.tif`;
    const previewPath = `${projectId}/ortho-annotated-${Date.now()}.png`;

    await supabase.storage.from("projects").upload(orthoPath, buf, {
      contentType: "image/tiff",
      upsert: true,
    });
    await supabase.storage.from("projects").upload(previewPath, annotatedBuffer, {
      contentType: "image/png",
      upsert: true,
    });

    const { data: pubOrtho } = supabase.storage.from("projects").getPublicUrl(orthoPath);
    const { data: pubPreview } = supabase.storage.from("projects").getPublicUrl(previewPath);

    const { data: orthoRow, error: orthoErr } = await supabase
      .from("orthomosaics")
      .insert({
        project_id: projectId,
        storage_path: orthoPath,
        public_url: pubOrtho.publicUrl,
        mosaic_width: analysis.mosaic_width,
        mosaic_height: analysis.mosaic_height,
        bounds_json: analysis.bounds ?? null,
        annotated_url: pubPreview.publicUrl,
      })
      .select("id")
      .single();

    if (orthoErr) {
      return res.status(500).json({ error: orthoErr.message });
    }

    await supabase
      .from("projects")
      .update({
        orthomosaic_id: orthoRow?.id,
        severity: analysis.severity,
        summary: analysis.summary,
        annotated_image_url: pubPreview.publicUrl,
      })
      .eq("id", projectId);

    const detectionRows = analysis.detections.map((d) => ({
      project_id: projectId,
      type: d.type,
      confidence: d.confidence,
      bbox_x: 0,
      bbox_y: 0,
      bbox_width: 1,
      bbox_height: 1,
      mosaic_bbox_x: Math.round(d.bbox[0] ?? 0),
      mosaic_bbox_y: Math.round(d.bbox[1] ?? 0),
      mosaic_bbox_width: Math.max(1, Math.round(d.bbox[2] ?? 1)),
      mosaic_bbox_height: Math.max(1, Math.round(d.bbox[3] ?? 1)),
    }));

    if (detectionRows.length) {
      await supabase.from("detections").insert(detectionRows);
    }

    return res.status(200).json({
      orthomosaicId: orthoRow?.id,
      annotatedUrl: pubPreview.publicUrl,
      bounds: analysis.bounds,
      mosaicWidth: analysis.mosaic_width,
      mosaicHeight: analysis.mosaic_height,
    });
  } catch (e) {
    return res.status(500).json({ error: e instanceof Error ? e.message : "Unexpected error" });
  } finally {
    if (tempPath) await fs.unlink(tempPath).catch(() => undefined);
  }
}
