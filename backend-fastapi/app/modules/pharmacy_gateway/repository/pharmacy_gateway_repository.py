"""All SQL for the pharmacy payment gateway. Receives an open connection; owns no transactions."""

import json
import uuid

from sqlalchemy import text

from app.core.activity import mask
from app.core.pharmacy_common import fetch_all, fetch_one
from app.common.pipes.pagination import paginate
from app.modules.pharmacy_gateway.entity.pharmacy_gateway_entity import EVENT_PAGE, EVENTS, LINK_PAGE, LINKS


def settings_row(conn, tenant: str):
    return fetch_one(conn, 'SELECT * FROM payment_gateway_settings WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL LIMIT 1', t=tenant)


def webhook_settings(conn, tenant: str):
    return fetch_one(conn, 'SELECT "razorpayEnabled", "razorpayWebhookSecret" FROM'
                           ' payment_gateway_settings WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL LIMIT 1', t=tenant)


def tenant_slug(conn, tenant: str):
    return fetch_one(conn, 'SELECT slug FROM tenants WHERE id = :t AND "deletedAt" IS NULL',
                     t=tenant)


def paginate_links(conn, query: dict, where: list, params: dict):
    return paginate(conn, query, LINK_PAGE, select="l.*", source="pharmacy_payment_links l",
                    where=where, params=params)


def paginate_events(conn, query: dict, where: list, params: dict):
    return paginate(conn, query, EVENT_PAGE, select="e.*", source="pharmacy_gateway_events e",
                    where=where, params=params)


def note_activity(conn, actor: dict, entity_type: str, entity_id, old, new) -> None:
    conn.execute(text(
        'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
        ' "entityType", "entityId", "oldData", "newData", "requestId") VALUES (:t, :u, :n,'
        " 'UPDATE', :et, :e, CAST(:o AS jsonb), CAST(:w AS jsonb), :r)"),
        {"t": actor["tenantId"], "u": actor["userId"], "n": actor["namespace"],
         "et": entity_type, "e": str(entity_id),
         "o": None if old is None else json.dumps(mask(old)),
         "w": None if new is None else json.dumps(mask(new)), "r": str(uuid.uuid4())})


def delivery_charge(conn, tenant: str, reservation_id):
    return fetch_one(
        conn, 'SELECT "deliveryCharge" FROM pharmacy_online_orders WHERE "tenantId" = :t'
              ' AND "reservationId" = :r AND "deletedAt" IS NULL', t=tenant, r=reservation_id)


def razorpay_link(conn, tenant: str, provider_link_id: str):
    return fetch_one(conn, f'SELECT * FROM {LINKS} WHERE "tenantId" = :t AND'
                           ' provider = \'razorpay\' AND "providerLinkId" = :p AND'
                           ' "deletedAt" IS NULL LIMIT 1', t=tenant, p=provider_link_id)


def insert_event(conn, tenant: str, event_id: str, event_type: str, ref):
    return conn.execute(text(
        'INSERT INTO pharmacy_gateway_events ("tenantId", provider, "eventId", "eventType",'
        ' "entityRef", status, attempts) VALUES (:t, \'razorpay\', :e, :ty, :r, \'received\','
        ' 1) ON CONFLICT DO NOTHING RETURNING id'),
        {"t": tenant, "e": event_id, "ty": event_type, "r": ref}).scalar()


def event_by_id(conn, event_id: str):
    return fetch_one(conn, 'SELECT * FROM pharmacy_gateway_events WHERE provider ='
                           ' \'razorpay\' AND "eventId" = :e LIMIT 1', e=event_id)


def retake_event(conn, event_pk, status: str):
    return conn.execute(text(
        "UPDATE pharmacy_gateway_events SET status = 'received', reason = NULL,"
        ' attempts = "attempts" + 1 WHERE id = :i AND status = :s'),
        {"i": event_pk, "s": status})


def finish_event(conn, claim: str, status: str, reason) -> None:
    conn.execute(text('UPDATE pharmacy_gateway_events SET status = :s, reason = :r,'
                      ' "processedAt" = now() WHERE id = :i'),
                 {"s": status, "r": reason, "i": claim})


def close_link(conn, tenant: str, provider_link_id: str, status: str):
    return conn.execute(text(
        f'UPDATE {LINKS} SET status = :s, "updatedAt" = now() WHERE "tenantId" = :t AND'
        ' provider = \'razorpay\' AND "providerLinkId" = :p AND status = \'created\''),
        {"s": status, "t": tenant, "p": provider_link_id})


def open_sale_links(conn, tenant: str, sale_id):
    return fetch_all(conn, f'SELECT * FROM {LINKS} WHERE "tenantId" = :t AND'
                           ' "subjectType" = \'sale\' AND "subjectId" = :s AND'
                           ' status = \'created\' AND "deletedAt" IS NULL'
                           ' ORDER BY "createdAt" DESC', t=tenant, s=sale_id)


def supersede_links(conn, user_id, ids: list) -> None:
    conn.execute(text(f"UPDATE {LINKS} SET status = 'superseded', \"updatedBy\" = :u,"
                      ' "updatedAt" = now() WHERE id = ANY(CAST(:ids AS uuid[]))'),
                 {"u": user_id, "ids": ids})
