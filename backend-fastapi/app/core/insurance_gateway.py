"""PM-JAY, Vidal VINGS and the mock insurer. Port of insurance/integration/*.

A branch calls an outside service only when its own setting is active, LIVE and
complete; everything else is answered by the built-in simulation. Requests and
response bodies are never logged: they carry patient data.
"""

import json
import math
import random
import re
import time
import urllib.error
import urllib.request
from datetime import UTC, date, datetime, timedelta
from urllib.parse import quote, urlencode

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.filters.errors import bad_request
from app.core.insurance import num
from app.core.jsnum import to_number
from app.core.secret_crypto import decrypt_secret

SIMULATION_URL = "https://vings-mock.vidalhealth.com/api/v1"
LIVE_TIMEOUT = 30


class GatewayError(Exception):
    """A plain `Error` of the NestJS adapters: it surfaces as a 500."""


def js(value) -> str:
    """A number inside a JavaScript template string."""
    return str(num(value))


def js_round(value: float) -> int:
    return math.floor(value + 0.5)


def _number(value) -> float:
    """`Number(value) || 0`."""
    result = to_number(value)
    return 0 if result is None or result != result else result


def _now() -> datetime:
    return datetime.now(UTC)


def _six() -> int:
    return random.randint(100000, 999999)


def _checksum(value: str) -> int:
    data, result = value.encode("utf-16-le"), 0
    for index in range(0, len(data), 2):
        result = (result * 31 + int.from_bytes(data[index:index + 2], "little")) & 0xFFFFFFFF
    return result


def _http(method: str, url: str, headers: dict, body: bytes | None = None,
          timeout: float = LIVE_TIMEOUT) -> tuple[int, bytes]:
    # Only ever an https/http address an administrator saved for this branch.
    if not url.lower().startswith(("https://", "http://")):
        raise GatewayError("fetch failed")
    request = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()
    except TimeoutError:
        raise GatewayError("The operation was aborted due to timeout") from None
    except (OSError, ValueError):
        raise GatewayError("fetch failed") from None


# --- VINGS -----------------------------------------------------------------

def _setting(conn: Connection, table: str, tenant_id: str, branch_id: str):
    return conn.execute(
        text(f'SELECT * FROM {table} WHERE "tenantId" = :tenant AND "branchId" = :branch'
             ' AND "deletedAt" IS NULL LIMIT 1'),
        {"tenant": tenant_id, "branch": branch_id}).mappings().first()


def vings_config(conn: Connection, tenant_id: str, branch_id: str) -> dict:
    row = _setting(conn, "vings_integration_settings", tenant_id, branch_id)
    if row is None or not row["isActive"] or row["mode"] != "LIVE":
        return {
            "mode": "SIMULATION", "vingsBaseUrl": SIMULATION_URL, "apiKey": None,
            "apiSecret": None,
            "hospitalRohiniCode": row["hospitalRohiniCode"] if row else None,
            "vidalProviderId": row["vidalProviderId"] if row else None,
        }
    if not (row["vingsBaseUrl"] and row["apiKey"] and row["apiSecretEncrypted"]
            and row["hospitalRohiniCode"]):
        raise bad_request(
            "VINGS is set to LIVE for this branch but credentials are incomplete. Complete them"
            " in VINGS Settings or switch back to SIMULATION.")
    try:
        secret = decrypt_secret(row["apiSecretEncrypted"])
    except Exception:
        raise bad_request("Could not decrypt VINGS API Secret.") from None
    return {
        "mode": "LIVE", "apiSecret": secret,
        **{k: row[k] for k in ("hospitalRohiniCode", "vidalProviderId", "vingsBaseUrl", "apiKey")},
    }


def _vings_headers(config: dict) -> dict:
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    for name, key in (("X-VINGS-API-KEY", "apiKey"), ("X-VINGS-ROHINI-CODE", "hospitalRohiniCode"),
                      ("X-VINGS-PROVIDER-ID", "vidalProviderId")):
        if config[key]:
            headers[name] = config[key]
    if config["apiSecret"]:
        headers["Authorization"] = f"Bearer {config['apiSecret']}"
    return headers


def _base(config: dict) -> str:
    return re.sub(r"/+$", "", config["vingsBaseUrl"] or "")


