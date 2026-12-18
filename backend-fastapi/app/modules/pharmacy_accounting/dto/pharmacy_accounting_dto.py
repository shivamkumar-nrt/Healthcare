"""Request validation schemas for pharmacy accounting."""

from app.core import dto
from app.core.dto import Field
from app.core.pharmacy_http import choice, date_field, flag, list_of, money, text_field, uuid_field
from app.modules.pharmacy_accounting.entity.pharmacy_accounting_entity import GROUPS, INSTRUMENTS, STATUSES, VOUCHER_TYPES

ACCOUNT_GROUPS = tuple(g[0] for g in GROUPS)
TYPES = tuple(VOUCHER_TYPES)
SIDES = ("Dr", "Cr")


def _enum(key, values, optional=False):
    return Field(*dto.enum_of(key, values), optional=optional)


RANGE = {"from": date_field("from"), "to": date_field("to")}
BRANCH = {"branchId": uuid_field("branchId", True)}
BRANCH_RANGE = {**BRANCH, **RANGE}
INHERITED = {**RANGE, **BRANCH}  # class-validator reports a grandparent before the parent
DAY_BOOK = {"voucherType": _enum("voucherType", TYPES, True), **INHERITED}
ENTRY_BOOK = {"voucherType": _enum("voucherType", TYPES), **INHERITED}
STATEMENT = {"ledgerAccountId": uuid_field("ledgerAccountId"), **INHERITED}
RECONCILIATION = {"ledgerAccountId": uuid_field("ledgerAccountId"), **RANGE}
AS_ON = {"asOn": date_field("asOn", True), "from": date_field("from", True),
         "includeZeroBalances": flag("includeZeroBalances")}
LEDGER_LIST = {
    "group": _enum("group", ACCOUNT_GROUPS, True), "search": text_field("search", 120),
    "includeInactive": flag("includeInactive"), "partyOnly": flag("partyOnly"),
}
LEDGER = {
    "name": text_field("name", 180, False), "code": text_field("code", 40),
    "group": _enum("group", ACCOUNT_GROUPS),
    "openingBalance": money("openingBalance"),
    "openingBalanceType": choice("openingBalanceType", SIDES, True),
    "openingAsOn": date_field("openingAsOn", True),
    "supplierId": uuid_field("supplierId", True), "patientId": uuid_field("patientId", True),
    "gstin": text_field("gstin", 20), "pan": text_field("pan", 12),
    "address": text_field("address", 500), "state": text_field("state", 80),
    "stateCode": text_field("stateCode", 2), "phone": text_field("phone", 20),
    "email": text_field("email", 160), "bankIfsc": text_field("bankIfsc", 20),
    "bankAccountNumber": text_field("bankAccountNumber", 34),
    "creditLimitAmount": money("creditLimitAmount"),
    "creditDays": Field(*dto.number("creditDays", 0, decimals=None), optional=True),
    "budgetAmount": money("budgetAmount"),
    "budgetPeriod": choice("budgetPeriod", ("Monthly", "Quarterly", "Yearly"), True),
    "isActive": flag("isActive"), "notes": text_field("notes", 1000),
}
LINE = {"ledgerAccountId": uuid_field("ledgerAccountId"), "debit": money("debit"),
        "credit": money("credit"), "narration": text_field("narration", 500)}
_COMMON = {
    "narration": text_field("narration", 1000), "referenceNo": text_field("referenceNo", 60),
    "referenceDate": date_field("referenceDate", True),
    "instrument": _enum("instrument", INSTRUMENTS, True),
}
VOUCHER = {
    "voucherType": _enum("voucherType", TYPES), "voucherDate": date_field("voucherDate"),
    "lines": list_of("lines", LINE, minimum=2), **_COMMON,
    "branchId": uuid_field("branchId", True), "post": flag("post"),
}
VOUCHER_UPDATE = {"voucherDate": date_field("voucherDate", True),
                  "lines": list_of("lines", LINE, minimum=2, optional=True), **_COMMON}
CANCEL = {"reason": text_field("reason", 500, False)}
VERIFY = {"notes": text_field("notes", 500)}
VOUCHER_LIST = {
    "from": date_field("from", True), "to": date_field("to", True),
    "voucherType": _enum("voucherType", TYPES, True), "status": _enum("status", STATUSES, True),
    "ledgerAccountId": uuid_field("ledgerAccountId", True), "search": text_field("search", 120),
    "verified": flag("verified"),
    "limit": Field(*dto.number("limit", 1, decimals=None), optional=True),
    "branchId": uuid_field("branchId", True),
}
OUTSTANDING = {"side": choice("side", ("debtors", "creditors")),
               "asOn": date_field("asOn", True), "branchId": uuid_field("branchId", True)}
FINAL = {"financialYear": text_field("financialYear", 9), "from": date_field("from", True),
         "to": date_field("to", True)}
ROW = {
    "statementDate": date_field("statementDate"),
    "description": text_field("description", 500, False),
    "referenceNo": text_field("referenceNo", 60), "withdrawal": money("withdrawal"),
    "deposit": money("deposit"),
    "runningBalance": Field(*dto.number("runningBalance", 0)[1:], optional=True),  # no @Min
}
IMPORT = {"ledgerAccountId": uuid_field("ledgerAccountId"),
          "rows": list_of("rows", ROW, minimum=1)}
STATEMENT_LIST = {
    "ledgerAccountId": uuid_field("ledgerAccountId"), "from": date_field("from", True),
    "to": date_field("to", True),
    "matchStatus": choice("matchStatus", ("Unmatched", "Matched", "Ignored"), True),
}
MATCH = {"statementLineId": uuid_field("statementLineId"),
         "voucherLineId": uuid_field("voucherLineId"),
         "clearedDate": date_field("clearedDate", True)}
IGNORE = {"reason": text_field("reason", 500, False)}
OPENING = {"openingBalance": money("openingBalance", False),
           "openingBalanceType": choice("openingBalanceType", SIDES)}

LEDGER_CASTS = {"boolean": "isActive",
                "number": "openingBalance creditLimitAmount creditDays budgetAmount"}
