import type { NextApiRequest, NextApiResponse } from "next";
import { getBackendAnalyzerUrl } from "../../../../lib/backendConnection";
import { getServiceSupabase } from "../../../../lib/supabase/admin";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const projectId = typeof req.query.projectId === "string" ? req.query.projectId : null;
  if (!projectId) {
    return res.status(400).json({ error: "Missing project id" });
  }

  const backendUrl = getBackendAnalyzerUrl();

  if (req.method === "POST") {
    const { sourceImageCount } = (req.body || {}) as { sourceImageCount?: number };
    const count = Math.max(1, Number(sourceImageCount) || 1);

    try {
      const r = await fetch(`${backendUrl}/photogrammetry/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project_id: projectId, source_image_count: count }),
      });
      const payload = await r.json();
      if (!r.ok) {
        return res.status(r.status).json({ error: payload.detail || "Failed to create stitch job" });
      }

      const supabase = getServiceSupabase();
      await supabase.from("photogrammetry_jobs").insert({
        id: payload.id,
        project_id: projectId,
        status: payload.status,
        source_image_count: count,
      });

      return res.status(200).json(payload);
    } catch (e) {
      return res.status(503).json({ error: e instanceof Error ? e.message : "Backend unreachable" });
    }
  }

  if (req.method === "GET") {
    try {
      const r = await fetch(`${backendUrl}/photogrammetry/projects/${projectId}/jobs`);
      const jobs = await r.json();
      return res.status(200).json({ jobs });
    } catch (e) {
      return res.status(503).json({ error: e instanceof Error ? e.message : "Backend unreachable" });
    }
  }

  res.setHeader("Allow", "GET, POST");
  return res.status(405).json({ error: "Method not allowed" });
}
