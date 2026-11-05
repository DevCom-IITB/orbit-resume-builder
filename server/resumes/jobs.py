"""Run slow requests in the background so a web worker is not held open.

ponytail: an in-process thread pool with jobs stored in the database. Fine for
one server; move to Celery/RQ with Redis if Orbit ever runs on several machines.
"""

import logging
import os
from concurrent.futures import ThreadPoolExecutor

from django.conf import settings
from django.db import close_old_connections
from django.utils import timezone

from .models import Job

logger = logging.getLogger(__name__)
_pool = ThreadPoolExecutor(max_workers=int(os.getenv("ORBIT_JOB_WORKERS", "4")), thread_name_prefix="orbit-job")


def _run(job_id, fn):
    close_old_connections()
    try:
        Job.objects.filter(id=job_id).update(status="running")
        try:
            response = fn()
            code, data = response.status_code, response.data
        except Exception as exc:  # noqa: BLE001 - a job must always finish
            logger.exception("job %s crashed", job_id)
            code, data = 500, {"error": "job_failed", "message": str(exc)}
        Job.objects.filter(id=job_id).update(
            status="done", http_status=code, result=data, finished_at=timezone.now()
        )
    finally:
        close_old_connections()


def submit(owner, kind, fn) -> Job:
    """Start `fn` (returns a DRF Response) in the background; returns the Job to poll."""
    job = Job.objects.create(owner=owner, kind=kind)
    if getattr(settings, "JOBS_RUN_INLINE", False):
        _run(job.id, fn)
        job.refresh_from_db()
    else:
        _pool.submit(_run, job.id, fn)
    return job


def as_json(job: Job) -> dict:
    return {
        "id": str(job.id),
        "status": job.status,
        "http_status": job.http_status,
        "data": job.result if job.status == "done" else None,
    }
