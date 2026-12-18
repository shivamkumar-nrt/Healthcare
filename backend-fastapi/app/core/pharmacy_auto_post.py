"""TenantPharmacyAutoPostingService: the vouchers operational documents imply.

Every hook runs in the caller's transaction. A voucher is keyed by its source document and
event, so a second call posts nothing; a book that cannot be posted to is skipped.
"""

import logging
from datetime import UTC, datetime

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one, find, insert
from app.core.pharmacy_values import next_code, round2
from app.modules.pharmacy_accounting.entity.pharmacy_accounting_entity import SYSTEM_LEDGERS, VOUCHER_TYPES
from app.modules.pharmacy_accounting.service.pharmacy_accounting_rules_service import financial_year_of, type_shape_fault
from app.modules.pharmacy_accounting.service.pharmacy_accounting_service import _branch_tag

logger = logging.getLogger("klinivate")

PARTY = "PARTY"
VOUCHERS = "pharmacy_vouchers"

SYSTEM_KEYS = (
    "CASH", "BANK", "CARD_SETTLEMENT", "CARD_CLEARING", "UPI_CLEARING", "CASH_VARIANCE",
    "PAYMENT_GATEWAY", "COUNTER_CUSTOMER", "PATIENT_ADVANCE", "SALES", "SALES_RETURN",
    "PURCHASE", "PURCHASE_RETURN", "CGST_OUTPUT", "SGST_OUTPUT", "IGST_OUTPUT", "CESS_OUTPUT",
    "CGST_INPUT", "SGST_INPUT", "IGST_INPUT", "CESS_INPUT", "DELIVERY_INCOME", "FREIGHT_INWARD",
    "PURCHASE_CHARGES", "ROUND_OFF", "STOCK_WRITE_OFF", "SUSPENSE")
_SYSTEM_GROUP = {key: group for key, _, group, _ in SYSTEM_LEDGERS}


class Skip(Exception):
    """A skip, not a failure."""


def utc_day(value: datetime) -> str:
    """toISOString().slice(0, 10) of a local timestamp."""
    return value.astimezone(UTC).date().isoformat()


def _day(value) -> str:
    """isoDate of a `date` column or a UTC-written createdAt / updatedAt."""
    return str(value)[:10]


def _today() -> str:
    return datetime.now(UTC).date().isoformat()


# ------------------------------------------------------------------ the chart

def ensure_system_ledgers(conn: Connection, tenant_id: str) -> None:
    """A name somebody already typed is retried once under a suffix."""
    for suffix in ("", " (system)"):
        present = {r["systemKey"] for r in _system_rows(conn, tenant_id)}
        missing = [x for x in SYSTEM_LEDGERS if x[0] not in present]
        if not missing:
            return
        for key, name, group, description in missing:
            conn.exec_driver_sql(
                'INSERT INTO pharmacy_ledger_accounts ("tenantId", name, "group", "systemKey",'
                ' "isSystem", "isActive", "openingBalance", "openingBalanceType", notes)'
                " VALUES (%s, %s, %s, %s, true, true, 0, 'Dr', %s) ON CONFLICT DO NOTHING",
                (tenant_id, name + suffix, group, key, description))


def _system_rows(conn: Connection, tenant_id: str) -> list[dict]:
    return fetch_all(conn, 'SELECT id, "systemKey", "group"::text AS "group"'
                           ' FROM pharmacy_ledger_accounts WHERE "tenantId" = :t'
                           ' AND "systemKey" IS NOT NULL AND "deletedAt" IS NULL', t=tenant_id)


def chart(conn: Connection, tenant_id: str) -> dict:
    """systemKey to ledger id and group, building the chart when it is incomplete."""
    rows = _system_rows(conn, tenant_id)
    present = {r["systemKey"] for r in rows}
    if any(x[0] not in present for x in SYSTEM_LEDGERS):
        ensure_system_ledgers(conn, tenant_id)
        rows = _system_rows(conn, tenant_id)
    books = {r["systemKey"]: {"id": str(r["id"]), "group": r["group"]} for r in rows}
    missing = [k for k in SYSTEM_KEYS if k not in books]
    if missing:
        raise Skip(f"chart_incomplete:{','.join(missing)}")
    return books


# ------------------------------------------------------------------ drafts

