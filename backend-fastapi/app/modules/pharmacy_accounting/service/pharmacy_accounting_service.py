"""Ledgers, vouchers, books, final accounts and bank reconciliation.
Port of pharmacy.accounting.service.ts."""

import hashlib
import re
import uuid
from datetime import timedelta

from sqlalchemy.engine import Connection, Engine

from app.core import clock
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed, resolve_scope
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.core.pharmacy_values import (
    day, js_round, locale_key, next_code, num, round2, stamp_utc, utc_today,
)
from app.modules.pharmacy_accounting.repository import pharmacy_accounting_repository as repo
from app.modules.pharmacy_accounting.service import pharmacy_accounting_rules_service as rules
from app.modules.pharmacy_accounting.entity.pharmacy_accounting_entity import (
    GROUPS,
    LEDGER_COLUMNS,
    MONEY_COLUMNS,
    SYSTEM_LEDGERS,
    VOUCHER_TYPES,
)


def conflict(message: str) -> ApiError:
    return ApiError(409, message)


def _text(value):
    return None if value is None else str(value)


def _sql_value(column: str, value):
    # node-pg sends numbers as text, so a fractional creditDays is refused by the column.
    return str(value) if column == "creditDays" and value is not None else value


def ensure_chart(conn: Connection, tenant: str) -> None:
    present = repo.system_keys(conn, tenant)
    for key, name, group, description in SYSTEM_LEDGERS:
        if key not in present:
            repo.insert_system_ledger(conn, tenant, name, group, key, description)


def account_groups() -> list[dict]:
    keys = ("group", "nature", "statement", "normalBalance", "sortOrder")
    return [dict(zip(keys, g)) for g in GROUPS]


# Ledgers -------------------------------------------------------------------

def _money_or_none(value):
    return None if value is None else round2(value)


def present_ledger(row) -> dict:
    definition = rules.GROUP.get(row["group"], {})
    return {
        "id": str(row["id"]), "name": row["name"], "code": row["code"], "group": row["group"],
        "nature": definition.get("nature"), "statement": definition.get("statement"),
        "openingBalance": round2(row["openingBalance"]),
        "openingBalanceType": row["openingBalanceType"],
        "openingAsOn": _text(row["openingAsOn"]), "supplierId": _text(row["supplierId"]),
        "supplierName": row.get("supplierName"), "patientId": _text(row["patientId"]),
        **{k: row[k] for k in ("gstin", "pan", "address", "state", "stateCode", "phone", "email",
                               "bankIfsc", "bankAccountNumber")},
        "creditLimitAmount": _money_or_none(row["creditLimitAmount"]),
        "creditDays": row["creditDays"],
        "budgetAmount": _money_or_none(row["budgetAmount"]),
        "budgetPeriod": row["budgetPeriod"], "isSystem": row["isSystem"],
        "systemKey": row["systemKey"], "isActive": row["isActive"], "notes": row["notes"],
    }


def _ledger_or_404(conn, tenant, ledger_id, message="Ledger not found"):
    row = repo.ledger_by_id(conn, tenant, ledger_id)
    if not row:
        raise not_found(message)
    return row


def list_ledgers(engine: Engine, tenant: str, query: dict) -> list[dict]:
    with engine.begin() as conn:
        ensure_chart(conn, tenant)
        rows = repo.list_ledgers(conn, tenant, query)
    return [present_ledger(r) for r in rows]


def assert_ledger_access(conn, user: User, ledger_id: str, for_change: bool) -> None:
    row = repo.ledger_branch(conn, ledger_id, user.tenant_id)
    if not row:
        return
    if row["branchId"]:
        assert_branch_allowed(conn, user, str(row["branchId"]))
    elif for_change and not resolve_scope(conn, user).tenant_wide:
        raise forbidden("Branch access denied")


def get_ledger(engine: Engine, user: User, ledger_id: str) -> dict:
    with engine.connect() as conn:
        assert_ledger_access(conn, user, ledger_id, False)
        return present_ledger(_ledger_or_404(conn, user.tenant_id, ledger_id))


def _assert_group(group) -> None:
    if group not in rules.GROUP:
        raise bad_request("Pick an accounting group. The chart of accounts is fixed so the balance"
                          " sheet knows where every ledger belongs.")


def _assert_name_free(conn, tenant, name, exclude) -> None:
    if not (name or "").strip():
        raise bad_request("A ledger needs a name.")
    if repo.name_taken(conn, tenant, name.strip(), exclude):
        raise conflict(f'A ledger called "{name.strip()}" already exists. Two ledgers with one name'
                       " is how half a balance ends up in each.")


def create_ledger(engine: Engine, user: User, body: dict) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        _assert_group(body.get("group"))
        _assert_name_free(conn, tenant, body.get("name"), None)
        values = {k: body[k] for k in LEDGER_COLUMNS if k in body}
        values["openingBalance"] = round2(body.get("openingBalance"))
        values["openingBalanceType"] = "Cr" if body.get("openingBalanceType") == "Cr" else "Dr"
        values["isActive"] = True if body.get("isActive") is None else body["isActive"]
        values |= {"tenantId": tenant, "isSystem": False, "systemKey": None}
        new_id = repo.insert_ledger(conn, {k: _sql_value(k, v) for k, v in values.items()})
        row = dict(_ledger_or_404(conn, tenant, str(new_id)))
    # The saved entity is answered without being read back: values are as sent.
    for key in ("openingAsOn", "supplierId", "patientId"):
        if key in body:
            row[key] = body[key]
    row["supplierName"] = None
    return present_ledger(row)


