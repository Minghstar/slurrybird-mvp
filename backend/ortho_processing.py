"""
Phase B — Orthomosaic (GeoTIFF) tiling, per-tile detection, mosaic-space bbox merge.
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from typing import List, Optional, Tuple, TypedDict

import cv2
import numpy as np

from detection_provider import (
    BoundingBox,
    DefectFinding,
    DefectType,
    DetectionProvider,
    OpenCVPlaceholderProvider,
    _NO_MODEL_SUMMARY,
    _draw_annotated,
    _severity_from_counts,
    bbox_mostly_valid,
    build_content_mask,
    heuristic_detections_enabled,
)


@dataclass
class GeoBounds:
    """WGS84 bounds when rasterio provides georeferencing."""

    west: float
    south: float
    east: float
    north: float
    crs: str = "EPSG:4326"


class ContentCrop(TypedDict):
    """Pixel rectangle on full mosaic (excludes black NoData padding)."""

    x: int
    y: int
    width: int
    height: int


@dataclass
class OrthoAnalysisResult:
    detections: List[DefectFinding]
    summary: str
    severity: str
    annotated_bgr: np.ndarray
    mosaic_width: int
    mosaic_height: int
    bounds: Optional[GeoBounds]
    content_bounds: Optional[GeoBounds]
    content_crop: Optional[ContentCrop]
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


def _content_pixel_bbox(mask: np.ndarray, pad: int = 2) -> Tuple[int, int, int, int]:
    """Tight axis-aligned bbox (x, y, width, height) where mask is True."""
    ys, xs = np.where(mask)
    h, w = mask.shape[:2]
    if xs.size == 0:
        return 0, 0, w, h
    x0, x1 = int(xs.min()), int(xs.max())
    y0, y1 = int(ys.min()), int(ys.max())
    x0 = max(0, x0 - pad)
    y0 = max(0, y0 - pad)
    x1 = min(w - 1, x1 + pad)
    y1 = min(h - 1, y1 + pad)
    return x0, y0, x1 - x0 + 1, y1 - y0 + 1


def _scale_content_bbox_to_mosaic(
    x: int,
    y: int,
    width: int,
    height: int,
    mask_w: int,
    mask_h: int,
    mosaic_w: int,
    mosaic_h: int,
) -> ContentCrop:
    x0 = int(x * mosaic_w / max(1, mask_w))
    y0 = int(y * mosaic_h / max(1, mask_h))
    x1 = int((x + width) * mosaic_w / max(1, mask_w))
    y1 = int((y + height) * mosaic_h / max(1, mask_h))
    x0 = max(0, min(x0, mosaic_w - 1))
    y0 = max(0, min(y0, mosaic_h - 1))
    x1 = max(x0 + 1, min(x1, mosaic_w))
    y1 = max(y0 + 1, min(y1, mosaic_h))
    return ContentCrop(x=x0, y=y0, width=x1 - x0, height=y1 - y0)


def _bounds_wgs84_for_window(src, col: int, row: int, width: int, height: int) -> Optional[GeoBounds]:
    if not src.crs:
        return None
    from rasterio import windows
    from rasterio.warp import transform_bounds
    from rasterio.windows import Window

    win = Window(col, row, width, height)
    left, bottom, right, top = windows.bounds(win, src.transform)
    west, south, east, north = transform_bounds(src.crs, "EPSG:4326", left, bottom, right, top)
    return GeoBounds(west=west, south=south, east=east, north=north, crs="EPSG:4326")


def _bounds_wgs84_from_raster(src) -> Optional[GeoBounds]:
    """Reproject raster extent to WGS84 for Leaflet (NAIP/UTM tiles use projected CRS)."""
    if not src.crs:
        return None
    from rasterio.warp import transform_bounds

    west, south, east, north = transform_bounds(src.crs, "EPSG:4326", *src.bounds)
    return GeoBounds(west=west, south=south, east=east, north=north, crs="EPSG:4326")


def _raster_nodata(src) -> float | None:
    if src.nodata is not None:
        return float(src.nodata)
    nodatavals = getattr(src, "nodatavals", None)
    if nodatavals:
        for v in nodatavals:
            if v is not None and not (isinstance(v, float) and np.isnan(v)):
                return float(v)
    return None


def _filter_findings_by_mosaic_mask(
    findings: List[DefectFinding],
    mosaic_mask: np.ndarray,
    mosaic_scale: int,
    min_fraction: float = 0.55,
) -> List[DefectFinding]:
    """Drop boxes that fall on padding; mosaic_mask is lower resolution than mosaic pixels."""
    kept: List[DefectFinding] = []
    s = max(1, mosaic_scale)
    for f in findings:
        b = f.bbox
        mx = b.x // s
        my = b.y // s
        mw = max(1, (b.x + b.width + s - 1) // s - mx)
        mh = max(1, (b.y + b.height + s - 1) // s - my)
        if bbox_mostly_valid(mosaic_mask, mx, my, mw, mh, min_fraction=min_fraction):
            kept.append(f)
    return kept


def _bgra_with_transparent_padding(bgr: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    """Make NoData / black padding transparent so the map base layer shows through."""
    if valid_mask.shape[:2] != bgr.shape[:2]:
        raise ValueError("valid_mask must match bgr height and width")
    bgra = cv2.cvtColor(bgr, cv2.COLOR_BGR2BGRA)
    bgra[:, :, 3] = np.where(valid_mask, 255, 0).astype(np.uint8)
    return bgra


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
    content_bounds: Optional[GeoBounds] = None
    content_crop: Optional[ContentCrop] = None
    all_findings: List[DefectFinding] = []
    tiles_done = 0

    with MemoryFile(geotiff_bytes) as mem:
        with mem.open() as src:
            if src.count < 3:
                raise ValueError("GeoTIFF must have at least 3 bands (RGB).")
            mosaic_w, mosaic_h = src.width, src.height
            bounds = _bounds_wgs84_from_raster(src)
            nodata = _raster_nodata(src)
            skip_tile_detection = isinstance(provider, OpenCVPlaceholderProvider) and not heuristic_detections_enabled()

            mask_downsample = 16
            mask_h = max(1, mosaic_h // mask_downsample)
            mask_w = max(1, mosaic_w // mask_downsample)
            mask_rgb = src.read(
                [1, 2, 3],
                out_shape=(3, mask_h, mask_w),
                resampling=rasterio.enums.Resampling.nearest,
            )
            mosaic_mask = build_content_mask(
                cv2.cvtColor(np.stack(mask_rgb, axis=-1), cv2.COLOR_RGB2BGR),
                nodata=nodata,
            )
            bx, by, bw, bh = _content_pixel_bbox(mosaic_mask)
            content_crop = _scale_content_bbox_to_mosaic(bx, by, bw, bh, mask_w, mask_h, mosaic_w, mosaic_h)
            content_bounds = _bounds_wgs84_for_window(
                src,
                content_crop["x"],
                content_crop["y"],
                content_crop["width"],
                content_crop["height"],
            )

            if not skip_tile_detection:
                step = max(1, tile_size - overlap)
                min_tile_content = 0.12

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

                        if float(np.mean(build_content_mask(tile_bgr, nodata=nodata))) < min_tile_content:
                            continue

                        tile_result = provider.analyze(_encode_jpeg(tile_bgr))
                        _merge_findings(all_findings, tile_result.detections, col, row, mosaic_w, mosaic_h)
                        tiles_done += 1
                    if tiles_done >= max_tiles:
                        break

                all_findings = _filter_findings_by_mosaic_mask(
                    all_findings,
                    mosaic_mask,
                    mosaic_scale=mask_downsample,
                )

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

            count_by = {t: 0 for t in DefectType}
            for f in all_findings:
                count_by[f.type] = count_by.get(f.type, 0) + 1
            severity = _severity_from_counts(count_by)
            if all_findings:
                from detection_provider import _build_summary

                summary = _build_summary(
                    count_by,
                    severity,
                    source=f"orthomosaic tiling ({tiles_done} tiles)",
                )
            else:
                summary = _NO_MODEL_SUMMARY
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

            crop_px = content_crop or ContentCrop(x=0, y=0, width=mosaic_w, height=mosaic_h)
            cx0 = int(crop_px["x"] * scale)
            cy0 = int(crop_px["y"] * scale)
            cx1 = int((crop_px["x"] + crop_px["width"]) * scale)
            cy1 = int((crop_px["y"] + crop_px["height"]) * scale)
            cx0 = max(0, min(cx0, out_w - 1))
            cy0 = max(0, min(cy0, out_h - 1))
            cx1 = max(cx0 + 1, min(cx1, out_w))
            cy1 = max(cy0 + 1, min(cy1, out_h))
            cropped_preview = preview_bgr[cy0:cy1, cx0:cx1]
            preview_valid = build_content_mask(preview_bgr, nodata=nodata)
            valid_cropped = preview_valid[cy0:cy1, cx0:cx1]

            cropped_findings: List[DefectFinding] = []
            for f in scaled_findings:
                b = f.bbox
                nx = b.x - cx0
                ny = b.y - cy0
                if (
                    nx + b.width < 0
                    or ny + b.height < 0
                    or nx >= cropped_preview.shape[1]
                    or ny >= cropped_preview.shape[0]
                ):
                    continue
                cropped_findings.append(
                    DefectFinding(
                        type=f.type,
                        confidence=f.confidence,
                        bbox=BoundingBox(x=max(0, nx), y=max(0, ny), width=b.width, height=b.height),
                    ),
                )
            annotated_bgr = _draw_annotated(cropped_preview, cropped_findings)
            annotated_preview = _bgra_with_transparent_padding(annotated_bgr, valid_cropped)

    return OrthoAnalysisResult(
        detections=all_findings,
        summary=summary,
        severity=severity,
        annotated_bgr=annotated_preview,
        mosaic_width=mosaic_w,
        mosaic_height=mosaic_h,
        bounds=bounds,
        content_bounds=content_bounds,
        content_crop=content_crop,
        tile_size=tile_size,
        tiles_processed=tiles_done,
    )
