"""Pharmacy accounting controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_http import ok, query_dto, read_body
from app.core.nest_rules import params_dto
from app.core.pharmacy_values import utc_today
from app.modules.pharmacy_accounting.service import pharmacy_accounting_service as service
from app.modules.pharmacy_accounting.service import pharmacy_accounting_rules_service as rules
from app.modules.pharmacy_accounting.dto.pharmacy_accounting_dto import (
    RANGE,
    BRANCH_RANGE,
    DAY_BOOK,
    ENTRY_BOOK,
    STATEMENT,
    RECONCILIATION,
    AS_ON,
    LEDGER_LIST,
    LEDGER,
    VOUCHER,
    VOUCHER_UPDATE,
    CANCEL,
    VERIFY,
    VOUCHER_LIST,
    OUTSTANDING,
    FINAL,
    IMPORT,
    STATEMENT_LIST,
    MATCH,
    IGNORE,
    OPENING,
    LEDGER_CASTS,
)

READ = require_permission("tenant:pharmacy.accounting:read")
PAY = require_permission("tenant:pharmacy.billing:payment")

router = APIRouter(prefix="/api/v1/pharmacy/accounting", tags=["tenant-pharmacy-accounting"])


def _id(value: str) -> str:
    params_dto(id=value)
    return value


def _engine(request: Request):
    return request.app.state.engine


@router.get("/account-groups")
def account_groups(request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    return ok(service.account_groups(), "Account groups retrieved")


@router.get("/ledgers")
def list_ledgers(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, LEDGER_LIST, boolean="includeInactive partyOnly")
    return ok(service.list_ledgers(_engine(request), user.tenant_id, query), "Ledgers retrieved")


@router.get("/ledgers/{ledger_id}")
def get_ledger(ledger_id: str, request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    return ok(service.get_ledger(_engine(request), user, _id(ledger_id)), "Ledger retrieved")


@router.post("/ledgers", status_code=201)
async def create_ledger(request: Request, user: User = Depends(PAY)):
    body = await read_body(request, LEDGER, **LEDGER_CASTS)
    data = await run_in_threadpool(service.create_ledger, _engine(request), user, body)
    return ok(data, "Ledger created")


@router.patch("/ledgers/{ledger_id}")
async def update_ledger(ledger_id: str, request: Request, user: User = Depends(PAY)):
    body = await read_body(request, LEDGER, **LEDGER_CASTS)
    data = await run_in_threadpool(service.update_ledger, _engine(request), user,
                                   _id(ledger_id), body)
    return ok(data, "Ledger updated")


@router.get("/ledgers/{ledger_id}/branch-openings")
def branch_openings(ledger_id: str, request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    data = service.list_branch_openings(_engine(request), user, _id(ledger_id))
    return ok(data, "Branch openings retrieved")


@router.put("/ledgers/{ledger_id}/branch-openings/{branch_id}")
async def set_branch_opening(ledger_id: str, branch_id: str, request: Request,
                             user: User = Depends(PAY)):
    body = await read_body(request, OPENING, number="openingBalance")
    params_dto(id=ledger_id, branchId=branch_id)
    await run_in_threadpool(service.check_branch_write, _engine(request), user, branch_id)
    data = await run_in_threadpool(service.set_branch_opening, _engine(request), user,
                                   ledger_id, branch_id, body)
    return ok(data, "Branch opening saved")


@router.delete("/ledgers/{ledger_id}")
def delete_ledger(ledger_id: str, request: Request, user: User = Depends(PAY)):
    return ok(service.delete_ledger(_engine(request), user, _id(ledger_id)), "Ledger deleted")


@router.get("/vouchers")
def list_vouchers(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, VOUCHER_LIST, boolean="verified", number="limit")
    return ok(service.list_vouchers(_engine(request), user.tenant_id, query),
              "Vouchers retrieved")


@router.get("/vouchers/{voucher_id}")
def get_voucher(voucher_id: str, request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    return ok(service.get_voucher(_engine(request), user, _id(voucher_id)), "Voucher retrieved")


@router.post("/vouchers", status_code=201)
async def create_voucher(request: Request, user: User = Depends(PAY)):
    body = await read_body(request, VOUCHER, boolean="post",
                           nested={"lines": {"number": "debit credit"}})
    data = await run_in_threadpool(service.create_voucher, _engine(request), user, body)
    return ok(data, "Voucher posted" if body.get("post") else "Voucher saved as draft")


@router.patch("/vouchers/{voucher_id}")
async def update_voucher(voucher_id: str, request: Request, user: User = Depends(PAY)):
    body = await read_body(request, VOUCHER_UPDATE,
                           nested={"lines": {"number": "debit credit"}})
    data = await run_in_threadpool(service.update_voucher, _engine(request), user,
                                   _id(voucher_id), body)
    return ok(data, "Voucher updated")


@router.post("/vouchers/{voucher_id}/post", status_code=201)
def post_voucher(voucher_id: str, request: Request, user: User = Depends(PAY)):
    return ok(service.post_voucher(_engine(request), user, _id(voucher_id)), "Voucher posted")


@router.post("/vouchers/{voucher_id}/cancel", status_code=201)
async def cancel_voucher(voucher_id: str, request: Request, user: User = Depends(PAY)):
    body = await read_body(request, CANCEL)
    data = await run_in_threadpool(service.cancel_voucher, _engine(request), user,
                                   _id(voucher_id), body["reason"])
    return ok(data, "Voucher cancelled")


@router.post("/vouchers/{voucher_id}/verify", status_code=201)
async def verify_voucher(voucher_id: str, request: Request, user: User = Depends(PAY)):
    body = await read_body(request, VERIFY)
    data = await run_in_threadpool(service.verify_voucher, _engine(request), user,
                                   _id(voucher_id), body.get("notes"))
    return ok(data, "Voucher verified")


@router.get("/voucher-audit")
def voucher_audit(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, RANGE)
    return ok(service.voucher_audit(_engine(request), user.tenant_id, query),
              "Voucher audit built")


@router.get("/books/day-book")
def day_book(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, DAY_BOOK)
    return ok(service.day_book(_engine(request), user.tenant_id, query), "Day book built")


@router.get("/books/entry-book")
def entry_book(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, ENTRY_BOOK)
    return ok(service.entry_book(_engine(request), user.tenant_id, query), "Entry book built")


@router.get("/books/ledger-statement")
def ledger_statement(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, STATEMENT)
    return ok(service.ledger_statement(_engine(request), user.tenant_id, query),
              "Ledger statement built")


@router.get("/books/cash-bank")
def cash_bank(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, BRANCH_RANGE)
    return ok(service.cash_bank_book(_engine(request), user.tenant_id, query),
              "Cash and bank book built")


@router.get("/books/duties-and-taxes")
def duties_and_taxes(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, BRANCH_RANGE)
    return ok(service.duties_and_taxes(_engine(request), user.tenant_id, query),
              "Duties and taxes built")


@router.get("/books/outstandings")
def outstandings(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, OUTSTANDING)
    data = service.outstandings(_engine(request), user.tenant_id, query["side"],
                                query.get("asOn") or utc_today(), query.get("branchId"))
    return ok(data, "Outstandings built")


@router.get("/final/trial-balance")
def trial_balance(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, AS_ON, boolean="includeZeroBalances")
    data = service.trial_balance(_engine(request), user.tenant_id, query.get("asOn") or utc_today(),
                                 query.get("from"), query.get("includeZeroBalances"))
    return ok(data, "Trial balance built")


@router.get("/final/group-summary")
def group_summary(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, AS_ON, boolean="includeZeroBalances")
    data = service.group_summary(_engine(request), user.tenant_id, query.get("asOn") or utc_today())
    return ok(data, "Group summary built")


@router.get("/final/accounts")
def final_accounts(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, FINAL)
    return ok(service.final_accounts(_engine(request), user.tenant_id, query),
              "Final accounts built")


@router.get("/final/ratios")
def ratios(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, FINAL)
    return ok(service.ratio_analysis(_engine(request), user.tenant_id, query),
              "Ratio analysis built")


@router.get("/final/cash-flow")
def cash_flow(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, FINAL)
    return ok(service.cash_flow(_engine(request), user.tenant_id, query), "Cash flow built")


@router.get("/final/financial-year")
def financial_year(request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    values = request.query_params.getlist("date")
    if len(values) > 1:
        raise ValueError("Invalid date")  # an array reaches financialYearOf: a 500
    value = values[0] if values else utc_today()
    return ok({"date": value, "financialYear": rules.financial_year_of(value)},
              "Financial year resolved")


@router.post("/bank/import", status_code=201)
async def import_statement(request: Request, user: User = Depends(PAY)):
    body = await read_body(request, IMPORT,
                           nested={"rows": {"number": "withdrawal deposit runningBalance"}})
    data = await run_in_threadpool(service.import_bank_statement, _engine(request), user, body)
    return ok(data, "Bank statement imported")


@router.get("/bank/statement-lines")
def statement_lines(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, STATEMENT_LIST)
    return ok(service.list_statement_lines(_engine(request), user.tenant_id, query),
              "Statement lines retrieved")


@router.get("/bank/reconciliation")
def reconciliation(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, RECONCILIATION)
    return ok(service.bank_reconciliation(_engine(request), user.tenant_id, query),
              "Reconciliation built")


@router.post("/bank/match", status_code=201)
async def match(request: Request, user: User = Depends(PAY)):
    body = await read_body(request, MATCH)
    data = await run_in_threadpool(service.match_bank_line, _engine(request), user, body)
    return ok(data, "Statement line matched")


@router.post("/bank/statement-lines/{line_id}/unmatch", status_code=201)
def unmatch(line_id: str, request: Request, user: User = Depends(PAY)):
    data = service.unmatch_bank_line(_engine(request), user, _id(line_id))
    return ok(data, "Statement line unmatched")


@router.post("/bank/statement-lines/{line_id}/ignore", status_code=201)
async def ignore(line_id: str, request: Request, user: User = Depends(PAY)):
    body = await read_body(request, IGNORE)
    data = await run_in_threadpool(service.ignore_bank_line, _engine(request), user,
                                   _id(line_id), body["reason"])
    return ok(data, "Statement line ignored")
