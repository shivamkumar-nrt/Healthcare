"""IPD bed entities: permission set, status vocabularies and the location joins."""

from datetime import timedelta

# ipd-permissions.ts
VIEW = tuple(f"tenant:ipd.admission:{a}"
             for a in ("read", "create", "update", "transfer", "discharge"))

BED_STATUSES = ("Vacant", "Occupied", "Reserved", "Under Cleaning", "Out of Service")

MAX_BEDS = 3000
ALLOWED_FROM = {"Vacant": ("Under Cleaning", "Out of Service"),
                "Out of Service": ("Vacant", "Under Cleaning")}
SUMMARY = {"Occupied": "occupied", "Reserved": "reserved", "Under Cleaning": "cleaning",
           "Out of Service": "outOfService"}
KEYS = ("occupied", "vacant", "reserved", "cleaning", "outOfService")

# Joined rows a soft delete hides, as TypeORM's joins do.
LIVE_LOCATION = (' JOIN procedure_rooms r ON r.id = b."roomId" AND r."deletedAt" IS NULL'
                 ' JOIN hospital_wards w ON w.id = r."wardId" AND w."deletedAt" IS NULL'
                 ' JOIN hospital_floors f ON f.id = w."floorId" AND f."deletedAt" IS NULL'
                 ' JOIN hospital_buildings bl ON bl.id = f."buildingId" AND bl."deletedAt" IS NULL')
LOCATION_COLUMNS = ('b.id AS "bedId", b."bedNumber", b.category, b."roomId", r.name AS "roomName",'
                    ' r.type AS "roomType", w.id AS "wardId", w.name AS "wardName",'
                    ' w."wardType", w."ratePerDay", f.id AS "floorId", f.name AS "floorName",'
                    ' f."floorNumber", bl.id AS "buildingId", bl.name AS "buildingName"')
FUTURE = timedelta(minutes=5)

CLINICIAN_ROLES = ("doctors", "aesthetic consultant", "therapist", "dermatologist",
                   "aesthetic consultant / counsellor")

# The beds a board lists: this clinic's, not deleted, active or still occupied.
BED_SCOPE = ('b."tenantId" = :tenant', 'b."deletedAt" IS NULL',
             "(b.\"isActive\" = true OR b.status = 'Occupied')")
