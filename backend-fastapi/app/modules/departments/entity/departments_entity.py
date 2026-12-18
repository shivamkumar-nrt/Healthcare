"""Department entity: table mapping, column lists and list-query config."""

from app.common.pipes.pagination import Config

TABLE = "departments"
TYPES = ("Clinical", "Non-Clinical", "Support")
OPTIONAL_TEXT = ("headDoctorName", "floor", "extension", "description")
FIELDS = ("name", "code", "type", *OPTIONAL_TEXT, "isActive")

SELECT = (
    'd.id, d.name, d.code, d.type::text AS type, d.description, d."headDoctorName", d.floor,'
    ' d.extension, d."isActive", d."createdAt", d."updatedAt"'
)
COLUMNS = {
    **{name: f'd."{name}"' for name in (*FIELDS, "createdAt", "updatedAt")},
    "type": "d.type",
}
SCOPED = 'd."tenantId" = :tenant AND d."deletedAt" IS NULL'
PAGINATION = Config(
    columns=COLUMNS,
    sortable=("name", "code", "type", "headDoctorName", "floor", "isActive", "createdAt", "updatedAt"),
    searchable=("name", "code", "type", "headDoctorName", "floor", "extension", "description"),
    filterable={"isActive": ("$eq",)},
    default_sort=(("name", "ASC"),),
)
