"""Procedure rooms: table, SELECT/source, list-query config and constants."""

from app.common.pipes.pagination import Config

TYPE = "procedure_rooms"
SELECT = 'r.*, br.name AS "branchName", fl."buildingId", w.name AS "wardName"'
SOURCE = (
    "procedure_rooms r"
    ' LEFT JOIN branches br ON br.id = r."branchId" AND br."deletedAt" IS NULL'
    ' LEFT JOIN hospital_floors fl ON fl.id = r."floorId" AND fl."deletedAt" IS NULL'
    ' LEFT JOIN hospital_wards w ON w.id = r."wardId" AND w."deletedAt" IS NULL')
SCOPED = 'r."tenantId" = :tenant AND r."deletedAt" IS NULL'
_FILTER = ("$eq", "$in")
PAGINATION = Config(
    columns={c: f'r."{c}"' for c in ("name", "code", "type", "floor", "building", "status",
                                     "createdAt", "floorId", "wardId", "isActive")},
    sortable=("name", "code", "type", "floor", "building", "status", "createdAt"),
    searchable=("name", "code", "type", "floor", "building"),
    filterable={"type": _FILTER, "status": _FILTER, "floorId": _FILTER, "floor": _FILTER,
                "building": _FILTER, "wardId": (*_FILTER, "$null"), "isActive": ("$eq",)},
    default_sort=(("createdAt", "DESC"),),
    default_limit=10, max_limit=100,
)
JSON_COLUMNS = ("features", "operatingHours", "equipment")