def net_lines(entries: list[tuple]) -> list[dict]:
    """(ledger, signed amount[, againstReference[, dueDate]]) into two-column lines;
    positive is a debit."""
    merged: dict = {}
    for ledger, net, *rest in entries:
        reference = rest[0] if rest else None
        row = merged.setdefault((ledger, reference or ""), {
            "ledger": ledger, "net": 0.0, "againstReference": reference,
            "againstDueDate": rest[1] if len(rest) > 1 else None})
        row["net"] = round2(row["net"] + round2(net))
    lines, residual = [], 0.0
    for row in merged.values():
        if row["net"] == 0:
            continue
        residual = round2(residual + row["net"])
        lines.append({"ledger": row["ledger"], "debit": max(row["net"], 0),
                      "credit": max(-row["net"], 0), "againstReference": row["againstReference"],
                      "againstDueDate": row["againstDueDate"]})
    if residual != 0 and lines:
        lines.append({"ledger": "SUSPENSE", "debit": max(-residual, 0), "credit": max(residual, 0),
                      "narration": "Difference between the document total and its parts — reclassify."})
    return lines


def _line(ledger: str, debit: float, credit: float, reference=None, due=None) -> dict:
    return {"ledger": ledger, "debit": debit, "credit": credit, "againstReference": reference,
            "againstDueDate": due}


def pick_type(preferred, lines: list[dict], books: dict, party_group: str,
              extra: dict | None = None) -> str:
    """The first preferred type whose shape the lines fit, else Journal."""
    def group(ledger):
        if ledger == PARTY:
            return party_group
        if extra and ledger in extra:
            return extra[ledger]
        return books[ledger]["group"] if ledger in books else _SYSTEM_GROUP.get(ledger, "Suspense")

    shaped = [{"debit": x["debit"], "credit": x["credit"], "group": group(x["ledger"])}
              for x in lines]
    for kind in (preferred,) if isinstance(preferred, str) else preferred:
        if type_shape_fault(kind, shaped) is None:
            return kind
    return "Journal"


def _tender_ledger(method) -> str:
    return {"cash": "CASH", "card": "CARD_CLEARING", "upi": "UPI_CLEARING"}.get(
        (method or "").strip().lower(), "PAYMENT_GATEWAY")


def _instrument(method) -> str | None:
    return {"cash": "Cash", "card": "Card", "upi": "UPI", "cheque": "Cheque", "neft": "NEFT",
            "rtgs": "RTGS", "adjustment": "Adjustment"}.get((method or "").strip().lower())


# ------------------------------------------------------------------ writing

def supplier_party(conn: Connection, tenant_id: str, supplier_id) -> dict:
    sql = ('SELECT id, "group"::text AS "group" FROM pharmacy_ledger_accounts'
           ' WHERE "tenantId" = :t AND "supplierId" = :s AND "deletedAt" IS NULL LIMIT 1')
    found = fetch_one(conn, sql, t=tenant_id, s=supplier_id)
    if found:
        return {"id": str(found["id"]), "group": found["group"]}
    supplier = find(conn, "pharmacy_suppliers", tenant_id, supplier_id)
    if not supplier:
        raise Skip("supplier_missing")
    suffix = supplier["code"] or str(supplier["id"])[:8]
    for name in (supplier["name"], f"{supplier['name']} ({suffix})"):
        conn.exec_driver_sql(
            'INSERT INTO pharmacy_ledger_accounts ("tenantId", name, "group", "supplierId", gstin,'
            ' "creditDays", "isSystem", "isActive", "openingBalance", "openingBalanceType", notes)'
            " VALUES (%s, %s, 'Sundry Creditors', %s, %s, %s, false, true, 0, 'Cr',"
            " 'Created by auto-posting.') ON CONFLICT DO NOTHING",
            (tenant_id, name[:180], str(supplier_id), supplier["gstin"], supplier["creditDays"]))
        found = fetch_one(conn, sql, t=tenant_id, s=supplier_id)
        if found:
            return {"id": str(found["id"]), "group": found["group"]}
    raise Skip("supplier_ledger_name_taken")


