"""
SlurryBird FastAPI service — analyze, orthomosaic, photogrammetry, LiDAR stubs.
"""

from __future__ import annotations

import base64
import os
from typing import Any, Optional

import cv2
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from detection_factory import get_detection_provider
from detection_provider import DefectFinding, DetectionProvider
from lidar_pipeline import process_lidar_upload
from ortho_processing import GeoBounds, analyze_orthomosaic
from photogrammetry_jobs import (
    complete_job,
    create_job,
    get_job,
    list_jobs_for_project,
    mark_processing,
)


class DetectionDTO(BaseModel):
    type: str
    confidence: float
    bbox: list[int] = Field(..., description="x, y, width, height")


class AnalyzeResponse(BaseModel):
    detections: list[DetectionDTO]
    summary: str
    severity: str
    annotated_image_url: str | None = None
    annotated_image_base64: str


class OrthoAnalyzeResponse(BaseModel):
    detections: list[DetectionDTO]
    summary: str
    severity: str
    annotated_image_base64: str
    mosaic_width: int
    mosaic_height: int
    tiles_processed: int
    bounds: Optional[dict[str, Any]] = None
    content_bounds: Optional[dict[str, Any]] = None
    content_crop: Optional[dict[str, int]] = None


class PhotogrammetryJobCreate(BaseModel):
    project_id: str
    source_image_count: int = Field(ge=1)


class PhotogrammetryJobResponse(BaseModel):
    id: str
    project_id: str
    status: str
    source_image_count: int
    orthomosaic_url: Optional[str] = None
    error_message: Optional[str] = None
    odm_task_id: Optional[str] = None


class PhotogrammetryWebhookBody(BaseModel):
    job_id: str
    orthomosaic_url: str
    crs: Optional[str] = None


class LidarIngestResponse(BaseModel):
    asset_id: str
    point_count: Optional[int] = None
    message: str
    crs: Optional[str] = None


def _findings_to_dto(findings: list[DefectFinding]) -> list[DetectionDTO]:
    out: list[DetectionDTO] = []
    for f in findings:
        b = f.bbox
        out.append(
            DetectionDTO(
                type=f.type.value,
                confidence=float(f.confidence),
                bbox=[int(b.x), int(b.y), int(b.width), int(b.height)],
            )
        )
    return out


def _job_to_response(job) -> PhotogrammetryJobResponse:
    return PhotogrammetryJobResponse(
        id=job.id,
        project_id=job.project_id,
        status=job.status.value,
        source_image_count=job.source_image_count,
        orthomosaic_url=job.orthomosaic_url,
        error_message=job.error_message,
        odm_task_id=job.odm_task_id,
    )


