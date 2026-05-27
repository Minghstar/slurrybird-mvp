import type { NextApiRequest, NextApiResponse } from "next";
import formidable, { type File as FormidableFile } from "formidable";
import fs from "fs/promises";
import { explainAnalyzerUnreachable, getBackendAnalyzerUrl } from "../../../lib/backendConnection";
import { getServiceSupabase } from "../../../lib/supabase/admin";

export const config = {
  api: {
    bodyParser: false,
  },
};

type AnalyzeAPIResult = {
  detections: { type: string; confidence: number; bbox: number[] }[];
  summary: string;
  severity: "Low" | "Medium" | "High";
  annotated_image_base64: string;
  annotated_image_url?: string | null;
};

function readField(fields: formidable.Fields, key: string) {
  const val = fields[key];
  if (typeof val === "string") return val;
  if (Array.isArray(val)) return val[0];
  return "";
}

function extractImageFile(files: formidable.Files): FormidableFile | undefined {
  const candidate = files.image ?? files.file;
  if (!candidate) return undefined;
  if (Array.isArray(candidate)) return candidate[0];
  return candidate as FormidableFile;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const backendUrl = getBackendAnalyzerUrl();

  const form = formidable({
    multiples: false,
    maxFiles: 1,
    maxFileSize: 20 * 1024 * 1024,
  });

  let tempPath: string | undefined;

  try {
    const [fields, incomingFiles] = await new Promise<[formidable.Fields, formidable.Files]>((resolve, reject) => {
      form.parse(req, (err, flds, fls) => {
        if (err) reject(err);
        else resolve([flds, fls]);
      });
    });

    const nameRaw = readField(fields, "name");
    const projectName = nameRaw.trim();
    if (!projectName) {
      return res.status(400).json({ error: "Project name is required." });
    }

    const uploaded = extractImageFile(incomingFiles);
    if (!uploaded?.filepath || !uploaded.originalFilename) {
      return res.status(400).json({ error: "An image upload is required." });
    }

    tempPath = uploaded.filepath;
    const buf = await fs.readFile(uploaded.filepath);

    const forward = new FormData();
    const mime = uploaded.mimetype || "image/jpeg";
    forward.append("file", new Blob([new Uint8Array(buf)], { type: mime }), uploaded.originalFilename);

    let analyzeResp: Response;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 180000);
      analyzeResp = await fetch(`${backendUrl}/analyze`, {
        method: "POST",
        body: forward,
        signal: controller.signal,
      });
      clearTimeout(timeout);
    } catch (e: unknown) {
      const aborted = typeof e === "object" && e !== null && (e as { name?: string }).name === "AbortError";
      if (aborted) {
        return res.status(504).json({
          error:
            `Analyzer at ${backendUrl} did not respond within 3 minutes.\n\n` +
            "Try a smaller image or restart the backend (uvicorn).",
        });
      }
      return res.status(503).json({ error: explainAnalyzerUnreachable(backendUrl, e) });
    }

    let analysis: AnalyzeAPIResult;
    try {
      const raw = await analyzeResp.text();
      analysis = JSON.parse(raw) as AnalyzeAPIResult;
    } catch {
      return res.status(502).json({
        error: `Analyzer returned non-JSON (HTTP ${analyzeResp.status}). Expected FastAPI JSON from ${backendUrl}/analyze — check BACKEND_URL.`,
      });
    }

    if (!analyzeResp.ok) {
      const detailUnknown = (analysis as unknown as { detail?: unknown }).detail;
      const flat =
        typeof detailUnknown === "string"
          ? detailUnknown
          : Array.isArray(detailUnknown) && typeof detailUnknown[0]?.msg === "string"
            ? String(detailUnknown[0]?.msg)
            : "Analyzer rejected the imagery.";
      return res.status(analyzeResp.status >= 400 ? analyzeResp.status : 500).json({ error: flat });
    }

    if (!analysis.annotated_image_base64 || analysis.annotated_image_base64.length < 32) {
      return res.status(502).json({
        error: `Analyzer response from ${backendUrl} is missing annotated_image_base64; cannot save results.`,
      });
    }

    const supabase = getServiceSupabase();

    const { data: proj, error: projErr } = await supabase
      .from("projects")
      .insert({
        name: projectName,
        severity: analysis.severity,
        summary: analysis.summary,
        original_image_url: null,
        annotated_image_url: null,
      })
      .select("*")
      .single();

    if (projErr || !proj?.id) {
      return res.status(500).json({ error: projErr?.message || "Unable to persist the project metadata." });
    }

    const extMatch = /\.(jpe?g|png)$/i.exec(uploaded.originalFilename);
    const ext = extMatch && extMatch[1].toLowerCase().startsWith("jp") ? ".jpg" : extMatch ? ".png" : ".jpg";

    const originalPath = `${proj.id}/original${ext}`;
    const annotatedBuffer = Buffer.from(analysis.annotated_image_base64, "base64");
    const annotatedPath = `${proj.id}/annotated.png`;

    const { error: upOrigErr } = await supabase.storage.from("projects").upload(originalPath, buf, {
      contentType: mime,
      upsert: true,
    });
    const { error: upAnnErr } = await supabase.storage.from("projects").upload(annotatedPath, annotatedBuffer, {
      contentType: "image/png",
      upsert: true,
    });

    if (upOrigErr || upAnnErr) {
      return res
        .status(500)
        .json({ error: upOrigErr?.message || upAnnErr?.message || "Supabase rejected the image uploads." });
    }

    const { data: publicOriginal } = supabase.storage.from("projects").getPublicUrl(originalPath);
    const { data: publicAnnotated } = supabase.storage.from("projects").getPublicUrl(annotatedPath);

    const { error: updateErr } = await supabase
      .from("projects")
      .update({
        original_image_url: publicOriginal.publicUrl,
        annotated_image_url: publicAnnotated.publicUrl,
      })
      .eq("id", proj.id);

    if (updateErr) {
      return res.status(500).json({ error: updateErr.message });
    }

    const detectionRows =
      analysis.detections?.map((d) => {
        const bx = Number(d.bbox?.[0] ?? 0);
        const by = Number(d.bbox?.[1] ?? 0);
        const bw = Number(d.bbox?.[2] ?? 1);
        const bh = Number(d.bbox?.[3] ?? 1);
        return {
          project_id: proj.id,
          type: d.type,
          confidence: Math.min(1, Math.max(0, Number(d.confidence))),
          bbox_x: Math.round(bx),
          bbox_y: Math.round(by),
          bbox_width: Math.max(1, Math.round(bw)),
          bbox_height: Math.max(1, Math.round(bh)),
        };
      }) ?? [];

    if (detectionRows.length) {
      const { error: detErr } = await supabase.from("detections").insert(detectionRows);
      if (detErr) {
        return res.status(500).json({ error: detErr.message });
      }
    }

    return res.status(200).json({ projectId: proj.id });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unexpected server error";
    return res.status(500).json({ error: message });
  } finally {
    if (tempPath) {
      await fs.unlink(tempPath).catch(() => undefined);
    }
  }
}
