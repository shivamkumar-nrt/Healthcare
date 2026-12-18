"""Pharmacy operator entity: tables read, window and column lists."""

EXPORT_WINDOW_DAYS = 30
ROLE_DESCRIPTION = ("Runs the pharmacy on its own: pharmacies, counters, godowns, settings and"
                    " pharmacy staff. No access to the EMR.")
# What a medicine is, never what it costs or how much is on the shelf.
CATALOGUE_COLUMNS = (
    "code", "name", "genericName", "category", "manufacturer", "marketer", "therapeuticClass",
    "dosageForm", "itemCategory", "hsnCode", "schedule", "composition", "strength", "packSize",
    "gstPercent", "prescriptionRequired", "storageCondition", "purchaseUnitLabel",
    "salesUnitLabel", "unitsPerPurchaseUnit", "caseUnitLabel", "purchaseUnitsPerCase",
    "isNarcotic", "isRefrigerated", "looseSaleAllowed", "isMultiDose", "unitsPerVial",
    "inUseDays", "isAntibiotic", "isHighRisk", "taxType",
)
LIVE_OPERATORS = (
    'SELECT * FROM tenants WHERE "hostTenantId" = :host AND type = :type AND "deletedAt" IS NULL'
)
