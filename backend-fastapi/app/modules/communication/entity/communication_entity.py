"""Communication entity: catalogue, channels, languages, log query config, constants."""

import json
from pathlib import Path

from app.common.pipes.pagination import Config

CHANNELS = ("whatsapp", "sms", "email")
LANGUAGES = ("en", "hi")
CATALOG = json.loads((Path(__file__).parents[1] / "catalog.json").read_text("utf-8"))
BY_EVENT = {entry["eventId"]: entry for entry in CATALOG}
EVENT_IDS = tuple(BY_EVENT)

TEMPLATES_TABLE = "communication_templates"
LOGS_TABLE = "communication_logs"
BATCH_LIMIT = 200  # reminders per tick, so one tick can never flood a provider

SNAPSHOT = ("eventId", "channel", "language", "subject", "body", "isActive",
            "whatsappTemplateName", "whatsappTemplateLanguage", "whatsappTemplateParams",
            "smsDltTemplateId")
LOGS = Config(
    columns={name: f'"{name}"' for name in (
        "createdAt", "eventId", "channel", "status", "recipientMasked", "templateSource",
        "entityType", "entityId")},
    sortable=("createdAt", "eventId", "channel", "status"),
    searchable=("recipientMasked",),
    filterable={
        "eventId": ("$eq", "$in"), "channel": ("$eq", "$in"), "status": ("$eq", "$in"),
        "templateSource": ("$eq",), "entityType": ("$eq",), "entityId": ("$eq",),
    },
    default_sort=(("createdAt", "DESC"),),
    default_limit=20,
)
