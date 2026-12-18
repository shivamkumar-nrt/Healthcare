"""What every new clinic is given: head-office branch, gateway settings, medical masters."""

import json
import os
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.engine import Connection

_MASTERS = json.loads(
    (Path(__file__).parents[1] / "data" / "medical_masters.json").read_text(encoding="utf-8")
)


def create_tenant_hq_branch(conn: Connection, tenant_id, *, name: str, email=None, phone=None,
                            manager_name=None, country=None):
    """Idempotent: a clinic that has a branch keeps it. Returns the primary branch id."""
    existing = conn.execute(
        text('SELECT id, "isPrimary" FROM branches WHERE "tenantId" = :t AND "deletedAt" IS NULL'),
        {"t": str(tenant_id)},
    ).all()
    if existing:
        return next((row.id for row in existing if row.isPrimary), None)
    email = (email or "").strip().lower() or None
    phone = (phone or "").strip() or None
    return conn.execute(
        text(
            'INSERT INTO branches ("tenantId", name, code, type, country, email, phone,'
            ' "managerName", "managerEmail", "managerPhone", "isPrimary", "isActive")'
            " VALUES (:t, :name, NULL, 'clinic', :country, :email, :phone, :manager, :email,"
            " :phone, true, true) RETURNING id"
        ),
        {"t": str(tenant_id), "name": name.strip(), "country": (country or "").strip() or None,
         "email": email, "phone": phone, "manager": (manager_name or "").strip() or None},
    ).scalar_one()


def insert_default_payment_gateway_settings(conn: Connection, tenant_id) -> None:
    values = {"tenantId": str(tenant_id), "razorpayEnabled": True, "razorpayTestMode": True}
    publishable = os.environ.get("DEFAULT_TENANT_RAZORPAY_PUBLISHABLE_KEY", "").strip()
    secret = os.environ.get("DEFAULT_TENANT_RAZORPAY_SECRET_KEY", "").strip()
    # Both or neither: a half-configured environment must not mix credentials.
    if publishable and secret:
        values |= {"razorpayPublishableKey": publishable, "razorpaySecretKey": secret}
    columns = ", ".join(f'"{key}"' for key in values)
    binds = ", ".join(f":{key}" for key in values)
    conn.execute(text(f"INSERT INTO payment_gateway_settings ({columns}) VALUES ({binds})"),
                 values)


def ensure_system_medical_masters_seeded(conn: Connection) -> None:
    conn.execute(
        text(
            'INSERT INTO system_diagnosis_master (code, description, "isActive")'
            " VALUES (:code, :description, true) ON CONFLICT (code, description)"
            ' DO UPDATE SET "isActive" = true, "updatedAt" = DEFAULT'
        ),
        [{"code": code, "description": description}
         for code, description in _MASTERS["diagnoses"]],
    )
    # Table names are the fixed keys of the generated file, never input.
    for table, catalog in _MASTERS.items():
        if table == "diagnoses":
            continue
        for entry in catalog:
            description = entry.get("description")
            row = conn.execute(
                text(f'SELECT id, description, "isActive" FROM {table}'
                     ' WHERE LOWER(name) = :name AND "deletedAt" IS NULL LIMIT 1'),
                {"name": entry["name"].strip().lower()},
            ).first()
            if row is None:
                conn.execute(
                    text(f'INSERT INTO {table} (name, description, "isActive")'
                         " VALUES (:name, :description, true)"),
                    {"name": entry["name"], "description": description},
                )
            elif row.description != description or not row.isActive:
                conn.execute(
                    text(f'UPDATE {table} SET description = :d, "isActive" = true,'
                         ' "updatedAt" = now() WHERE id = :id'),
                    {"d": description, "id": row.id},
                )
