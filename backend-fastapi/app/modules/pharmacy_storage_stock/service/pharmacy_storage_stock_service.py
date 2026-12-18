"""PharmacyStorageStockService and the roll-up of pharmacy.storage-stock.ts."""

from app.common.filters.errors import not_found
from app.core.pharmacy_values import round2
from app.modules.pharmacy_core_storage.service.pharmacy_core_storage_service import sort_key
from app.modules.pharmacy_storage_stock.repository import pharmacy_storage_stock_repository as repo


def _text(value):
    return str(value) if value else None


def _medicine(row: dict, has_placements=None) -> dict:
    return {"id": str(row["medicineId"]), "name": row["name"], "code": row["code"],
            "strength": row["strength"], "storageLocationId": _text(row["storageLocationId"]),
            "rackLocation": row["rackLocation"],
            "salesUnitLabel": row["salesUnitLabel"] or None,
            "purchaseUnitLabel": row["purchaseUnitLabel"] or None,
            "unitsPerPurchaseUnit": row["unitsPerPurchaseUnit"], "hasPlacements": has_placements}


def _balances(conn, tenant: str, branch) -> list:
    settings = repo.pos_settings(conn, tenant)
    if not (settings and settings["enableMultiplePharmacies"]):
        shelf_branch = branch
        if not shelf_branch:
            first = repo.first_node(conn, tenant)
            shelf_branch = first and str(first["branchId"])
        if not shelf_branch:
            return []
        return repo.shelf_balances(conn, tenant, shelf_branch)
    return repo.stock_balances(conn, tenant, branch)


def build(conn, tenant: str, query: dict) -> dict:
    branch = query.get("branchId")
    if query.get("storageLocationId"):
        node = repo.find_node(conn, tenant, query["storageLocationId"])
        if not node or (branch and str(node["branchId"]) != branch):
            raise not_found("Storage location not found")
        branch = str(node["branchId"])
    where = ' AND "branchId" = :b' if branch else ""
    extra = {"b": branch} if branch else {}
    nodes = [{**n, "id": str(n["id"]), "parentId": _text(n["parentId"]),
              "branchId": str(n["branchId"])}
             for n in repo.nodes(conn, tenant, where, extra)]
    counters = {str(r["id"]): str(r["branchId"])
                for r in repo.counters(conn, tenant, where, extra)}
    medicines, balances = {}, []
    for row in _balances(conn, tenant, branch):
        medicine_id = str(row["medicineId"])
        if medicine_id not in medicines:
            medicines[medicine_id] = _medicine(row, row["hasPlacements"] is True)
        balances.append({"medicineId": medicine_id, "batchId": str(row["batchId"]),
                         "stockQty": float(row["stockQty"] or 0),
                         "purchasePrice": float(row["purchasePrice"] or 0),
                         "pharmacyId": _text(row["pharmacyId"]),
                         "departmentStoreId": _text(row["departmentStoreId"]),
                         "warehouseBranchId": _text(row["warehouseBranchId"])})
    placements = [{**p, "medicineId": str(p["medicineId"]), "branchId": str(p["branchId"]),
                   "storageLocationId": str(p["storageLocationId"])}
                  for p in repo.placements(conn, tenant, where, extra)]
    if not query.get("withStockOnly") and nodes:
        missing = sorted({p["medicineId"] for p in placements} - set(medicines))
        for row in repo.medicines_by_id(conn, tenant, missing):
            medicines[str(row["medicineId"])] = _medicine(row, True)
        for row in repo.medicines_in_locations(conn, tenant, [n["id"] for n in nodes]):
            medicines.setdefault(str(row["medicineId"]), _medicine(row))
    return roll_up(nodes, list(medicines.values()), balances, placements, counters, branch,
                   query.get("storageLocationId"), query.get("includeUnplaced") is True,
                   query.get("withStockOnly") is True)


def _balance_branch(balance: dict, counters: dict):
    if balance["pharmacyId"]:
        return counters.get(balance["pharmacyId"])
    if balance["departmentStoreId"]:
        return None
    return balance["warehouseBranchId"] or None


