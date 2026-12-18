"""Tax rate entity: table mapping, master tables that follow a tax, and defaults.

Table and column names below are constants of this file, never request data.
"""

TABLE = "tax_rates"

# (table, tax id column, rate column, treatment column, has tenant column, soft-deleted)
FOLLOWING_MASTERS = (
    ("consultation_services", "taxRateId", "gstPercent", "taxTreatment", True, True),
    ("procedure_catalog", "taxRateId", "gstPercent", "taxTreatment", True, True),
    ("procedure_packages", "taxRateId", "gstPercent", None, True, True),
    ("lab_tests", "taxRateId", "gstPercent", "taxTreatment", True, False),
    ("staff_consultation_types", "taxRateId", "gstPercent", "taxTreatment", True, True),
    ("user_profiles", "feeTaxRateId", "feeGstPercent", "feeTaxTreatment", False, True),
)

DEFAULT_RATES = (
    ("Exempt", "0.00", True),
    ("GST 5%", "5.00", False),
    ("GST 12%", "12.00", False),
    ("GST 18%", "18.00", False),
)

SELECT = (
    'SELECT id, name, "ratePercent", "isExempt", "isActive", description FROM tax_rates'
    ' WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
)
