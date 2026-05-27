"""
Select DetectionProvider from environment (Phase A — ML backends).
"""

from __future__ import annotations

import os

from detection_provider import DetectionProvider, OpenCVPlaceholderProvider


def get_detection_provider() -> DetectionProvider:
    backend = (os.getenv("DETECTION_BACKEND") or "opencv").strip().lower()

    if backend == "yolo":
        from detection_ml import YoloV8DetectionProvider

        weights = os.getenv("YOLO_WEIGHTS_PATH", "best.pt")
        conf = float(os.getenv("YOLO_CONF_THRESH", "0.35"))
        return YoloV8DetectionProvider(weights_path=weights, conf_thresh=conf)

    if backend == "roboflow":
        from detection_ml import RoboflowDetectionProvider

        api_key = os.getenv("ROBOFLOW_API_KEY", "")
        model_id = os.getenv("ROBOFLOW_MODEL_ID", "")
        version = os.getenv("ROBOFLOW_MODEL_VERSION", "1")
        if not api_key or not model_id:
            raise RuntimeError(
                "DETECTION_BACKEND=roboflow requires ROBOFLOW_API_KEY and ROBOFLOW_MODEL_ID",
            )
        return RoboflowDetectionProvider(
            api_key=api_key,
            model_id=model_id,
            version=version,
            conf_thresh=float(os.getenv("ROBOFLOW_CONF_THRESH", "0.35")),
        )

    return OpenCVPlaceholderProvider()
