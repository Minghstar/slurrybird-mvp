"""
Phase D — LiDAR ingest stub (LAS/LAZ → DSM metadata via PDAL when available).

Full PCI / crack fusion from LiDAR alone is out of scope; this module validates uploads
and returns pipeline metadata for future elevation / change-detection features.
"""

from __future__ import annotations

import json
import os
import tempfile
import uuid
from dataclasses import dataclass
from typing import Any, Dict, Optional


@dataclass
class LidarIngestResult:
    asset_id: str
    point_count: Optional[int]
    bounds: Optional[Dict[str, float]]
    crs: Optional[str]
    dsm_path: Optional[str]
    message: str
    pdal_pipeline: Optional[Dict[str, Any]]


def _default_pdal_pipeline(input_path: str, output_dsm: str) -> Dict[str, Any]:
    """Example PDAL pipeline: ground classify + DSM raster (run when PDAL CLI available)."""
    return {
        "pipeline": [
            input_path,
            {
                "type": "filters.smrf",
                "ignore": "Classification[7:7]",
            },
            {
                "type": "writers.gdal",
                "filename": output_dsm,
                "resolution": 0.1,
                "output_type": "max",
            },
        ]
    }


def process_lidar_upload(
    filename: str,
    file_bytes: bytes,
    run_pdal: bool = False,
) -> LidarIngestResult:
    asset_id = str(uuid.uuid4())
    ext = os.path.splitext(filename)[1].lower()
    if ext not in (".las", ".laz"):
        raise ValueError("LiDAR ingest expects .las or .laz point clouds.")

    bounds = None
    point_count = None
    crs = None
    dsm_path = None
    pipeline_json = _default_pdal_pipeline("/data/input.laz", "/data/dsm.tif")

    if run_pdal:
        try:
            import pdal  # type: ignore
        except ImportError as e:
            raise RuntimeError(
                "PDAL Python bindings not installed. pip install pdal (or use run_pdal=false for stub).",
            ) from e
        with tempfile.TemporaryDirectory() as tmp:
            in_path = os.path.join(tmp, f"input{ext}")
            out_dsm = os.path.join(tmp, "dsm.tif")
            with open(in_path, "wb") as f:
                f.write(file_bytes)
            pipeline = pdal.Pipeline(json.dumps(_default_pdal_pipeline(in_path, out_dsm)))
            pipeline.execute()
            meta = pipeline.metadata
            if meta:
                point_count = meta.get("metadata", {}).get("count")
            if os.path.isfile(out_dsm):
                dsm_path = out_dsm
            message = "PDAL pipeline executed (local temp DSM)."
    else:
        message = (
            "LiDAR file accepted (stub). Set LIDAR_RUN_PDAL=true and install PDAL to build DSM. "
            "Use DSM with orthomosaic fusion in a future release."
        )
        point_count = None

    return LidarIngestResult(
        asset_id=asset_id,
        point_count=point_count,
        bounds=bounds,
        crs=crs,
        dsm_path=dsm_path,
        message=message,
        pdal_pipeline=pipeline_json,
    )
