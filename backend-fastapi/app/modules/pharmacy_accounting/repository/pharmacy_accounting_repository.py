"""All SQL for pharmacy accounting. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.pharmacy_accounting.entity.pharmacy_accounting_entity import LEDGER_SELECT, VOUCHER_SELECT


def rows(conn: Connection, sql: str, **params) -> list:
    return conn.execute(text(sql), params).mappings().all()


def one(conn: Connection, sql: str, **params):
    return conn.execute(text(sql), params).mappings().first()


# Chart of accounts ---------------------------------------------------------

def system_keys(conn: Connection, tenant: str) -> set:
    return set(conn.execute(
        text('SELECT "systemKey" FROM pharmacy_ledger_accounts WHERE "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'), {"tenant": tenant}).scalars())


def insert_system_ledger(conn: Connection, tenant: str, name: str, group: str, key: str,
                         notes: str) -> None:
    conn.execute(
        text('INSERT INTO pharmacy_ledger_accounts ("tenantId", name, "group",'
             ' "systemKey", "isSystem", "isActive", "openingBalance",'
             ' "openingBalanceType", notes) VALUES (:tenant, :name, :group, :key, true,'
             " true, 0, 'Dr', :notes) ON CONFLICT DO NOTHING"),
        {"tenant": tenant, "name": name, "group": group, "key": key, "notes": notes})


# Ledgers -------------------------------------------------------------------

def ledger_by_id(conn: Connection, tenant: str, ledger_id: str):
    return one(conn, f"{LEDGER_SELECT} AND l.id = :id", tenant=tenant, id=ledger_id)


def list_ledgers(conn: Connection, tenant: str, query: dict) -> list:
    where, params = "", {"tenant": tenant}
    if query.get("group"):
        where += ' AND l."group"::text = :group'
        params["group"] = query["group"]
    if not query.get("includeInactive"):
        where += ' AND l."isActive" = true'
    if query.get("partyOnly"):
        where += ' AND (l."supplierId" IS NOT NULL OR l."patientId" IS NOT NULL)'
    if (query.get("search") or "").strip():
        where += " AND (l.name ILIKE :term OR l.code ILIKE :term OR l.gstin ILIKE :term)"
        params["term"] = f"%{query['search'].strip()}%"
    return rows(conn, f'{LEDGER_SELECT}{where} ORDER BY l."group" ASC, l.name ASC', **params)


def ledger_branch(conn: Connection, ledger_id: str, tenant: str):
    return one(conn, 'SELECT "branchId" FROM pharmacy_ledger_accounts WHERE id = :id'
                     ' AND "tenantId" = :tenant AND "deletedAt" IS NULL',
               id=ledger_id, tenant=tenant)


def name_taken(conn: Connection, tenant: str, name: str, exclude) -> bool:
    sql = ('SELECT 1 FROM pharmacy_ledger_accounts WHERE "tenantId" = :tenant'
           ' AND LOWER(name) = LOWER(:name) AND "deletedAt" IS NULL')
    params = {"tenant": tenant, "name": name}
    if exclude:
        sql += " AND id != :exclude"
        params["exclude"] = exclude
    return bool(conn.execute(text(sql + " LIMIT 1"), params).first())


def insert_ledger(conn: Connection, values: dict):
    columns = ", ".join(f'"{k}"' for k in values)
    marks = ", ".join(f":{k}" for k in values)
    return conn.execute(
        text(f"INSERT INTO pharmacy_ledger_accounts ({columns}) VALUES ({marks}) RETURNING id"),
        values).scalar_one()


def update_ledger(conn: Connection, tenant: str, ledger_id: str, changed: dict) -> None:
    sets = ", ".join(f'"{k}" = :{k}' for k in changed)
    conn.execute(
        text(f'UPDATE pharmacy_ledger_accounts SET {sets}, "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {**changed, "id": ledger_id, "tenant": tenant})


def count_postings(conn: Connection, tenant: str, ledger_id: str) -> int:
    return conn.execute(
        text('SELECT count(*) FROM pharmacy_voucher_lines WHERE "tenantId" = :tenant'
             ' AND "ledgerAccountId" = :id AND "deletedAt" IS NULL'),
        {"tenant": tenant, "id": ledger_id}).scalar_one()


def soft_delete_ledger(conn: Connection, tenant: str, ledger_id: str) -> None:
    conn.execute(text('UPDATE pharmacy_ledger_accounts SET "deletedAt" = now(),'
                      ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :tenant'),
                 {"id": ledger_id, "tenant": tenant})


# Branch openings -----------------------------------------------------------

def branch_openings(conn: Connection, tenant: str, ledger_id: str) -> list:
    return rows(conn, 'SELECT o."branchId", b.name, o."openingBalance", o."openingBalanceType"'
                      ' FROM pharmacy_ledger_branch_openings o LEFT JOIN branches b'
                      ' ON b.id = o."branchId" AND b."deletedAt" IS NULL WHERE o."tenantId" ='
                      ' :tenant AND o."ledgerAccountId" = :id AND o."deletedAt" IS NULL',
                tenant=tenant, id=ledger_id)


def branch_exists(conn: Connection, branch_id: str, tenant: str):
    return one(conn, 'SELECT 1 FROM branches WHERE id = :id AND "tenantId" = :tenant'
                     ' AND "deletedAt" IS NULL', id=branch_id, tenant=tenant)


def branch_opening(conn: Connection, key: dict):
    return one(conn, 'SELECT id, "openingBalance", "openingBalanceType" FROM'
                     ' pharmacy_ledger_branch_openings WHERE "tenantId" = :tenant AND'
                     ' "ledgerAccountId" = :ledger AND "branchId" = :branch AND'
                     ' "deletedAt" IS NULL', **key)


def delete_branch_opening(conn: Connection, opening_id) -> None:
    conn.execute(text("DELETE FROM pharmacy_ledger_branch_openings WHERE id = :id"),
                 {"id": opening_id})


def insert_branch_opening(conn: Connection, values: dict) -> None:
    conn.execute(text('INSERT INTO pharmacy_ledger_branch_openings ("tenantId",'
                      ' "ledgerAccountId", "branchId", "openingBalance",'
                      ' "openingBalanceType") VALUES (:tenant, :ledger, :branch, :amount,'
                      ' :side)'), values)


def update_branch_opening(conn: Connection, opening_id, amount, side) -> None:
    conn.execute(text('UPDATE pharmacy_ledger_branch_openings SET "openingBalance" ='
                      ' :amount, "openingBalanceType" = :side, "updatedAt" = now()'
                      ' WHERE id = :id'),
                 {"amount": amount, "side": side, "id": opening_id})


def branch_openings_for(conn: Connection, tenant: str, branch_id: str) -> list:
    return rows(conn, 'SELECT "ledgerAccountId", "openingBalance", "openingBalanceType" FROM'
                      ' pharmacy_ledger_branch_openings WHERE "tenantId" = :tenant AND'
                      ' "branchId" = :branch AND "deletedAt" IS NULL',
                tenant=tenant, branch=branch_id)


def branches(conn: Connection, tenant: str) -> list:
    return rows(conn, 'SELECT id, code, name FROM branches WHERE "tenantId" = :tenant'
                      ' AND "deletedAt" IS NULL', tenant=tenant)


# Vouchers ------------------------------------------------------------------

def voucher_lines(conn: Connection, voucher_ids: list) -> list:
    return rows(
        conn,
        'SELECT l.*, l."matchStatus"::text AS "matchStatus", a.name AS "ledgerName",'
        ' a."group"::text AS "ledgerGroup" FROM pharmacy_voucher_lines l'
        ' LEFT JOIN pharmacy_ledger_accounts a ON a.id = l."ledgerAccountId"'
        ' AND a."deletedAt" IS NULL WHERE l."voucherId" = ANY(:ids) AND l."deletedAt" IS NULL'
        ' ORDER BY l."lineNo"', ids=voucher_ids)


def picked_voucher_ids(conn: Connection, tenant: str, query: dict, limit: int) -> list:
    where, params = "", {"tenant": tenant}
    for key, clause in (
            ("branchId", 'v."branchId" = :branchId'), ("from", 'v."voucherDate" >= :from'),
            ("to", 'v."voucherDate" <= :to'), ("voucherType", 'v."voucherType" = :voucherType'),
            ("status", "v.status = :status")):
        if query.get(key):
            where += f" AND {clause}"
            params[key] = query[key]
    if query.get("verified") is True:
        where += ' AND v."verifiedAt" IS NOT NULL'
    if query.get("verified") is False:
        where += ' AND v."verifiedAt" IS NULL'
    if query.get("ledgerAccountId"):
        where += (' AND EXISTS (SELECT 1 FROM pharmacy_voucher_lines f WHERE f."voucherId" = v.id'
                  ' AND f."ledgerAccountId" = :ledger AND f."deletedAt" IS NULL)')
        params["ledger"] = query["ledgerAccountId"]
    if (query.get("search") or "").strip():
        where += (' AND (v."voucherNo" ILIKE :term OR v.narration ILIKE :term'
                  ' OR v."referenceNo" ILIKE :term)')
        params["term"] = f"%{query['search'].strip()}%"
    params["limit"] = limit
    # TypeORM's `take` counts voucher-line pairs here, not vouchers: the line number is
    # part of the ordering, so it is part of the DISTINCT the limit applies to.
    return conn.execute(text(
        'SELECT v.id FROM pharmacy_vouchers v LEFT JOIN pharmacy_voucher_lines o'
        ' ON o."voucherId" = v.id AND o."deletedAt" IS NULL'
        f' WHERE v."tenantId" = :tenant AND v."deletedAt" IS NULL{where}'
        ' ORDER BY v."voucherDate" DESC, v."createdAt" DESC, o."lineNo" LIMIT :limit'),
        params).scalars().all()


def vouchers_by_ids(conn: Connection, tenant: str, ids: list) -> list:
    return rows(conn, f"{VOUCHER_SELECT} AND v.id = ANY(:ids)", tenant=tenant, ids=ids)


def voucher_row(conn: Connection, tenant: str, voucher_id: str, lock: bool = False):
    return one(conn, f"{VOUCHER_SELECT} AND v.id = :id{' FOR UPDATE' if lock else ''}",
               tenant=tenant, id=voucher_id)


def ledgers_by_ids(conn: Connection, tenant: str, ids: list) -> list:
    return rows(conn, 'SELECT id, "group"::text AS "group", name, "isActive" FROM'
                      ' pharmacy_ledger_accounts WHERE "tenantId" = :tenant AND id = ANY('
                      'CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', tenant=tenant, ids=ids)


def insert_line(conn: Connection, values: dict) -> None:
    conn.execute(
        text('INSERT INTO pharmacy_voucher_lines ("tenantId", "voucherId", "ledgerAccountId",'
             ' "lineNo", debit, credit, narration, "instrumentNo", "instrumentDate") VALUES'
             ' (:tenant, :voucher, :ledger, :no, :debit, :credit, :narration, :ino, :idate)'),
        values)


def mark_posted(conn: Connection, values: dict) -> None:
    conn.execute(text('UPDATE pharmacy_vouchers SET "voucherNo" = :no, status = \'Posted\','
                      ' "postedAt" = :at, "postedByUserId" = :user, "updatedAt" = now()'
                      " WHERE id = :id"), values)


def insert_voucher(conn: Connection, values: dict) -> str:
    return str(conn.execute(
        text('INSERT INTO pharmacy_vouchers ("tenantId", "branchId", "voucherType",'
             ' "voucherDate", "financialYear", status, narration, "referenceNo",'
             ' "referenceDate", instrument, "totalDebit", "totalCredit", "sourceType",'
             ' "createdByUserId") VALUES (:tenant, :branch, :type, :date, :year, \'Draft\','
             " :narration, :reference, :rdate, :instrument, :debit, :credit, 'Manual', :user)"
             " RETURNING id"), values).scalar_one())


def delete_lines(conn: Connection, voucher_id: str) -> None:
    conn.execute(text('DELETE FROM pharmacy_voucher_lines WHERE "voucherId" = :id'),
                 {"id": voucher_id})


def update_voucher(conn: Connection, voucher_id: str, changed: dict) -> None:
    sets = ", ".join(f'"{k}" = :{k}' for k in changed)
    conn.execute(text(f'UPDATE pharmacy_vouchers SET {sets}, "updatedAt" = now()'
                      " WHERE id = :id"), {**changed, "id": voucher_id})


def cancel_voucher(conn: Connection, values: dict) -> None:
    conn.execute(text('UPDATE pharmacy_vouchers SET status = \'Cancelled\', "cancelledAt" ='
                      ' :at, "cancelledByUserId" = :user, "cancelReason" = :reason,'
                      ' "updatedAt" = now() WHERE id = :id'), values)


def verify_voucher(conn: Connection, values: dict) -> None:
    conn.execute(text('UPDATE pharmacy_vouchers SET "verifiedAt" = :at, "verifiedByUserId" ='
                      ' :user, "verificationNotes" = :notes, "updatedAt" = now()'
                      " WHERE id = :id"), values)


# Books ---------------------------------------------------------------------

def movements(conn: Connection, tenant: str, start=None, end=None, ledger_id=None,
              branch_id=None) -> list:
    where, params = "", {"tenant": tenant}
    for value, key, clause in ((start, "start", 'v."voucherDate" >= :start'),
                               (end, "end", 'v."voucherDate" <= :end'),
                               (ledger_id, "ledger", 'l."ledgerAccountId" = :ledger'),
                               (branch_id, "branch", 'v."branchId" = :branch')):
        if value:
            where += f" AND {clause}"
            params[key] = value
    return rows(conn, 'SELECT l."ledgerAccountId" AS id, SUM(l.debit) AS debit,'
                      ' SUM(l.credit) AS credit FROM pharmacy_voucher_lines l'
                      ' JOIN pharmacy_vouchers v ON v.id = l."voucherId" AND v."deletedAt" IS NULL'
                      ' WHERE l."tenantId" = :tenant AND l."deletedAt" IS NULL'
                      f" AND v.status = 'Posted'{where} GROUP BY l.\"ledgerAccountId\"", **params)


def statement_postings(conn: Connection, tenant: str, ledger_id: str, start: str, end: str,
                       branch) -> list:
    params = {"tenant": tenant, "ledger": ledger_id, "start": start, "end": end}
    if branch:
        params["branch"] = branch
    return rows(
        conn,
        'SELECT l.debit, l.credit, l.narration, l."againstReference",'
        ' v.id AS voucher_id, v."voucherNo", v."voucherType"::text AS "voucherType",'
        ' v."voucherDate", v.narration AS voucher_narration, v."referenceNo"'
        ' FROM pharmacy_voucher_lines l JOIN pharmacy_vouchers v ON v.id = l."voucherId"'
        ' AND v."deletedAt" IS NULL WHERE l."tenantId" = :tenant AND l."deletedAt" IS NULL'
        " AND l.\"ledgerAccountId\" = :ledger AND v.status = 'Posted'"
        ' AND v."voucherDate" BETWEEN :start AND :end'
        + (' AND v."branchId" = :branch' if branch else "")
        + ' ORDER BY v."voucherDate", v."createdAt", l."lineNo"', **params)


def cash_bank_ledger_ids(conn: Connection, tenant: str) -> list:
    return conn.execute(
        text('SELECT id FROM pharmacy_ledger_accounts WHERE "tenantId" = :tenant AND'
             ' "deletedAt" IS NULL AND "group"::text IN (\'Cash-in-Hand\', \'Bank Accounts\')'
             ' ORDER BY "group", name'), {"tenant": tenant}).scalars().all()


def accounts(conn: Connection, tenant: str) -> list:
    return rows(conn, 'SELECT *, "group"::text AS "group" FROM pharmacy_ledger_accounts'
                      ' WHERE "tenantId" = :tenant AND "deletedAt" IS NULL ORDER BY name',
                tenant=tenant)


def ledger_names_in_group(conn: Connection, tenant: str, group: str) -> list:
    return rows(
        conn, 'SELECT id, name FROM pharmacy_ledger_accounts WHERE "tenantId" = :tenant AND'
              ' "group"::text = :group AND "deletedAt" IS NULL', tenant=tenant, group=group)


def outstanding_lines(conn: Connection, tenant: str, ids: list, as_on: str, branch_id) -> list:
    params = {"tenant": tenant, "ids": ids, "asOn": as_on}
    if branch_id:
        params["branch"] = branch_id
    return rows(
        conn,
        'SELECT l."ledgerAccountId", l."voucherId", l.debit, l.credit, l."againstReference",'
        ' l."againstDueDate", v."voucherNo", v."voucherDate" FROM pharmacy_voucher_lines l'
        ' JOIN pharmacy_vouchers v ON v.id = l."voucherId" AND v."deletedAt" IS NULL'
        ' WHERE l."tenantId" = :tenant AND l."deletedAt" IS NULL AND l."ledgerAccountId" ='
        " ANY(:ids) AND v.status = 'Posted' AND v.\"voucherDate\" <= :asOn"
        + (' AND v."branchId" = :branch' if branch_id else "")
        + ' ORDER BY l."createdAt", l."lineNo"', **params)


def stock_batches(conn: Connection, tenant: str) -> list:
    return rows(
        conn,
        'SELECT b."medicineId", b."stockQty", b."purchasePrice" FROM pharmacy_medicine_batches b'
        ' JOIN pharmacy_medicines m ON m.id = b."medicineId" AND m."deletedAt" IS NULL'
        ' WHERE b."tenantId" = :tenant AND b."deletedAt" IS NULL'
        " AND b.status::text != 'WrittenOff'", tenant=tenant)


def vouchers_between(conn: Connection, tenant: str, start: str, end: str) -> list:
    return rows(conn, f'{VOUCHER_SELECT} AND v."voucherDate" BETWEEN :start AND :end'
                      ' ORDER BY v."voucherDate" DESC, v."createdAt"',
                tenant=tenant, start=start, end=end)


# Bank ----------------------------------------------------------------------

def insert_statement_line(conn: Connection, values: dict) -> int:
    return conn.execute(
        text('INSERT INTO pharmacy_bank_statement_lines ("tenantId", "ledgerAccountId",'
             ' "statementDate", description, "referenceNo", withdrawal, deposit,'
             ' "runningBalance", "importBatchId", "importedByUserId", "dedupeHash") VALUES'
             ' (:tenant, :ledger, :date, :description, :reference, :withdrawal, :deposit,'
             ' :balance, :batch, :user, :hash) ON CONFLICT DO NOTHING'), values).rowcount


def statement_lines(conn: Connection, tenant: str, query: dict) -> list:
    where, params = "", {"tenant": tenant, "ledger": query["ledgerAccountId"]}
    for key, clause in (("from", '"statementDate" >= :from'), ("to", '"statementDate" <= :to'),
                        ("matchStatus", '"matchStatus"::text = :matchStatus')):
        if query.get(key):
            where += f" AND {clause}"
            params[key] = query[key]
    return rows(conn, 'SELECT *, "matchStatus"::text AS "matchStatus" FROM'
                      ' pharmacy_bank_statement_lines WHERE "tenantId" = :tenant AND'
                      ' "ledgerAccountId" = :ledger AND "deletedAt" IS NULL'
                      f'{where} ORDER BY "statementDate", "createdAt"', **params)


def book_lines(conn: Connection, tenant: str, ledger_id: str, start: str, end: str) -> list:
    return rows(
        conn,
        'SELECT l.id, l.debit, l.credit, l.narration, l."instrumentNo", l."clearedDate",'
        ' l."matchStatus"::text AS "matchStatus", v."voucherNo", v."voucherDate" FROM'
        ' pharmacy_voucher_lines l JOIN pharmacy_vouchers v ON v.id = l."voucherId" AND'
        ' v."deletedAt" IS NULL WHERE l."tenantId" = :tenant AND l."deletedAt" IS NULL AND'
        " l.\"ledgerAccountId\" = :ledger AND v.status = 'Posted' AND v.\"voucherDate\""
        ' BETWEEN :start AND :end ORDER BY l."createdAt", l."lineNo"',
        tenant=tenant, ledger=ledger_id, start=start, end=end)


def statement_line(conn: Connection, tenant: str, line_id: str):
    return one(conn, 'SELECT *, "matchStatus"::text AS "matchStatus" FROM'
                     ' pharmacy_bank_statement_lines WHERE id = :id AND "tenantId" = :tenant'
                     ' AND "deletedAt" IS NULL', id=line_id, tenant=tenant)


def voucher_line(conn: Connection, tenant: str, line_id: str):
    return one(conn, 'SELECT * FROM pharmacy_voucher_lines WHERE id = :id AND "tenantId" ='
                     ' :tenant AND "deletedAt" IS NULL', id=line_id, tenant=tenant)


def mark_statement_matched(conn: Connection, values: dict) -> None:
    conn.execute(text('UPDATE pharmacy_bank_statement_lines SET "matchStatus" = \'Matched\','
                      ' "matchedVoucherLineId" = :voucher, "matchedAt" = :at,'
                      ' "matchedByUserId" = :user, "ignoreReason" = NULL, "updatedAt" = now()'
                      " WHERE id = :id"), values)


def mark_voucher_line_matched(conn: Connection, values: dict) -> None:
    conn.execute(text('UPDATE pharmacy_voucher_lines SET "matchStatus" = \'Matched\','
                      ' "clearedDate" = :cleared, "updatedAt" = now() WHERE id = :id'), values)


def unmark_voucher_line(conn: Connection, values: dict) -> None:
    conn.execute(text('UPDATE pharmacy_voucher_lines SET "matchStatus" = \'Unmatched\','
                      ' "clearedDate" = NULL, "updatedAt" = now() WHERE id = :id AND'
                      ' "tenantId" = :tenant'), values)


def unmark_statement_line(conn: Connection, line_id: str) -> None:
    conn.execute(text('UPDATE pharmacy_bank_statement_lines SET "matchStatus" ='
                      ' \'Unmatched\', "matchedVoucherLineId" = NULL, "matchedAt" = NULL,'
                      ' "matchedByUserId" = NULL, "updatedAt" = now() WHERE id = :id'),
                 {"id": line_id})


def ignore_line(conn: Connection, values: dict) -> None:
    conn.execute(text('UPDATE pharmacy_bank_statement_lines SET "matchStatus" = \'Ignored\','
                      ' "ignoreReason" = :reason, "matchedByUserId" = :user, "matchedAt" = :at,'
                      ' "updatedAt" = now() WHERE id = :id'), values)