def _code(value) -> str:
    return (value or "").strip().upper()


def _placements_of(medicine: dict, branch: str, by_id: dict, by_code: dict, index: dict,
                   placed: set) -> list:
    """resolvePlacements."""
    held = medicine["hasPlacements"] or (medicine["id"] in placed)
    own = [p for p in index.get(f"{branch}|{medicine['id']}", [])
           if (by_id.get(p["storageLocationId"]) or {}).get("branchId") == branch]
    if own:
        return [{"nodeId": p["storageLocationId"], "source": "shelf", "isPrimary": i == 0}
                for i, p in enumerate(own)]
    if held:
        return []
    if medicine["storageLocationId"]:
        node = by_id.get(medicine["storageLocationId"])
        return ([{"nodeId": node["id"], "source": "shelf", "isPrimary": True}]
                if node and node["branchId"] == branch else [])
    text = _code(medicine["rackLocation"])
    node_id = by_code.get(f"{branch}|{text}") if text else None
    return [{"nodeId": node_id, "source": "rackText", "isPrimary": True}] if node_id else []


def _chain(node_id: str, by_id: dict) -> list:
    out, seen, cursor = [], set(), node_id
    while cursor and cursor not in seen and cursor in by_id:
        seen.add(cursor)
        out.append(cursor)
        cursor = by_id[cursor]["parentId"]
    return out


def _subtree(nodes: list, root: str) -> list:
    children: dict = {}
    for node in nodes:
        children.setdefault(node["parentId"], []).append(node)
    out = []

    def walk(identifier):
        for child in children.get(identifier, []):
            out.append(child["id"])
            walk(child["id"])

    walk(root)
    return out


def _name_key(value: str):
    return (value.casefold(), value)