def write_voucher(conn: Connection, tenant_id: str, books: dict, *, branch_id, author: str,
                  actor: str | None, source_type: str, source_id, event: str, voucher_type: str,
                  voucher_date: str, narration: str, lines: list[dict], reference: str | None,
                  instrument: str | None = None, party: dict | None = None) -> int:
    """1 when written, 0 when the event was already in the books."""
    if fetch_one(conn, f'SELECT 1 AS x FROM {VOUCHERS} WHERE "tenantId" = :t'
                       ' AND "sourceType"::text = :st AND "sourceId" = :si AND "sourceEvent" = :e'
                       ' AND "deletedAt" IS NULL LIMIT 1',
                 t=tenant_id, st=source_type, si=source_id, e=event):
        return 0

    def resolve(ledger):
        if ledger == PARTY:
            if not party:
                raise Skip("party_missing")
            return party["id"]
        if ledger.startswith("ID:"):
            return ledger[3:]
        if ledger not in books:
            raise Skip(f"ledger_missing:{ledger}")
        return books[ledger]["id"]

    ledgers = [resolve(x["ledger"]) for x in lines]
    if not branch_id:
        branches = fetch_all(conn, 'SELECT id FROM branches WHERE "tenantId" = :t'
                                   ' AND "deletedAt" IS NULL LIMIT 2', t=tenant_id)
        branch_id = str(branches[0]["id"]) if len(branches) == 1 else None
    else:
        branch_id = str(branch_id)
    year = financial_year_of(voucher_date)
    _, prefix, scope = VOUCHER_TYPES[voucher_type]
    serial = str(next_code(conn, tenant_id, scope, branch_id, year)).rjust(5, "0")
    tag = _branch_tag(conn, tenant_id, branch_id)
    voucher = insert(conn, VOUCHERS, {
        "tenantId": tenant_id, "branchId": branch_id, "voucherType": voucher_type,
        "voucherNo": "/".join(p for p in (prefix, tag, year, serial) if p),
        "voucherDate": voucher_date, "financialYear": year, "status": "Posted",
        "narration": narration, "referenceNo": reference[:60] if reference else None,
        "referenceDate": None, "instrument": instrument,
        "totalDebit": round2(sum(round2(x["debit"]) for x in lines)),
        "totalCredit": round2(sum(round2(x["credit"]) for x in lines)),
        "sourceType": source_type, "sourceId": source_id, "sourceEvent": event,
        "createdByUserId": author, "postedAt": datetime.now(),
        "postedByUserId": actor or author})
    for number, (line, ledger) in enumerate(zip(lines, ledgers, strict=True), start=1):
        against = line.get("againstReference")
        insert(conn, "pharmacy_voucher_lines", {
            "tenantId": tenant_id, "voucherId": voucher["id"], "ledgerAccountId": ledger,
            "lineNo": number, "debit": round2(line["debit"]), "credit": round2(line["credit"]),
            "narration": line.get("narration"),
            "againstReference": against[:60] if against else None,
            "againstDueDate": line.get("againstDueDate")})
    return 1


def _vouchers(conn: Connection, tenant_id: str, source_type: str, source_ids: list) -> list[dict]:
    """Live vouchers of the sources, oldest first, each with its lines and their ledger group."""
    if not source_ids:
        return []
    found = fetch_all(
        conn, f'SELECT id, "sourceId", "sourceEvent", status::text AS status FROM {VOUCHERS}'
              ' WHERE "tenantId" = :t AND "sourceType"::text = :st AND "deletedAt" IS NULL'
              ' AND "sourceId"::text = ANY(:ids) ORDER BY "createdAt"',
        t=tenant_id, st=source_type, ids=[str(i) for i in source_ids])
    if not found:
        return []
    lines = fetch_all(
        conn, 'SELECT l."voucherId", l."ledgerAccountId", l.debit, l.credit,'
              ' a."group"::text AS "group" FROM pharmacy_voucher_lines l'
              ' LEFT JOIN pharmacy_ledger_accounts a ON a.id = l."ledgerAccountId"'
              ' AND a."deletedAt" IS NULL WHERE l."voucherId" = ANY(CAST(:ids AS uuid[]))'
              ' AND l."deletedAt" IS NULL ORDER BY l."lineNo"',
        ids=[str(v["id"]) for v in found])
    for voucher in found:
        voucher["lines"] = [x for x in lines if x["voucherId"] == voucher["id"]]
    return found


def _outcome(vouchers: int) -> dict:
    return {"status": "posted", "vouchers": vouchers} if vouchers > 0 \
        else {"status": "up_to_date", "vouchers": 0}


def _skipped(reason: str) -> dict:
    return {"status": "skipped", "vouchers": 0, "reason": reason}


def _guarded(label: str, work) -> dict:
    try:
        return work()
    except Skip as skip:
        logger.warning("Auto-posting skipped %s: %s.", label, skip)
        return _skipped(str(skip))


# ------------------------------------------------------------------ POS sale and tenders