def update_ledger(engine: Engine, user: User, ledger_id: str, body: dict) -> dict:
    """NestJS assigns the whole DTO instance over the loaded ledger, so the answer
    carries only what was sent; unsent columns are left alone in the database."""
    tenant = user.tenant_id
    with engine.begin() as conn:
        assert_ledger_access(conn, user, ledger_id, True)
        ledger = _ledger_or_404(conn, tenant, ledger_id)
        group = body.get("group")
        if ledger["isSystem"] and "group" in body and group != ledger["group"]:
            raise bad_request(
                f"{ledger['name']} is a system ledger and must stay under {ledger['group']}. You can"
                " rename it, or create your own ledger in the group you need.")
        if "group" in body:
            _assert_group(group)
        if "name" in body and body["name"] != ledger["name"]:
            _assert_name_free(conn, tenant, body["name"], ledger_id)
        sent = {k: body[k] for k in LEDGER_COLUMNS if k in body}
        if "openingBalance" in body:
            sent["openingBalance"] = round2(body["openingBalance"])
        changed = {}
        for key, value in sent.items():
            old = ledger[key]
            if value is not None and old is not None:
                if key in MONEY_COLUMNS:
                    old = float(old)
                elif key in ("openingAsOn", "supplierId", "patientId"):
                    old = str(old)
            if old != value:
                changed[key] = value
        if changed:
            repo.update_ledger(conn, tenant, ledger_id,
                               {k: _sql_value(k, v) for k, v in changed.items()})
    # TypeORM fills unsent nullable columns with null; unsent required ones stay absent.
    out = {k: sent.get(k) for k in LEDGER_COLUMNS
           if k in sent or k not in ("name", "group", "openingBalanceType", "isActive")}
    out |= {"id": ledger_id, "isSystem": ledger["isSystem"], "systemKey": ledger["systemKey"],
            "nature": rules.GROUP.get(sent.get("group"), {}).get("nature"),
            "statement": rules.GROUP.get(sent.get("group"), {}).get("statement"),
            "openingBalance": round2(sent.get("openingBalance")), "supplierName": None}
    for key in ("creditLimitAmount", "budgetAmount"):
        out[key] = _money_or_none(out[key])
    return out


def delete_ledger(engine: Engine, user: User, ledger_id: str) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        assert_ledger_access(conn, user, ledger_id, True)
        ledger = _ledger_or_404(conn, tenant, ledger_id)
        if ledger["isSystem"]:
            raise bad_request(f"{ledger['name']} is a system ledger and cannot be deleted."
                              " Deactivate it instead if you do not use it.")
        postings = repo.count_postings(conn, tenant, ledger_id)
        if postings > 0:
            raise conflict(
                f"{ledger['name']} has {postings} posting{'' if postings == 1 else 's'} against it"
                " and cannot be deleted — removing it would change every past trial balance."
                " Deactivate it instead.")
        repo.soft_delete_ledger(conn, tenant, ledger_id)
    return {"id": ledger_id, "deleted": True}


# Branch openings -----------------------------------------------------------

def _openings(conn, tenant, ledger_id) -> list[dict]:
    _ledger_or_404(conn, tenant, ledger_id)
    rows = repo.branch_openings(conn, tenant, ledger_id)
    out = [{"branchId": str(r["branchId"]), "branchName": r["name"],
            "openingBalance": round2(r["openingBalance"]),
            "openingBalanceType": "Cr" if r["openingBalanceType"] == "Cr" else "Dr"} for r in rows]
    return sorted(out, key=lambda r: locale_key(r["branchName"] or "null"))


def list_branch_openings(engine: Engine, user: User, ledger_id: str) -> list[dict]:
    with engine.connect() as conn:
        rows = _openings(conn, user.tenant_id, ledger_id)
        scope = resolve_scope(conn, user)
    if scope.tenant_wide:
        return rows
    return [r for r in rows if r["branchId"] in scope.branch_ids]


def set_branch_opening(engine: Engine, user: User, ledger_id: str, branch_id: str,
                       body: dict) -> list[dict]:
    tenant = user.tenant_id
    with engine.begin() as conn:
        _ledger_or_404(conn, tenant, ledger_id)
        if not repo.branch_exists(conn, branch_id, tenant):
            raise bad_request("Branch not found for this tenant.")
        amount = round2(abs(body["openingBalance"] or 0))
        key = {"tenant": tenant, "ledger": ledger_id, "branch": branch_id}
        existing = repo.branch_opening(conn, key)
        side = body["openingBalanceType"]
        if amount == 0:
            if existing:
                repo.delete_branch_opening(conn, existing["id"])
        elif not existing:
            repo.insert_branch_opening(conn, {**key, "amount": amount, "side": side})
        elif float(existing["openingBalance"]) != amount or existing["openingBalanceType"] != side:
            repo.update_branch_opening(conn, existing["id"], amount, side)
        return _openings(conn, tenant, ledger_id)


def check_branch_write(engine: Engine, user: User, branch_id: str) -> None:
    with engine.connect() as conn:
        assert_branch_allowed(conn, user, branch_id)


# Vouchers ------------------------------------------------------------------

def _lines(conn, voucher_ids: list) -> dict:
    found: dict = {}
    if not voucher_ids:
        return found
    for r in repo.voucher_lines(conn, voucher_ids):
        found.setdefault(r["voucherId"], []).append(r)
    return found


