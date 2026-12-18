"""Buildings, floors, wards and beds: table names, list-query configs and constants."""

from app.common.pipes.pagination import Config

LIVE = '"deletedAt" IS NULL'
IPD_MANAGED = ("Occupied", "Reserved")
_TIMES = ("createdAt", "updatedAt")


def _config(sortable: tuple, searchable: tuple, filterable: dict, default: str) -> Config:
    return Config(
        columns={c: f't."{c}"' for c in {*sortable, *searchable, *filterable}},
        sortable=sortable, searchable=searchable, default_sort=((default, "ASC"),),
        filterable=filterable, default_limit=20, max_limit=200,
    )


_EQ = ("$eq",)
BUILDINGS = _config(("name", "code", "isActive", *_TIMES), ("name", "code"),
                    {"isActive": _EQ, "branchId": _EQ}, "name")
FLOORS = _config(("name", "floorNumber", "isActive", *_TIMES), ("name",),
                 {"isActive": _EQ, "buildingId": _EQ}, "floorNumber")
WARDS = _config(("name", "code", "wardType", "ratePerDay", "isActive", *_TIMES),
                ("name", "code", "wardType"), {"isActive": _EQ, "floorId": _EQ}, "name")
BEDS = _config(("bedNumber", "status", "category", "isActive", *_TIMES), ("bedNumber",),
               {"isActive": _EQ, "roomId": _EQ, "branchId": _EQ, "status": _EQ,
                "category": ("$eq", "$in")}, "bedNumber")

_BUILDING_JOIN = 'JOIN hospital_buildings b ON b.id = {on} AND b."deletedAt" IS NULL'
SOURCES = {
    "hospital_floors": (
        "hospital_floors t " + _BUILDING_JOIN.format(on='t."buildingId"'), "b"),
    "hospital_wards": (
        'hospital_wards t JOIN hospital_floors f ON f.id = t."floorId" AND f."deletedAt" IS NULL '
        + _BUILDING_JOIN.format(on='f."buildingId"'), "b"),
}