def roll_up(nodes, medicine_list, balances, placements, counters, branch, location,
            include_unplaced, stock_only) -> dict:
    """buildStorageStock."""
    if branch:
        nodes = [n for n in nodes if n["branchId"] == branch]
    by_id = {n["id"]: n for n in nodes}
    by_code: dict = {}
    for node in nodes:
        key = f"{node['branchId']}|{_code(node['fullCode'])}"
        if key not in by_code or node["isActive"]:
            by_code[key] = node["id"]
    medicines = {m["id"]: m for m in medicine_list}
    index: dict = {}
    for p in placements:
        bucket = index.setdefault(f"{p['branchId']}|{p['medicineId']}", [])
        bucket.insert(0, p) if p["isPrimary"] else bucket.append(p)
    placed = {p["medicineId"] for p in placements}

    def resolve(medicine, branch_id):
        return _placements_of(medicine, branch_id, by_id, by_code, index, placed)

    groups: dict = {}
    for balance in balances:
        qty = balance["stockQty"]
        if not qty > 0:
            continue
        branch_id = _balance_branch(balance, counters)
        if not branch_id or (branch and branch_id != branch):
            continue
        medicine = medicines.get(balance["medicineId"])
        if not medicine:
            continue
        key = f"{branch_id}|{medicine['id']}"
        entry = groups.setdefault(key, {"medicineId": medicine["id"], "placements": resolve(
            medicine, branch_id), "stockQty": 0, "stockValue": 0, "batches": set()})
        entry["stockQty"] += qty
        entry["stockValue"] += qty * balance["purchasePrice"]
        entry["batches"].add(balance["batchId"])
    if not stock_only:
        candidates: dict = {}
        for p in placements:
            medicine, node = medicines.get(p["medicineId"]), by_id.get(p["storageLocationId"])
            if medicine and node:
                candidates[f"{node['branchId']}|{medicine['id']}"] = medicine
        for medicine in medicine_list:
            node = by_id.get(medicine["storageLocationId"]) if medicine["storageLocationId"] \
                else None
            if node:
                candidates[f"{node['branchId']}|{medicine['id']}"] = medicine
        for key, medicine in candidates.items():
            if key in groups:
                continue
            shelves = [p for p in resolve(medicine, key[:key.index("|")])
                       if p["source"] == "shelf"]
            if shelves:
                groups[key] = {"medicineId": medicine["id"], "placements": shelves,
                               "stockQty": 0, "stockValue": 0, "batches": set()}
    placed_groups = [g for g in groups.values() if g["placements"]]
    unplaced_groups = [g for g in groups.values() if not g["placements"]]
    items_of, qty_of, value_of = {}, {}, {}
    for entry in placed_groups:
        reached = {i for p in entry["placements"] for i in _chain(p["nodeId"], by_id)}
        for identifier in reached:
            items_of.setdefault(identifier, set()).add(entry["medicineId"])
            qty_of[identifier] = qty_of.get(identifier, 0) + entry["stockQty"]
            value_of[identifier] = value_of.get(identifier, 0) + entry["stockValue"]
    out_nodes = [{
        "id": n["id"], "parentId": n["parentId"], "branchId": n["branchId"],
        "nodeType": n["nodeType"], "code": n["code"], "fullCode": n["fullCode"],
        "name": n["name"], "isActive": n["isActive"],
        "itemCount": len(items_of.get(n["id"], ())), "stockQty": qty_of.get(n["id"], 0),
        "stockValue": round2(value_of.get(n["id"], 0))} for n in nodes]
    out_nodes = [n for n in out_nodes if (n["isActive"] or n["itemCount"] > 0)
                 and (not stock_only or n["stockQty"] > 0)]
    out_nodes.sort(key=lambda n: sort_key(n["fullCode"]))

    def item(entry, placement):
        medicine = medicines.get(entry["medicineId"])
        node = by_id.get(placement["nodeId"]) if placement else None
        shelves = len(entry["placements"])
        return {
            "medicineId": entry["medicineId"], "name": medicine["name"] if medicine else "Unknown",
            "code": medicine and medicine["code"], "strength": medicine and medicine["strength"],
            "storageLocationId": node["id"] if node else None,
            "storageFullCode": node["fullCode"] if node else None,
            "storageName": node["name"] if node else None,
            "placedBy": placement["source"] if placement else None,
            "rackLocation": medicine and medicine["rackLocation"],
            "stockQty": entry["stockQty"],
            "salesUnitLabel": (medicine and medicine["salesUnitLabel"]) or None,
            "purchaseUnitLabel": (medicine and medicine["purchaseUnitLabel"]) or None,
            "unitsPerPurchaseUnit": max(1, float((medicine or {}).get("unitsPerPurchaseUnit")
                                                 or 1)),
            "stockValue": round2(entry["stockValue"]), "batches": len(entry["batches"]),
            "shelfCount": shelves, "splitAcrossShelves": shelves > 1,
            "isPrimaryShelf": placement["isPrimary"] if placement else False}

    result = {"nodes": out_nodes}
    if location:
        root = by_id.get(location)
        scope = {root["id"], *_subtree(nodes, root["id"])} if root else set()
        listed = [item(e, p) for e in placed_groups for p in e["placements"]
                  if p["nodeId"] in scope]
        listed.sort(key=lambda i: (sort_key(i["storageFullCode"]), _name_key(i["name"])))
        result["items"] = listed
    unplaced = {"itemCount": len({g["medicineId"] for g in unplaced_groups}),
                "stockQty": sum(g["stockQty"] for g in unplaced_groups),
                "stockValue": round2(sum(g["stockValue"] for g in unplaced_groups))}
    if include_unplaced:
        rows = [item(g, None) for g in unplaced_groups]
        rows.sort(key=lambda i: (-i["stockQty"], _name_key(i["name"])))
        unplaced["items"] = rows
    result["unplaced"] = unplaced
    result["totals"] = {
        "itemCount": len({g["medicineId"] for g in placed_groups}),
        "stockQty": sum(g["stockQty"] for g in placed_groups),
        "stockValue": round2(sum(g["stockValue"] for g in placed_groups))}
    return result
