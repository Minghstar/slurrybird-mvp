# SlurryBird.ai MVP

**Segment inspection:** upload a georeferenced **GeoTIFF orthomosaic**, review **AI-assisted pavement distress** on a map, export **PDF / CSV / GeoJSON** for engineer verification.

See **[docs/PRODUCT.md](docs/PRODUCT.md)** for product scope and **[docs/BIRDSEYE_AND_ML.md](docs/BIRDSEYE_AND_ML.md)** for ML and future phases.

## Architecture

| Layer | Stack |
| --- | --- |
| UI | Next.js · React · TypeScript · Tailwind · Leaflet |
| Storage / DB | Supabase Postgres + storage bucket `projects` |
| Vision API | FastAPI · ortho tiling · `DetectionProvider` (opencv / yolo / roboflow) |

### Request flow

1. Browser posts **GeoTIFF** (+ optional field photos) to `POST /api/projects`.  
2. Next creates a **segment** row, calls FastAPI `POST /analyze/ortho`, persists orthomosaic + detections (with **lat/lng** when bounds exist).  
3. UI opens **`/results/[projectId]`** — embedded map, defect table, exports.

## Supabase setup

Run in order in the **SQL Editor**:

1. [`supabase/schema.sql`](supabase/schema.sql)  
2. [`supabase/schema_extensions.sql`](supabase/schema_extensions.sql)  
3. [`supabase/schema_segment.sql`](supabase/schema_segment.sql)  

Confirm public bucket **`projects`** exists. Copy API keys to `frontend/.env.local`.

## Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
pip install -r requirements-geo.txt   # required for GeoTIFF / map
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

`GET /health` returns `{ ok, detection_backend, rasterio }`.

## Frontend

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev    # http://localhost:3000
```

| Var | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | API route writes |
| `BACKEND_URL` | FastAPI (default `http://127.0.0.1:8000`) |

## UI routes

| Route | Purpose |
| --- | --- |
| `/` | Landing |
| `/upload` | **New segment** — name, GeoTIFF (required), optional photos |
| `/results/[id]` | Map + table + summary + PDF/CSV/GeoJSON |
| `/results/[id]/map` | Full-screen map |

## Demo checklist

1. Clip a georeferenced GeoTIFF to one road block (&lt; 2 GB).  
2. Backend + frontend running; `/api/health-backend` shows `rasterio: true`.  
3. **New segment** → analyze → review map and exports.

## Troubleshooting

- **Missing `orthomosaics` table** — run `schema_extensions.sql`.  
- **Missing `lat` column** — run `schema_segment.sql`.  
- **Map broken / world view** — re-upload after backend WGS84 bounds fix; restart uvicorn.  
- **Analyzer unreachable** — start uvicorn; check `BACKEND_URL`.  
- **`maximum size allowance` / EntityTooLarge** — Supabase Storage limit (often **50 MB** on Free, or **4 MB** per bucket). The app analyzes large GeoTIFFs locally but only uploads the **PNG preview**; raise limits under **Storage → Settings** and edit the **`projects`** bucket file size limit, or clip the raster in QGIS.

---

Engineer review required for all outputs. Not for autonomous construction sign-off.
