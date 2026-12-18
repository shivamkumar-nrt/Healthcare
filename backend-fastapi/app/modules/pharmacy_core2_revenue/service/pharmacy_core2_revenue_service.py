"""Revenue-sharing agreements and the settlement statement."""

import json
from datetime import date, timedelta

from app.common.filters.errors import bad_request
from app.core.pharmacy_common import entity, journal, num
from app.core.pharmacy_core2 import js, require, total
from app.core.pharmacy_values import round2
from app.modules.pharmacy_core2_reports.service.pharmacy_core2_reports_service import sales_report
from app.modules.pharmacy_core2_revenue.repository import pharmacy_core2_revenue_repository as repo
from app.modules.pharmacy_core2_revenue.entity.pharmacy_core2_revenue_entity import COGS_LABEL as _COGS, MISSING as _MISSING


def list_agreements(conn, tenant: str) -> list:
    return repo.list_agreements(conn, tenant)


def _check_slabs(slabs: list) -> None:
    if not slabs:
        raise bad_request("An agreement needs at least one rate. A flat share is one band with no"
                          " upper limit.")
    if sum(1 for s in slabs if s["uptoAmount"] is None) > 1:
        raise bad_request("Only one band can be open-ended — the top one. The others need an upper"
                          " limit.")
    for slab in slabs:
        if slab["percent"] < 0 or slab["percent"] > 100:
            raise bad_request(f"A share of {js(slab['percent'])}% is not a share. Use a percentage"
                              " between 0 and 100.")
        if slab["uptoAmount"] is not None and slab["uptoAmount"] <= 0:
            raise bad_request("A band has to end above zero, or it covers nothing.")
    bounded = [s["uptoAmount"] for s in slabs if s["uptoAmount"] is not None]
    if len(set(bounded)) != len(bounded):
        raise bad_request("Two bands end at the same amount, so which rate applies there is"
                          " undecidable.")


def save_agreement(conn, request, user, body: dict) -> dict:
    slabs = [{"uptoAmount": s.get("uptoAmount"), "percent": s["percent"]} for s in body["slabs"]]
    _check_slabs(slabs)
    end = body.get("effectiveTo")
    if end and end < body["effectiveFrom"]:
        raise bad_request("An agreement cannot end before it starts.")
    existing = None
    if body.get("id"):
        existing = require(repo.find_agreement(conn, user.tenant_id, body["id"]), _MISSING)
    guarantee = body.get("minimumGuarantee")
    active = body.get("isActive")
    values = {
        "branchId": body.get("branchId"), "partnerName": body["partnerName"].strip(),
        "includeTax": body["includeTax"], "netOfDiscounts": body["netOfDiscounts"],
        "netOfReturns": body["netOfReturns"], "deductCogs": body["deductCogs"],
        "slabsAreMarginal": body["slabsAreMarginal"],
        "minimumGuarantee": None if guarantee is None else round2(guarantee),
        "settlementPeriod": body["settlementPeriod"], "paymentDueDays": body["paymentDueDays"],
        "effectiveFrom": body["effectiveFrom"], "effectiveTo": end,
        "notes": (body.get("notes") or "").strip() or None,
        "isActive": True if active is None else active}
    if existing:
        changed = dict(values)
        if existing["slabs"] != slabs:
            changed["slabs"] = json.dumps(slabs)
        row = repo.update_agreement(conn, existing, changed)
    else:
        row = repo.insert_agreement(conn, {"tenantId": user.tenant_id, **values,
                                           "slabs": json.dumps(slabs)})
    # The saved object keeps the values it was given, not the column's rendering.
    saved = {**entity(row), "slabs": slabs, "effectiveFrom": values["effectiveFrom"],
             "effectiveTo": end, "minimumGuarantee": values["minimumGuarantee"]}
    journal(conn, request, user, "UPDATE" if existing else "CREATE",
            "pharmacy_revenue_share_agreement", row["id"], None, saved)
    return saved


def _base(figures: dict, terms: dict) -> tuple:
    base = figures["netAmount"] if terms["includeTax"] else figures["taxableValue"]
    working = [{"label": "Billed value (including GST)" if terms["includeTax"]
                else "Taxable value (excluding GST)", "amount": round2(base), "effect": "add"}]
    if not terms["netOfDiscounts"] and figures["discountAmount"] > 0:
        base += figures["discountAmount"]
        working.append({"label": "Counter discounts added back (borne by the pharmacy alone)",
                        "amount": round2(figures["discountAmount"]), "effect": "add"})
    if terms["netOfReturns"]:
        returns = figures["returnAmount" if terms["includeTax"] else "returnTaxableValue"]
        if returns > 0:
            base -= returns
            working.append({"label": "Sale returns in the period", "amount": round2(returns),
                            "effect": "deduct"})
    if terms["deductCogs"]:
        base -= figures["cogs"]
        working.append({"label": _COGS, "amount": round2(figures["cogs"]), "effect": "deduct"})
    return round2(max(base, 0)), working