def present_voucher(v, lines) -> dict:
    source = v["sourceType"]
    return {
        "id": str(v["id"]), "branchId": _text(v["branchId"]), "voucherType": v["voucherType"],
        "voucherNo": v["voucherNo"], "voucherDate": str(v["voucherDate"]),
        "financialYear": v["financialYear"], "status": v["status"], "narration": v["narration"],
        "referenceNo": v["referenceNo"], "referenceDate": _text(v["referenceDate"]),
        "instrument": v["instrument"], "totalDebit": round2(v["totalDebit"]),
        "totalCredit": round2(v["totalCredit"]), "sourceType": source,
        "sourceId": _text(v["sourceId"]), "sourceEvent": v["sourceEvent"],
        "isAuto": source != "Manual", "bookName": VOUCHER_TYPES[v["voucherType"]][0],
        "postedAt": clock.iso(v["postedAt"]), "cancelledAt": clock.iso(v["cancelledAt"]),
        "cancelReason": v["cancelReason"], "verifiedAt": clock.iso(v["verifiedAt"]),
        "verificationNotes": v["verificationNotes"], "updatedAt": stamp_utc(v["updatedAt"]),
        "lines": [{
            "id": str(x["id"]), "lineNo": x["lineNo"], "ledgerAccountId": str(x["ledgerAccountId"]),
            "ledgerName": x["ledgerName"], "ledgerGroup": x["ledgerGroup"],
            "debit": round2(x["debit"]), "credit": round2(x["credit"]),
            "narration": x["narration"], "againstReference": x["againstReference"],
            "againstDueDate": _text(x["againstDueDate"]), "instrumentNo": x["instrumentNo"],
            "clearedDate": _text(x["clearedDate"]), "matchStatus": x["matchStatus"],
        } for x in lines],
    }


def _present_all(conn, rows) -> list[dict]:
    lines = _lines(conn, [r["id"] for r in rows])
    return [present_voucher(r, lines.get(r["id"], [])) for r in rows]


def _list_vouchers(conn, tenant, query: dict) -> list[dict]:
    limit = 500 if query.get("limit") is None else query["limit"]
    picked = repo.picked_voucher_ids(conn, tenant, query, int(js_round(min(limit, 2000))))
    ids = list(dict.fromkeys(picked))
    found = {r["id"]: r for r in repo.vouchers_by_ids(conn, tenant, ids)}
    return _present_all(conn, [found[i] for i in ids])


def list_vouchers(engine: Engine, tenant: str, query: dict) -> list[dict]:
    with engine.connect() as conn:
        return _list_vouchers(conn, tenant, query)


def _voucher_row(conn, tenant, voucher_id, lock=False):
    row = repo.voucher_row(conn, tenant, voucher_id, lock)
    if not row:
        raise not_found("Voucher not found")
    return row


def _voucher(conn, tenant, voucher_id) -> dict:
    return _present_all(conn, [_voucher_row(conn, tenant, voucher_id)])[0]


def _assert_voucher_access(conn, user: User, row) -> None:
    if row["branchId"]:
        assert_branch_allowed(conn, user, str(row["branchId"]))
    elif not resolve_scope(conn, user).tenant_wide:
        raise forbidden("Branch access denied")


def get_voucher(engine: Engine, user: User, voucher_id: str) -> dict:
    with engine.connect() as conn:
        row = _voucher_row(conn, user.tenant_id, voucher_id)
        _assert_voucher_access(conn, user, row)
        return _present_all(conn, [row])[0]


def _assert_lines_fit(conn, tenant, voucher_type, lines) -> None:
    ids = list(dict.fromkeys(x["ledgerAccountId"] for x in lines))
    found = repo.ledgers_by_ids(conn, tenant, ids)
    if len(found) != len(ids):
        raise bad_request("A voucher line names a ledger that does not exist in this tenant.")
    inactive = next((x for x in found if not x["isActive"]), None)
    if inactive:
        raise bad_request(f"{inactive['name']} is deactivated and cannot be posted to.")
    groups = {str(x["id"]): x["group"] for x in found}
    problem = rules.type_shape_fault(
        voucher_type, [x | {"group": groups.get(x["ledgerAccountId"])} for x in lines])
    if problem:
        raise bad_request(problem)


def _insert_lines(conn, tenant, voucher_id, lines, instrument_no=None, instrument_date=None):
    for x in lines:
        repo.insert_line(
            conn,
            {"tenant": tenant, "voucher": voucher_id, "ledger": x["ledgerAccountId"],
             "no": x["lineNo"], "debit": x["debit"], "credit": x["credit"],
             "narration": x["narration"], "ino": instrument_no, "idate": instrument_date})


def _branch_tag(conn, tenant, branch_id) -> str | None:
    branches = repo.branches(conn, tenant)
    if len(branches) <= 1:
        return None
    branch = next((b for b in branches if str(b["id"]) == str(branch_id)), None)
    if not branch:
        return "HO"

    def clean(value):
        return re.sub(r"[^A-Z0-9]", "", (value or "").upper())[:8]

    return clean(branch["code"]) or clean(branch["name"]) or "BR"


def _post_within(conn, row, user: User) -> None:
    tenant = str(row["tenantId"])
    _, prefix, scope = VOUCHER_TYPES[row["voucherType"]]
    branch, year = row["branchId"], row["financialYear"]
    serial = str(next_code(conn, tenant, scope, branch, year)).rjust(5, "0")
    tag = _branch_tag(conn, tenant, branch)
    number = "/".join(p for p in (prefix, tag, year, serial) if p)
    repo.mark_posted(conn, {"no": number, "at": clock.now_local(), "user": user.id,
                            "id": row["id"]})


def create_voucher(engine: Engine, user: User, body: dict) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        if body.get("branchId"):
            assert_branch_allowed(conn, user, body["branchId"])
        ensure_chart(conn, tenant)
    with engine.begin() as conn:
        lines, debit, credit = rules.normalise_lines(body["lines"])
        _assert_lines_fit(conn, tenant, body["voucherType"], lines)
        year = rules.financial_year_of(body["voucherDate"])
        new_id = repo.insert_voucher(
            conn,
            {"tenant": tenant, "branch": body.get("branchId"), "type": body["voucherType"],
             "date": body["voucherDate"], "year": year, "narration": body.get("narration"),
             "reference": body.get("referenceNo"), "rdate": body.get("referenceDate"),
             "instrument": body.get("instrument"), "debit": debit, "credit": credit,
             "user": user.id})
        _insert_lines(conn, tenant, new_id, lines, body.get("referenceNo"),
                      body.get("referenceDate"))
        if body.get("post"):
            _post_within(conn, _voucher_row(conn, tenant, new_id), user)
        return _voucher(conn, tenant, new_id)


