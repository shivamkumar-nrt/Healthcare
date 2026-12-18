"""TenantSubscriptionManagementService: the clinic's own subscription page."""

import calendar as months_of
import json
import math
import random
import time
from datetime import datetime

from app.core import pdf
from app.core.jsnum import local_iso
from app.core.subscription_create import _snapshot
from app.common.filters.errors import bad_request, not_found
from app.modules.billing.repository import billing_subscription_repository as repo
from app.modules.billing.entity.billing_entity import SUBSCRIPTION_METHODS as METHODS
from app.modules.billing.service.billing_service import _razorpay_order, valid_signature
from app.modules.billing.service.billing_common_service import amount, fixed, num
from app.modules.onboarding.service.onboarding_payments_service import _credentials
from app.modules.procedure_inventory.repository.procedure_inventory_common_repository import insert, save


def _latest(conn, tenant: str):
    sub = repo.latest_subscription(conn, tenant)
    plan = None
    if sub:
        plan = repo.plan_by_id(conn, sub["planId"])
    return sub, plan


def _platform_tenants(conn) -> set:
    return repo.platform_tenant_ids(conn)


def _offered(plan: dict, tenant: str, current, platform: set) -> bool:
    owner = plan["tenantId"] and str(plan["tenantId"])
    if current and str(plan["id"]) == str(current):
        return True
    if owner and owner == str(tenant):
        return True
    kind = plan["type"] if plan["type"] is not None else "standard"
    return kind.strip().lower() == "standard" and (not owner or owner in platform)


def _durations(plan: dict) -> list[dict]:
    options = []
    for option in plan["durationOptions"] or []:
        try:
            months = float(option.get("durationMonths"))
            price = float(option.get("pricePerMonth"))
        except (TypeError, ValueError):
            continue
        if months.is_integer() and months > 0 and math.isfinite(price):
            options.append({"durationMonths": int(months), "pricePerMonth": fixed(price)})
    if options:
        return sorted(options, key=lambda o: o["durationMonths"])
    yearly = (plan["billingCycle"] or "").strip().lower() == "yearly"
    return [{"durationMonths": 12 if yearly else 1, "pricePerMonth": fixed(plan["basePrice"])}]


def _features(conn, plan_id) -> list[str]:
    return repo.plan_features(conn, plan_id)


def _plan_response(conn, plan: dict, current) -> dict:
    durations = _durations(plan)
    yearly = next((o["pricePerMonth"] for o in durations if o["durationMonths"] == 12),
                  amount(plan["basePrice"]))
    users, storage = plan["usersLimit"], plan["storageLimitGb"]
    return {
        "id": plan["id"], "name": plan["name"], "description": plan["description"],
        "price": fixed(plan["basePrice"]), "yearlyPrice": fixed(yearly),
        "billingCycle": plan["billingCycle"], "durationOptions": durations,
        "color": plan["color"], "users": users,
        "storage": "Unlimited" if storage < 0 else f"{storage} GB",
        "apiCalls": "Unlimited" if "enterprise" in plan["name"].lower()
        else "10,000" if users <= 5 else "100,000",
        "features": [f for f in [*_features(conn, plan["id"]),
                                 *(plan["popularFeatures"] or [])] if f],
        "highlighted": bool(current) and plan["id"] == current,
    }


def _entitlements(conn, sub: dict, plan: dict | None) -> dict:
    held = sub["entitlementSnapshot"]
    if isinstance(held, dict) and isinstance(held.get("featureSlugs"), list):
        return {key: amount(held.get(key)) for key in ("usersLimit", "storageLimitGb")}
    if plan:
        return {key: amount(plan[key]) for key in ("usersLimit", "storageLimitGb")}
    return {}


def _moment(value):
    """A `timestamp` column, which the application writes in its own local time."""
    if value is None:
        return None
    return local_iso(datetime.fromisoformat(value.replace("Z", ""))
                     if isinstance(value, str) else value)


