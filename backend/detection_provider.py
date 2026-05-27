"""
Detection provider abstraction for SlurryBird.ai.

MVP: OpenCV heuristics (edges, contours) produce placeholder detections.

Future integration (replace OpenCVPlaceholderProvider with a new class):
- YOLOv8: load Ultralytics model, run inference, map class IDs to DefectType.
- Roboflow: use inference SDK with your hosted model, parse predictions to DefectFinding.

Steps to plug in YOLO/Roboflow:
1. Implement DetectionProvider.analyze(image_bytes) -> AnalysisResult.
2. In main.py, switch provider = YourYoloProvider(weights_path) or RoboflowProvider(...).
3. Map model class names to DefectType enum values expected by the API schema.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum
from typing import List, Literal, Tuple

import cv2
import numpy as np

SeverityLevel = Literal["Low", "Medium", "High"]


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
    Heuristic OpenCV pipeline: Canny edges + contour shapes → mock categories + bboxes.

    Replace this class with a model-backed provider when you add YOLO/Roboflow.
    """

    def analyze(self, image_bytes: bytes) -> AnalysisResult:
        bgr = _decode_bgr(image_bytes)
        H, W = bgr.shape[:2]
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        blurred = cv2.GaussianBlur(gray, (5, 5), 0)
        edges = cv2.Canny(blurred, 50, 150)

        # Dilate to connect crack fragments
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3))
        dilated = cv2.dilate(edges, kernel, iterations=1)
        contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

        findings: List[DefectFinding] = []
        min_area = max(120, int(0.0005 * W * H))
        max_area = int(0.35 * W * H)

        for cnt in contours:
            area = cv2.contourArea(cnt)
            if area < min_area or area > max_area:
                continue
            x, y, w, h = cv2.boundingRect(cnt)
            if w < 3 or h < 3:
                continue
            x, y, w, h = _clamp_bbox(x, y, w, h, W, H)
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

        # If very few contours, synthesize light demo markers so dashboards aren’t empty
        if len(findings) < 2:
            findings.extend(self._synthetic_demo_boxes(W, H))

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

    def _synthetic_demo_boxes(self, W: int, H: int) -> List[DefectFinding]:
        """Small deterministic demo boxes when the image yields almost no edges."""
        wbox, hbox = max(30, W // 14), max(20, H // 18)
        return [
            DefectFinding(
                type=DefectType.CRACK,
                confidence=0.72,
                bbox=BoundingBox(x=int(W * 0.15), y=int(H * 0.55), width=wbox * 3, height=hbox // 2),
            ),
            DefectFinding(
                type=DefectType.SURFACE_WEAR,
                confidence=0.61,
                bbox=BoundingBox(x=int(W * 0.45), y=int(H * 0.35), width=wbox * 2, height=int(hbox * 1.2)),
            ),
        ]


# YOLOv8 / Roboflow: see detection_ml.py and detection_factory.py (DETECTION_BACKEND env).