def _call(config: dict, label: str, path: str, payload=None, method: str = "POST") -> dict:
    body = None
    if payload is not None:
        body = json.dumps({k: v for k, v in payload.items() if v is not None}).encode()
    status, raw = _http(method, _base(config) + path, _vings_headers(config), body)
    if not 200 <= status < 300:
        raise GatewayError(f"{label} failed ({status})")
    found = json.loads(raw)
    return found if isinstance(found, dict) else {"data": found}


def _stamp() -> int:
    return int(time.time() * 1000)


class _Mock:
    """The simulation desk. Method names match `_Live`."""

    @staticmethod
    def eligibility(request: dict, config: dict) -> dict:
        suspended = "SUSPENDED" in request["memberId"].upper()
        expired = "EXPIRED" in request["policyNumber"].upper()
        refused = suspended or expired
        remarks = ("Active comprehensive health coverage. Pre-auth accepted for cashless"
                   " admission.")
        if refused:
            remarks = ("Policy is suspended due to non-renewal / premium lapse." if suspended
                       else "Policy has expired.")
        return {
            "eligible": not refused, "memberId": request["memberId"],
            "policyNumber": request["policyNumber"],
            "beneficiaryName": request.get("patientName")
            or ("Verified Policyholder" if refused else "Aarav Sharma"),
            "policyStatus": "SUSPENDED" if suspended else "EXPIRED" if expired else "ACTIVE",
            "sumInsuredRemaining": 0 if refused else 450000,
            "tpaName": "Vidal Health Insurance TPA Pvt Ltd", "remarks": remarks,
            "referenceNumber": f"VINGS-ELG-SIM-{_six()}", "checkedAt": _now(),
        }

    @staticmethod
    def pre_auth(request: dict, config: dict) -> dict:
        approved = js_round((_number(request["estimatedAmount"]) or 50000) * 0.85)
        return {
            "vingsPreAuthId": f"VINGS-PA-SIM-{_six()}", "status": "APPROVED",
            "approvedAmount": approved,
            "remarks": f"Initial cashless pre-authorization approved for INR {approved}. Co-pay"
                       " and non-medical deductions applicable at final discharge.",
        }

    @staticmethod
    def enhance(request: dict, config: dict) -> dict:
        additional = js_round(_number(request["additionalAmount"]) * 0.9)
        total = request["currentApprovedAmount"] + additional
        return {
            "vingsEnhancementId": f"VINGS-ENH-SIM-{_six()}", "status": "APPROVED",
            "additionalApprovedAmount": additional, "newApprovedAmount": total,
            "remarks": f"Pre-authorization enhanced by INR {additional}. Revised total approved"
                       f" amount is INR {js(total)}. Justification:"
                       f" \"{request['enhancementReason']}\".",
        }

    @staticmethod
    def status(request: dict, config: dict) -> dict:
        reference = request["vingsReferenceId"] or "VINGS-REF"
        return {
            "vingsReferenceId": reference, "status": "APPROVED", "approvedAmount": 60000,
            "remarks": "Latest status verified from Vidal VINGS portal: Case"
                       f" {reference} is APPROVED by Vidal Health TPA Medical Desk.",
        }

    @staticmethod
    def document(request: dict, config: dict) -> dict:
        return {
            "vingsDocumentId": f"VINGS-DOC-SIM-{_six()}", "status": "UPLOADED",
            "remarks": f"Document \"{request['fileName']}\" successfully uploaded and indexed by"
                       " Vidal Medical Scrutiny Desk under reference"
                       f" {request['vingsReferenceId']}.",
        }

    @staticmethod
    def query_reply(request: dict, config: dict) -> dict:
        return {"queryId": request["queryId"], "status": "RESOLVED",
                "remarks": "Clarification received and accepted by Vidal Medical Scrutiny Desk."}

    @staticmethod
    def queries(request: dict, config: dict) -> dict:
        now = _now()
        reference = (request.get("vingsReferenceId")
                     or f"VINGS-PA-SIM-{now:%Y%m%d}")
        suffix = re.sub(r"[^A-Za-z0-9]", "", reference)[-8:] or "000001"
        entity_type = request.get("entityType") or "PRE_AUTHORIZATION"
        wording = (
            "Please upload itemized final hospital bill breakup, pharmacy batch details, and"
            " signed discharge summary to process cashless settlement."
            if entity_type == "CASHLESS_CLAIM" else
            "Please share treating doctor clinical notes, latest CBC/CRP investigation reports,"
            " and signed indoor case paper for cashless pre-authorization review.")
        return {
            "queries": [{
                "vingsQueryId": f"VINGS-QRY-SIM-{suffix}-01", "vingsReferenceId": reference,
                "entityType": entity_type,
                "queryText": f"Vidal Medical Scrutiny Desk Clarification ({reference}): {wording}",
                "priority": "HIGH", "dueDate": f"{now + timedelta(days=2):%Y-%m-%d}",
                "remarks": f"Inbound query fetched from Vidal VINGS simulation desk for {reference}.",
            }],
            "remarks": "Fetched 1 inbound query from Vidal Health VINGS simulation gateway for"
                       f" {reference}.",
        }

    @staticmethod
    def discharge(request: dict, config: dict) -> dict:
        bill = _number(request["finalBillAmount"])
        deductions = js_round(bill * 0.1)
        approved = bill - deductions
        return {
            "vingsDischargeAuthId": f"VINGS-DA-SIM-{_six()}", "status": "APPROVED",
            "finalApprovedAmount": num(approved), "deductionsAmount": deductions,
            "patientPayableAmount": deductions,
            "remarks": f"Discharge authorized. Final bill: INR {js(bill)}, Approved cashless: INR"
                       f" {js(approved)}, Patient payable (non-medical deductions): INR"
                       f" {deductions}.",
        }

    @staticmethod
    def claim(request: dict, config: dict) -> dict:
        claimed = _number(request["claimedAmount"])
        approved = js_round(claimed * 0.9)
        deductions = claimed - approved
        return {
            "vingsClaimId": f"VINGS-CLM-SIM-{_six()}", "status": "APPROVED",
            "approvedAmount": approved, "deductionsAmount": num(deductions),
            "remarks": f"Cashless claim approved by Vidal Health VINGS. Claimed: INR {js(claimed)},"
                       f" Approved: INR {approved}, Deductions: INR {js(deductions)}. Ready for"
                       " settlement.",
        }

    @staticmethod
    def settlement(request: dict, config: dict) -> dict:
        approved = _number(request["approvedAmount"]) or _number(request["claimedAmount"])
        tds = js_round(approved * 0.02)
        settled = approved - tds
        now = _now()
        utr = f"VINGS-UTR-{now:%Y%m%d}-{_six()}"
        return {
            "utrNumber": utr, "settledAmount": num(settled), "tdsAmount": tds,
            "paymentMode": "NEFT", "settlementDate": f"{now:%Y-%m-%d}",
            "remarks": f"Vidal Health cashless settlement credited via NEFT (UTR: {utr}). Gross"
                       f" Approved: INR {js(approved)}, TDS (2%): INR {tds}, Net Settled: INR"
                       f" {js(settled)}.",
        }

    @staticmethod
    def cancel(request: dict, config: dict) -> dict:
        unblocked = _number(request["approvedAmount"])
        released = f"INR {js(unblocked)}" if unblocked > 0 else "N/A"
        return {
            "vingsPreAuthId": request["vingsPreAuthId"], "status": "CANCELLED",
            "cancellationReferenceNumber": f"VINGS-CNL-SIM-{_now():%Y%m%d}-{_six()}",
            "unblockedAmount": num(unblocked),
            "remarks": f"Pre-authorization {request['vingsPreAuthId']} successfully cancelled on"
                       " Vidal VINGS gateway. Reason:"
                       f" \"{request['cancellationReason']}\". Blocked amount {released} released"
                       " back to member sum-insured.",
        }

    @staticmethod
    def test(request: dict, config: dict) -> dict:
        return {"success": True, "status": "SUCCESS",
                "message": "Vidal Health VINGS Simulation Gateway is active and operational.",
                "testedAt": _now()}


