"""What to buy: pharmacy.reorder.ts and getReorderSuggestions."""

import math
from datetime import date, timedelta

from sqlalchemy.engine import Connection

from app.core.jsnum import local_iso
from app.core.pharmacy_common import num
from app.core.pharmacy_orders import today, units_per_pack
from app.core.pharmacy_stock import pos_settings
from app.core.pharmacy_values import day, js_round, locale_key
from app.modules.pharmacy_orders_purchase.repository import pharmacy_orders_purchase_reorder_repository as repo

_URGENCY = {"critical": 0, "due": 1, "watch": 2}


def _round(value: float, scale: int) -> float:
    return js_round((value + 2.220446049250313e-16) * scale) / scale


def round2(value) -> float:
    return _round(float(value), 100)


def daily_rate(sold, window: int) -> float:
    return _round(max(0, sold) / max(1, window), 1000)


def classify(sold, cover, since) -> str:
    if sold <= 0:
        return "never-sold" if since is None else "non-moving"
    if since is not None and since > 90:
        return "non-moving"
    if cover is None or cover <= 30:
        return "fast"
    return "medium" if cover <= 90 else "slow"


def velocities(items: list, window: int, as_of: str) -> list:
    out = []
    for item in items:
        daily = daily_rate(item["soldQty"], window)
        cover = math.floor(max(0, item["onHandQty"]) / daily) if daily > 0 else None
        since = None
        if item["lastSoldOn"]:
            since = (date.fromisoformat(as_of[:10])
                     - date.fromisoformat(item["lastSoldOn"][:10])).days
        out.append({"medicineId": item["medicineId"], "dailyVelocity": daily,
                    "daysOfCover": cover, "onHandQty": item["onHandQty"],
                    "movement": classify(item["soldQty"], cover, since)})
    return out


def _assess(expected, daily, reorder, minimum, maximum, fixed, restock, lead, cover_days):
    cover = math.floor(max(0, expected) / daily) if daily > 0 else None
    needed = lead + cover_days
    trigger = max(reorder, max(0, minimum))
    below = trigger > 0 and expected <= trigger
    runs_out = cover is not None and cover <= needed
    out = bool(restock) and expected <= 0
    fixed = max(0, int(fixed))
    room = math.ceil(maximum - expected) if maximum > 0 else math.inf
    target = maximum if maximum > 0 else (math.ceil(daily * needed) or max(trigger, 1))
    suggested = 0
    if below or runs_out or out:
        suggested = max(0, min(fixed, room) if fixed > 0 else math.ceil(target - expected))
    return {"below": below, "runsOut": runs_out, "out": out, "cover": cover, "needed": needed,
            "trigger": trigger, "qty": suggested}


def _count(qty, label, fallback: str) -> str:
    word = ((label or "").strip() or fallback).lower()
    if isinstance(qty, float) and qty.is_integer():
        qty = int(qty)
    if qty == 1 or word.endswith("s"):
        return f"{qty} {word}"
    if word.endswith(("x", "z", "ch", "sh")):
        return f"{qty} {word}es"
    if len(word) > 1 and word[-1] == "y" and word[-2] not in "aeiou":
        return f"{qty} {word[:-1]}ies"
    return f"{qty} {word}s"


def _low_pharmacies(item: dict, on_order, lead, cover_days) -> list:
    def position(shop, extra):
        return _assess(shop["onHandQty"] + extra, shop["dailyVelocity"], shop["reorderLevel"],
                       shop["minStockLevel"], shop["maxStockLevel"], item["reorderQuantity"],
                       False, lead, cover_days)

    pool = max(0, on_order)
    short = [(shop, position(shop, 0)["qty"]) for shop in item["pharmacies"]]
    short = sorted((s for s in short if s[1] > 0),
                   key=lambda s: (-s[1], locale_key(s[0]["pharmacyName"])))
    lines = []
    for shop, short_by in short:
        applied = min(pool, short_by)
        pool -= applied
        need = position(shop, applied)
        if need["qty"] <= 0:
            continue
        daily = shop["dailyVelocity"]
        cover = math.floor(max(0, shop["onHandQty"]) / daily) if daily > 0 else None
        critical = shop["onHandQty"] <= 0 or (cover is not None and cover <= lead)
        lines.append({"pharmacyId": shop["pharmacyId"], "pharmacyName": shop["pharmacyName"],
                      "onHandQty": shop["onHandQty"], "triggerLevel": need["trigger"],
                      "onOrderAppliedQty": applied, "suggestedQty": need["qty"],
                      "urgency": "critical" if critical else "due" if need["below"] else "watch"})
    return lines


