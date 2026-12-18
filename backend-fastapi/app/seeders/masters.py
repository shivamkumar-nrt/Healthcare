"""System medical masters: SystemDiagnosis, TwachaDiagnosisMaster, ChiefComplaint, Symptom,
Allergy, PreOpChecklist, PostOpInstruction. Catalogues come from app/data/medical_masters.json
(the data core.tenant_bootstrap.ensure_system_medical_masters_seeded already uses)."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from ._common import catalogs, load_json

_MASTERS = load_json("medical_masters.json")


def _named(conn: Connection, table: str) -> None:
    # Table names are fixed keys of the generated file, never input.
    for entry in _MASTERS[table]:
        description = entry.get("description")
        row = conn.execute(
            text(f'SELECT id FROM {table} WHERE LOWER(name) = :n AND "deletedAt" IS NULL LIMIT 1'),
            {"n": entry["name"].strip().lower()}).first()
        if row is None:
            conn.execute(text(f'INSERT INTO {table} (name, description, "isActive")'
                              " VALUES (:n, :d, true)"), {"n": entry["name"], "d": description})
        else:
            conn.execute(text(f'UPDATE {table} SET description = :d, "isActive" = true,'
                              ' "updatedAt" = now() WHERE id = :id'),
                         {"d": description, "id": row.id})


def system_diagnosis_seeder(conn: Connection) -> None:
    conn.execute(text(
        'INSERT INTO system_diagnosis_master (code, description, "isActive")'
        " VALUES (:code, :description, true) ON CONFLICT (code, description)"
        ' DO UPDATE SET "isActive" = true, "updatedAt" = now()'),
        [{"code": c, "description": d} for c, d in _MASTERS["diagnoses"]])


def chief_complaint_seeder(conn: Connection) -> None:
    _named(conn, "system_chief_complaint_master")


def symptom_seeder(conn: Connection) -> None:
    _named(conn, "system_symptom_master")


def allergy_seeder(conn: Connection) -> None:
    _named(conn, "system_allergy_master")


def pre_op_checklist_seeder(conn: Connection) -> None:
    _named(conn, "system_pre_op_checklist_master")


def post_op_instruction_seeder(conn: Connection) -> None:
    _named(conn, "system_post_op_instruction_master")


def twacha_diagnosis_seeder(conn: Connection) -> dict:
    """Loads the dermatology diagnosis master; rows the sheet no longer lists are retired."""
    created = updated = retired = 0
    seeded: set[tuple[str, str]] = set()
    for e in catalogs()["twacha"]:
        seeded.add((e["code"].lower(), e["description"].lower()))
        params = {"code": e["code"], "d": e["description"], "category": e["category"],
                  "signs": e["signs"] or None, "severe": e["severeByDefinition"]}
        row = conn.execute(text(
            "SELECT id FROM system_diagnosis_master WHERE code = :code"
            " AND LOWER(description) = LOWER(:d) LIMIT 1"), params).first()
        if row:
            conn.execute(text(
                'UPDATE system_diagnosis_master SET category = :category, signs = :signs,'
                ' "severeByDefinition" = :severe, "isActive" = true, "updatedAt" = now()'
                " WHERE id = :id"), {**params, "id": row.id})
            updated += 1
        else:
            conn.execute(text(
                'INSERT INTO system_diagnosis_master (code, description, category, signs,'
                ' "severeByDefinition", "isActive") VALUES (:code, :d, :category, :signs,'
                " :severe, true)"), params)
            created += 1
    for row in conn.execute(text(
            'SELECT id, code, description FROM system_diagnosis_master WHERE "isActive" = true'
    )).all():
        if (row.code.lower(), row.description.lower()) in seeded:
            continue
        conn.execute(text('UPDATE system_diagnosis_master SET "isActive" = false,'
                          ' "updatedAt" = now() WHERE id = :id'), {"id": row.id})
        retired += 1
    print(f"Twacha diagnosis master: {created} created, {updated} updated, {retired} retired")
    return {"created": created, "updated": updated, "retired": retired}