class _Live:
    """Vidal Health's own API. Not verified: no test may reach it."""

    @staticmethod
    def eligibility(request: dict, config: dict) -> dict:
        found = _call(config, "VINGS Eligibility API", "/member/verify", request)
        return {
            "eligible": bool(found.get("eligible")), "memberId": request["memberId"],
            "policyNumber": request["policyNumber"],
            "beneficiaryName": found.get("beneficiaryName") or request.get("patientName")
            or "Verified Policyholder",
            "policyStatus": found.get("policyStatus") or "ACTIVE",
            "sumInsuredRemaining": num(_number(found.get("sumInsuredRemaining"))),
            "tpaName": "Vidal Health Insurance TPA Pvt Ltd",
            "remarks": found.get("remarks") or "Live eligibility verified via VINGS.",
            "referenceNumber": found.get("referenceNumber") or f"VINGS-ELG-{_stamp()}",
            "checkedAt": _now(),
        }

    @staticmethod
    def pre_auth(request: dict, config: dict) -> dict:
        found = _call(config, "VINGS Pre-Auth API", "/claims/preauth", request)
        return {
            "vingsPreAuthId": found.get("vingsPreAuthId"),
            "status": found.get("status") or "IN_REVIEW",
            "approvedAmount": num(_number(found.get("approvedAmount"))),
            "remarks": found.get("remarks") or "Pre-authorization submitted to Vidal Health desk.",
        }

    @staticmethod
    def enhance(request: dict, config: dict) -> dict:
        found = _call(config, "VINGS Pre-Auth Enhancement API", "/claims/preauth/enhance", request)
        current = request["currentApprovedAmount"]
        return {
            "vingsEnhancementId": found.get("vingsEnhancementId") or f"VINGS-ENH-{_stamp()}",
            "status": found.get("status") or "UNDER_REVIEW",
            "additionalApprovedAmount": num(_number(found.get("additionalApprovedAmount"))),
            "newApprovedAmount": num(_number(found.get("newApprovedAmount")) or current),
            "remarks": found.get("remarks")
            or "Pre-authorization enhancement submitted to Vidal Health desk.",
        }

    @staticmethod
    def status(request: dict, config: dict) -> dict:
        found = _call(config, "VINGS Status API",
                      f"/claims/status/{quote(request['vingsReferenceId'], safe='')}", method="GET")
        approved = found.get("approvedAmount")
        return {
            "vingsReferenceId": request["vingsReferenceId"],
            "status": found.get("status") or "UNDER_REVIEW",
            "approvedAmount": num(_number(approved)) if approved else None,
            "remarks": found.get("remarks") or "Status checked directly with Vidal VINGS gateway.",
            "queryText": found.get("queryText"),
        }

    @staticmethod
    def document(request: dict, config: dict) -> dict:
        found = _call(config, "VINGS Document Upload", "/claims/documents/upload", request)
        return {
            "vingsDocumentId": found.get("vingsDocumentId") or f"VINGS-DOC-{_stamp()}",
            "status": "UPLOADED",
            "remarks": found.get("remarks")
            or "Document uploaded successfully to Vidal VINGS gateway.",
        }

    @staticmethod
    def query_reply(request: dict, config: dict) -> dict:
        found = _call(config, "VINGS Query reply API",
                      f"/claims/queries/{request['queryId']}/reply", request)
        return {"queryId": request["queryId"], "status": found.get("status") or "RESOLVED",
                "remarks": found.get("remarks") or "Query reply successfully posted to Vidal desk."}

    @staticmethod
    def queries(request: dict, config: dict) -> dict:
        params = urlencode({k: request[k] for k in
                            ("vingsReferenceId", "entityType", "memberId", "since")
                            if request.get(k)})
        found = _call(config, "VINGS Inbound Queries API",
                      "/claims/queries" + (f"?{params}" if params else ""), method="GET")
        raw = next((found[k] for k in ("queries", "data") if isinstance(found.get(k), list)), [])
        queries = []
        usable = [i for i in raw if isinstance(i, dict)
                  and (i.get("queryText") or i.get("message") or i.get("description"))]
        for index, item in enumerate(usable):
            priority = str(item.get("priority") or "HIGH").upper()
            cashless = "CASHLESS_CLAIM" in (item.get("entityType"), request.get("entityType"))
            queries.append({
                "vingsQueryId": str(item.get("vingsQueryId") or item.get("queryId")
                                    or item.get("id") or f"VINGS-QRY-{_stamp()}-{index + 1}"),
                "vingsReferenceId": str(item.get("vingsReferenceId") or item.get("referenceId")
                                        or request.get("vingsReferenceId") or ""),
                "entityType": "CASHLESS_CLAIM" if cashless else "PRE_AUTHORIZATION",
                "queryText": str(item.get("queryText") or item.get("message")
                                 or item.get("description")).strip(),
                "priority": priority if priority in ("LOW", "MEDIUM", "HIGH", "URGENT") else "HIGH",
                "dueDate": str(item["dueDate"])[:10] if item.get("dueDate") else None,
                "remarks": str(item["remarks"]) if item.get("remarks") else None,
            })
        remarks = found.get("remarks")
        noun = "query" if len(queries) == 1 else "queries"
        return {"queries": queries, "remarks": remarks if isinstance(remarks, str) and remarks else
                f"Fetched {len(queries)} inbound {noun} from Vidal Health VINGS gateway."}

    @staticmethod
    def discharge(request: dict, config: dict) -> dict:
        found = _call(config, "VINGS Discharge Auth API", "/claims/discharge", request)
        return {
            "vingsDischargeAuthId": found.get("vingsDischargeAuthId"),
            "status": found.get("status") or "APPROVED",
            **{k: num(_number(found.get(k))) for k in
               ("finalApprovedAmount", "deductionsAmount", "patientPayableAmount")},
            "remarks": found.get("remarks") or "Discharge authorization authorized by Vidal.",
        }

    @staticmethod
    def claim(request: dict, config: dict) -> dict:
        found = _call(config, "VINGS Claim Submission API", "/claims/submit", request)
        return {
            "vingsClaimId": found.get("vingsClaimId"), "status": found.get("status") or "APPROVED",
            "approvedAmount": num(_number(found.get("approvedAmount"))),
            "deductionsAmount": num(_number(found.get("deductionsAmount"))),
            "remarks": found.get("remarks")
            or "Cashless claim successfully processed by Vidal Health.",
        }

    @staticmethod
    def settlement(request: dict, config: dict) -> dict:
        found = _call(config, "VINGS Settlement Sync API", "/claims/settlement-status", request)
        return {
            "utrNumber": found.get("utrNumber") or f"VINGS-UTR-{_stamp()}",
            "settledAmount": num(_number(found.get("settledAmount"))),
            "tdsAmount": num(_number(found.get("tdsAmount"))),
            "paymentMode": "RTGS" if found.get("paymentMode") == "RTGS" else "NEFT",
            "settlementDate": found.get("settlementDate") or f"{_now():%Y-%m-%d}",
            "remarks": found.get("remarks") or "Settlement advice retrieved from Vidal VINGS.",
        }

    @staticmethod
    def cancel(request: dict, config: dict) -> dict:
        reference = request["vingsPreAuthId"]
        found = _call(config, "VINGS Pre-Auth cancellation API", "/claims/preauth/cancel", {
            "preAuthId": reference, "cancellationReason": request["cancellationReason"],
            "memberId": request.get("memberId"), "policyNumber": request.get("policyNumber"),
            "hospitalRohiniCode": config["hospitalRohiniCode"],
            "providerId": config["vidalProviderId"]})
        return {
            "vingsPreAuthId": reference, "status": "CANCELLED",
            "cancellationReferenceNumber": found.get("cancellationReferenceNumber")
            or f"VINGS-CNL-{_stamp()}",
            "unblockedAmount": num(_number(found.get("unblockedAmount"))
                                   or _number(request["approvedAmount"])),
            "remarks": found.get("remarks")
            or f"Pre-auth {reference} cancelled successfully on Vidal VINGS gateway.",
        }

    @staticmethod
    def test(request: dict, config: dict) -> dict:
        try:
            status, _ = _http("GET", _base(config) + "/health", _vings_headers(config), timeout=8)
        except GatewayError as error:
            return {"success": False, "status": "FAILED",
                    "message": f"Connection failed: {error}", "testedAt": _now()}
        ok = 200 <= status < 300
        return {"success": ok, "status": "SUCCESS" if ok else "FAILED",
                "message": "Connected to live Vidal Health VINGS API gateway." if ok
                else f"VINGS server returned HTTP {status}", "testedAt": _now()}


