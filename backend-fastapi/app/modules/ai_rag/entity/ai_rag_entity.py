"""ai-rag-document.builder.ts: which master tables are embedded and what text stands for a row."""

import hashlib
import json
from uuid import UUID

ENTITY_TYPES = ("chief_complaint", "symptom", "allergy", "diagnosis", "lab_test", "procedure",
                "follow_up_instruction")


def string_value(value) -> str:
    if isinstance(value, UUID):
        return str(value)
    return value.strip() if isinstance(value, str) else ""


def _nullable(value) -> str | None:
    return string_value(value) or None


def _join(parts) -> str:
    return " | ".join(p for p in parts if p)


def _named(prefix: str):
    def build(record: dict) -> tuple[str, dict]:
        name, description = string_value(record.get("name")), _nullable(record.get("description"))
        return _join([prefix, name, description]), {"name": name, "description": description}
    return build


def _diagnosis(record: dict) -> tuple[str, dict]:
    code, description, source = (string_value(record.get(k)) for k in
                                 ("code", "description", "source"))
    return _join(["Diagnosis", code, description]), {"code": code, "description": description,
                                                      "source": source}


def _lab_test(record: dict) -> tuple[str, dict]:
    name, short, category, department, sample = (
        string_value(record.get(k)) for k in ("name", "shortName", "category", "department",
                                              "sampleType"))
    instructions = _nullable(record.get("instructions"))
    return (_join(["Lab test", name, short, category, department, sample, instructions]),
            {"name": name, "shortName": short, "category": category, "department": department,
             "sampleType": sample, "instructions": instructions})


def _procedure(record: dict) -> tuple[str, dict]:
    code, name, category = (string_value(record.get(k)) for k in ("code", "name", "category"))
    description = _nullable(record.get("description"))
    return (_join(["Procedure", code, name, category, description]),
            {"code": code, "name": name, "category": category, "description": description})


# (table, entityType, tenantScoped, build)
TABLES = (
    ("tenant_chief_complaint_master", "chief_complaint", True, _named("Chief complaint")),
    ("system_chief_complaint_master", "chief_complaint", False, _named("Chief complaint")),
    ("tenant_symptom_master", "symptom", True, _named("Symptom")),
    ("system_symptom_master", "symptom", False, _named("Symptom")),
    ("tenant_allergy_master", "allergy", True, _named("Allergy")),
    ("system_allergy_master", "allergy", False, _named("Allergy")),
    ("medical_diagnosis_catalog", "diagnosis", True, _diagnosis),
    ("lab_tests", "lab_test", True, _lab_test),
    ("procedure_catalog", "procedure", True, _procedure),
    ("tenant_pre_op_checklist_master", "follow_up_instruction", True, _named("Pre-op checklist")),
    ("system_pre_op_checklist_master", "follow_up_instruction", False, _named("Pre-op checklist")),
    ("tenant_post_op_instruction_master", "follow_up_instruction", True,
     _named("Post-op instruction")),
    ("system_post_op_instruction_master", "follow_up_instruction", False,
     _named("Post-op instruction")),
)
CONFIGS = {name: {"tableName": name, "entityType": kind, "tenantScoped": scoped, "build": build}
           for name, kind, scoped, build in TABLES}


def table_config(table: str) -> dict | None:
    return CONFIGS.get(table)


def build_document(table: str, record: dict) -> dict | None:
    config = CONFIGS.get(table)
    entity_id = string_value(record.get("id"))
    if not config or not entity_id:
        return None
    text, metadata = config["build"](record)
    return {"tenantId": string_value(record.get("tenantId")) if config["tenantScoped"] else None,
            "entityType": config["entityType"], "entityId": entity_id, "displayText": text,
            "metadata": metadata,
            "isActive": record.get("isActive") is not False and record.get("deletedAt") is None}


def hash_document(document: dict) -> str:
    """sha256 of the same JSON NestJS hashes, so rows written by either side match."""
    payload = {k: document[k] for k in ("tenantId", "entityType", "entityId", "displayText",
                                        "metadata", "isActive")}
    return hashlib.sha256(json.dumps(payload, separators=(",", ":"),
                                     ensure_ascii=False).encode("utf-8")).hexdigest()


def vector_literal(vector) -> str:
    return "[" + ",".join(f"{float(v):.8f}" for v in vector) + "]"
