"""
Phase B — Orthomosaic (GeoTIFF) tiling, per-tile detection, mosaic-space bbox merge.
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from typing import List, Optional, Tuple

import cv2
import numpy as np

from detection_provider import (
    AnalysisResult,
    BoundingBox,
    DefectFinding,
    DefectType,
    DetectionProvider,
    _build_summary,
    _draw_annotated,
    _severity_from_counts,
)


@dataclass
class GeoBounds:
    """WGS84 bounds when rasterio provides georeferencing."""

    west: float
    south: float
    east: float
    north: float
    crs: str = "EPSG:4326"


@dataclass
class OrthoAnalysisResult:
    detections: List[DefectFinding]
    summary: str
    severity: str
    annotated_bgr: np.ndarray
    mosaic_width: int
    mosaic_height: int
    bounds: Optional[GeoBounds]
    tile_size: int
    tiles_processed: int


def _encode_jpeg(bgr: np.ndarray, quality: int = 90) -> bytes:
    ok, buf = cv2.imencode(".jpg", bgr, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        raise ValueError("Failed to encode tile JPEG")
    return buf.tobytes()


def _merge_findings(
    accumulated: List[DefectFinding],
    tile_findings: List[DefectFinding],
    offset_x: int,
    offset_y: int,
    mosaic_w: int,
    mosaic_h: int,
) -> None:
    for f in tile_findings:
        b = f.bbox
        nx = b.x + offset_x
        ny = b.y + offset_y
        if nx >= mosaic_w or ny >= mosaic_h:
            continue
        accumulated.append(
            DefectFinding(
                type=f.type,
                confidence=f.confidence,
                bbox=BoundingBox(
                    x=nx,
                    y=ny,
                    width=min(b.width, mosaic_w - nx),
                    height=min(b.height, mosaic_h - ny),
                ),
            ),
        )


def _downsample_for_preview(bgr: np.ndarray, max_side: int = 2048) -> np.ndarray:
    h, w = bgr.shape[:2]
    scale = min(1.0, max_side / max(h, w))
    if scale >= 1.0:
        return bgr
    return cv2.resize(bgr, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)


def analyze_orthomosaic(
    geotiff_bytes: bytes,
    provider: DetectionProvider,
    tile_size: int = 640,
    overlap: int = 64,
    max_tiles: int = 200,
) -> OrthoAnalysisResult:
    """
    Read GeoTIFF (or RGB GeoTIFF), run detector on overlapping tiles, merge boxes in mosaic pixels.
    Requires rasterio (see requirements-geo.txt).
    """
    try:
        import rasterio
        from rasterio.io import MemoryFile
        from rasterio.windows import Window
    except ImportError as e:
        raise RuntimeError(
            "Orthomosaic processing requires rasterio. pip install -r requirements-geo.txt",
        ) from e

    bounds: Optional[GeoBounds] = None
    all_findings: List[DefectFinding] = []
    tiles_done = 0

    with MemoryFile(geotiff_bytes) as mem:
        with mem.open() as src:
            if src.count < 3:
                raise ValueError("GeoTIFF must have at least 3 bands (RGB).")
            mosaic_w, mosaic_h = src.width, src.height
            if src.crs:
                b = src.bounds
                bounds = GeoBounds(west=b.left, south=b.bottom, east=b.right, north=b.top, crs=str(src.crs))

            step = max(1, tile_size - overlap)

            for row in range(0, mosaic_h, step):
                for col in range(0, mosaic_w, step):
                    if tiles_done >= max_tiles:
                        break
                    w = min(tile_size, mosaic_w - col)
                    h = min(tile_size, mosaic_h - row)
                    if w < 32 or h < 32:
                        continue
                    window = Window(col, row, w, h)
                    bands = [src.read(i + 1, window=window) for i in range(3)]
                    tile = np.stack(bands, axis=-1)
                    tile_bgr = cv2.cvtColor(tile, cv2.COLOR_RGB2BGR)

                    tile_result = provider.analyze(_encode_jpeg(tile_bgr))
                    _merge_findings(all_findings, tile_result.detections, col, row, mosaic_w, mosaic_h)
                    tiles_done += 1
                if tiles_done >= max_tiles:
                    break

            preview_max = 2048
            scale = min(1.0, preview_max / max(mosaic_w, mosaic_h))
            out_h = max(1, int(mosaic_h * scale))
            out_w = max(1, int(mosaic_w * scale))
            preview = src.read(
                [1, 2, 3],
                out_shape=(3, out_h, out_w),
                resampling=rasterio.enums.Resampling.bilinear,
            )
            preview_bgr = cv2.cvtColor(np.stack(preview, axis=-1), cv2.COLOR_RGB2BGR)

    count_by: dict = {t: 0 for t in DefectType}
    for f in all_findings:
        count_by[f.type] = count_by.get(f.type, 0) + 1
    severity = _severity_from_counts(count_by)
    summary = _build_summary(
        count_by,
        severity,
        source=f"orthomosaic tiling ({tiles_done} tiles)",
    )
    scaled_findings: List[DefectFinding] = []
    for f in all_findings:
        b = f.bbox
        scaled_findings.append(
            DefectFinding(
                type=f.type,
                confidence=f.confidence,
                bbox=BoundingBox(
                    x=int(b.x * scale),
                    y=int(b.y * scale),
                    width=max(1, int(b.width * scale)),
                    height=max(1, int(b.height * scale)),
                ),
            ),
        )
    annotated_preview = _draw_annotated(preview_bgr, scaled_findings)

    return OrthoAnalysisResult(
        detections=all_findings,
        summary=summary,
        severity=severity,
        annotated_bgr=annotated_preview,
        mosaic_width=mosaic_w,
        mosaic_height=mosaic_h,
        bounds=bounds,
        tile_size=tile_size,
        tiles_processed=tiles_done,
    )