def _sale_party(conn: Connection, tenant_id: str, books: dict, sale: dict) -> dict:
    """The patient's own ledger, one made for a bill left with a due, else Counter Customer."""
    patient_id = sale["patientId"]
    if patient_id:
        sql = ('SELECT id, "group"::text AS "group" FROM pharmacy_ledger_accounts'
               ' WHERE "tenantId" = :t AND "patientId" = :p AND "deletedAt" IS NULL'
               ' ORDER BY "createdAt" LIMIT 1')
        found = fetch_one(conn, sql, t=tenant_id, p=patient_id)
        if not found and round2(sale["dueAmount"]) > 0:
            patient = fetch_one(conn, 'SELECT id, "fullName", "patientNumber" FROM patients'
                                      ' WHERE id = :id AND "deletedAt" IS NULL', id=patient_id)
            if patient:
                base = (patient["fullName"] if patient["fullName"] is not None
                        else "Patient").strip() or "Patient"
                number = patient["patientNumber"]
                for name in (f"{base} ({number if number is not None else str(patient['id'])[:8]})",
                             f"{base} ({patient['id']})"):
                    conn.exec_driver_sql(
                        'INSERT INTO pharmacy_ledger_accounts ("tenantId", name, "group",'
                        ' "patientId", "isSystem", "isActive", "openingBalance",'
                        ' "openingBalanceType", notes) VALUES (%s, %s, \'Sundry Debtors\', %s,'
                        " false, true, 0, 'Dr', 'Created by auto-posting for a bill left with a"
                        " due.') ON CONFLICT DO NOTHING",
                        (tenant_id, name[:180], str(patient_id)))
                    found = fetch_one(conn, sql, t=tenant_id, p=patient_id)
                    if found:
                        break
        if found:
            return {"id": str(found["id"]), "group": found["group"]}
    counter = books.get("COUNTER_CUSTOMER")
    if not counter:
        raise Skip("ledger_missing:COUNTER_CUSTOMER")
    return counter


def _sale_state(sale: dict, invoice: str) -> list[tuple]:
    def of(key):
        return round2(sale.get(key))

    total = of("totalAmount")
    wallet = round2(min(max(float(sale.get("walletAmount") or 0), 0), total))
    delivery = round2(float(sale.get("deliveryCharge") or 0)
                      - float(sale.get("deliveryGstAmount") or 0))
    return [(PARTY, round2(total - wallet), invoice), ("PATIENT_ADVANCE", wallet),
            ("SALES", -of("taxableValue")), ("CGST_OUTPUT", -of("cgstAmount")),
            ("SGST_OUTPUT", -of("sgstAmount")), ("IGST_OUTPUT", -of("igstAmount")),
            ("CESS_OUTPUT", -of("cessAmount")), ("DELIVERY_INCOME", -delivery),
            ("ROUND_OFF", -of("roundOffAmount"))]


def _sale_within(conn: Connection, tenant_id: str, sale_id, books: dict, actor: str | None,
                 today: str | None) -> tuple[int, dict | None, str | None]:
    """(vouchers written, party, invoice number) for a bill and its tenders."""
    sale = find(conn, "pharmacy_pos_sales", tenant_id, sale_id, lock=True)
    if not sale or str(sale["kind"]) != "Sale":
        return 0, None, None
    invoice = sale["invoiceNumber"] if sale["invoiceNumber"] is not None else sale["code"]
    author = actor or str(sale["createdBy"])
    branch = sale["branchId"]
    live = [v for v in _vouchers(conn, tenant_id, "POS Sale", [sale["id"]])
            if v["status"] != "Cancelled"]
    keys = {row["id"]: key for key, row in books.items()}
    counter = books["COUNTER_CUSTOMER"]["id"]
    party = None
    for line in (x for v in live for x in v["lines"]):
        account = str(line["ledgerAccountId"])
        if account == counter or account not in keys:
            party = {"id": account, "group": line["group"] or "Sundry Debtors"}
            break
    party = party or _sale_party(conn, tenant_id, books, sale)
    extra, posted = {}, {}
    for line in (x for v in live for x in v["lines"]):
        account = str(line["ledgerAccountId"])
        if account not in keys and line["group"]:
            extra[f"ID:{account}"] = line["group"]
        key = PARTY if account == party["id"] else keys.get(account, f"ID:{account}")
        posted[key] = round2(posted.get(key, 0) + float(line["debit"] or 0)
                             - float(line["credit"] or 0))

    desired: dict = {}
    for line in net_lines(_sale_state(sale, invoice)):
        desired[line["ledger"]] = round2(desired.get(line["ledger"], 0)
                                         + round2(line["debit"] - line["credit"]))
    delta = {}
    for key in dict.fromkeys([*desired, *posted]):
        value = round2(desired.get(key, 0) - posted.get(key, 0))
        if value != 0:
            delta[key] = value

    sale_date = _day(sale["invoiceDate"] or sale["createdAt"])
    written = 0
    if delta:
        first = not live
        edits = int(sale["editCount"] or 0)
        lines = net_lines([(k, v, invoice if k == PARTY else None) for k, v in delta.items()])
        if len(lines) >= 2:
            when = sale_date if first else (today or (
                utc_day(sale["lastEditedAt"]) if sale["lastEditedAt"]
                else _day(sale["updatedAt"] or _today())))
            written = write_voucher(
                conn, tenant_id, books, branch_id=branch, author=author, actor=actor,
                source_type="POS Sale", source_id=sale["id"],
                event="created" if first else f"adjusted:{edits}",
                voucher_type=pick_type(("Sales", "Credit Note"), lines, books, party["group"], extra),
                voucher_date=when,
                narration=f"POS bill {invoice}" if first else f"POS bill {invoice} — edit #{edits}",
                reference=invoice, lines=lines, party=party)
            if not written:
                logger.warning("POS sale %s differs from its posted vouchers at edit %s; left for"
                               " review.", sale["id"], edits)

    tenders = fetch_all(conn, 'SELECT * FROM pharmacy_pos_sale_payments WHERE "tenantId" = :t'
                              ' AND "saleId" = :s AND "deletedAt" IS NULL ORDER BY "createdAt"',
                        t=tenant_id, s=sale["id"])
    if tenders:
        done = {str(v["sourceId"]) for v in _vouchers(conn, tenant_id, "POS Payment",
                                                      [t["id"] for t in tenders])}
        for tender in tenders:
            # A courier remittance's tender is posted by the remittance's own Receipt.
            if str(tender["id"]) in done or tender["codRemittanceId"]:
                continue
            amount = round2(abs(float(tender["amount"] or 0)))
            if amount == 0:
                continue
            entry = str(tender["entryType"]) if tender["entryType"] is not None else "Sale"
            kind = entry.strip().lower()
            money, refund = _tender_ledger(tender["method"]), kind == "refund"
            label = {"collection": "Due collected", "refund": "Refund paid"}.get(
                kind, "Paid at billing")
            lines = [_line(PARTY, amount, 0, invoice), _line(money, 0, amount)] if refund \
                else [_line(money, amount, 0), _line(PARTY, 0, amount, invoice)]
            written += write_voucher(
                conn, tenant_id, books, branch_id=branch,
                author=actor or str(tender["createdByUserId"] or sale["createdBy"]), actor=actor,
                source_type="POS Payment", source_id=tender["id"], event=kind[:40],
                voucher_type="Payment" if refund else "Receipt",
                voucher_date=_day(tender["collectedOn"]) if tender["collectedOn"] else sale_date,
                narration=f"{label} on POS bill {invoice} ({tender['method']})",
                reference=tender["referenceNo"] if tender["referenceNo"] is not None else invoice,
                instrument=_instrument(tender["method"]), lines=lines, party=party)
    return written, party, invoice


