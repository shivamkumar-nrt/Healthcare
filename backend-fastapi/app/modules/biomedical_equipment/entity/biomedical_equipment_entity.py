"""Biomedical equipment entity: contract SELECT list and the editable register fields."""

CONTRACT_COLUMNS = (
    'c.id, c."tenantId", c."branchId", c."equipmentId", c."vendorId", c."contractType",'
    ' c."contractNumber", c."startDate"::text AS "startDate", c."endDate"::text AS "endDate",'
    ' c."contractValue"::text AS "contractValue", c."visitsPerYear", c.terms,'
    ' c."documentFileId", c."cancelledAt", c."cancelReason", c."createdAt", c."updatedAt"'
    ' FROM bme_contracts c')
FIELDS = ("branchId", "name", "categoryId", "make", "model", "serialNumber", "departmentId",
          "locationNote", "criticality", "purchaseDate", "installationDate",
          "supplierVendorId", "notes")
