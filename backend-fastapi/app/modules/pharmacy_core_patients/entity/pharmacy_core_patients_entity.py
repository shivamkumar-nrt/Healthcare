"""Pharmacy patients entity: table names used by recall trace, entitlements and wallet."""

ENTITLEMENTS = "pharmacy_package_entitlements"
WALLET_FROM = (' FROM patient_wallet_entries WHERE "tenantId" = :t AND "patientId" = :p'
               ' AND "deletedAt" IS NULL')