def sale(conn: Connection, tenant_id: str, sale_id, actor: str | None = None,
         today: str | None = None) -> dict:
    """syncSale: checkout, bill edit, due collection and online collection."""
    def work():
        books = chart(conn, tenant_id)
        return _outcome(_sale_within(conn, tenant_id, sale_id, books, actor, today)[0])
    return _guarded(f"POS Sale {sale_id}", work)


# ------------------------------------------------------------------ sales returns

def credit_note(conn: Connection, tenant_id: str, note_id, actor: str | None = None,
                today: str | None = None, refund_method: str | None = None) -> dict:
    """syncCreditNote: the return, and whatever of it has been refunded so far."""
    def work():
        books = chart(conn, tenant_id)
        note = find(conn, "pharmacy_credit_notes", tenant_id, note_id, lock=True)
        if not note:
            return _skipped("not_found")
        posted, party, invoice = _sale_within(conn, tenant_id, note["saleId"], books, actor, today)
        if not party:
            raise Skip("sale_not_postable")
        branch = note["branchId"]
        author = actor or str(note["createdByUserId"])
        original = note["originalInvoiceNumber"] if note["originalInvoiceNumber"] is not None \
            else invoice

        def of(key):
            return round2(note[key])

        lines = net_lines([
            ("SALES_RETURN", of("taxableValue")), ("CGST_OUTPUT", of("cgstAmount")),
            ("SGST_OUTPUT", of("sgstAmount")), ("IGST_OUTPUT", of("igstAmount")),
            ("CESS_OUTPUT", of("cessAmount")), ("ROUND_OFF", of("roundOffAmount")),
            (PARTY, -of("totalAmount"), original if original is not None else note["noteNumber"])])
        common = {"branch_id": branch, "author": author, "actor": actor,
                  "source_type": "Credit Note", "source_id": note["id"], "party": party}
        if len(lines) >= 2:
            against = f" against {original}" if original else ""
            posted += write_voucher(
                conn, tenant_id, books, event="created",
                voucher_type=pick_type("Credit Note", lines, books, party["group"]),
                voucher_date=_day(note["noteDate"]),
                narration=f"Sales return {note['noteNumber']}{against}",
                reference=note["noteNumber"], lines=lines, **common)

        refunded = round2(note["refundedAmount"])
        already = round2(sum(
            float(x["debit"] or 0)
            for v in _vouchers(conn, tenant_id, "Credit Note", [note["id"]])
            if (v["sourceEvent"] or "").startswith("refund:")
            for x in v["lines"] if str(x["ledgerAccountId"]) == party["id"]))
        unposted = round2(refunded - already)
        payout = None
        if unposted > 0 and not refund_method:
            payout = fetch_one(conn, 'SELECT method::text AS method FROM pharmacy_credit_note_refunds'
                                     ' WHERE "tenantId" = :t AND "creditNoteId" = :n'
                                     ' AND "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 1',
                               t=tenant_id, n=note["id"])
        method = refund_method
        if method is None:
            method = payout["method"] if payout else None
        if method is None:
            method = note["refundMethod"]
        if unposted > 0:
            key = (method or "").strip().lower()
            if key == "wallet":
                target = "PATIENT_ADVANCE"
            elif key in ("cash", "card", "upi", "online"):
                target = _tender_ledger(key)
            else:
                target = "SUSPENSE"
            money = target not in ("PATIENT_ADVANCE", "SUSPENSE")
            shown = f" ({method})" if method else ""
            posted += write_voucher(
                conn, tenant_id, books, event=f"refund:{refunded:.2f}",
                voucher_type="Payment" if money else "Journal",
                voucher_date=today or _day(note["updatedAt"] or note["noteDate"]),
                narration=f"Refund on sales return {note['noteNumber']}{shown}",
                reference=note["noteNumber"], instrument=_instrument(method) if money else None,
                lines=[_line(PARTY, unposted, 0,
                             original if original is not None else note["noteNumber"]),
                       _line(target, 0, unposted)], **common)
        return _outcome(posted)
    return _guarded(f"Credit Note {note_id}", work)