def create_app(provider: DetectionProvider | None = None) -> FastAPI:
    app = FastAPI(title="SlurryBird.ai Analyzer", version="0.2.0")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:3000",
            "http://127.0.0.1:3000",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    if provider is not None:
        _provider: DetectionProvider = provider
    else:
        try:
            _provider = get_detection_provider()
        except (RuntimeError, FileNotFoundError) as e:
            from detection_provider import OpenCVPlaceholderProvider

            _provider = OpenCVPlaceholderProvider()
            import logging

            logging.getLogger("slurrybird").warning("Detection provider fallback to OpenCV: %s", e)

    @app.get("/health")
    def health() -> dict:
        backend = os.getenv("DETECTION_BACKEND", "opencv")
        rasterio_ok = False
        try:
            import rasterio  # noqa: F401

            rasterio_ok = True
        except ImportError:
            pass
        from detection_provider import heuristic_detections_enabled

        return {
            "ok": True,
            "detection_backend": backend,
            "rasterio": rasterio_ok,
            "distress_detection_active": backend in ("yolo", "roboflow")
            or (backend == "opencv" and heuristic_detections_enabled()),
        }

    @app.post("/analyze", response_model=AnalyzeResponse)
    async def analyze(file: UploadFile = File(...)) -> AnalyzeResponse:
        allowed = {"image/jpeg", "image/jpg", "image/png", "image/pjpeg"}
        name = (file.filename or "").lower()
        ext_ok = name.endswith((".jpg", ".jpeg", ".png"))
        if file.content_type and file.content_type not in allowed and not ext_ok:
            raise HTTPException(status_code=400, detail="Unsupported file type; use JPG or PNG.")
        raw = await file.read()
        if len(raw) < 64:
            raise HTTPException(status_code=400, detail="Empty or corrupt image.")

        try:
            result = _provider.analyze(raw)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e)) from e

        _, buf = cv2.imencode(".png", result.annotated_bgr)
        b64 = base64.standard_b64encode(buf.tobytes()).decode("ascii")

        return AnalyzeResponse(
            detections=_findings_to_dto(result.detections),
            summary=result.summary,
            severity=result.severity,
            annotated_image_url=None,
            annotated_image_base64=b64,
        )

    @app.post("/analyze/ortho", response_model=OrthoAnalyzeResponse)
    async def analyze_ortho(
        file: UploadFile = File(...),
        tile_size: int = Form(640),
    ) -> OrthoAnalyzeResponse:
        name = (file.filename or "").lower()
        if not name.endswith((".tif", ".tiff", ".geotiff")):
            raise HTTPException(
                status_code=400,
                detail="Orthomosaic upload must be GeoTIFF (.tif / .tiff).",
            )
        raw = await file.read()
        if len(raw) < 256:
            raise HTTPException(status_code=400, detail="Empty or corrupt GeoTIFF.")

        try:
            ortho = analyze_orthomosaic(raw, _provider, tile_size=tile_size)
        except RuntimeError as e:
            raise HTTPException(status_code=503, detail=str(e)) from e
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e)) from e

        _, buf = cv2.imencode(".png", ortho.annotated_bgr)
        b64 = base64.standard_b64encode(buf.tobytes()).decode("ascii")
        def _bounds_dict(b: GeoBounds | None) -> dict[str, Any] | None:
            if not b:
                return None
            return {
                "west": b.west,
                "south": b.south,
                "east": b.east,
                "north": b.north,
                "crs": b.crs,
            }

        return OrthoAnalyzeResponse(
            detections=_findings_to_dto(ortho.detections),
            summary=ortho.summary,
            severity=ortho.severity,
            annotated_image_base64=b64,
            mosaic_width=ortho.mosaic_width,
            mosaic_height=ortho.mosaic_height,
            tiles_processed=ortho.tiles_processed,
            bounds=_bounds_dict(ortho.bounds),
            content_bounds=_bounds_dict(ortho.content_bounds),
            content_crop=ortho.content_crop,
        )

    @app.post("/photogrammetry/jobs", response_model=PhotogrammetryJobResponse)
    async def photogrammetry_create(body: PhotogrammetryJobCreate) -> PhotogrammetryJobResponse:
        job = create_job(body.project_id, body.source_image_count)
        odm_url = os.getenv("ODM_API_URL")
        if odm_url:
            mark_processing(job.id, odm_task_id=f"stub-{job.id}")
        return _job_to_response(job)

    @app.get("/photogrammetry/jobs/{job_id}", response_model=PhotogrammetryJobResponse)
    async def photogrammetry_get(job_id: str) -> PhotogrammetryJobResponse:
        job = get_job(job_id)
        if not job:
            raise HTTPException(status_code=404, detail="Job not found.")
        return _job_to_response(job)

    @app.get("/photogrammetry/projects/{project_id}/jobs")
    async def photogrammetry_list(project_id: str) -> list[PhotogrammetryJobResponse]:
        return [_job_to_response(j) for j in list_jobs_for_project(project_id)]

    @app.post("/photogrammetry/webhook/odm", response_model=PhotogrammetryJobResponse)
    async def photogrammetry_webhook(body: PhotogrammetryWebhookBody) -> PhotogrammetryJobResponse:
        """Webhook for OpenDroneMap / Pix4D when orthomosaic is ready (Phase C)."""
        job = get_job(body.job_id)
        if not job:
            raise HTTPException(status_code=404, detail="Job not found.")
        job = complete_job(body.job_id, body.orthomosaic_url, crs=body.crs)
        return _job_to_response(job)

    @app.post("/photogrammetry/jobs/{job_id}/simulate-complete")
    async def photogrammetry_simulate(job_id: str) -> PhotogrammetryJobResponse:
        """Dev-only: mark job complete with placeholder ortho URL."""
        job = get_job(job_id)
        if not job:
            raise HTTPException(status_code=404, detail="Job not found.")
        job = complete_job(
            job_id,
            orthomosaic_url=f"https://storage.example.com/ortho/{job_id}.tif",
            crs="EPSG:4326",
        )
        return _job_to_response(job)

    @app.post("/lidar/ingest", response_model=LidarIngestResponse)
    async def lidar_ingest(file: UploadFile = File(...)) -> LidarIngestResponse:
        raw = await file.read()
        run_pdal = os.getenv("LIDAR_RUN_PDAL", "").lower() in ("1", "true", "yes")
        try:
            result = process_lidar_upload(file.filename or "cloud.laz", raw, run_pdal=run_pdal)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e)) from e
        except RuntimeError as e:
            raise HTTPException(status_code=503, detail=str(e)) from e
        return LidarIngestResponse(
            asset_id=result.asset_id,
            point_count=result.point_count,
            message=result.message,
            crs=result.crs,
        )

    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
