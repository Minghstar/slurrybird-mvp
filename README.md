# SlurryBird.ai MVP

End-to-end demo for **AI-assisted pavement inspection**: upload field photos, run detection (OpenCV default, **YOLOv8 / Roboflow** via env), optional **GeoTIFF orthomosaic** tiling + map view, photogrammetry job stubs, and LiDAR ingest stubs. Export **PDF + CSV** reports via Supabase.

See **[docs/BIRDSEYE_AND_ML.md](docs/BIRDSEYE_AND_ML.md)** for phases A–D. Run **[supabase/schema_extensions.sql](supabase/schema_extensions.sql)** after the base schema for map/LiDAR tables.

## Architecture

| Layer | Stack |
| --- | --- |
| UI | Next.js (Pages Router) · React · TypeScript · Tailwind |
| Storage / DB | Supabase Postgres + public storage bucket `projects` |
| Vision API | FastAPI · `DetectionProvider` (opencv / yolo / roboflow) · ortho tiling · ODM/LiDAR stubs |

### Request flow

1. Browser posts `multipart/form-data` to `POST /api/projects` (Next API route).  
2. API route forwards the image to FastAPI `POST /analyze`.  
3. FastAPI returns JSON + **base64 PNG** overlay; the API route uploads originals + annotated PNGs to Supabase Storage and inserts `projects` + `detections` rows.  
4. UI redirects to `/results/[projectId]` and fetches `GET /api/projects/:id`.

The public JSON contract you can target with future models is defined by FastAPI’s `AnalyzeResponse` (see `backend/main.py`). The MVP returns `annotated_image_base64` plus `annotated_image_url: null` until the Next layer persists files in Supabase.

## Repository layout

```text
slurrybird-mvp/
  frontend/          # Next.js app
    pages/           # Routes + API handlers
    components/
    lib/
    styles/
  backend/
    main.py
    detection_provider.py
    requirements.txt
  supabase/
    schema.sql
  README.md
```

## Prerequisites

- Node.js 18+ (for global `fetch`, `FormData`, `Blob` in API routes)  
- Python 3.10+  
- A Supabase project with SQL + storage configured (see below)

## 1. Supabase setup

1. Create a project at [https://supabase.com](https://supabase.com).  
2. Open **SQL Editor** and run `supabase/schema.sql`.  
3. Confirm a **public** bucket named `projects` exists (script inserts it).  
4. Copy **Project URL**, **anon key**, and **service role** key from **Settings → API**.

> The Next API route uses the **service role** key so uploads + inserts stay reliable under RLS. For quick local experiments you can fall back to the anon key only if you widen policies further (not recommended beyond sandboxes).

## 2. Backend (FastAPI)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

Health check: `GET http://127.0.0.1:8000/health`  
Analyze (example): `curl -F "file=@sample.jpg" http://127.0.0.1:8000/analyze`

### Future YOLO / Roboflow swap

- Implement a new class in `detection_provider.py` that subclasses `DetectionProvider`.  
- Map model class IDs to the `DefectType` enum so API + DB stay stable.  
- Instantiate it in `main.py` instead of `OpenCVPlaceholderProvider`.  
- See inline TODO comments in both files.

## 3. Frontend (Next.js)

```bash
cd frontend
cp .env.example .env.local   # populate with real keys + backend URL
npm install
npm run dev                  # http://localhost:3000
```

Environment variables (**`frontend/.env.example`** mirrors this):

| Var | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key for API routes (**recommended**) |
| `BACKEND_URL` | FastAPI base URL reachable from Next (defaults to `http://127.0.0.1:8000`) |

Production build:

```bash
npm run build && npm run start
```

### UI routes

- `/` — Landing + hero CTA (**Start Inspection**).  
- `/upload` — Drag/drop ingestion, previews, pavement analysis pipeline trigger.  
- `/results/[projectId]` — Side-by-side imagery, taxonomy counts, summary, CSV/PDF export.
- `/results/[projectId]/map` — Leaflet bird's-eye overlay (requires orthomosaic + `schema_extensions.sql`).

Brand palette: **charcoal**, **cream**, **safety yellow**, **site green**.

## PDF & CSV exports

- **PDF** (client-side `jspdf`): project metadata, severity, narrative summary, per-type counts, original + annotated images.  
- **CSV**: `defect_type, confidence, bbox_x, bbox_y, bbox_width, bbox_height`.

Ensure Supabase image URLs remain **publicly readable** (default for this MVP’s bucket/policy set) so browsers can rasterize pixels into the PDF.

## Testing checklist

1. Backend running on `:8000`, frontend on `:3000`, `.env.local` filled out.  
2. Apply `schema.sql` successfully.  
3. Upload JPG/PNG on `/upload` → redirected to `/results/...`.  
4. Bounding boxes plausible (OpenCV heuristics + demo fallbacks when edges are scarce).  
5. PDF downloads with both imagery panels; CSV parses in Excel.

## Troubleshooting

- **`fetch failed` / analyzer errors on upload** — The Next API calls FastAPI at **`BACKEND_URL`** (default `http://127.0.0.1:8000`). Start the backend with `uvicorn` and **restart `npm run dev`** after changing `.env.local`. Visit **`/upload`** and use the yellow banner (or `GET /api/health-backend`) to confirm `GET {BACKEND_URL}/health` succeeds.
- **`Cannot reach the pavement analyzer…`** — Same fix: run `uvicorn`, correct `BACKEND_URL`, no VPN/firewall blocking loopback.

## Security notes (demo scope)

Public insert/select policies enable frictionless demos. **Replace with authenticated policies** before any production rollout, and rotate keys if leaked.

---

Built as a focused MVP—extend via `DetectionProvider`, tighten RLS, and promote the FastAPI service to a dedicated worker when model latency grows.