# ------------------------------------------------------------------ suppliers

def supplier_bill(conn: Connection, tenant_id: str, bill_id, actor: str | None = None,
                  opening: bool | None = None) -> dict:
    def work():
        books = chart(conn, tenant_id)
        bill = find(conn, "pharmacy_supplier_bills", tenant_id, bill_id)
        if not bill or str(bill["status"]) == "Cancelled":
            return _skipped("not_postable")
        party = supplier_party(conn, tenant_id, bill["supplierId"])
        migrated = opening if opening is not None \
            else "opening balance" in (bill["notes"] or "").lower()

        def of(key):
            return round2(bill[key])

        total = of("totalAmount")
        number = bill["supplierBillNo"]
        party_entry = (PARTY, -total, number, _day(bill["dueDate"]) if bill["dueDate"] else None)
        if migrated:
            lines = net_lines([("SUSPENSE", total), party_entry])
            kind, narration = "Journal", f"Opening balance: supplier bill {number} ({bill['code']})"
        else:
            lines = net_lines([
                ("PURCHASE", of("taxableValue")), ("CGST_INPUT", of("cgstAmount")),
                ("SGST_INPUT", of("sgstAmount")), ("IGST_INPUT", of("igstAmount")),
                ("CESS_INPUT", of("cessAmount")), ("FREIGHT_INWARD", of("freightAmount")),
                ("PURCHASE_CHARGES", of("otherCharges")), ("ROUND_OFF", of("roundOffAmount")),
                party_entry])
            kind = pick_type("Purchase", lines, books, party["group"])
            narration = f"Supplier bill {number} ({bill['code']})"
        if len(lines) < 2:
            return _outcome(0)
        return _outcome(write_voucher(
            conn, tenant_id, books, branch_id=bill["branchId"],
            author=actor or str(bill["createdBy"]), actor=actor, source_type="Supplier Bill",
            source_id=bill["id"], event="created", voucher_type=kind,
            voucher_date=_day(bill["billDate"]), narration=narration, reference=number,
            lines=lines, party=party))
    return _guarded(f"Supplier Bill {bill_id}", work)


def supplier_payment(conn: Connection, tenant_id: str, payment_id, actor: str | None = None) -> dict:
    def work():
        books = chart(conn, tenant_id)
        payment = find(conn, "pharmacy_supplier_payments", tenant_id, payment_id)
        if not payment:
            return _skipped("not_found")
        allocations = fetch_all(
            conn, 'SELECT a."billId", a.amount, b."supplierBillNo", b."dueDate"'
                  ' FROM pharmacy_supplier_payment_allocations a'
                  ' LEFT JOIN pharmacy_supplier_bills b ON b.id = a."billId"'
                  ' AND b."deletedAt" IS NULL WHERE a."tenantId" = :t AND a."paymentId" = :p'
                  ' AND a."deletedAt" IS NULL ORDER BY a."createdAt"',
            t=tenant_id, p=payment["id"])
        party = supplier_party(conn, tenant_id, payment["supplierId"])
        amount = round2(payment["amount"])
        if amount <= 0:
            return _outcome(0)
        lines, remaining = [], amount
        for row in allocations:
            if remaining <= 0:
                break
            applied = round2(min(remaining, float(row["amount"] or 0)))
            if applied <= 0:
                continue
            number = row["supplierBillNo"]
            lines.append(_line(PARTY, applied, 0,
                               number if number is not None else str(row["billId"]),
                               _day(row["dueDate"]) if row["dueDate"] else None))
            remaining = round2(remaining - applied)
        if remaining > 0:
            lines.append(_line(PARTY, remaining, 0))
        method = str(payment["method"] or "")
        value = method.strip().lower()
        money = "CASH" if value == "cash" else None if value in ("adjustment", "") else "BANK"
        lines.append(_line(money or "SUSPENSE", 0, amount))
        return _outcome(write_voucher(
            conn, tenant_id, books, branch_id=payment["branchId"],
            author=actor or str(payment["createdBy"]), actor=actor,
            source_type="Supplier Payment", source_id=payment["id"], event="created",
            voucher_type="Payment" if money else "Journal",
            voucher_date=_day(payment["paymentDate"]),
            narration=f"Supplier payment {payment['code']} ({method})",
            reference=payment["referenceNo"] if payment["referenceNo"] is not None
            else payment["code"], instrument=_instrument(method), lines=lines, party=party))
    return _guarded(f"Supplier Payment {payment_id}", work)


