"""Branch entity: table mapping, column lists, constants and list-query config."""

from app.common.pipes.pagination import Config

TABLE = "branches"
TYPES = ("clinic", "branch", "warehouse", "billing", "other")
ADDRESS = ("street", "city", "state", "zip", "country")
# Stored trimmed, or null when blank. The two e-mail fields are lower-cased too.
CONTACT = ("description", "phone", "email", "operatingHours", "managerName", "managerEmail",
           "managerPhone")
EMAILS = ("email", "managerEmail")
FIELDS = ("name", "code", "type", *ADDRESS, *CONTACT, "isPrimary", "isActive")

SELECT = ", ".join(f'b."{c}"' for c in ("id", "tenantId", *FIELDS, "createdAt", "updatedAt"))
PAGINATION = Config(
    columns={c: f'b."{c}"' for c in (*FIELDS, "createdAt", "updatedAt")},
    sortable=("name", "code", "type", "city", "state", "isPrimary", "isActive", "createdAt",
              "updatedAt"),
    searchable=("name", "code", "description", "street", "city", "state", "country", "phone",
                "email", "managerName", "managerEmail"),
    filterable={"type": ("$eq", "$in"), "isPrimary": ("$eq",), "isActive": ("$eq",)},
    default_sort=(("isPrimary", "DESC"), ("name", "ASC")),
)
SCOPED = 'b."tenantId" = :tenant AND b."deletedAt" IS NULL'
