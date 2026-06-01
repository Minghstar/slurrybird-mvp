"""
Detection provider abstraction for SlurryBird.ai.

MVP: OpenCV backend georeferences orthomosaics; distress boxes require YOLO/Roboflow or
OPENCV_HEURISTIC_DETECTIONS=1 (dev-only edge heuristics, not real crack detection).

Future integration (replace OpenCVPlaceholderProvider with a new class):
- YOLOv8: load Ultralytics model, run inference, map class IDs to DefectType.
- Roboflow: use inference SDK with your hosted model, parse predictions to DefectFinding.

Steps to plug in YOLO/Roboflow:
1. Implement DetectionProvider.analyze(image_bytes) -> AnalysisResult.
2. In main.py, switch provider = YourYoloProvider(weights_path) or RoboflowProvider(...).
3. Map model class names to DefectType enum values expected by the API schema.
"""

from __future__ import annotations

import os
from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum
from typing import List, Literal, Tuple

import cv2
import numpy as np

SeverityLevel = Literal["Low", "Medium", "High"]

_NO_MODEL_SUMMARY = (
    "Imagery processed successfully. Automated distress detection is not enabled in this build — "
    "configure DETECTION_BACKEND=yolo or roboflow with a trained pavement model for crack cues."
)


def heuristic_detections_enabled() -> bool:
    """Dev-only fake boxes from Canny edges; off by default so maps are not littered with false cracks."""
    return os.getenv("OPENCV_HEURISTIC_DETECTIONS", "").strip().lower() in ("1", "true", "yes")


class DefectType(str, Enum):
    """Stable API values for frontend / database."""

    CRACK = "crack"
    POTHOLE = "pothole"
    SURFACE_WEAR = "surface_wear"
    FADED_MARKING = "faded_marking"
    UTILITY_COVER = "utility_cover"


@dataclass
class BoundingBox:
    x: int
    y: int
    width: int
    height: int


@dataclass
class DefectFinding:
    type: DefectType
    confidence: float
    bbox: BoundingBox


@dataclass
class AnalysisResult:
    detections: List[DefectFinding]
    summary: str
    severity: SeverityLevel
    annotated_bgr: np.ndarray  # OpenCV BGR image for encoding in main.py


class DetectionProvider(ABC):
    """Interface for all detection backends (OpenCV placeholder, YOLO, Roboflow, etc.)."""

    @abstractmethod
    def analyze(self, image_bytes: bytes) -> AnalysisResult:
        raise NotImplementedError


def _decode_bgr(image_bytes: bytes) -> np.ndarray:
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Could not decode image bytes")
    return img


def _clamp_bbox(
    x: int, y: int, w: int, h: int, W: int, H: int
) -> Tuple[int, int, int, int]:
    x = max(0, min(x, W - 1))
    y = max(0, min(y, H - 1))
    w = max(1, min(w, W - x))
    h = max(1, min(h, H - y))
    return x, y, w, h


def _severity_from_counts(count_by: dict) -> SeverityLevel:
    total = sum(count_by.values())
    crack = count_by.get(DefectType.CRACK, 0)
    pothole = count_by.get(DefectType.POTHOLE, 0)
    wear = count_by.get(DefectType.SURFACE_WEAR, 0)
    score = total + crack * 2 + pothole * 3 + wear
    if score <= 4:
        return "Low"
    if score <= 10:
        return "Medium"
    return "High"


def _build_summary(count_by: dict, severity: SeverityLevel, source: str = "OpenCV heuristics") -> str:
    parts = []
    if count_by.get(DefectType.CRACK):
        parts.append(f"{count_by[DefectType.CRACK]} crack-like feature(s)")
    if count_by.get(DefectType.POTHOLE):
        parts.append(f"{count_by[DefectType.POTHOLE]} distressed area(s) resembling potholes")
    if count_by.get(DefectType.SURFACE_WEAR):
        parts.append("visible surface wear / texture loss")
    if count_by.get(DefectType.FADED_MARKING):
        parts.append("faded or low-contrast markings")
    if count_by.get(DefectType.UTILITY_COVER):
        parts.append("utility cover or surface asset visible")
    detail = ", ".join(parts) if parts else "no strong defect signals from the automated pass"
    return (
        f"This road segment shows {severity.lower()} overall distress based on automated "
        f"image cues: {detail}. Analysis source: {source}."
    )


