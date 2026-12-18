"""Port of blood-bank-traceability.service.ts: one unit's chain of custody.

Donor and patient identity are included only for callers who already hold the
permission that grants that data elsewhere.
"""

from sqlalchemy.engine import Connection

from app.core.blood_bank import core, db
from app.common.filters.errors import not_found

TIMELINE_LIMIT = 1000


def _pick(row: dict, *keys: str) -> dict:
    return {k: row[k] for k in keys}


def _record(row: dict, number: str, status: str, when: str, component: bool = False,
            request: bool = False) -> dict:
    return {"id": row["id"], "number": row[number], "status": row[status],
            "componentId": row["componentId"] if component else None,
            "requestId": row["requestId"] if request else None,
            "occurredAt": db.iso(row[when])}


def _requested(rows: list, number: str, when: str) -> list:
    return [_record(r, number, "status", when, component=True, request=True) for r in rows]


def unit_traceability(conn: Connection, ctx: core.Ctx, unit_id: str) -> dict:
    tenant = ctx.tenant_id
    unit = db.find_one(conn, "blood_bank_units", tenant, id=unit_id)
    if not unit:
        raise not_found("Blood unit not found")

    def allowed(key: str) -> bool:
        return core.has_permission(conn, ctx.user_id, ctx.user_type, tenant, key)

    donor_identity = allowed("tenant:blood_bank.donor:read")
    patient_identity = allowed("tenant:blood_bank.request:read")

    def of_unit(table: str, **options) -> list:
        return db.find(conn, table, tenant, unitId=unit_id, **options)

    bank = db.find_one(conn, "blood_banks", tenant, id=unit["bloodBankId"])
    donor = db.find_one(conn, "blood_bank_donors", tenant, id=unit["donorId"])
    collection = db.find_one(conn, "blood_bank_collections", tenant, id=unit["collectionId"])
    tests = of_unit("blood_bank_tests", order='"createdAt" ASC')
    components = of_unit("blood_bank_components", order='"componentNumber" ASC')
    issues = of_unit("blood_bank_issues")
    transfusions = of_unit("blood_bank_transfusions")
    reactions = of_unit("blood_bank_transfusion_reactions")
    expiry_events = of_unit("blood_bank_expiry_events")
    disposals = of_unit("blood_bank_disposals")
    wastages = of_unit("blood_bank_wastage")
    events = of_unit("blood_bank_unit_events", order='"occurredAt" ASC, "createdAt" ASC',
                     limit=TIMELINE_LIMIT)

    ids = [c["id"] for c in components]

    def of_components(table: str) -> list:
        return db.find(conn, table, tenant, componentId=ids) if ids else []

    cross_matches = of_components("blood_bank_cross_matches")
    reservations = of_components("blood_bank_reservations")
    returns = of_components("blood_bank_returns")
    transfer_items = of_components("blood_bank_transfer_items")
    stored = list({c["storageLocationId"] for c in components if c["storageLocationId"]})
    locations = {r["id"]: r["name"] for r in db.find(
        conn, "blood_bank_storage_locations", tenant, id=stored, deleted=True)
    } if stored else {}

    transfer_ids = list({i["transferId"] for i in transfer_items})
    transfers = (db.find(conn, "blood_bank_transfers", tenant, id=transfer_ids)
                 if transfer_ids else [])
    request_ids = list(dict.fromkeys(
        r["requestId"] for r in (*reservations, *issues, *cross_matches, *transfusions)))
    requests = (db.find(conn, "blood_bank_requests", tenant, id=request_ids)
                if request_ids else [])
    patients = {}
    if patient_identity and requests:
        patients = {r["id"]: r for r in db.rows(
            conn, 'SELECT id, "patientNumber", "fullName" FROM patients'
                  ' WHERE id IN :ids AND "deletedAt" IS NULL',
            ids=list({r["patientId"] for r in requests}))}

    inventory: dict[str, int] = {}
    for component in components:
        inventory[component["status"]] = inventory.get(component["status"], 0) + 1

    return {
        "unit": {
            **_pick(unit, "id", "unitNumber", "bloodGroup", "volumeMl", "status",
                    "rejectionReason", "labelPrintCount"),
            "collectedAt": db.iso(unit["collectedAt"]),
            "releasedAt": db.iso(unit["releasedAt"]),
            "bloodBank": _pick(bank, "id", "name") if bank else None,
        },
        "donor": {
            **_pick(donor, "id", "donorNumber", "bloodGroup"),
            "identity": _pick(donor, "fullName", "contactNumber") if donor_identity else None,
        } if donor else None,
        "collection": {
            **_pick(collection, "id", "collectionNumber", "status", "collectorUserId",
                    "collectionType", "donationType"),
            "collectedAt": db.iso(collection["collectedAt"]),
        } if collection else None,
        "tests": [{
            **_pick(t, "id", "testType", "resultStatus", "performedByUserId",
                    "verifiedByUserId"),
            "performedAt": db.iso(t["performedAt"]), "verifiedAt": db.iso(t["verifiedAt"]),
        } for t in tests],
        "components": [{
            **_pick(c, "id", "componentNumber", "componentCode", "status", "volumeMl",
                    "bloodBankId"),
            "storageLocationName": locations.get(c["storageLocationId"]),
            "processedAt": db.iso(c["processedAt"]), "expiresAt": db.iso(c["expiresAt"]),
        } for c in components],
        "inventory": inventory,
        "requests": [{
            **_pick(r, "id", "requestNumber", "status", "componentCode"),
            "patient": patients.get(r["patientId"]),
        } for r in requests],
        "crossMatches": _requested(cross_matches, "crossMatchNumber", "performedAt"),
        "reservations": _requested(reservations, "reservationNumber", "reservedAt"),
        "issues": _requested(issues, "issueNumber", "issuedAt"),
        "transfusions": _requested(transfusions, "transfusionNumber", "startedAt"),
        "reactions": [_record(r, "reactionNumber", "investigationStatus", "occurredAt")
                      for r in reactions],
        "returns": _requested(returns, "returnNumber", "returnedAt"),
        "transfers": [_record(r, "transferNumber", "status", "dispatchedAt")
                      for r in transfers],
        "expiryEvents": [_record(r, "eventType", "newStatus" if r["newStatus"] else "eventType",
                                 "occurredAt", component=True) for r in expiry_events],
        "disposals": [_record(r, "disposalNumber", "status", "requestedAt", component=True)
                      for r in disposals],
        "wastages": [_record(r, "wastageNumber", "status", "wastedAt", component=True)
                     for r in wastages],
        "timeline": [{
            **_pick(e, "id", "eventType", "componentId", "fromStatus", "toStatus",
                    "actorUserId", "refType", "refId"),
            "occurredAt": db.iso(e["occurredAt"]),
        } for e in events],
        "access": {"donorIdentity": donor_identity, "patientIdentity": patient_identity},
    }
