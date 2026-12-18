"""Request validation schemas for drug interactions."""

from app.core.dto import Field
from app.core.pharmacy_http import choice, flag, text_field
from app.common.guards.auth import is_uuid
from app.modules.pharmacy_drug_interactions.entity.pharmacy_drug_interactions_entity import SEVERITIES

UPSERT = {"ingredientA": text_field("ingredientA", 120, False, 3),
          "ingredientB": text_field("ingredientB", 120, False, 3),
          "severity": choice("severity", SEVERITIES),
          "effect": text_field("effect", 500, False, 3),
          "advice": text_field("advice", 500), "isActive": flag("isActive")}
QUERY = {"search": text_field("search", 120), "includeInactive": flag("includeInactive")}
CHECK = {"medicineIds": Field(
    (lambda v: all(isinstance(x, str) and is_uuid(x)
                   for x in (v if isinstance(v, list) else [v])),
     "each value in medicineIds must be a UUID"),
    (lambda v: isinstance(v, list) and len(v) <= 200,
     "medicineIds must contain no more than 200 elements"),
    (lambda v: isinstance(v, list) and len(v) >= 1,
     "medicineIds must contain at least 1 elements"),
    (lambda v: isinstance(v, list), "medicineIds must be an array"))}


def trim_upsert(body):
    """The text fields are trimmed before they are validated."""
    if isinstance(body, dict):
        body = {k: v.strip() if isinstance(v, str)
                and k in ("ingredientA", "ingredientB", "effect", "advice") else v
                for k, v in body.items()}
    return body
