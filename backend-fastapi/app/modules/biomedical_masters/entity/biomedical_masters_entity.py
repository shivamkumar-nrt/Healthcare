"""Biomedical masters entity: tables and column lists."""

CATEGORY_TABLE = "bme_categories"
VENDOR_TABLE = "bme_vendors"
CATEGORY_COLUMNS = ('id, "createdAt", "updatedAt", "deletedAt", "tenantId", name, description,'
                    ' "pmIntervalDays", "calibrationIntervalDays", "isActive"')
VENDOR_COLUMNS = ('id, "createdAt", "updatedAt", "deletedAt", "tenantId", name, "contactPerson",'
                  " phone, email, address, gstin, notes, \"isActive\"")
VENDOR_FIELDS = ("name", "contactPerson", "phone", "email", "address", "gstin", "notes")
