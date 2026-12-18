"""Blood unit entity: table mapping, copied columns and list-query config."""

from app.core.blood_bank import http

TABLE = "blood_bank_units"
DONORS_TABLE = "blood_bank_donors"

CONFIG = http.page_config(
    sortable=("collectedAt", "createdAt", "unitNumber", "status"), searchable=("unitNumber",),
    default_sort=(("collectedAt", "DESC"),))

COPIED = ("id", "unitNumber", "bloodBankId", "bloodGroup", "volumeMl", "status",
          "rejectionReason", "collectionId", "donorId", "labelPrintCount")
TIMES = ("collectedAt", "releasedAt", "labelPrintedAt", "createdAt", "updatedAt")