def vings(conn: Connection, tenant_id: str, branch_id: str, operation: str,
          request: dict | None = None) -> dict:
    """One VINGS call for a branch; the result carries the mode that answered."""
    config = vings_config(conn, tenant_id, branch_id)
    adapter = _Live if config["mode"] == "LIVE" else _Mock
    return {**getattr(adapter, operation)(request or {}, config), "mode": config["mode"]}


# --- the mock insurer ------------------------------------------------------

def _base36(value: int) -> str:
    digits, result = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ", ""
    while True:
        value, remainder = divmod(value, 36)
        result = digits[remainder] + result
        if not value:
            return result


def mock_insurer_eligibility(member_id: str, policy_number: str, insurer: str,
                             tpa: str | None) -> dict:
    time.sleep(0.6)
    total = _checksum(member_id + policy_number)
    eligible = total % 10 != 0
    name = f"{insurer} / {tpa}" if tpa else insurer
    verdict = (f"confirms member {member_id} is active and covered." if eligible else
               f"could not confirm coverage for member {member_id} (simulated decline).")
    return {"eligible": eligible, "remarks": f"[Mock Integration] {name} {verdict}",
            "externalReference": f"MOCK-{_base36(total).rjust(8, '0')}", "checkedAt": _now()}


# --- PM-JAY ----------------------------------------------------------------