def _current(conn, sub: dict, plan, invoices: list, users: int, usage) -> dict:
    stamps = repo.subscription_stamps(conn, sub["id"])
    entitlements = _entitlements(conn, sub, plan)
    # The decimal column arrives as text, so "0.00" still counts as a subtotal.
    value = sub["subtotalAmount"]
    if value is None or value == "":
        value = sub["totalAmount"]
    limit = entitlements.get("storageLimitGb", -1)
    used = amount(usage and usage["storageUsedGb"])
    calls = usage["apiCallsLimit"] if usage and usage["apiCallsLimit"] is not None else (
        1000000 if "enterprise" in ((plan or {}).get("name") or "").lower() else 100000)
    return {
        "id": sub["id"], "subscriptionId": sub["subscriptionId"], "planId": sub["planId"],
        "planName": plan["name"] if plan else "Subscription",
        "planColor": plan["color"] if plan and plan["color"] is not None else "#915287",
        "status": sub["status"], "billingCycle": sub["billingCycle"], "amount": fixed(value),
        "currency": sub["currency"], "startDate": _moment(stamps["startDate"]),
        "currentPeriodStart": _moment(stamps["startDate"]),
        "currentPeriodEnd": _moment(stamps["endDate"]),
        "nextBillingDate": _moment(stamps["nextBillingDate"]), "trialEndsAt": None,
        "cancelAtPeriodEnd": not sub["autoRenew"],
        "totalPaid": fixed(sum(amount(i["amount"]) for i in invoices if i["status"] == "paid")),
        "invoiceCount": len(invoices), "usersUsed": users,
        "usersLimit": num(entitlements.get("usersLimit", 0)),
        "storageUsed": f"{fixed(used)} GB",
        "storageLimit": "Unlimited" if limit < 0 else f"{num(limit)} GB",
        "storagePercent": min(100, math.floor(used / limit * 100 + 0.5)) if limit > 0 else 0,
        "apiCallsUsed": usage["apiCallsUsed"] if usage else 0,
        "apiCallsLimit": calls,
    }


def _profile(engine, tenant: str) -> dict:
    with engine.begin() as conn:
        found = repo.billing_profile(conn, tenant)
        if found:
            return dict(found)
        name = repo.tenant_name(conn, tenant)
        if name is None:
            raise not_found("Tenant not found")
        email = repo.tenant_billing_email(conn, tenant)
        insert(conn, "tenant_subscription_billing_profiles", {
            "tenantId": tenant,
            "billingEmail": "billing@example.com" if email is None else email,
            "companyName": name})
        return dict(repo.created_billing_profile(conn, tenant))


def _symbol(currency: str) -> str:
    return {"USD": "$", "INR": "₹"}.get(currency.upper(), f"{currency.upper()} ")


def management(engine, tenant: str) -> dict:
    profile = _profile(engine, tenant)
    with engine.connect() as conn:
        sub, plan = _latest(conn, tenant)
        current_plan = sub and sub["planId"]
        platform = _platform_tenants(conn)
        plans = [p for p in repo.active_plans(conn)
                 if _offered(p, tenant, current_plan, platform)]
        if plan and all(p["id"] != plan["id"] for p in plans):
            plans.append(plan)
        add_ons = repo.add_on_catalog(conn)
        methods = repo.payment_methods(conn, tenant)
        invoices = repo.subscription_invoices(conn, tenant, sub["id"]) if sub else []
        users = repo.user_count(conn, tenant)
        usage = repo.latest_usage(conn, tenant)
        states = {r["addOnId"]: r for r in repo.add_on_states(conn, tenant)}
        mapped = []
        for item in add_ons:
            state = states.get(item["id"]) or {}
            mapped.append({
                "id": item["id"], "slug": item["slug"], "name": item["name"],
                "description": item["description"], "price": fixed(item["pricePerMonth"]),
                "billingCycle": item["billingCycle"], "icon": item["icon"],
                "category": item["category"], "enabled": state.get("enabled", False),
                "usage": state.get("usageLabel"),
                "usagePercent": state.get("usagePercent") or 0})
        extras = fixed(sum(a["price"] for a in mapped if a["enabled"]))
        current = _current(conn, sub, plan, invoices, users, usage) if sub else None
        offered = [_plan_response(conn, p, current_plan) for p in plans]
    return {
        "currentSubscription": current,
        "availablePlans": offered,
        "addOns": mapped,
        "paymentMethods": [{
            "id": m["id"], "type": m["type"],
            "brand": m["provider"] if m["brand"] is None else m["brand"], "last4": m["last4"],
            "expMonth": m["expMonth"], "expYear": m["expYear"], "holderName": m["holderName"],
            "isDefault": m["isDefault"]} for m in methods],
        "billingProfile": {k: profile[k] for k in ("billingEmail", "companyName", "taxId",
                                                   "billingAddress")},
        "invoiceHistory": [{
            "id": str(i["id"]), "number": i["invoiceNumber"],
            "date": f"{i['invoiceDate']:%b} {i['invoiceDate'].day}, {i['invoiceDate'].year}",
            "description": i["description"],
            "amount": f"{_symbol(i['currency'])}{amount(i['amount']):.2f}",
            "status": i["status"]} for i in invoices],
        "totals": {"addOnsTotal": extras,
                   "monthlyTotal": fixed((current["amount"] if current else 0) + extras)},
    }


def cancel(engine, tenant: str) -> dict:
    with engine.begin() as conn:
        sub, _ = _latest(conn, tenant)
        if not sub:
            raise not_found("Subscription not found")
        if sub["autoRenew"]:
            repo.stop_auto_renew(conn, sub["id"])
    return management(engine, tenant)


