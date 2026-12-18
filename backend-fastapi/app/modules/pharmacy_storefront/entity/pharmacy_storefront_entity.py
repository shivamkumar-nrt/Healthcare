"""Storefront entity: tables, constants and list-query configs."""

import re

from app.common.pipes.pagination import Config

SETTINGS_TABLE = "pharmacy_storefront_settings"
ORDER_TABLE = "pharmacy_online_orders"

HOLDING = ("Held", "Paid")

COUNTER_MESSAGE = "Available at the pharmacy counter with a prescription"
PINCODE = re.compile(r"[1-9][0-9]{5}")
SLUG = re.compile(r"[a-z0-9][a-z0-9-]{0,62}")
NON_TENANT_HOSTS = {"patient", "admin", "www"}
MAX_LINE_QTY = 50

STAFF_CATALOGUE = Config(
    columns={name: f'm."{name}"' for name in (
        "name", "code", "schedule", "sellingPrice", "mrp", "stockQty", "createdAt", "updatedAt",
        "genericName", "composition", "manufacturer", "tenantId", "onlineListed")},
    sortable=("name", "code", "schedule", "sellingPrice", "mrp", "stockQty", "createdAt",
              "updatedAt"),
    searchable=("name", "code", "genericName", "composition", "manufacturer"),
    filterable={"tenantId": ("$eq",), "onlineListed": ("$eq",), "schedule": ("$eq", "$in"),
                "stockQty": ("$gt", "$lte")},
    default_sort=(("name", "ASC"),), default_limit=25, max_limit=100)
PATIENT_CATALOGUE = Config(
    columns={name: f'm."{name}"' for name in (
        "name", "sellingPrice", "updatedAt", "genericName", "composition", "manufacturer",
        "tenantId")},
    sortable=("name", "sellingPrice", "updatedAt"),
    searchable=("name", "genericName", "composition", "manufacturer"),
    filterable={"tenantId": ("$eq",)},
    default_sort=(("name", "ASC"),), default_limit=24, max_limit=60)
ORDERS = Config(
    columns={"createdAt": 'o."createdAt"', "totalAmount": 'o."totalAmount"',
             "updatedAt": 'o."updatedAt"', "reservation.code": "r.code", "pincode": "o.pincode",
             "tenantId": 'o."tenantId"', "fulfilment": "o.fulfilment",
             "reservation.status": "r.status"},
    sortable=("createdAt", "totalAmount", "updatedAt"),
    searchable=("reservation.code", "pincode"),
    filterable={"tenantId": ("$eq",), "fulfilment": ("$eq",),
                "reservation.status": ("$eq", "$in")},
    default_sort=(("createdAt", "DESC"),), default_limit=10, max_limit=100)
ORDER_SOURCE = ('pharmacy_online_orders o LEFT JOIN pharmacy_stock_reservations r ON r.id ='
                ' o."reservationId" AND r."deletedAt" IS NULL')
