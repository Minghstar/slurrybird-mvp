"""
Phase C — Photogrammetry job registry (OpenDroneMap / Pix4D integration stub).

Production: replace in-memory store with Postgres `photogrammetry_jobs` and worker that
calls ODM Node API or processes webhook callbacks.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Dict, List, Optional


class JobStatus(str, Enum):
    QUEUED = "queued"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"


@dataclass
class PhotogrammetryJob:
    id: str
    project_id: str
    status: JobStatus
    source_image_count: int
    created_at: str
    updated_at: str
    orthomosaic_url: Optional[str] = None
    error_message: Optional[str] = None
    odm_task_id: Optional[str] = None
    crs: Optional[str] = None


_store: Dict[str, PhotogrammetryJob] = {}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def create_job(project_id: str, source_image_count: int) -> PhotogrammetryJob:
    job_id = str(uuid.uuid4())
    job = PhotogrammetryJob(
        id=job_id,
        project_id=project_id,
        status=JobStatus.QUEUED,
        source_image_count=source_image_count,
        created_at=_now(),
        updated_at=_now(),
    )
    _store[job_id] = job
    return job


def get_job(job_id: str) -> Optional[PhotogrammetryJob]:
    return _store.get(job_id)


def list_jobs_for_project(project_id: str) -> List[PhotogrammetryJob]:
    return [j for j in _store.values() if j.project_id == project_id]


def mark_processing(job_id: str, odm_task_id: Optional[str] = None) -> PhotogrammetryJob:
    job = _store[job_id]
    job.status = JobStatus.PROCESSING
    job.updated_at = _now()
    job.odm_task_id = odm_task_id
    return job


def complete_job(
    job_id: str,
    orthomosaic_url: str,
    crs: Optional[str] = None,
) -> PhotogrammetryJob:
    job = _store[job_id]
    job.status = JobStatus.COMPLETED
    job.orthomosaic_url = orthomosaic_url
    job.crs = crs
    job.updated_at = _now()
    return job


def fail_job(job_id: str, error_message: str) -> PhotogrammetryJob:
    job = _store[job_id]
    job.status = JobStatus.FAILED
    job.error_message = error_message
    job.updated_at = _now()
    return job