def sync_purchase_return(conn: Connection, tenant_id: str, note_id,
                         actor: str | None = None) -> dict:
    def work():
        books = chart(conn, tenant_id)
        note = find(conn, "pharmacy_purchase_returns", tenant_id, note_id)
        if not note:
            return _skipped("not_postable")
        cancelled = str(note["status"]) == "Cancelled"
        if cancelled and not fetch_one(
                conn, f'SELECT 1 AS x FROM {VOUCHERS} WHERE "tenantId" = :t'
                      ' AND "sourceType"::text = \'Purchase Return\' AND "sourceId" = :i'
                      ' AND "sourceEvent" = \'created\' AND "deletedAt" IS NULL LIMIT 1',
                t=tenant_id, i=note["id"]):
            return _skipped("not_postable")
        party = supplier_party(conn, tenant_id, note["supplierId"])
        lines = net_lines([
            (PARTY, round2(note["totalAmount"]), note["supplierInvoiceNo"]),
            ("PURCHASE_RETURN", -round2(note["taxableValue"])),
            ("CGST_INPUT", -round2(note["cgstAmount"])),
            ("SGST_INPUT", -round2(note["sgstAmount"])),
            ("IGST_INPUT", -round2(note["igstAmount"]))])
        if len(lines) < 2:
            return _outcome(0)
        kind = pick_type("Debit Note", lines, books, party["group"])
        when, event = _day(note["noteDate"]), "created"
        against = f" against {note['supplierInvoiceNo']}" if note["supplierInvoiceNo"] else ""
        narration = f"Purchase return {note['noteNumber']}{against}"
        if cancelled:
            kind, when, event = "Journal", _today(), "cancelled"
            narration = f"Cancelled purchase return {note['noteNumber']}"
            lines = [{**x, "debit": x["credit"], "credit": x["debit"]} for x in lines]
        return _outcome(write_voucher(
            conn, tenant_id, books, branch_id=note["branchId"],
            author=actor or str(note["createdByUserId"]), actor=actor,
            source_type="Purchase Return", source_id=note["id"], event=event, voucher_type=kind,
            voucher_date=when, narration=narration, reference=note["noteNumber"], lines=lines,
            party=party))
    return _guarded(f"Purchase Return {note_id}", work)


# ------------------------------------------------------------------ write-off, COD, drawer

def sync_write_off(conn: Connection, tenant_id: str, write_off_id,
                   actor: str | None = None) -> dict:
    def work():
        books = chart(conn, tenant_id)
        row = find(conn, "pharmacy_write_offs", tenant_id, write_off_id)
        if not row or str(row["status"]) != "Approved":
            return _skipped("not_approved")
        cost = round2(row["totalCost"])
        if cost <= 0:
            return _outcome(0)
        return _outcome(write_voucher(
            conn, tenant_id, books, branch_id=None,
            author=actor or str(row["approvedByUserId"] or row["requestedByUserId"]), actor=actor,
            source_type="Stock Write-off", source_id=row["id"], event="approved",
            voucher_type="Journal",
            voucher_date=utc_day(row["approvedAt"]) if row["approvedAt"] else _day(row["updatedAt"]),
            narration=f"Stock written off ({row['code']})", reference=row["code"],
            lines=[_line("STOCK_WRITE_OFF", cost, 0), _line("PURCHASE", 0, cost)]))
    return _guarded(f"Stock Write-off {write_off_id}", work)


