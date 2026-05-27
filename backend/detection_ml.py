"""
Phase A — YOLOv8 and Roboflow DetectionProvider implementations.

Train on Roboflow-labelled nadir imagery, export YOLO weights, then set:
  DETECTION_BACKEND=yolo
  YOLO_WEIGHTS_PATH=/path/to/best.pt

Or hosted inference:
  DETECTION_BACKEND=roboflow
  ROBOFLOW_API_KEY=...
  ROBOFLOW_MODEL_ID=your-project/model-name
"""

from __future__ import annotations

import os
from typing import Dict, List, Optional

import cv2
import httpx
import numpy as np

from detection_provider import (
    AnalysisResult,
    BoundingBox,
    DefectFinding,
    DefectType,
    DetectionProvider,
    _build_summary,
    _clamp_bbox,
    _decode_bgr,
    _draw_annotated,
    _severity_from_counts,
)

# Map YOLO/Roboflow class names (lowercase) to API defect types.
DEFAULT_CLASS_MAP: Dict[str, DefectType] = {
    "crack": DefectType.CRACK,
    "cracks": DefectType.CRACK,
    "pothole": DefectType.POTHOLE,
    "potholes": DefectType.POTHOLE,
    "surface_wear": DefectType.SURFACE_WEAR,
    "wear": DefectType.SURFACE_WEAR,
    "faded_marking": DefectType.FADED_MARKING,
    "marking": DefectType.FADED_MARKING,
    "utility_cover": DefectType.UTILITY_COVER,
    "manhole": DefectType.UTILITY_COVER,
}


def _load_class_map() -> Dict[str, DefectType]:
    raw = os.getenv("YOLO_CLASS_MAP", "")
    if not raw.strip():
        return DEFAULT_CLASS_MAP
    out = dict(DEFAULT_CLASS_MAP)
    for pair in raw.split(","):
        if ":" not in pair:
            continue
        name, dtype = pair.split(":", 1)
        try:
            out[name.strip().lower()] = DefectType(dtype.strip())
        except ValueError:
            continue
    return out


def _map_class(name: str, class_map: Dict[str, DefectType]) -> Optional[DefectType]:
    key = name.strip().lower().replace(" ", "_")
    return class_map.get(key)


class YoloV8DetectionProvider(DetectionProvider):
    def __init__(self, weights_path: str, conf_thresh: float = 0.35) -> None:
        try:
            from ultralytics import YOLO
        except ImportError as e:
            raise RuntimeError(
                "Install ML extras: pip install -r requirements-ml.txt",
            ) from e
        if not os.path.isfile(weights_path):
            raise FileNotFoundError(f"YOLO weights not found: {weights_path}")
        self._model = YOLO(weights_path)
        self._conf = conf_thresh
        self._class_map = _load_class_map()

    def analyze(self, image_bytes: bytes) -> AnalysisResult:
        bgr = _decode_bgr(image_bytes)
        H, W = bgr.shape[:2]
        results = self._model.predict(source=bgr, verbose=False, conf=self._conf)[0]
        findings: List[DefectFinding] = []

        if results.boxes is not None:
            names = results.names or {}
            for box in results.boxes:
                xyxy = box.xyxy[0].cpu().numpy()
                x1, y1, x2, y2 = [int(v) for v in xyxy]
                w, h = x2 - x1, y2 - y1
                x, y, w, h = _clamp_bbox(x1, y1, w, h, W, H)
                cls_id = int(box.cls[0].item())
                label = names.get(cls_id, str(cls_id))
                dtype = _map_class(str(label), self._class_map)
                if dtype is None:
                    continue
                conf = float(box.conf[0].item())
                findings.append(
                    DefectFinding(
                        type=dtype,
                        confidence=round(conf, 2),
                        bbox=BoundingBox(x=x, y=y, width=w, height=h),
                    ),
                )

        count_by: dict = {t: 0 for t in DefectType}
        for f in findings:
            count_by[f.type] = count_by.get(f.type, 0) + 1
        severity = _severity_from_counts(count_by)
        summary = _build_summary(count_by, severity, source="YOLOv8 detector")
        annotated = _draw_annotated(bgr, findings)
        return AnalysisResult(
            detections=findings,
            summary=summary,
            severity=severity,
            annotated_bgr=annotated,
        )


class RoboflowDetectionProvider(DetectionProvider):
    """Hosted Roboflow inference API."""

    def __init__(
        self,
        api_key: str,
        model_id: str,
        version: str = "1",
        conf_thresh: float = 0.35,
    ) -> None:
        self._api_key = api_key
        self._model_id = model_id.replace("/", "-")
        self._version = version
        self._conf = conf_thresh
        self._class_map = _load_class_map()

    def analyze(self, image_bytes: bytes) -> AnalysisResult:
        bgr = _decode_bgr(image_bytes)
        H, W = bgr.shape[:2]
        url = (
            f"https://detect.roboflow.com/{self._model_id}/{self._version}"
            f"?api_key={self._api_key}&confidence={int(self._conf * 100)}"
        )
        with httpx.Client(timeout=120.0) as client:
            resp = client.post(
                url,
                files={"file": ("image.jpg", image_bytes, "image/jpeg")},
            )
            resp.raise_for_status()
            data = resp.json()

        findings: List[DefectFinding] = []
        for pred in data.get("predictions", []):
            label = str(pred.get("class", pred.get("class_name", "")))
            dtype = _map_class(label, self._class_map)
            if dtype is None:
                continue
            cx = float(pred.get("x", 0))
            cy = float(pred.get("y", 0))
            pw = float(pred.get("width", 0))
            ph = float(pred.get("height", 0))
            x1 = int(cx - pw / 2)
            y1 = int(cy - ph / 2)
            x, y, w, h = _clamp_bbox(int(x1), int(y1), int(pw), int(ph), W, H)
            conf = float(pred.get("confidence", 0.5))
            findings.append(
                DefectFinding(
                    type=dtype,
                    confidence=round(conf, 2),
                    bbox=BoundingBox(x=x, y=y, width=w, height=h),
                ),
            )

        count_by: dict = {t: 0 for t in DefectType}
        for f in findings:
            count_by[f.type] = count_by.get(f.type, 0) + 1
        severity = _severity_from_counts(count_by)
        summary = _build_summary(count_by, severity, source="Roboflow hosted model")
        annotated = _draw_annotated(bgr, findings)
        return AnalysisResult(
            detections=findings,
            summary=summary,
            severity=severity,
            annotated_bgr=annotated,
        )