def _assert_not_auto(row, action: str) -> None:
    source = row["sourceType"]
    if source != "Manual":
        raise conflict(
            f"{row['voucherNo'] or 'This voucher'} was posted automatically from a"
            f" {source.lower()} and cannot be {action} here. Correct the {source.lower()} instead"
            " — it posts its own adjusting voucher.")


def update_voucher(engine: Engine, user: User, voucher_id: str, body: dict) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        voucher = _voucher_row(conn, tenant, voucher_id)
        _assert_voucher_access(conn, user, voucher)
        _assert_not_auto(voucher, "edited")
        if voucher["status"] != "Draft":
            raise conflict(f"{voucher['voucherNo'] or 'This voucher'} is"
                           f" {voucher['status'].lower()} and cannot be edited. Cancel it and raise"
                           " a fresh entry instead.")
        changed = {}
        if body.get("lines") is not None:
            lines, debit, credit = rules.normalise_lines(body["lines"])
            _assert_lines_fit(conn, tenant, voucher["voucherType"], lines)
            repo.delete_lines(conn, voucher_id)
            _insert_lines(conn, tenant, voucher_id, lines)
            if debit != float(voucher["totalDebit"]):
                changed["totalDebit"] = debit
            if credit != float(voucher["totalCredit"]):
                changed["totalCredit"] = credit
        if body.get("voucherDate"):
            year = rules.financial_year_of(body["voucherDate"])
            if body["voucherDate"] != str(voucher["voucherDate"]):
                changed["voucherDate"] = body["voucherDate"]
            if year != voucher["financialYear"]:
                changed["financialYear"] = year
        for key in ("narration", "referenceNo", "referenceDate", "instrument"):
            if key in body and body[key] != _text(voucher[key]):
                changed[key] = body[key]
        if changed:
            repo.update_voucher(conn, voucher_id, changed)
        return _voucher(conn, tenant, voucher_id)


def post_voucher(engine: Engine, user: User, voucher_id: str) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        voucher = _voucher_row(conn, tenant, voucher_id, lock=True)
        _assert_voucher_access(conn, user, voucher)
        if voucher["status"] == "Posted":
            raise conflict(f"{voucher['voucherNo'] or 'null'} is already posted.")
        if voucher["status"] == "Cancelled":
            raise conflict("A cancelled voucher cannot be posted. Raise a fresh entry.")
        _post_within(conn, voucher, user)
        return _voucher(conn, tenant, voucher_id)


def cancel_voucher(engine: Engine, user: User, voucher_id: str, reason: str) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        voucher = _voucher_row(conn, tenant, voucher_id)
        _assert_voucher_access(conn, user, voucher)
        if voucher["status"] == "Cancelled":
            raise conflict("This voucher is already cancelled.")
        _assert_not_auto(voucher, "cancelled")
        if not (reason or "").strip():
            raise bad_request("Say why the voucher is being cancelled. A register of unexplained"
                              " reversals is worse evidence than none.")
        repo.cancel_voucher(conn, {"at": clock.now_local(), "user": user.id,
                                   "reason": reason.strip(), "id": voucher_id})
        return _voucher(conn, tenant, voucher_id)


def verify_voucher(engine: Engine, user: User, voucher_id: str, notes: str | None) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        voucher = _voucher_row(conn, tenant, voucher_id)
        _assert_voucher_access(conn, user, voucher)
        if voucher["status"] != "Posted":
            raise conflict("Only a posted voucher can be verified — a draft can still change.")
        if str(voucher["createdByUserId"]) == str(user.id):
            raise bad_request("A voucher has to be verified by somebody other than the person who"
                              " entered it.")
        repo.verify_voucher(conn, {"at": clock.now_local(), "user": user.id,
                                   "notes": (notes or "").strip() or None, "id": voucher_id})
        return _voucher(conn, tenant, voucher_id)


# Books ---------------------------------------------------------------------

def _day_book(conn, tenant, query: dict) -> dict:
    vouchers = _list_vouchers(conn, tenant, {**query, "status": "Posted", "limit": 2000})
    totals = {"debit": 0, "credit": 0}
    for v in vouchers:
        totals["debit"] = round2(totals["debit"] + v["totalDebit"])
        totals["credit"] = round2(totals["credit"] + v["totalCredit"])
    return {"from": query["from"], "to": query["to"], "branchId": query.get("branchId"),
            "rows": vouchers, "voucherCount": len(vouchers), **totals}


def day_book(engine: Engine, tenant: str, query: dict) -> dict:
    with engine.connect() as conn:
        return _day_book(conn, tenant, query)


def entry_book(engine: Engine, tenant: str, query: dict) -> dict:
    kind = query["voucherType"]
    return day_book(engine, tenant, query) | {"voucherType": kind,
                                              "bookName": VOUCHER_TYPES[kind][0]}


def _day_before(value: str) -> str:
    return (day(value) - timedelta(days=1)).isoformat()


def _movements(conn, tenant, start=None, end=None, ledger_id=None, branch_id=None) -> list[dict]:
    rows = repo.movements(conn, tenant, start, end, ledger_id, branch_id)
    return [{"ledgerAccountId": str(r["id"]), "debit": round2(r["debit"]),
             "credit": round2(r["credit"])} for r in rows]


