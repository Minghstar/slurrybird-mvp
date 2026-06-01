import type { NextApiRequest, NextApiResponse } from "next";
import formidable, { type File as FormidableFile } from "formidable";
import fs from "fs/promises";
import { callAnalyzeOrthomosaic, ORTHO_MAX_UPLOAD_BYTES, persistSegmentAnalysis } from "../../../lib/orthoAnalyze";
import { getServiceSupabase } from "../../../lib/supabase/admin";

export const config = {
  api: {
    bodyParser: false,
  },
};

function readField(fields: formidable.Fields, key: string) {
  const val = fields[key];
  if (typeof val === "string") return val;
  if (Array.isArray(val)) return val[0];
  return "";
}

function extractOrthoFile(files: formidable.Files): FormidableFile | undefined {
  const c = files.ortho ?? files.orthomosaic ?? files.file;
  if (!c) return undefined;
  return Array.isArray(c) ? c[0] : (c as FormidableFile);
}

function extractOptionalPhotos(files: formidable.Files): FormidableFile[] {
  const c = files.photos ?? files.photo;
  if (!c) return [];
  return Array.isArray(c) ? c : [c as FormidableFile];
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const form = formidable({
    multiples: true,
    maxFileSize: ORTHO_MAX_UPLOAD_BYTES,
    maxTotalFileSize: ORTHO_MAX_UPLOAD_BYTES,
  });

  const tempPaths: string[] = [];

  try {
    const [fields, incomingFiles] = await new Promise<[formidable.Fields, formidable.Files]>((resolve, reject) => {
      form.parse(req, (err, flds, fls) => {
        if (err) reject(err);
        else resolve([flds, fls]);
      });
    });

    const projectName = readField(fields, "name").trim();
    if (!projectName) {
      return res.status(400).json({ error: "Segment name is required." });
    }

    const notes = readField(fields, "notes").trim();
    const location = readField(fields, "location").trim();

    const orthoUpload = extractOrthoFile(incomingFiles);
    if (!orthoUpload?.filepath) {
      return res.status(400).json({
        error: "A georeferenced GeoTIFF (.tif / .tiff) is required. Export from Pix4D, ODM, or clip public NAIP for demos.",
      });
    }

    const orthoName = (orthoUpload.originalFilename || "").toLowerCase();
    if (!orthoName.endsWith(".tif") && !orthoName.endsWith(".tiff")) {
      return res.status(400).json({ error: "Orthomosaic must be a GeoTIFF (.tif / .tiff)." });
    }

    tempPaths.push(orthoUpload.filepath);
    const orthoBuf = await fs.readFile(orthoUpload.filepath);

    const supabase = getServiceSupabase();

    const { data: proj, error: projErr } = await supabase
      .from("projects")
      .insert({
        name: projectName,
        notes: notes || null,
        location: location || null,
        severity: null,
        summary: null,
        original_image_url: null,
        annotated_image_url: null,
        capture_source: "ortho_upload",
      })
      .select("id")
      .single();

    if (projErr || !proj?.id) {
      return res.status(500).json({ error: projErr?.message || "Could not create segment project." });
    }

    const analyzed = await callAnalyzeOrthomosaic(orthoBuf, orthoUpload.originalFilename || "ortho.tif");
    if ("error" in analyzed) {
      await supabase.from("projects").delete().eq("id", proj.id);
      return res.status(analyzed.status).json({ error: analyzed.error });
    }

    const persisted = await persistSegmentAnalysis(supabase, proj.id, orthoBuf, analyzed.analysis);
    if ("error" in persisted) {
      await supabase.from("projects").delete().eq("id", proj.id);
      return res.status(persisted.status).json({ error: persisted.error });
    }

    const optionalPhotos = extractOptionalPhotos(incomingFiles);
    for (const photo of optionalPhotos) {
      if (!photo.filepath || !photo.originalFilename) continue;
      const lower = photo.originalFilename.toLowerCase();
      if (!/\.(jpe?g|png)$/i.test(lower)) continue;
      tempPaths.push(photo.filepath);
      const photoBuf = await fs.readFile(photo.filepath);
      const mime = photo.mimetype || (lower.endsWith(".png") ? "image/png" : "image/jpeg");
      const path = `${proj.id}/photos/${Date.now()}-${photo.originalFilename.replace(/[^\w.-]+/g, "_")}`;
      const { error: upErr } = await supabase.storage.from("projects").upload(path, photoBuf, {
        contentType: mime,
        upsert: true,
      });
      if (!upErr) {
        const { data: pub } = supabase.storage.from("projects").getPublicUrl(path);
        const { error: imgRowErr } = await supabase.from("project_images").insert({
          project_id: proj.id,
          storage_path: path,
          public_url: pub.publicUrl,
          original_filename: photo.originalFilename,
        });
        if (imgRowErr?.message.includes("project_images")) {
          // Optional table — run supabase/schema_segment.sql to persist field photos
        }
      }
    }

    return res.status(200).json({ projectId: proj.id, orthomosaicId: persisted.orthomosaicId });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unexpected server error";
    const tooLarge = message.includes("maxTotalFileSize") || message.includes("maxFileSize");
    return res.status(tooLarge ? 413 : 500).json({
      error: tooLarge
        ? `GeoTIFF exceeds the ${Math.round(ORTHO_MAX_UPLOAD_BYTES / (1024 * 1024 * 1024))} GB upload limit. Clip the raster in QGIS and try again.`
        : message,
    });
  } finally {
    await Promise.all(tempPaths.map((p) => fs.unlink(p).catch(() => undefined)));
  }
}
