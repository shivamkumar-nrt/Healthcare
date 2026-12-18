"""Blood bank reactions: tables, entity names, pagination config and constants."""

from app.core.blood_bank import http

TABLE, ENTITY = "blood_bank_transfusion_reactions", "blood_bank_transfusion_reaction"
TRANSFUSIONS = "blood_bank_transfusions"
CONFIG = http.page_config(
    sortable=("occurredAt", "createdAt", "reactionNumber"), searchable=("reactionNumber",),
    default_sort=(("occurredAt", "DESC"),), default_limit=20)
# A reaction on a transfusion already in REACTION is a further report.
REPORTABLE = ("STARTED", "COMPLETED", "STOPPED", "REACTION")