def _branch_openings_for(conn, tenant, branch_id) -> dict:
    if not branch_id:
        return {}
    rows = repo.branch_openings_for(conn, tenant, branch_id)
    return {str(r["ledgerAccountId"]): (round2(r["openingBalance"]),
                                        "Cr" if r["openingBalanceType"] == "Cr" else "Dr")
            for r in rows}


def _ledger_row(account, branch_id, openings) -> dict:
    row = {"id": str(account["id"]), "name": account["name"], "code": account["code"],
           "group": account["group"], "openingBalance": num(account["openingBalance"]),
           "openingBalanceType": "Cr" if account["openingBalanceType"] == "Cr" else "Dr"}
    if branch_id:
        own = openings.get(row["id"])
        row["openingBalance"] = own[0] if own else 0
        if own:
            row["openingBalanceType"] = own[1]
    return row


def _statement(conn, tenant, ledger_id, query: dict) -> dict:
    ledger = dict(_ledger_or_404(conn, tenant, ledger_id))
    ledger["supplierName"] = None
    branch = query.get("branchId")
    prior = _movements(conn, tenant, end=_day_before(query["from"]), ledger_id=ledger_id,
                       branch_id=branch)
    openings = _branch_openings_for(conn, tenant, branch)
    opening = rules.balances([_ledger_row(ledger, branch, openings)], prior)[0]
    lines = repo.statement_postings(conn, tenant, ledger_id, query["from"], query["to"], branch)
    running = opening["closingNetDebit"]
    rows = []
    for x in lines:
        running = round2(running + num(x["debit"]) - num(x["credit"]))
        rows.append({
            "voucherId": str(x["voucher_id"]), "voucherNo": x["voucherNo"],
            "voucherType": x["voucherType"], "date": str(x["voucherDate"]),
            "narration": x["voucher_narration"] if x["narration"] is None else x["narration"],
            "referenceNo": x["referenceNo"], "againstReference": x["againstReference"],
            "debit": round2(x["debit"]), "credit": round2(x["credit"]),
            "runningNetDebit": running, "runningBalance": abs(running),
            "runningSide": "Dr" if running >= 0 else "Cr"})
    return {
        "ledger": present_ledger(ledger), "from": query["from"], "to": query["to"],
        "branchId": branch, "openingDebit": opening["closingDebit"],
        "openingCredit": opening["closingCredit"], "rows": rows,
        "totalDebit": rules.total(rows, lambda r: r["debit"]),
        "totalCredit": rules.total(rows, lambda r: r["credit"]),
        "closingNetDebit": running, "closingDebit": running if running > 0 else 0,
        "closingCredit": -running if running < 0 else 0,
    }


def ledger_statement(engine: Engine, tenant: str, query: dict) -> dict:
    with engine.connect() as conn:
        return _statement(conn, tenant, query["ledgerAccountId"], query)


def cash_bank_book(engine: Engine, tenant: str, query: dict) -> dict:
    with engine.connect() as conn:
        ids = repo.cash_bank_ledger_ids(conn, tenant)
        statements = [_statement(conn, tenant, str(i), query) for i in ids]
    return {
        "from": query["from"], "to": query["to"], "branchId": query.get("branchId"),
        "accounts": [{
            "ledgerId": s["ledger"]["id"], "name": s["ledger"]["name"],
            "group": s["ledger"]["group"], "openingDebit": s["openingDebit"],
            "openingCredit": s["openingCredit"], "receipts": s["totalDebit"],
            "payments": s["totalCredit"], "closingDebit": s["closingDebit"],
            "closingCredit": s["closingCredit"], "rows": s["rows"]} for s in statements],
        "totalReceipts": rules.total(statements, lambda s: s["totalDebit"]),
        "totalPayments": rules.total(statements, lambda s: s["totalCredit"]),
        "closingBalance": rules.total(statements, lambda s: s["closingNetDebit"]),
    }


def _balances_as_on(conn, tenant, as_on: str, start=None, branch_id=None) -> list[dict]:
    ensure_chart(conn, tenant)
    accounts = repo.accounts(conn, tenant)
    openings = _branch_openings_for(conn, tenant, branch_id)
    movements = _movements(conn, tenant, start=start, end=as_on, branch_id=branch_id)
    rows = [_ledger_row(a, branch_id, openings) for a in accounts]
    if start:
        prior = {m["ledgerAccountId"]: m for m in _movements(
            conn, tenant, end=_day_before(start), branch_id=branch_id)}
        for row in rows:
            carried = prior.get(row["id"], {"debit": 0, "credit": 0})
            sign = -1 if row["openingBalanceType"] == "Cr" else 1
            net = sign * abs(round2(row["openingBalance"])) + round2(
                carried["debit"] - carried["credit"])
            row["openingBalance"], row["openingBalanceType"] = abs(net), "Cr" if net < 0 else "Dr"
    return rules.balances(rows, movements)


def duties_and_taxes(engine: Engine, tenant: str, query: dict) -> dict:
    with engine.begin() as conn:
        rows = [r for r in _balances_as_on(conn, tenant, query["to"], query["from"],
                                           query.get("branchId"))
                if r["group"] == "Duties & Taxes"]

    def named(word):
        return [r for r in rows if word in (r["name"] or "").lower()]

    output = rules.total(named("output"), lambda r: -r["closingNetDebit"])
    credit = rules.total(named("input"), lambda r: r["closingNetDebit"])
    return {"from": query["from"], "to": query["to"], "branchId": query.get("branchId"),
            "rows": rows, "outputTax": output, "inputCredit": credit,
            "netPayable": round2(output - credit)}