_BBOX_COLORS = {
    DefectType.CRACK: (40, 180, 255),
    DefectType.POTHOLE: (60, 76, 231),
    DefectType.SURFACE_WEAR: (180, 180, 100),
    DefectType.FADED_MARKING: (255, 200, 80),
    DefectType.UTILITY_COVER: (80, 200, 120),
}


# Pixels at or below this max channel value are treated as empty padding (not pavement).
_CONTENT_MIN_CHANNEL = 22
# Shrink valid region so Canny does not fire on imagery ↔ black borders.
_EDGE_MASK_ERODE_PX = 5


def build_content_mask(bgr: np.ndarray, nodata: float | None = None) -> np.ndarray:
    """
    True where the pixel is real imagery (not black fill or raster nodata).

    GeoTIFF exports often use a rectangular canvas: pavement inside, black outside.
    """
    if bgr.ndim != 3 or bgr.shape[2] < 3:
        raise ValueError("build_content_mask expects a BGR/RGB image with 3 channels")

    invalid = np.max(bgr, axis=2) <= _CONTENT_MIN_CHANNEL
    if nodata is not None and not (isinstance(nodata, float) and np.isnan(nodata)):
        if np.issubdtype(bgr.dtype, np.floating):
            invalid |= np.all(np.isclose(bgr.astype(np.float64), float(nodata), atol=1e-3), axis=2)
        else:
            nodata_i = int(round(float(nodata)))
            invalid |= np.all(bgr == nodata_i, axis=2)

    return ~invalid


def mask_for_edge_detection(valid: np.ndarray) -> np.ndarray:
    """Erode valid mask so edge detection ignores the padding boundary."""
    if not np.any(valid):
        return valid
    k = _EDGE_MASK_ERODE_PX * 2 + 1
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (k, k))
    eroded = cv2.erode(valid.astype(np.uint8), kernel, iterations=1)
    return eroded.astype(bool)


def bbox_mostly_valid(valid: np.ndarray, x: int, y: int, w: int, h: int, min_fraction: float = 0.55) -> bool:
    """Reject boxes that sit on black/nodata padding."""
    H, W = valid.shape[:2]
    x2 = min(W, x + w)
    y2 = min(H, y + h)
    if x >= W or y >= H or x2 <= x or y2 <= y:
        return False
    region = valid[y:y2, x:x2]
    if region.size == 0:
        return False
    if float(np.mean(region)) < min_fraction:
        return False
    cy, cx = y + h // 2, x + w // 2
    if cy < 0 or cy >= H or cx < 0 or cx >= W:
        return False
    return bool(valid[cy, cx])