def cod_remittance(conn: Connection, tenant_id: str, remittance_id,
                   actor: str | None = None) -> dict:
    """One Receipt for the whole remittance, each bill's party credited with its part."""
    def work():
        books = chart(conn, tenant_id)
        row = find(conn, "pharmacy_cod_remittances", tenant_id, remittance_id)
        if not row:
            return _skipped("not_found")
        lines = fetch_all(conn, 'SELECT * FROM pharmacy_cod_remittance_lines WHERE "tenantId" = :t'
                                ' AND "remittanceId" = :r AND "deletedAt" IS NULL'
                                ' ORDER BY "createdAt"', t=tenant_id, r=row["id"])
        posted, credits, total = 0, [], 0.0
        for line in lines:
            amount = round2(line["amountRemitted"])
            if amount <= 0:
                continue
            written, party, invoice = _sale_within(conn, tenant_id, line["saleId"], books, actor,
                                                   None)
            posted += written
            if not party:
                raise Skip("sale_not_postable")
            reference = invoice if invoice is not None else (
                line["invoiceNumber"] if line["invoiceNumber"] is not None
                else line["deliveryCode"])
            credits.append(_line(f"ID:{party['id']}", 0, amount, reference))
            total = round2(total + amount)
        money = "BANK"
        if row["bankLedgerId"]:
            bank = find(conn, "pharmacy_ledger_accounts", tenant_id, row["bankLedgerId"])
            if not bank or str(bank["group"]) != "Bank Accounts":
                raise Skip("bank_ledger_missing")
            money = f"ID:{bank['id']}"
        if total > 0:
            mode = str(row["mode"]) if row["mode"] is not None else None
            posted += write_voucher(
                conn, tenant_id, books, branch_id=None, author=actor or str(row["createdBy"]),
                actor=actor, source_type="COD Remittance", source_id=row["id"], event="created",
                voucher_type="Receipt", voucher_date=_day(row["remittedOn"]),
                narration=f"COD remitted by {row['courierName']} ({row['remittanceRef']}) for"
                          f" {len(credits)} bill(s)",
                reference=row["remittanceRef"], instrument=mode,
                lines=[_line(money, total, 0), *credits])
        return _outcome(posted)
    return _guarded(f"COD Remittance {remittance_id}", work)


def cash_closure(conn: Connection, tenant_id: str, closure_id, actor: str | None = None) -> dict:
    """The variance journal, and its reversal once the day is reopened."""
    def work():
        books = chart(conn, tenant_id)
        row = find(conn, "pharmacy_cash_closures", tenant_id, closure_id, deleted=True)
        if not row:
            return _skipped("not_found")
        variance = round2(row["varianceAmount"])
        if variance == 0:
            return _outcome(0)
        business = _day(row["businessDate"])
        reopened = bool(row["reopenedAt"])
        drawer = (f"counter {str(row['pharmacyId'])[:8]}" if row["pharmacyId"]
                  else f"branch {str(row['branchId'])[:8]}" if row["branchId"] else "main drawer")
        created = any(v["sourceEvent"] == "created"
                      for v in _vouchers(conn, tenant_id, "Cash Closure", [row["id"]]))
        amount, short = round2(abs(variance)), variance < 0

        def journal(event: str, reverse: bool, author) -> int:
            debit_variance = short != reverse
            lines = [_line("CASH_VARIANCE", amount, 0), _line("CASH", 0, amount)] if debit_variance \
                else [_line("CASH", amount, 0), _line("CASH_VARIANCE", 0, amount)]
            said = "short" if short else "over"
            narration = f"Cash closure {business} ({drawer}): drawer {said} by {amount:.2f}"
            if reverse:
                narration = (f"Reversal: cash closure {business} ({drawer}) reopened \u2014 drawer"
                             f" was {said} by {amount:.2f}")
            return write_voucher(
                conn, tenant_id, books, branch_id=row["branchId"], author=str(author),
                actor=actor, source_type="Cash Closure", source_id=row["id"], event=event,
                voucher_type="Journal", voucher_date=business, narration=narration,
                reference=f"CLOSE-{business}", lines=lines)

        posted = 0
        if not created and not reopened:
            posted = journal("created", False, actor or row["closedByUserId"])
            created = posted > 0
        if reopened and created:
            posted += journal("reopened", True,
                              actor or row["reopenedByUserId"] or row["closedByUserId"])
        return _outcome(posted)
    return _guarded(f"Cash Closure {closure_id}", work)


# ------------------------------------------------------------------ the older hooks

def write_off(conn: Connection, tenant_id: str, row: dict, actor: str) -> None:
    """syncWriteOff, for an approved write-off."""
    sync_write_off(conn, tenant_id, row["id"], actor)


def purchase_return(conn: Connection, tenant_id: str, note: dict, actor: str) -> None:
    """syncPurchaseReturn: the Debit Note, or its reversal once the return is cancelled."""
    sync_purchase_return(conn, tenant_id, note["id"], actor)

