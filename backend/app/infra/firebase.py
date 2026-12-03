"""firebase-admin bootstrap (Auth and Firestore): one app per process, created in the FastAPI lifespan."""

from __future__ import annotations

import json
import logging

import firebase_admin
from firebase_admin import credentials, firestore_async
from google.cloud.firestore import AsyncClient

from app import config

logger = logging.getLogger(__name__)


def _build_credentials() -> credentials.Base:
    if config.FIREBASE_SERVICE_ACCOUNT_FILE:
        return credentials.Certificate(config.FIREBASE_SERVICE_ACCOUNT_FILE)
    if config.FIREBASE_SERVICE_ACCOUNT_KEY:
        return credentials.Certificate(json.loads(config.FIREBASE_SERVICE_ACCOUNT_KEY))
    # Cloud Run: the service's own identity (least-privilege service account).
    return credentials.ApplicationDefault()


def init_firebase() -> firebase_admin.App:
    if firebase_admin._apps:
        return firebase_admin.get_app()
    credential = _build_credentials()
    project_id = config.FIREBASE_PROJECT_ID or getattr(credential, "project_id", None)
    options: dict[str, str] = {}
    if project_id:
        options["projectId"] = project_id
    app = firebase_admin.initialize_app(credential, options)
    logger.info("Firebase initialised", extra={"fields": {"project_id": project_id}})
    return app


def firestore_client(app: firebase_admin.App) -> AsyncClient:
    client: AsyncClient = firestore_async.client(app)
    return client