def _bands(base: float, terms: dict) -> tuple:
    slabs = sorted(terms["slabs"], key=lambda s: (s["uptoAmount"] is None, s["uptoAmount"] or 0))
    if not slabs or base <= 0:
        return 0, []
    if not terms["slabsAreMarginal"]:
        band = next((s for s in slabs if s["uptoAmount"] is None or base <= s["uptoAmount"]),
                    slabs[-1])
        amount = round2(base * band["percent"] / 100)
        label = (f"Whole base at {js(band['percent'])}% (above the last band)"
                 if band["uptoAmount"] is None else
                 f"Whole base at {js(band['percent'])}% (up to {js(band['uptoAmount'])})")
        return amount, [{"label": label, "baseInBand": base, "percent": band["percent"],
                         "amount": amount}]
    working, consumed, amount = [], 0, 0.0
    for slab in slabs:
        if consumed >= base:
            break
        ceiling = base if slab["uptoAmount"] is None else min(slab["uptoAmount"], base)
        inside = round2(ceiling - consumed)
        if inside <= 0:
            continue
        share = round2(inside * slab["percent"] / 100)
        amount += share
        label = (f"Above {js(consumed)} at {js(slab['percent'])}%" if slab["uptoAmount"] is None
                 else f"{js(consumed)} to {js(slab['uptoAmount'])} at {js(slab['percent'])}%")
        working.append({"label": label, "baseInBand": inside, "percent": slab["percent"],
                        "amount": share})
        consumed = ceiling
    if consumed < base:
        working.append({"label": f"Above {js(consumed)} — no band covers this, so nothing is"
                        " charged on it", "baseInBand": round2(base - consumed), "percent": 0,
                        "amount": 0})
    return round2(amount), working


def _calculate(figures: dict, terms: dict) -> dict:
    base, working = _base(figures, terms)
    amount, bands = _bands(base, terms)
    guarantee = terms["minimumGuarantee"]
    applied = guarantee is not None and guarantee > amount
    payable = round2(guarantee if applied else amount)
    return {"base": base, "baseWorking": working, "slabWorking": bands,
            "calculatedShare": amount, "minimumGuarantee": guarantee,
            "guaranteeApplied": applied, "payable": payable,
            "effectivePercent": round2(payable / base * 100) if base > 0 else 0}


def statement(conn, tenant: str, query: dict) -> dict:
    agreement = require(repo.find_agreement(conn, tenant, query["agreementId"]), _MISSING)
    start, end = query["dateFrom"], query["dateTo"]
    branch = str(agreement["branchId"]) if agreement["branchId"] else None
    sales = sales_report(conn, tenant, start, end, branch, "item")["totals"]
    notes = repo.credit_notes_between(conn, tenant, start, end, branch)
    figures = {k: sales[k] for k in ("grossAmount", "discountAmount", "taxableValue", "taxAmount",
                                     "netAmount", "cogs")}
    figures["returnAmount"] = total(notes, "totalAmount")
    figures["returnTaxableValue"] = total(notes, "taxableValue")
    guarantee = agreement["minimumGuarantee"]
    terms = {k: agreement[k] for k in ("includeTax", "netOfDiscounts", "netOfReturns",
                                       "deductCogs")}
    terms.update(slabs=agreement["slabs"] or [], slabsAreMarginal=agreement["slabsAreMarginal"],
                 minimumGuarantee=None if guarantee is None else num(guarantee))
    begins = agreement["effectiveFrom"].isoformat()
    ends = agreement["effectiveTo"].isoformat() if agreement["effectiveTo"] else None
    note = None
    if start < begins or (ends is not None and end > ends):
        note = (f"These terms run from {begins}{f' to {ends}' if ends else ' onwards'}, which does"
                f" not cover the whole of {start} to {end}. The figures below apply one set of"
                " terms to a period partly outside it.")
    due = date.fromisoformat(end[:10]) + timedelta(days=agreement["paymentDueDays"])
    return {"agreement": {"id": str(agreement["id"]), "partnerName": agreement["partnerName"],
                          "settlementPeriod": agreement["settlementPeriod"],
                          "paymentDueDays": agreement["paymentDueDays"], "terms": terms},
            "period": {"from": start, "to": end}, "dueDate": due.isoformat(), "figures": figures,
            "statement": _calculate(figures, terms), "coverageNote": note}


def redact_costs(payload: dict) -> dict:
    """redactRevenueShareCosts."""
    margin = payload["agreement"]["terms"]["deductCogs"]
    figures = {k: v for k, v in payload["figures"].items() if k != "cogs"}
    result = dict(payload["statement"])
    result["baseWorking"] = [x for x in result["baseWorking"] if x["label"] != _COGS]
    result["slabWorking"] = [{k: v for k, v in band.items() if not (margin and k == "baseInBand")}
                             for band in result["slabWorking"]]
    if margin:
        del result["base"], result["effectivePercent"]
    return {**payload, "figures": figures, "statement": result}