def outstandings(engine: Engine, tenant: str, side: str, as_on: str, branch_id=None) -> dict:
    group = "Sundry Debtors" if side == "debtors" else "Sundry Creditors"
    with engine.connect() as conn:
        ledgers = {r["id"]: r["name"] for r in repo.ledger_names_in_group(conn, tenant, group)}
        if not ledgers:
            return rules.outstanding_report(as_on, [])
        lines = repo.outstanding_lines(conn, tenant, list(ledgers), as_on, branch_id)
    documents: dict = {}
    for line in lines:
        reference = line["againstReference"]
        if reference is None:
            reference = line["voucherNo"] if line["voucherNo"] is not None \
                else str(line["voucherId"])
        date, due = str(line["voucherDate"]), _text(line["againstDueDate"])
        document = documents.setdefault((line["ledgerAccountId"], reference), {
            "ledgerAccountId": str(line["ledgerAccountId"]),
            "ledgerName": ledgers.get(line["ledgerAccountId"], "Unknown"), "reference": reference,
            "documentDate": date, "dueDate": due, "amount": 0, "settled": 0})
        owed, paid = ("debit", "credit") if side == "debtors" else ("credit", "debit")
        document["amount"] = round2(document["amount"] + num(line[owed]))
        document["settled"] = round2(document["settled"] + num(line[paid]))
        if due and not document["dueDate"]:
            document["dueDate"] = due
        if date < document["documentDate"]:
            document["documentDate"] = date
    return rules.outstanding_report(as_on, list(documents.values()))


# Final accounts ------------------------------------------------------------

def trial_balance(engine: Engine, tenant: str, as_on: str, start=None, include_zero=None) -> dict:
    with engine.begin() as conn:
        rows = _balances_as_on(conn, tenant, as_on, start)
    return rules.trial_balance(as_on, rows, include_zero)


def group_summary(engine: Engine, tenant: str, as_on: str) -> dict:
    with engine.begin() as conn:
        rows = _balances_as_on(conn, tenant, as_on)
    return {"asOn": as_on, "rows": rules.group_summary(rows)}


def closing_stock_value(conn, tenant: str) -> float:
    """Clinic-wide batch-actual valuation, the figure buildStockValuation totals."""
    rows = repo.stock_batches(conn, tenant)
    values: dict = {}
    for r in rows:
        qty = num(r["stockQty"])
        if qty > 0:
            values[r["medicineId"]] = values.get(r["medicineId"], 0) + qty * num(r["purchasePrice"])

    def money(value):
        return js_round(value * 100) / 100

    return money(sum(sorted((money(v) for v in values.values()), reverse=True)))


def _final_accounts(conn, tenant, query: dict) -> dict:
    year = query.get("financialYear")
    if year:
        start, end = rules.financial_year_range(year)
    else:
        start = query.get("from")
        if start is None:
            start = rules.financial_year_range(rules.financial_year_of(utc_today()))[0]
        end = query.get("to") or utc_today()
    balances = _balances_as_on(conn, tenant, end, start)
    closing = closing_stock_value(conn, tenant)
    opening = rules.total([r for r in balances if r["group"] == "Stock-in-Hand"],
                          lambda r: r["openingDebit"] - r["openingCredit"])
    trading = rules.trading_account(balances, opening, closing)
    profit = rules.profit_and_loss(balances, trading)
    return {
        "from": start, "to": end,
        "financialYear": rules.financial_year_of(end) if year is None else year,
        "trading": trading, "profitAndLoss": profit,
        "balanceSheet": rules.balance_sheet(end, balances, profit, closing),
        "trialBalance": rules.trial_balance(end, balances),
        "closingStockSource": "Batch valuation (batch-actual cost)",
        "closingStock": closing, "openingStock": opening,
    }


def final_accounts(engine: Engine, tenant: str, query: dict) -> dict:
    with engine.begin() as conn:
        return _final_accounts(conn, tenant, query)


def _net(rows, groups, as_debit: bool) -> float:
    sign = 1 if as_debit else -1
    return rules.total([r for r in rows if r["group"] in groups],
                       lambda r: sign * r["closingNetDebit"])


def ratio_analysis(engine: Engine, tenant: str, query: dict) -> dict:
    with engine.begin() as conn:
        accounts = _final_accounts(conn, tenant, query)
        balances = _balances_as_on(conn, tenant, accounts["to"], accounts["from"])
    assets = round2(_net(balances, ("Cash-in-Hand", "Bank Accounts", "Sundry Debtors",
                                    "Loans & Advances (Asset)", "Deposits (Asset)"), True)
                    + accounts["closingStock"])
    inputs = {
        "currentAssets": assets,
        "currentLiabilities": _net(balances, ("Sundry Creditors", "Duties & Taxes", "Provisions",
                                              "Current Liabilities"), False),
        "debtors": _net(balances, ("Sundry Debtors",), True),
        "creditors": _net(balances, ("Sundry Creditors",), False),
        "netPurchases": _net(balances, ("Purchase Accounts",), True),
        "periodDays": max(1, rules.days_between(accounts["from"], accounts["to"]) + 1),
    }
    ratios = rules.financial_ratios({
        **inputs,
        "stockInHand": accounts["closingStock"],
        "netSales": accounts["trading"]["netSales"],
        "costOfGoodsSold": accounts["trading"]["costOfGoodsSold"],
        "grossProfit": accounts["trading"]["grossProfit"],
        "netProfit": accounts["profitAndLoss"]["netProfit"],
        "averageStock": round2((accounts["openingStock"] + accounts["closingStock"]) / 2),
        "averageDebtors": inputs["debtors"], "averageCreditors": inputs["creditors"],
    })
    return {"from": accounts["from"], "to": accounts["to"], "ratios": ratios, "inputs": inputs}


