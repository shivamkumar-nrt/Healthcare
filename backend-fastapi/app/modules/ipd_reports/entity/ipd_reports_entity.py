"""IPD report constants and shared SQL fragments."""

ON_TIME_MINUTES = 60
MAX_WINDOW_DAYS = 365

WARD_JOIN = ('LEFT JOIN hospital_beds hb ON hb.id = a."bedId"'
             ' LEFT JOIN procedure_rooms pr ON pr.id = hb."roomId"'
             ' LEFT JOIN hospital_wards w ON w.id = pr."wardId"')
# Every report narrows one table by tenant, branch and soft delete.
OWN = ('{0}."tenantId" = :t AND {0}."branchId" = ANY(CAST(:b AS uuid[]))'
       ' AND {0}."deletedAt" IS NULL')
PERIOD = '{0} >= CAST(:start AS timestamp) AND {0} < CAST(:end AS timestamp)'
ADMITTED = PERIOD.format('a."admittedOn"')
SCHEDULED = PERIOD.format('m."scheduledAt"')
SIGNED = PERIOD.format('"signedAt"')
RECEIVED = PERIOD.format('"receivedAt"')
ISSUED = PERIOD.format('"issuedAt"')

_DUE = 'NOT m."isPrn" AND m.status'
_DELAY = 'ABS(EXTRACT(EPOCH FROM (m."administeredAt" - m."scheduledAt")))'
_HIGH = 'm."isHighAlert" AND m.status = \'Administered\''
# MAR counters: key -> WHERE fragment over medication administrations `m`.
MAR_FILTERS = {
    "due": f"{_DUE} <> 'Cancelled' AND m.\"scheduledAt\" < CAST(:now AS timestamp)",
    "onTime": f"{_DUE} = 'Administered' AND {_DELAY} <= :limit",
    "late": f"{_DUE} = 'Administered' AND {_DELAY} > :limit",
    "notGiven": f"{_DUE} IN ('Held','Refused','Omitted')",
    "missed": "NOT m.\"isPrn\" AND (m.status = 'Missed' OR (m.status = 'Pending' AND"
              " m.\"scheduledAt\" < CAST(:now AS timestamp) - INTERVAL '1 hour'))",
    "prnGiven": "m.\"isPrn\" AND m.status = 'Administered'",
    "highAlertGiven": _HIGH,
    "highAlertWithoutSecondCheck": f'{_HIGH} AND m."secondCheckedByUserId" IS NULL',
}