def _suggestions(moves: list, inputs: list, lead: int, cover_days: int) -> list:
    by_id = {i["medicineId"]: i for i in inputs}
    out = []
    for move in moves:
        item = by_id[move["medicineId"]]
        pack = max(1, item["unitsPerPurchaseUnit"])
        on_order = max(0, item["onOrderQty"])
        on_order_units = on_order * pack
        price = item["purchasePrice"]
        head = {"medicineId": item["medicineId"], "medicineName": item["medicineName"],
                "onHandQty": move["onHandQty"], "onOrderQty": on_order,
                "reorderLevel": item["reorderLevel"], "maxStockLevel": item["maxStockLevel"],
                "dailyVelocity": move["dailyVelocity"], "daysOfCover": move["daysOfCover"]}
        labels = {"salesUnitLabel": item["salesUnitLabel"] or None,
                  "purchaseUnitLabel": item["purchaseUnitLabel"] or None}
        ordered = f"{_count(on_order, item['purchaseUnitLabel'], 'pack')} already on order"
        lines = _low_pharmacies(item, on_order_units, lead, cover_days) if item["pharmacies"] else []
        if lines:
            wanted = sum(x["suggestedQty"] for x in lines)
            from_godown = min(wanted, max(0, item["reserveQty"]))
            quantity = wanted - from_godown
            packs = math.ceil(quantity / pack)
            reasons = [
                f"low at {x['pharmacyName']}: "
                f"{_count(x['onHandQty'], item['salesUnitLabel'], 'unit')} on hand against "
                f"{_count(x['triggerLevel'], item['salesUnitLabel'], 'unit')}" for x in lines]
            if on_order > 0:
                reasons.append(ordered)
            if from_godown > 0:
                reasons.append(f"{_count(from_godown, item['salesUnitLabel'], 'unit')}"
                               " can come from a godown")
            urgencies = [x["urgency"] for x in lines]
            out.append({**head, "pharmacies": lines, "suggestedQty": quantity,
                        "unitsPerPurchaseUnit": pack, "suggestedPacks": packs,
                        "reason": "; ".join(reasons),
                        "urgency": "critical" if "critical" in urgencies
                        else "due" if "due" in urgencies else "watch",
                        "estimatedCost": round2(packs * pack * price), **labels})
            continue
        expected = move["onHandQty"] + on_order_units
        if item["pharmacies"] and not (item["stockedBefore"] and expected <= 0):
            continue
        need = _assess(expected, move["dailyVelocity"], item["reorderLevel"],
                       item["minStockLevel"], item["maxStockLevel"], item["reorderQuantity"],
                       item["stockedBefore"], lead, cover_days)
        if need["qty"] <= 0:
            continue
        packs = math.ceil(need["qty"] / pack)
        reasons = []
        if need["below"]:
            level = "minimum stock level" if need["trigger"] > item["reorderLevel"] \
                else "reorder level"
            if pack > 1 and item["purchaseUnitLabel"]:
                amount = js_round((need["trigger"] / pack) * 100) / 100
                shown = _count(amount, item["purchaseUnitLabel"], "pack")
            else:
                shown = _count(need["trigger"], item["salesUnitLabel"], "unit")
            reasons.append(f"at or below {level} ({shown})")
        if need["runsOut"]:
            reasons.append(f"{need['cover']} day(s) of cover against a {need['needed']}-day need")
        if need["out"] and not need["below"] and not need["runsOut"]:
            reasons.append("out of stock, with no level set and no sales to go on")
        if on_order > 0:
            reasons.append(ordered)
        cover = move["daysOfCover"]
        critical = move["onHandQty"] <= 0 or (cover is not None and cover <= lead)
        out.append({**head, "suggestedQty": need["qty"], "unitsPerPurchaseUnit": pack,
                    "suggestedPacks": packs, "reason": "; ".join(reasons),
                    "urgency": "critical" if critical else "due" if need["below"] else "watch",
                    "estimatedCost": round2(packs * pack * price), **labels})
    return sorted(out, key=lambda s: (
        _URGENCY[s["urgency"]],
        math.inf if s["daysOfCover"] is None else s["daysOfCover"],
        locale_key(s["medicineName"])))


def _on_order(conn, tenant: str) -> dict:
    rows = repo.on_order_rows(conn, tenant)
    return {str(r["medicineId"]): num(r["qty"]) for r in rows if num(r["qty"]) > 0}


def _outward(conn, tenant: str, start: str, end: str) -> dict:
    rows = repo.outward_rows(conn, tenant, start, end)
    return {str(r["medicineId"]): {"qty": num(r["qty"]), "last": local_iso(r["last"])[:10]}
            for r in rows}


def _stock(conn, tenant: str, medicines: list, as_of: str):
    rows = repo.sellable_stock_rows(conn, tenant, as_of)
    sellable = {str(r["medicineId"]): num(r["qty"]) for r in rows}
    before = {str(m["id"]) for m in medicines if num(m["stockQty"]) > 0 or m["lastRestocked"]}
    if any(str(m["id"]) not in before for m in medicines):
        moved = repo.moved_medicine_rows(conn, tenant)
        before |= {str(r["medicineId"]) for r in moved}
    return sellable, before


