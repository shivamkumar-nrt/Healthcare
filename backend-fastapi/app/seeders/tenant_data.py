"""Seeders for the seeded dev tenants: Department, Branch, ClaimType, Insurance*, TPA, HBP, Policy."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from ._common import catalogs, primary_branch_id, seeded_tenants, upsert_by_keys


def department_seeder(conn: Connection) -> None:
    for tenant in seeded_tenants(conn):
        for c in catalogs()["departments"]:
            upsert_by_keys(
                conn, "departments", {"tenantId": tenant.id, "name": c["name"]},
                {"code": c["code"], "type": c["type"], "description": c["description"],
                 "isActive": True})


_BRANCH_FIELDS = ("code", "description", "type", "street", "city", "state", "zip", "country",
                  "phone", "email", "operatingHours", "managerName", "managerEmail",
                  "managerPhone")


def branch_seeder(conn: Connection) -> None:
    for tenant in seeded_tenants(conn):
        for c in catalogs()["branches"]:
            values = {k: c.get(k) for k in _BRANCH_FIELDS}
            values |= {"isPrimary": bool(c.get("isPrimary")), "isActive": True}
            upsert_by_keys(conn, "branches", {"tenantId": tenant.id, "name": c["name"]}, values)


def _per_primary_branch(conn: Connection):
    for tenant in seeded_tenants(conn):
        branch = primary_branch_id(conn, tenant.id)
        if branch is not None:
            yield tenant.id, branch


CLAIM_TYPES = [
    {"code": "CASHLESS", "name": "Cashless",
     "description": "Settled directly between the hospital and the TPA."},
    {"code": "REIMBURSEMENT", "name": "Reimbursement",
     "description": "Patient pays upfront and claims reimbursement from the insurer."},
]


def claim_type_seeder(conn: Connection) -> None:
    for tenant, branch in _per_primary_branch(conn):
        for c in CLAIM_TYPES:
            upsert_by_keys(conn, "insurance_claim_types",
                           {"tenantId": tenant, "branchId": branch, "code": c["code"]},
                           {"name": c["name"], "description": c["description"], "isActive": True})


PROVIDER_TYPES = [("HEALTH_INSURANCE", "Health Insurance"), ("GENERAL_INSURANCE", "General Insurance"),
                  ("GOVERNMENT_SCHEME", "Government Scheme"), ("OTHER_PAYER", "Other Payer")]


def insurance_provider_type_seeder(conn: Connection) -> None:
    for tenant, branch in _per_primary_branch(conn):
        for code, name in PROVIDER_TYPES:
            upsert_by_keys(conn, "insurance_provider_types",
                           {"tenantId": tenant, "branchId": branch, "code": code},
                           {"name": name, "isActive": True})


INSURERS = [("STAR", "Star Health Insurance"), ("ICICI", "ICICI Lombard"), ("HDFC", "HDFC Ergo"),
            ("NIVA", "Niva Bupa"), ("CARE", "Care Health"), ("MAX", "Max Bupa"),
            ("BAJAJ", "Bajaj Allianz")]
GOVERNMENT_PROVIDERS = [("AYUSHMAN", "Ayushman Bharat (PM-JAY)")]


def insurance_provider_seeder(conn: Connection) -> None:
    for tenant, branch in _per_primary_branch(conn):
        for type_code, providers in (("HEALTH_INSURANCE", INSURERS),
                                     ("GOVERNMENT_SCHEME", GOVERNMENT_PROVIDERS)):
            type_id = conn.execute(text(
                'SELECT id FROM insurance_provider_types WHERE "tenantId" = :t AND "branchId" = :b'
                ' AND code = :c AND "deletedAt" IS NULL LIMIT 1'),
                {"t": tenant, "b": branch, "c": type_code}).scalar()
            if type_id is None:
                # As the NestJS seeder: a missing type ends this tenant's provider seeding.
                break
            for code, name in providers:
                upsert_by_keys(conn, "insurance_providers",
                               {"tenantId": tenant, "branchId": branch, "code": code},
                               {"name": name, "providerTypeId": type_id, "isActive": True})


TPAS = [("MEDI", "Medi Assist"), ("PARA", "Paramount Health"), ("VIDAL", "Vidal Health"),
        ("RAKS", "Raksha TPA"), ("HITPA", "Health India TPA")]


def tpa_seeder(conn: Connection) -> None:
    for tenant, branch in _per_primary_branch(conn):
        for code, name in TPAS:
            upsert_by_keys(conn, "insurance_tpas",
                           {"tenantId": tenant, "branchId": branch, "code": code},
                           {"name": name, "city": "Bengaluru", "isActive": True})


def _id_by_code(conn: Connection, table: str, tenant, branch, code):
    return conn.execute(text(
        f'SELECT id FROM {table} WHERE "tenantId" = :t AND "branchId" = :b AND code = :c'
        ' AND "deletedAt" IS NULL LIMIT 1'), {"t": tenant, "b": branch, "c": code}).scalar()


def insurance_tpa_mapping_seeder(conn: Connection) -> None:
    for tenant, branch in _per_primary_branch(conn):
        for provider_code, tpa_code in (("STAR", "MEDI"), ("ICICI", "PARA"), ("HDFC", "VIDAL")):
            provider = _id_by_code(conn, "insurance_providers", tenant, branch, provider_code)
            tpa = _id_by_code(conn, "insurance_tpas", tenant, branch, tpa_code)
            if not provider or not tpa:
                continue
            upsert_by_keys(conn, "insurance_tpa_mappings",
                           {"tenantId": tenant, "branchId": branch, "insurerId": provider,
                            "tpaId": tpa},
                           {"cashlessSupport": True, "isActive": True})


HOSPITAL_MAPPINGS = [("STAR", "MEDI", "NETWORK", "PORTAL"), ("ICICI", "PARA", "NETWORK", "API"),
                     ("HDFC", None, "NON_NETWORK", "EMAIL")]


def hospital_insurance_mapping_seeder(conn: Connection) -> None:
    for tenant, branch in _per_primary_branch(conn):
        for provider_code, tpa_code, network, channel in HOSPITAL_MAPPINGS:
            provider = _id_by_code(conn, "insurance_providers", tenant, branch, provider_code)
            if not provider:
                continue
            tpa = _id_by_code(conn, "insurance_tpas", tenant, branch, tpa_code) if tpa_code else None
            if tpa_code and not tpa:
                continue
            # tpaId: undefined in the NestJS where clause drops the condition, so a mapping
            # with no TPA matches any existing row for the insurer.
            keys = {"tenantId": tenant, "branchId": branch, "insurerId": provider}
            if tpa:
                keys["tpaId"] = tpa
            upsert_by_keys(
                conn, "hospital_insurance_mappings", keys,
                {"networkType": network, "authorizationChannel": channel, "isActive": True,
                 **({} if tpa else {"tpaId": None})},
                update_values={"networkType": network, "authorizationChannel": channel,
                               "isActive": True})


HBP_PACKAGES = [
    ("MG006A", "Normal delivery", "Obstetrics & Gynaecology", "Medical", 3000, False, 2),
    ("SO001A", "Caesarean section", "Obstetrics & Gynaecology", "Surgical", 9000, True, 4),
    ("SG039A", "Cataract surgery with IOL", "Ophthalmology", "Surgical", 10000, False, 1),
    ("SG037A", "Appendectomy", "General Surgery", "Surgical", 15000, True, 3),
    ("SG012A", "Inguinal hernia repair", "General Surgery", "Surgical", 14000, True, 2),
    ("SG020A", "Laparoscopic cholecystectomy", "General Surgery", "Surgical", 20000, True, 3),
    ("SB039A", "Total knee replacement (unilateral)", "Orthopaedics", "Surgical", 90000, True, 7),
    ("SB027A", "Fracture fixation - long bone", "Orthopaedics", "Surgical", 30000, True, 5),
    ("SC009A", "Coronary angioplasty with 1 stent", "Cardiology", "Interventional", 60000, True, 3),
    ("SC001A", "Coronary artery bypass grafting", "Cardiothoracic Surgery", "Surgical", 110000,
     True, 10),
    ("MG001A", "Acute febrile illness", "General Medicine", "Medical", 1800, False, 3),
    ("MN003A", "Haemodialysis (per session)", "Nephrology", "Medical", 1500, False, 1),
]


def hbp_package_seeder(conn: Connection) -> None:
    """SAMPLE / SEED DATA ONLY (illustrative PM-JAY HBP-style packages, not the official rates)."""
    for tenant, branch in _per_primary_branch(conn):
        for code, name, specialty, category, rate, pre_auth, stay in HBP_PACKAGES:
            values = {"packageName": name, "specialty": specialty, "procedureCategory": category,
                      "rate": f"{rate:.2f}", "requiresPreAuth": pre_auth,
                      "expectedStayDays": stay, "isActive": True}
            upsert_by_keys(conn, "insurance_hbp_packages",
                           {"tenantId": tenant, "branchId": branch, "packageCode": code},
                           {**values, "description": None}, update_values=values)


POLICIES = [
    ("STAR", "STAR-GOLD-2026-00123", "Star Comprehensive - Gold Plan", "FAMILY", "2026-04-01",
     "2027-03-31", "500000.00", None, None),
    ("ICICI", "ICICI-CORP-2026-00456", "ICICI Lombard Group Health", "CORPORATE", "2026-01-01",
     "2026-12-31", "1000000.00", "10000.00", "10.00"),
    # PM-JAY has no individual policy: one scheme-level policy covers every beneficiary.
    ("AYUSHMAN", "PMJAY-SCHEME-2026", "Ayushman Bharat PM-JAY - Scheme Cover", "FAMILY",
     "2026-04-01", "2027-03-31", "500000.00", None, None),
]


def policy_seeder(conn: Connection) -> None:
    for tenant, branch in _per_primary_branch(conn):
        for code, number, plan, ptype, start, end, insured, deductible, copay in POLICIES:
            provider = _id_by_code(conn, "insurance_providers", tenant, branch, code)
            if not provider:
                continue
            upsert_by_keys(
                conn, "policies",
                {"tenantId": tenant, "branchId": branch, "policyNumber": number},
                {"insurerId": provider, "planName": plan, "policyType": ptype, "startDate": start,
                 "endDate": end, "sumInsured": insured, "deductible": deductible, "coPay": copay,
                 "isActive": True})