def toggle_add_on(engine, tenant: str, slug: str, enabled: bool) -> dict:
    with engine.begin() as conn:
        add_on = repo.add_on_id(conn, slug)
        if not add_on:
            raise not_found("Subscription add-on not found")
        row = repo.tenant_add_on(conn, tenant, add_on)
        if row:
            save(conn, "tenant_subscription_add_ons", row, {"enabled": enabled})
        else:
            insert(conn, "tenant_subscription_add_ons", {
                "tenantId": tenant, "addOnId": add_on, "enabled": enabled, "usagePercent": 0})
    return management(engine, tenant)


def _find_plan(conn, plan_id: str, tenant: str) -> dict:
    plan = repo.active_plan(conn, plan_id)
    if plan:
        sub, _ = _latest(conn, tenant)
        if _offered(plan, tenant, sub and sub["planId"], _platform_tenants(conn)):
            return plan
    raise not_found("Plan not found")


def _pricing(plan: dict, months: int) -> dict:
    option = next((o for o in _durations(plan) if o["durationMonths"] == months), None)
    if not option:
        raise bad_request("Selected billing cycle is not available for this plan.")
    price = option["pricePerMonth"]
    subtotal = fixed(price * months)
    tax = fixed(subtotal * 0.18)
    return {"months": months, "price": price, "subtotal": subtotal, "tax": tax,
            "total": fixed(subtotal + tax), "currency": "INR"}


def _order(order: dict, key_id: str) -> dict:
    return {"orderId": order["id"], "amountPaise": order["amount"],
            "currency": order["currency"], "keyId": key_id}


def plan_order(engine, tenant: str, plan_id: str, months: int) -> dict:
    with engine.connect() as conn:
        plan = _find_plan(conn, plan_id, tenant)
    pricing = _pricing(plan, months)
    key_id, secret, currency = _credentials(engine, tenant)
    return _order(_razorpay_order(key_id, secret, {
        "amount": math.floor(pricing["total"] * 100 + 0.5),
        "currency": currency or pricing["currency"],
        "receipt": f"sub-{tenant[:8]}-{int(time.time() * 1000)}",
        "notes": {"tenantId": tenant, "planId": str(plan["id"]),
                  "durationMonths": str(months)}}), key_id)


def _assert_signature(dto: dict, secret: str) -> None:
    if not valid_signature(secret, dto["razorpayOrderId"].strip(),
                           dto["razorpayPaymentId"].strip(), dto["razorpaySignature"].strip()):
        raise bad_request("Invalid payment signature.")


def _months_later(start: datetime, months: int) -> datetime:
    """Date.setMonth: a day past the month's end rolls into the next."""
    year, month = divmod(start.month - 1 + months, 12)
    year += start.year
    last = months_of.monthrange(year, month + 1)[1]
    if start.day <= last:
        return start.replace(year=year, month=month + 1)
    extra = start.day - last
    year, month = divmod(month + 1, 12)[0] + year, (month + 1) % 12
    return start.replace(year=year, month=month + 1, day=extra)


def verify_plan_change(engine, tenant: str, dto: dict, months: int) -> dict:
    _, secret, currency = _credentials(engine, tenant)
    _assert_signature(dto, secret)
    with engine.connect() as conn:
        used = repo.payment_already_used(conn, dto["razorpayPaymentId"])
    if used:
        return management(engine, tenant)
    with engine.begin() as conn:
        plan = _find_plan(conn, dto["planId"], tenant)
        pricing = _pricing(plan, months)
        start = datetime.now()
        end = _months_later(start, months)
        previous = repo.previous_subscription(conn, tenant)
        cycle = "monthly" if months == 1 else f"{months} months"
        snapshot = _snapshot(conn, plan["id"], previous)
        values = {
            "subscriptionId": f"SUB-{start.year}-{random.randint(100000, 999999)}",
            "tenantId": tenant, "planId": plan["id"], "status": "active",
            "paymentStatus": "paid", "autoRenew": True, "durationMonths": months,
            "billingCycle": cycle, "pricePerMonth": f"{pricing['price']:.2f}",
            "subtotalAmount": f"{pricing['subtotal']:.2f}", "taxAmount": f"{pricing['tax']:.2f}",
            "totalAmount": f"{pricing['total']:.2f}",
            "currency": currency or pricing["currency"], "paymentProvider": "razorpay",
            "paymentMethod": (dto.get("paymentMethod") or "").strip() or "razorpay",
            "gatewayOrderId": dto["razorpayOrderId"].strip(),
            "gatewayPaymentId": dto["razorpayPaymentId"].strip(),
            "gatewaySignature": dto["razorpaySignature"].strip(), "startDate": start,
            "endDate": end, "nextBillingDate": end}
        saved = insert(conn, "subscriptions", values)
        repo.set_entitlement_snapshot(
            conn, saved, None if snapshot is None else json.dumps(snapshot))
        insert(conn, "subscription_invoices", {
            "tenantId": tenant, "subscriptionId": saved,
            "invoiceNumber": f"INV-{start.year}-{random.randint(100000, 999999)}",
            "invoiceDate": start, "description": f"{plan['name'].strip()} Plan - {cycle}",
            "amount": values["totalAmount"], "currency": values["currency"], "status": "paid",
            "gatewayOrderId": values["gatewayOrderId"],
            "gatewayPaymentId": values["gatewayPaymentId"]})
        repo.set_tenant_plan(conn, tenant, plan["id"])
    return management(engine, tenant)


