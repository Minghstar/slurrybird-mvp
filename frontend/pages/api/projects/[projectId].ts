import type { NextApiRequest, NextApiResponse } from "next";
import { getServiceSupabase } from "../../../lib/supabase/admin";
import type {
  DetectionRow,
  OrthomosaicRow,
  ProjectImageRow,
  ProjectPayload,
  ProjectRow,
} from "../../../lib/types";

export default async function handler(req: NextApiRequest, res: NextApiResponse<ProjectPayload | { error: string }>) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const id = typeof req.query.projectId === "string" ? req.query.projectId : null;
  if (!id) {
    return res.status(400).json({ error: "Missing project id" });
  }

  try {
    const supabase = getServiceSupabase();
    const { data: project, error: projErr } = await supabase
      .from("projects")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (projErr) {
      return res.status(500).json({ error: projErr.message });
    }

    if (!project) {
      return res.status(404).json({ error: "Project not found." });
    }

    const { data: detections, error: detErr } = await supabase
      .from("detections")
      .select("*")
      .eq("project_id", id);

    if (detErr) {
      return res.status(500).json({ error: detErr.message });
    }

    let orthomosaic: OrthomosaicRow | null = null;
    if (project.orthomosaic_id) {
      const { data: ortho } = await supabase
        .from("orthomosaics")
        .select("*")
        .eq("id", project.orthomosaic_id)
        .maybeSingle();
      orthomosaic = (ortho as OrthomosaicRow | null) ?? null;
    } else {
      const { data: ortho } = await supabase
        .from("orthomosaics")
        .select("*")
        .eq("project_id", id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      orthomosaic = (ortho as OrthomosaicRow | null) ?? null;
    }

    const { data: images } = await supabase
      .from("project_images")
      .select("*")
      .eq("project_id", id)
      .order("created_at", { ascending: true });

    const payload: ProjectPayload = {
      project: project as ProjectRow,
      detections: (detections ?? []) as DetectionRow[],
      orthomosaic,
      project_images: (images ?? []) as ProjectImageRow[],
    };

    return res.status(200).json(payload);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unexpected error";
    return res.status(500).json({ error: message });
  }
}