def _by_pharmacy(conn, tenant: str, start: str, end: str, window: int, as_of: str):
    shelves = repo.shelf_rows(conn, tenant, as_of)
    sold = repo.pharmacy_sold_rows(conn, tenant, start, end)
    godowns = repo.godown_rows(conn, tenant, as_of)
    sold_at = {(str(r["medicineId"]), str(r["pharmacyId"])): num(r["qty"]) for r in sold}
    shops: dict = {}
    for r in shelves:
        key = (str(r["medicineId"]), str(r["pharmacyId"]))
        shops.setdefault(key[0], []).append({
            "pharmacyId": key[1], "pharmacyName": r["name"], "onHandQty": num(r["qty"]),
            "dailyVelocity": daily_rate(sold_at.get(key, 0), window),
            "reorderLevel": r["reorder"], "minStockLevel": r["minimum"],
            "maxStockLevel": r["maximum"]})
    return shops, {str(r["medicineId"]): num(r["qty"]) for r in godowns}


def suggestions(conn: Connection, tenant: str, query: dict) -> dict:
    window = max(1, int(query.get("windowDays") if query.get("windowDays") is not None else 30))
    as_of = (query.get("asOf") or "").strip() or today()
    start = (day(as_of[:10]) - timedelta(days=window)).isoformat()
    period = {"from": start, "to": as_of, "windowDays": window}
    medicines = repo.active_medicines_with_supplier(conn, tenant)
    if not medicines:
        return {"period": period, "suggestions": [], "groups": []}
    movement = _outward(conn, tenant, start, as_of[:10])
    on_order = _on_order(conn, tenant)
    settings = pos_settings(conn, tenant)
    sellable, before = _stock(conn, tenant, medicines, today())
    shops, godowns = ({}, {})
    if settings["enableMultiplePharmacies"]:
        shops, godowns = _by_pharmacy(conn, tenant, start, as_of[:10], window, today())
    inputs = []
    for m in medicines:
        key = str(m["id"])
        levels = {name: num(m[name]) for name in
                  ("reorderLevel", "minStockLevel", "maxStockLevel")}
        inputs.append({
            "medicineId": key, "medicineName": m["name"],
            "soldQty": movement.get(key, {}).get("qty", 0),
            "onHandQty": sellable.get(key, 0), "stockedBefore": key in before, **levels,
            "reorderQuantity": num(m.get("reorderQuantity")),
            "purchasePrice": num(m["purchasePrice"]),
            "lastSoldOn": movement.get(key, {}).get("last"), "onOrderQty": on_order.get(key, 0),
            "unitsPerPurchaseUnit": units_per_pack(m), "salesUnitLabel": m["salesUnitLabel"],
            "purchaseUnitLabel": m["purchaseUnitLabel"], "reserveQty": godowns.get(key, 0),
            "pharmacies": [
                {**shop, **{name: levels[name] if shop[name] is None else num(shop[name])
                            for name in levels}} for shop in shops.get(key, [])]})
    moves = velocities(inputs, window, as_of)
    lead = query.get("leadTimeDays")
    cover_days = query.get("coverDays")
    found = _suggestions(moves, inputs, int(7 if lead is None else lead),
                         int(14 if cover_days is None else cover_days))
    groups = []
    if query.get("groupBySupplier"):
        by_supplier = {str(m["id"]): m for m in medicines}
        made: dict = {}
        for suggestion in found:
            m = by_supplier[suggestion["medicineId"]]
            key = str(m["supId"]) if m["supId"] else "__none__"
            made.setdefault(key, {
                "supplierId": str(m["supId"]) if m["supId"] else None,
                "supplierName": m["supName"] if m["supId"] else "No default supplier",
                "items": []})["items"].append(suggestion)
        groups = sorted(
            ({**g, "estimatedCost": round2(sum(i["estimatedCost"] for i in g["items"]))}
             for g in made.values()), key=lambda g: -g["estimatedCost"])
    by_velocity = {m["medicineId"]: m["dailyVelocity"] for m in moves}
    over = []
    for item in inputs:
        maximum, held = item["maxStockLevel"], item["onHandQty"]
        if maximum > 0 and held > maximum:
            excess = held - maximum
            daily = by_velocity[item["medicineId"]]
            over.append({"medicineId": item["medicineId"], "medicineName": item["medicineName"],
                         "onHandQty": held, "maxStockLevel": maximum, "excessQty": excess,
                         "excessValue": round2(excess * item["purchasePrice"]),
                         "excessDaysOfCover": js_round(excess / daily) if daily > 0 else None})
    return {"period": period, "suggestions": found, "groups": groups,
            "overstocked": sorted(over, key=lambda o: -o["excessValue"]), "onOrder": on_order,
            "totalEstimatedCost": round2(sum(s["estimatedCost"] for s in found))}