def update_profile(engine, tenant: str, dto: dict) -> dict:
    profile = _profile(engine, tenant)
    with engine.begin() as conn:
        save(conn, "tenant_subscription_billing_profiles", profile, {
            "billingEmail": dto["billingEmail"].strip().lower(),
            "companyName": dto["companyName"].strip(),
            "taxId": (dto.get("taxId") or "").strip() or None,
            "billingAddress": (dto.get("billingAddress") or "").strip() or None})
    return management(engine, tenant)


def setup_order(engine, tenant: str) -> dict:
    key_id, secret, currency = _credentials(engine, tenant)
    return _order(_razorpay_order(key_id, secret, {
        "amount": 100, "currency": currency or "INR",
        "receipt": f"pm-{tenant[:8]}-{int(time.time() * 1000)}",
        "notes": {"tenantId": tenant, "purpose": "subscription_payment_method_setup"}}), key_id)


def _card(tenant: str, dto: dict, default: bool) -> dict:
    def optional(key):
        return (dto.get(key) or "").strip() or None

    return {"tenantId": tenant, "provider": "razorpay",
            "providerPaymentId": dto["razorpayPaymentId"].strip(),
            "type": optional("type") or "razorpay", "brand": optional("brand"),
            "last4": optional("last4"), "expMonth": dto.get("expMonth"),
            "expYear": dto.get("expYear"), "holderName": optional("holderName"),
            "isDefault": default}


def verify_method(engine, tenant: str, dto: dict) -> dict:
    _assert_signature(dto, _credentials(engine, tenant)[1])
    with engine.begin() as conn:
        used = repo.card_known(conn, tenant, dto["razorpayPaymentId"].strip())
        if not used:
            has_default = repo.has_default_method(conn, tenant)
            insert(conn, METHODS, _card(tenant, dto, not has_default))
    return management(engine, tenant)


def _method(conn, tenant: str, method_id: str, lock: bool = False):
    row = repo.payment_method(conn, tenant, method_id, lock)
    if not row:
        raise not_found("Payment method not found")
    return dict(row)


def set_default(engine, tenant: str, method_id: str) -> dict:
    with engine.begin() as conn:
        method = _method(conn, tenant, method_id)
        repo.clear_default_methods(conn, tenant)
        repo.make_default_method(conn, method["id"])
    return management(engine, tenant)


def remove_method(engine, tenant: str, method_id: str) -> dict:
    with engine.begin() as conn:
        method = _method(conn, tenant, method_id)
        if method["isDefault"]:
            raise bad_request("Cannot remove default payment method")
        repo.delete_method(conn, method["id"])
    return management(engine, tenant)


def replace_method(engine, user, method_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    _assert_signature(dto, _credentials(engine, tenant)[1])
    with engine.begin() as conn:
        current = _method(conn, tenant, method_id, lock=True)
        if repo.card_ever_used(conn, tenant, dto["razorpayPaymentId"].strip()):
            raise bad_request("This card verification has already been used.")
        card = _card(tenant, dto, current["isDefault"])
        repo.delete_method(conn, current["id"])
        saved = insert(conn, METHODS, card)

        def shown(row_id, row):
            return {"id": str(row_id), **{k: row[k] for k in ("provider", "type", "brand",
                                                             "last4", "isDefault")}}

        repo.insert_method_activity(
            conn, tenant, user.id, saved, shown(current["id"], current),
            {**shown(saved, card), "replacedPaymentMethodId": str(current["id"])})
    return management(engine, tenant)


def invoice_pdf(engine, tenant: str, invoice_id: str) -> tuple[str, bytes]:
    with engine.connect() as conn:
        rows = repo.subscription_invoice(conn, invoice_id, tenant)
    if not rows:
        raise not_found("Subscription invoice not found")
    invoice = rows[0]
    value = f"{invoice['currency']} {amount(invoice['amount']):.2f}"
    content = pdf.plain_invoice(
        "Subscription Invoice",
        [f"Invoice Number: {invoice['invoiceNumber']}",
         f"Date: {_moment(invoice['invoiceDate'])[:10]}",
         f"Status: {invoice['status'].upper()}"], invoice["description"], value)
    return f"{invoice['invoiceNumber']}.pdf", content