def _draw_annotated(bgr: np.ndarray, findings: List[DefectFinding]) -> np.ndarray:
    annotated = bgr.copy()
    for f in findings:
        b = f.bbox
        color = _BBOX_COLORS.get(f.type, (200, 200, 200))
        cv2.rectangle(annotated, (b.x, b.y), (b.x + b.width, b.y + b.height), color, 2)
        label = f"{f.type.value} {f.confidence:.0%}"
        cv2.putText(
            annotated,
            label,
            (b.x, max(12, b.y - 4)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.45,
            color,
            1,
            cv2.LINE_AA,
        )
    return annotated


class OpenCVPlaceholderProvider(DetectionProvider):
    """
    Default: georef/preview only (no defect boxes). Optional dev heuristics via OPENCV_HEURISTIC_DETECTIONS=1.

    Replace with YOLO/Roboflow for production distress detection.
    """

    def analyze(self, image_bytes: bytes) -> AnalysisResult:
        bgr = _decode_bgr(image_bytes)
        if not heuristic_detections_enabled():
            return AnalysisResult(
                detections=[],
                summary=_NO_MODEL_SUMMARY,
                severity="Low",
                annotated_bgr=bgr.copy(),
            )
        return self._analyze_heuristic(bgr)

    def _analyze_heuristic(self, bgr: np.ndarray) -> AnalysisResult:
        H, W = bgr.shape[:2]
        valid = build_content_mask(bgr)
        edge_region = mask_for_edge_detection(valid)

        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        blurred = cv2.GaussianBlur(gray, (5, 5), 0)
        edges = cv2.Canny(blurred, 50, 150)
        edges[~edge_region] = 0

        # Dilate to connect crack fragments
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3))
        dilated = cv2.dilate(edges, kernel, iterations=1)
        contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

        findings: List[DefectFinding] = []
        valid_pixels = int(np.count_nonzero(valid))
        min_area = max(120, int(0.0005 * max(valid_pixels, 1)))
        max_area = int(0.35 * max(valid_pixels, W * H))

        for cnt in contours:
            area = cv2.contourArea(cnt)
            if area < min_area or area > max_area:
                continue
            x, y, w, h = cv2.boundingRect(cnt)
            if w < 3 or h < 3:
                continue
            x, y, w, h = _clamp_bbox(x, y, w, h, W, H)
            if not bbox_mostly_valid(valid, x, y, w, h):
                continue
            peri = cv2.arcLength(cnt, True) or 1.0
            compact = (area * 4 * np.pi) / (peri * peri + 1e-6)
            aspect = float(w) / float(h + 1e-6)

            defect_type = DefectType.SURFACE_WEAR
            conf = 0.55

            if aspect > 3.5 or aspect < (1 / 3.5):
                defect_type = DefectType.CRACK
                conf = float(min(0.95, 0.62 + compact * 0.15))
            elif compact > 0.65 and area > min_area * 4:
                defect_type = DefectType.POTHOLE
                conf = float(min(0.92, 0.68 + compact * 0.1))
            elif 1.9 < aspect < 2.9 and area < min_area * 8:
                defect_type = DefectType.FADED_MARKING
                conf = float(min(0.88, 0.58 + compact * 0.12))
            elif compact > 0.75 and abs(w - h) < 0.2 * max(w, h):
                defect_type = DefectType.UTILITY_COVER
                conf = float(min(0.9, 0.7 + compact * 0.08))
            else:
                defect_type = DefectType.SURFACE_WEAR
                conf = float(min(0.82, 0.52 + min(compact, 1.0) * 0.2))

            findings.append(
                DefectFinding(
                    type=defect_type,
                    confidence=round(conf, 2),
                    bbox=BoundingBox(x=x, y=y, width=w, height=h),
                )
            )

        # Merge heavily overlapping boxes (NMS-lite for duplicate contours)
        findings = self._merge_overlapping(findings)

        count_by: dict = {t: 0 for t in DefectType}
        for f in findings:
            count_by[f.type] = count_by.get(f.type, 0) + 1

        severity = _severity_from_counts(count_by)
        summary = _build_summary(count_by, severity)
        annotated = _draw_annotated(bgr, findings)

        return AnalysisResult(
            detections=findings,
            summary=summary,
            severity=severity,
            annotated_bgr=annotated,
        )

    def _merge_overlapping(self, findings: List[DefectFinding], iou_thresh: float = 0.45) -> List[DefectFinding]:
        if not findings:
            return findings

        def iou(a: DefectFinding, b: DefectFinding) -> float:
            ax2, ay2 = a.bbox.x + a.bbox.width, a.bbox.y + a.bbox.height
            bx2, by2 = b.bbox.x + b.bbox.width, b.bbox.y + b.bbox.height
            ix1, iy1 = max(a.bbox.x, b.bbox.x), max(a.bbox.y, b.bbox.y)
            ix2, iy2 = min(ax2, bx2), min(ay2, by2)
            iw, ih = max(0, ix2 - ix1), max(0, iy2 - iy1)
            inter = iw * ih
            if inter <= 0:
                return 0.0
            ua = a.bbox.width * a.bbox.height + b.bbox.width * b.bbox.height - inter
            return inter / (ua + 1e-6)

        kept: List[DefectFinding] = []
        for f in sorted(findings, key=lambda x: -x.confidence):
            if any(iou(f, k) > iou_thresh for k in kept):
                continue
            kept.append(f)
        return kept[:25]


# YOLOv8 / Roboflow: see detection_ml.py and detection_factory.py (DETECTION_BACKEND env).