def cash_flow(engine: Engine, tenant: str, query: dict) -> dict:
    with engine.begin() as conn:
        accounts = _final_accounts(conn, tenant, query)
        opening = _balances_as_on(conn, tenant, _day_before(accounts["from"]))
        closing = _balances_as_on(conn, tenant, accounts["to"])

    def movement(groups, as_debit):
        return round2(_net(closing, groups, as_debit) - _net(opening, groups, as_debit))

    debtors = movement(("Sundry Debtors",), True)
    stock = round2(accounts["closingStock"] - accounts["openingStock"])
    creditors = movement(("Sundry Creditors",), False)
    tax = movement(("Duties & Taxes",), False)
    profit = accounts["profitAndLoss"]
    result = profit["netProfit"] - profit["netLoss"]
    operating = round2(result - debtors - stock + creditors + tax)
    investing = round2(-movement(("Fixed Assets", "Investments"), True))
    financing = round2(movement(("Capital Account", "Loans (Liability)", "Reserves & Surplus"),
                                False) - result)
    money = ("Cash-in-Hand", "Bank Accounts")
    opening_cash, closing_cash = _net(opening, money, True), _net(closing, money, True)
    return {
        "from": accounts["from"], "to": accounts["to"],
        "operating": {"netProfit": round2(result), "debtorMovement": debtors,
                      "stockMovement": stock, "creditorMovement": creditors, "taxMovement": tax,
                      "total": operating},
        "investing": {"total": investing}, "financing": {"total": financing},
        "openingCash": opening_cash, "closingCash": closing_cash,
        "netMovement": round2(closing_cash - opening_cash),
        "unexplained": round2(closing_cash - opening_cash - operating - investing - financing),
    }


def voucher_audit(engine: Engine, tenant: str, query: dict) -> dict:
    start, end = query["from"], query["to"]
    with engine.begin() as conn:
        rows = repo.vouchers_between(conn, tenant, start, end)
        lines = _lines(conn, [r["id"] for r in rows])
        trial = rules.trial_balance(end, _balances_as_on(conn, tenant, end))
    findings = []

    def check(name, severity, description, matches, detail):
        found = [{"id": str(v["id"]), "voucherNo": v["voucherNo"],
                  "voucherDate": str(v["voucherDate"]), "voucherType": v["voucherType"],
                  "amount": round2(v["totalDebit"]), "detail": detail(v)}
                 for v in rows if matches(v)]
        if found:
            findings.append({"check": name, "severity": severity, "description": description,
                             "vouchers": found})

    def own(v):
        return lines.get(v["id"], [])

    def blank(value):
        return not (value or "").strip()

    def age(v):
        return rules.days_between(str(v["voucherDate"]), end)

    check("Entries parked in Suspense", "high",
          "Suspense is a question, not a resting place. Every rupee here is unclassified and will"
          " land somewhere arbitrary on the balance sheet.",
          lambda v: any(x["ledgerGroup"] == "Suspense" for x in own(v)),
          lambda v: "Touches the Suspense account")
    check("Posted but not verified", "medium",
          "Nobody other than the person who entered these has checked them.",
          lambda v: v["status"] == "Posted" and not v["verifiedAt"] and v["sourceType"] == "Manual",
          lambda v: "Awaiting a second pair of eyes")
    check("Drafts older than a week", "medium",
          "A draft affects no balance. An old one usually means a real transaction that never"
          " reached the books.",
          lambda v: v["status"] == "Draft" and age(v) > 7, lambda v: f"Drafted {age(v)} days ago")
    check("Posted without a narration", "low",
          "Legal in every sense and unreadable in a year. The entry says what moved but not why.",
          lambda v: v["status"] == "Posted" and blank(v["narration"])
          and all(blank(x["narration"]) for x in own(v)),
          lambda v: "No narration on the voucher or any line")
    check("Cancelled without a reason", "high",
          "A reversal nobody explained. These are what an auditor opens first.",
          lambda v: v["status"] == "Cancelled" and blank(v["cancelReason"]),
          lambda v: "Cancelled with no reason recorded")
    check("Verified by the person who entered them", "high",
          "Refused by the API today, so any of these predate that rule. The verified flag on them"
          " means nothing.",
          lambda v: v["verifiedByUserId"] and v["verifiedByUserId"] == v["createdByUserId"],
          lambda v: "Entered and verified by the same user")
    return {"from": start, "to": end, "voucherCount": len(rows),
            "trialBalanceDifference": trial["difference"],
            "trialBalanceIsBalanced": trial["isBalanced"], "findings": findings,
            "cleanChecks": not findings}


# Bank ----------------------------------------------------------------------

def import_bank_statement(engine: Engine, user: User, body: dict) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        ledger = _ledger_or_404(conn, tenant, body["ledgerAccountId"], "Bank ledger not found")
        if ledger["group"] != "Bank Accounts":
            raise bad_request(f"{ledger['name']} is not a bank account. Import a statement against"
                              " a ledger in the Bank Accounts group.")
        if not body.get("rows"):
            raise bad_request("The statement has no rows to import.")
        batch = str(uuid.uuid4())
        values = []
        for row in body["rows"]:
            withdrawal, deposit = round2(row.get("withdrawal")), round2(row.get("deposit"))
            if withdrawal > 0 and deposit > 0:
                raise bad_request(f"{row['description']}: a statement line is either a withdrawal"
                                  " or a deposit, never both.")
            balance = row.get("runningBalance")
            digest = "|".join((
                row["statementDate"], re.sub(r"\s+", " ", row["description"].strip().lower()),
                (row.get("referenceNo") or "").strip().lower(), f"{withdrawal:.2f}",
                f"{deposit:.2f}"))
            values.append({
                "tenant": tenant, "ledger": str(ledger["id"]), "date": row["statementDate"],
                "description": row["description"], "reference": row.get("referenceNo"),
                "withdrawal": withdrawal, "deposit": deposit,
                "balance": None if balance is None else round2(balance), "batch": batch,
                "user": user.id, "hash": hashlib.sha256(digest.encode()).hexdigest()[:64]})
        imported = sum(repo.insert_statement_line(conn, v) for v in values)
    return {"importBatchId": batch, "submitted": len(values), "imported": imported,
            "skippedAsDuplicate": len(values) - imported}


