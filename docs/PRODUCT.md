# SlurryBird product definition (MVP)

## Promise

Upload a **georeferenced orthomosaic** of a road segment → review **AI-assisted pavement distress** on an interactive map → export an **engineer-reviewable PDF** (and CSV / GeoJSON).

## Who it is for

Cities and civil firms accelerating **repaving design prep**. SlurryBird compresses manual survey, drafting, and documentation work **before** the licensed engineer stamps and the crew paves.

## What the MVP does

1. **New segment inspection** — name, optional notes, required GeoTIFF (Pix4D, ODM, DJI Terra, or clipped NAIP for demos).
2. **Optional close-up photos** — stored for context; analysis runs on the orthomosaic.
3. **Tiled detection** on the mosaic with results in map coordinates.
4. **Unified results** — embedded map, defect list (with lat/lng when available), severity, summary.
5. **Exports** — PDF, CSV, GeoJSON.

## Out of scope (MVP v1)

- Instant permit-ready CAD / striping plans (MUTCD symbology)
- Full agency repaving form auto-fill
- PCI scores and PCI choropleth maps
- In-app photogrammetry (ODM) or LiDAR processing UI
- Replacing licensed engineer or surveyor sign-off
- Phone-only inspection without a georeferenced ortho

## Positioning

> SlurryBird provides a faster, structured starting point for review, correction, and approval — not autonomous construction decisions.

All UI copy should label detections as **AI-assisted cues requiring engineer verification**.

## Demo script

1. Clip a GeoTIFF to one road block (&lt; 2 GB, WGS84 or project CRS).
2. Run `schema.sql` + `schema_extensions.sql` + `schema_segment.sql` in Supabase.
3. Start backend (with `requirements-geo.txt`) and frontend.
4. **New segment** → upload ortho → open results → export PDF.

## Roadmap (post-MVP)

| Phase | Focus |
|-------|--------|
| 2 | PDF map snapshot, richer exports |
| 3 | Multi-photo ingest, EXIF pins, ODM jobs |
| 4 | DXF underlay, repaving report fields, asset detection, PCI |
