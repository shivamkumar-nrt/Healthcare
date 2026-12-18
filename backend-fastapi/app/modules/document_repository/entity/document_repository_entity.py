"""Document repository entity: folders, tables, constants and list-query configs."""

import json
from pathlib import Path

from app.common.pipes.pagination import Config

LANGUAGES = ("ENGLISH", "HINDI", "HINGLISH")
STATUSES = ("DRAFT", "PENDING_APPROVAL", "APPROVED", "ARCHIVED")
CONTEXTS = ("PATIENT_RECORD", "PRESCRIPTION", "VISIT_SUMMARY")
CHANNELS = ("WHATSAPP", "EMAIL")

FOLDERS = json.loads((Path(__file__).parents[1] / "folders.json").read_text("utf-8"))
AI_POLICY = ("AI search is retrieval-only and must not rewrite, modify, or change approved"
             " clinical content.")
DISCLAIMER = ("Disclaimer: This document is generated from an approved clinic template. Please"
              " contact the clinic for personalized medical clarification.")
TEMPLATES = "document_repository_templates"
COPIES = "document_repository_patient_copies"
LOGS = "document_repository_share_logs"
EVENT = "document_repository_shared"
JSON_COLUMNS = ("fieldValues", "originalTemplateSnapshot", "finalCopySnapshot", "signatureLogs")


def _columns(*names: str) -> dict:
    return {name: f'"{name}"' for name in names}


TEMPLATE_PAGE = Config(
    columns=_columns("title", "folderKey", "subfolderKey", "language", "version", "approvalStatus",
                     "createdAt", "updatedAt", "content"),
    sortable=("title", "folderKey", "subfolderKey", "language", "version", "approvalStatus",
              "createdAt", "updatedAt"),
    searchable=("title", "content", "folderKey", "subfolderKey"),
    filterable={key: ("$eq", "$in")
                for key in ("folderKey", "subfolderKey", "language", "approvalStatus")},
    default_sort=(("updatedAt", "DESC"),),
)
COPY_PAGE = Config(
    columns=_columns("title", "templateVersion", "status", "createdAt", "renderedContent",
                     "patientId", "appointmentId", "templateId", "attachmentContext"),
    sortable=("title", "templateVersion", "status", "createdAt"),
    searchable=("title", "renderedContent"),
    filterable={"patientId": ("$eq",), "appointmentId": ("$eq",), "templateId": ("$eq",),
                "status": ("$eq", "$in"), "attachmentContext": ("$eq", "$in")},
    default_sort=(("createdAt", "DESC"),),
)
LOG_PAGE = Config(
    columns=_columns("channel", "recipient", "transmittedAt", "createdAt", "patientId",
                     "appointmentId", "templateId", "patientCopyId", "dispatchStatus"),
    sortable=("channel", "recipient", "transmittedAt", "createdAt"),
    searchable=("recipient",),
    filterable={"patientId": ("$eq",), "appointmentId": ("$eq",), "templateId": ("$eq",),
                "patientCopyId": ("$eq",), "channel": ("$eq", "$in"),
                "dispatchStatus": ("$eq", "$in")},
    default_sort=(("transmittedAt", "DESC"),),
)