_FIRST = ("Asha", "Ramesh", "Lakshmi", "Suresh", "Geeta", "Manoj", "Kavita", "Ravi")
_LAST = ("Kumar", "Devi", "Singh", "Patel", "Nair", "Reddy", "Shah", "Yadav")
_PLACES = (
    ("Karnataka", "Bengaluru Urban", "KA", "09"), ("Karnataka", "Mysuru", "KA", "15"),
    ("Maharashtra", "Pune", "MH", "25"), ("Maharashtra", "Nagpur", "MH", "09"),
    ("Uttar Pradesh", "Lucknow", "UP", "27"), ("Uttar Pradesh", "Varanasi", "UP", "61"),
    ("Rajasthan", "Jaipur", "RJ", "12"), ("Bihar", "Patna", "BR", "19"),
    ("Tamil Nadu", "Chennai", "TN", "01"), ("West Bengal", "Kolkata", "WB", "19"),
)
_SEARCH_LABELS = {"FAMILY_ID": "Family ID", "AADHAAR": "Aadhaar number", "PMJAY_ID": "PMJAY ID"}


def _valid_till(seed: int) -> str:
    moment = date(2026, 1, 1) + timedelta(days=seed % (5 * 365))
    try:
        return moment.replace(year=moment.year + 5).isoformat()
    except ValueError:  # 29 February rolls into March, as setUTCFullYear does
        return date(moment.year + 5, 3, 1).isoformat()


