export type SeverityLevel = "Low" | "Medium" | "High";

export interface DetectionRow {
  id: string;
  project_id: string;
  type: string;
  confidence: number;
  bbox_x: number;
  bbox_y: number;
  bbox_width: number;
  bbox_height: number;
  mosaic_bbox_x?: number | null;
  mosaic_bbox_y?: number | null;
  mosaic_bbox_width?: number | null;
  mosaic_bbox_height?: number | null;
  lat?: number | null;
  lng?: number | null;
}

export interface ProjectRow {
  id: string;
  name: string;
  created_at: string;
  original_image_url: string | null;
  annotated_image_url: string | null;
  severity: SeverityLevel | null;
  summary: string | null;
  location?: string | null;
  notes?: string | null;
  orthomosaic_id?: string | null;
  capture_source?: string | null;
}

export interface ProjectImageRow {
  id: string;
  project_id: string;
  storage_path: string;
  public_url: string | null;
  original_filename: string | null;
  created_at: string;
}

export interface OrthomosaicRow {
  id: string;
  project_id: string;
  storage_path: string;
  public_url: string | null;
  mosaic_width: number | null;
  mosaic_height: number | null;
  bounds_json: {
    west: number;
    south: number;
    east: number;
    north: number;
    crs?: string;
  } | null;
  content_bounds_json?: {
    west: number;
    south: number;
    east: number;
    north: number;
    crs?: string;
  } | null;
  content_crop_json?: {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null;
  annotated_url: string | null;
  created_at: string;
}

export interface ProjectPayload {
  project: ProjectRow;
  detections: DetectionRow[];
  orthomosaic?: OrthomosaicRow | null;
  project_images?: ProjectImageRow[];
}

export const defectLabels: Record<string, string> = {
  crack: "Cracks",
  pothole: "Potholes",
  surface_wear: "Surface wear",
  faded_marking: "Faded markings",
  utility_cover: "Utility covers / visible assets",
};
