"""Blood bank settings entity: table and setting key groups."""

TABLE = "blood_bank_settings"
NULLABLE_NUMBERS = ("nearExpiryHours", "criticalStockThreshold", "reservationExpiryHours",
                    "assessmentValidityHours")
BOOLEANS = ("disposalRequireDistinctApprover", "disposalRequireDistinctDisposer")
TEST_TYPE_LISTS = ("requiredScreeningTestTypes", "requiredUnitTestTypes")
