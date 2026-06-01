import type { NextApiRequest, NextApiResponse } from "next";
import formidable, { type File as FormidableFile } from "formidable";
import fs from "fs/promises";
import {
  callAnalyzeOrthomosaic,
  ORTHO_MAX_UPLOAD_BYTES,
  persistSegmentAnalysis,
} from "../../../../lib/orthoAnalyze";
import { getServiceSupabase } from "../../../../lib/supabase/admin";

export const config = { api: { bodyParser: false } };

function extractFile(files: formidable.Files): FormidableFile | undefined {
  const c = files.ortho ?? files.file;
  if (!c) return undefined;
  return Array.isArray(c) ? c[0] : (c as FormidableFile);
}

/** Re-analyze orthomosaic on an existing segment (optional; primary flow is POST /api/projects). */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const projectId = typeof req.query.projectId === "string" ? req.query.projectId : null;
  if (!projectId) {
    return res.status(400).json({ error: "Missing project id" });
  }

  const form = formidable({
    maxFileSize: ORTHO_MAX_UPLOAD_BYTES,
    maxTotalFileSize: ORTHO_MAX_UPLOAD_BYTES,
  });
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

    const supabase = getServiceSupabase();
    const { data: project } = await supabase.from("projects").select("id").eq("id", projectId).maybeSingle();
    if (!project) {
      return res.status(404).json({ error: "Segment not found." });
    }

    await supabase.from("detections").delete().eq("project_id", projectId);

    const analyzed = await callAnalyzeOrthomosaic(buf, uploaded.originalFilename || "ortho.tif");
    if ("error" in analyzed) {
      return res.status(analyzed.status).json({ error: analyzed.error });
    }

    const persisted = await persistSegmentAnalysis(supabase, projectId, buf, analyzed.analysis);
    if ("error" in persisted) {
      return res.status(persisted.status).json({ error: persisted.error });
    }

    return res.status(200).json({ projectId, orthomosaicId: persisted.orthomosaicId });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unexpected error";
    const tooLarge = message.includes("maxTotalFileSize") || message.includes("maxFileSize");
    return res.status(tooLarge ? 413 : 500).json({
      error: tooLarge
        ? `GeoTIFF exceeds the ${Math.round(ORTHO_MAX_UPLOAD_BYTES / (1024 * 1024 * 1024))} GB upload limit.`
        : message,
    });
  } finally {
    if (tempPath) await fs.unlink(tempPath).catch(() => undefined);
  }
}