def _beneficiary(seed: int, family_id: str, place: tuple) -> dict:
    state, district, state_code, district_code = place
    return {
        "pmjayId": f"{state_code}-{district_code}-{seed % 900000 + 100000}",
        "familyId": family_id,
        "beneficiaryName": f"{_FIRST[seed % len(_FIRST)]} {_LAST[seed // 8 % len(_LAST)]}",
        "gender": "F" if seed % 2 == 0 else "M", "age": 5 + seed % 70,
        "cardStatus": "ISSUED" if seed % 10 < 8 else "PENDING_EKYC",
        "schemeName": "Ayushman Bharat - PM-JAY", "state": state, "district": district,
        "category": "URBAN" if seed % 3 == 0 else "RURAL", "validTill": _valid_till(seed),
    }


def _mock_search(request: dict) -> dict:
    time.sleep(0.6)
    kind, value = request["searchType"], request["searchValue"]
    total = _checksum(f"{kind}:{value}")
    issued = kind == "PMJAY_ID" and bool(re.fullmatch(r"[A-Z]{2}-\d{2}-\d{6}", value.strip(), re.ASCII))
    label = _SEARCH_LABELS.get(kind, "identifier")
    if not (issued or total % 10 != 0):
        return {"found": False, "beneficiaries": [], "checkedAt": _now(),
                "remarks": f"[PM-JAY Simulation] No beneficiary found for this {label} in the"
                           " Ayushman Bharat database."}
    place = _PLACES[total % len(_PLACES)]
    count = total % 3 + 1
    digits = str(total % 10**10).rjust(10, "0")
    family_id = f"{digits[:4]}-{digits[4:8]}-{digits[8:]}"
    people = [_beneficiary(total + index * 101, family_id, place) for index in range(count)]
    if issued:
        people[0] = {**people[0], "pmjayId": value.strip()}
    return {"found": True, "beneficiaries": people, "checkedAt": _now(),
            "remarks": f"[PM-JAY Simulation] Household resolved via {label}: {count} member(s)"
                       f" under Family ID {family_id}, {place[1]}, {place[0]}."}


