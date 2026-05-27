# Bird's-eye, ML, photogrammetry, and LiDAR

## Phase A — Machine learning detection

Set in `backend/.env`:

```env
DETECTION_BACKEND=opencv   # default
# DETECTION_BACKEND=yolo
# YOLO_WEIGHTS_PATH=./weights/best.pt
# DETECTION_BACKEND=roboflow
# ROBOFLOW_API_KEY=...
# ROBOFLOW_MODEL_ID=project/model
```

Install extras:

```bash
pip install -r requirements-ml.txt   # YOLO + httpx
```

Train on Roboflow → export YOLOv8 → point `YOLO_WEIGHTS_PATH` at `best.pt`.

## Phase B — Orthomosaic map overlay

1. Run [`supabase/schema_extensions.sql`](../supabase/schema_extensions.sql).
2. Install geo deps: `pip install -r requirements-geo.txt` (requires GDAL on the host).
3. Upload GeoTIFF via **Upload** (ortho section) or `POST /api/projects/{id}/ortho`.
4. Backend: `POST /analyze/ortho` tiles the raster and merges detections in mosaic pixel space.
5. View **Map view** on results (`/results/{projectId}/map`) — Leaflet overlay when `bounds_json` exists.

**Inputs:** GeoTIFF with RGB bands and georeferencing (WGS84 or project CRS). Best source: Pix4D / ODM / DJI Terra orthomosaic export.

## Phase C — Photogrammetry jobs (ODM stub)

- `POST /photogrammetry/jobs` — queue stitch job (in-memory store in MVP).
- `POST /photogrammetry/webhook/odm` — mark complete when ortho URL is ready.
- `POST /photogrammetry/jobs/{id}/simulate-complete` — dev helper.
- Frontend: `POST /api/projects/{projectId}/photogrammetry`.

Wire `ODM_API_URL` to a real OpenDroneMap Node API in production.

## Phase D — LiDAR ingest stub

- `POST /lidar/ingest` — accepts `.las` / `.laz`.
- Set `LIDAR_RUN_PDAL=true` and install PDAL to run example DSM pipeline (see `lidar_pipeline.py`).

LiDAR complements RGB; it does not replace crack detection from imagery alone.

## Recommended capture for accuracy

| Goal | Capture |
|------|---------|
| Crack boxes | Nadir JPEG, train YOLO on similar GSD (~1–3 cm/px) |
| Stitched map | Overlapping nadir photos → photogrammetry → GeoTIFF |
| 3D context | LAS/LAZ point cloud + optional DSM |