def _statement_lines(conn, tenant, query: dict) -> list[dict]:
    rows = repo.statement_lines(conn, tenant, query)
    return [{
        "id": str(r["id"]), "statementDate": str(r["statementDate"]),
        "description": r["description"], "referenceNo": r["referenceNo"],
        "withdrawal": round2(r["withdrawal"]), "deposit": round2(r["deposit"]),
        "runningBalance": _money_or_none(r["runningBalance"]), "matchStatus": r["matchStatus"],
        "matchedVoucherLineId": _text(r["matchedVoucherLineId"]),
        "ignoreReason": r["ignoreReason"], "updatedAt": stamp_utc(r["updatedAt"])} for r in rows]


def list_statement_lines(engine: Engine, tenant: str, query: dict) -> list[dict]:
    with engine.connect() as conn:
        return _statement_lines(conn, tenant, query)


def bank_reconciliation(engine: Engine, tenant: str, query: dict) -> dict:
    ledger_id = query["ledgerAccountId"]
    with engine.connect() as conn:
        statement = _statement(conn, tenant, ledger_id,
                               {"from": query["from"], "to": query["to"]})
        statement_lines = _statement_lines(conn, tenant, query)
        book = repo.book_lines(conn, tenant, ledger_id, query["from"], query["to"])
    reconcilable = [{
        "voucherLineId": str(x["id"]), "voucherNo": x["voucherNo"],
        "voucherDate": str(x["voucherDate"]), "narration": x["narration"],
        "instrumentNo": x["instrumentNo"], "debit": round2(x["debit"]),
        "credit": round2(x["credit"]), "clearedDate": _text(x["clearedDate"]),
        "matchStatus": x["matchStatus"]} for x in book]
    open_book = [x for x in reconcilable if x["matchStatus"] == "Unmatched"]
    open_statement = [x for x in statement_lines if x["matchStatus"] == "Unmatched"]
    uncleared = [x for x in reconcilable if not x["clearedDate"]]
    in_books = statement["closingNetDebit"]
    in_bank = statement_lines[-1]["runningBalance"] if statement_lines else None
    payments = round2(sum(x["credit"] for x in uncleared))
    receipts = round2(sum(x["debit"] for x in uncleared))
    reconciled = round2(in_books - payments + receipts)
    return {
        "ledger": statement["ledger"], "from": query["from"], "to": query["to"],
        "bookLines": reconcilable, "statementLines": statement_lines,
        "suggestions": rules.suggest_matches(open_statement, open_book),
        "summary": {
            "balanceAsPerBooks": round2(in_books),
            "balanceAsPerBank": _money_or_none(in_bank),
            "unclearedPayments": payments, "unclearedReceipts": receipts,
            "reconciledBalance": reconciled,
            "unmatchedStatementLines": len(open_statement),
            "unmatchedVoucherLines": len(open_book),
            "difference": None if in_bank is None else round2(reconciled - in_bank)},
    }


def _statement_line(conn, tenant, line_id):
    row = repo.statement_line(conn, tenant, line_id)
    if not row:
        raise not_found("Statement line not found")
    return row


def match_bank_line(engine: Engine, user: User, body: dict) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        line = _statement_line(conn, tenant, body["statementLineId"])
        if line["matchStatus"] == "Matched":
            raise conflict("That statement line is already matched. Unmatch it first if the pairing"
                           " was wrong.")
        voucher = repo.voucher_line(conn, tenant, body["voucherLineId"])
        if not voucher:
            raise not_found("Voucher line not found")
        if voucher["ledgerAccountId"] != line["ledgerAccountId"]:
            raise bad_request("That entry belongs to a different account and cannot settle this"
                              " statement line.")
        book = round2(num(voucher["credit"]) - num(voucher["debit"]))
        bank = round2(num(line["withdrawal"]) - num(line["deposit"]))
        if book != bank:
            raise bad_request(f"The entry is ₹{abs(book):.2f} and the statement line is"
                              f" ₹{abs(bank):.2f}. Post the difference before matching them.")
        repo.mark_statement_matched(
            conn, {"voucher": voucher["id"], "at": clock.now_local(), "user": user.id,
                   "id": line["id"]})
        repo.mark_voucher_line_matched(
            conn, {"cleared": body.get("clearedDate") or line["statementDate"],
                   "id": voucher["id"]})
    return {"matched": True, "statementLineId": str(line["id"])}


def unmatch_bank_line(engine: Engine, user: User, line_id: str) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        line = _statement_line(conn, tenant, line_id)
        if line["matchedVoucherLineId"]:
            repo.unmark_voucher_line(
                conn, {"id": line["matchedVoucherLineId"], "tenant": tenant})
        if (line["matchStatus"] != "Unmatched" or line["matchedVoucherLineId"]
                or line["matchedAt"] or line["matchedByUserId"]):
            repo.unmark_statement_line(conn, line_id)
    return {"unmatched": True, "statementLineId": line_id}


def ignore_bank_line(engine: Engine, user: User, line_id: str, reason: str) -> dict:
    if not (reason or "").strip():
        raise bad_request("Say why the line is being set aside. An unexplained exclusion is how a"
                          " reconciliation ties without being right.")
    with engine.begin() as conn:
        line = _statement_line(conn, user.tenant_id, line_id)
        if line["matchStatus"] == "Matched":
            raise conflict("That line is matched to an entry. Unmatch it before setting it aside.")
        repo.ignore_line(conn, {"reason": reason.strip(), "user": user.id,
                                "at": clock.now_local(), "id": line_id})
    return {"ignored": True, "statementLineId": line_id}