def pmjay_config(conn: Connection, tenant_id: str, branch_id: str) -> dict:
    row = _setting(conn, "pmjay_integration_settings", tenant_id, branch_id)
    if row is None or not row["isActive"] or row["mode"] != "LIVE":
        return {"mode": "SIMULATION"}
    if not (row["bisBaseUrl"] and row["tokenUrl"] and row["clientId"]
            and row["clientSecretEncrypted"]):
        raise bad_request(
            "PM-JAY is set to LIVE for this branch but its credentials are incomplete. Complete"
            " them in PM-JAY Settings or switch the branch back to SIMULATION.")
    return {
        "mode": "LIVE", "cacheKey": f"{row['id']}:{row['updatedAt'].timestamp()}",
        "bisBaseUrl": row["bisBaseUrl"], "tokenUrl": row["tokenUrl"], "clientId": row["clientId"],
        "clientSecret": decrypt_secret(row["clientSecretEncrypted"]),
    }


# Access tokens per credential set; an edited setting gets a new key.
_TOKENS: dict[str, tuple[str, float]] = {}


def forget_token(config: dict) -> None:
    _TOKENS.pop(config.get("cacheKey"), None)


def pmjay_token(config: dict) -> str:
    key = config.get("cacheKey")
    if not key:
        raise GatewayError("PM-JAY live credentials are not configured for this branch.")
    token, expires = _TOKENS.get(key, (None, 0))
    if token and expires > time.time() + 5:
        return token
    body = urlencode({"grant_type": "client_credentials", "client_id": config["clientId"],
                      "client_secret": config["clientSecret"]}).encode()
    status, raw = _http("POST", config["tokenUrl"],
                        {"Content-Type": "application/x-www-form-urlencoded"}, body)
    if not 200 <= status < 300:
        raise GatewayError(f"PM-JAY token request failed: HTTP {status}")
    found = json.loads(raw)
    _TOKENS[key] = (found["access_token"], time.time() + found["expires_in"])
    return found["access_token"]


def _live_search(config: dict, request: dict) -> dict:
    """Not verified: no test may reach NHA."""
    body = json.dumps({k: request[k] for k in ("searchType", "searchValue", "state")
                       if request.get(k) is not None}).encode()
    attempt = 1
    while True:
        headers = {"Authorization": f"Bearer {pmjay_token(config)}",
                   "Content-Type": "application/json"}
        status, raw = _http("POST", f"{config['bisBaseUrl']}/bis/beneficiary/search", headers, body)
        if status == 401 and attempt == 1:
            forget_token(config)
        elif (status == 429 or status >= 500) and attempt <= 3:
            time.sleep(0.3 * attempt)
        else:
            break
        attempt += 1
    if not 200 <= status < 300:
        raise GatewayError(f"PM-JAY BIS request failed: HTTP {status}")
    found = json.loads(raw)
    members = found.get("members") if found.get("found") else None
    message = found.get("message")
    if not members:
        return {"found": False, "beneficiaries": [], "checkedAt": _now(),
                "remarks": message if message is not None else "No beneficiary found."}
    first = lambda m, *keys: next((m[k] for k in keys if m.get(k) is not None), "")
    people = [{
        "pmjayId": str(first(m, "pmjayId", "beneficiaryId")), "familyId": str(first(m, "familyId")),
        "beneficiaryName": str(first(m, "name", "beneficiaryName")),
        "gender": m.get("gender") if m.get("gender") is not None else "O",
        "age": num(to_number(m.get("age") or 0)),
        "cardStatus": "ISSUED" if m.get("cardStatus") == "ISSUED" else "PENDING_EKYC",
        "schemeName": str(m.get("schemeName") or "Ayushman Bharat - PM-JAY"),
        "state": str(first(m, "state")), "district": str(first(m, "district")),
        "category": "URBAN" if m.get("category") == "URBAN" else "RURAL",
        "validTill": str(first(m, "validTill")),
    } for m in members]
    return {"found": True, "beneficiaries": people, "checkedAt": _now(),
            "remarks": message if message is not None else
            f"Household resolved: {len(people)} member(s)."}


def pmjay_search(conn: Connection, tenant_id: str, branch_id: str, request: dict) -> dict:
    config = pmjay_config(conn, tenant_id, branch_id)
    if config["mode"] == "LIVE":
        return {**_live_search(config, request), "mode": "LIVE"}
    return {**_mock_search(request), "mode": "SIMULATION"}
