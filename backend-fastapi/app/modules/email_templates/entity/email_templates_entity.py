"""Email template entity: catalogue data, column lists and list-query config."""

import json
from pathlib import Path

from app.common.pipes.pagination import Config

TABLE = "email_templates"
DATA = json.loads(
    (Path(__file__).parents[3] / "data" / "email_template_catalog.json").read_text(encoding="utf-8"))

FIELDS = ("name", "identifier", "layoutKey", "subject", "fromName", "fromEmail", "replyTo",
          "previewText", "htmlContent", "category", "status", "isActive")
OPTIONAL = ("fromName", "fromEmail", "replyTo", "previewText")
SELECT = ", ".join(
    f't."{c}"' for c in ("id", *FIELDS, "sentCount", "openRate", "createdAt", "updatedAt"))
_SORTABLE = ("name", "identifier", "category", "status", "isActive", "updatedAt", "createdAt")
_EQ_IN = ("$eq", "$in")
PAGINATION = Config(
    columns={c: f't."{c}"' for c in
             (*_SORTABLE, "subject", "previewText", "tenantId", "layoutKey")},
    sortable=_SORTABLE,
    searchable=("name", "subject", "identifier", "previewText"),
    default_sort=(("updatedAt", "DESC"),),
    filterable={"tenantId": ("$eq",), "identifier": _EQ_IN, "category": _EQ_IN,
                "status": _EQ_IN, "layoutKey": _EQ_IN, "isActive": ("$eq",)},
)
BRANDING_LIMITS = {"appName": 200, "logoUrl": 2000, "supportEmail": 320, "primaryColor": 32}
