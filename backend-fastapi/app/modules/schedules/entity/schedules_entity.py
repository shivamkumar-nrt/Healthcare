"""Schedule entity: column lists, list-query config and constants."""

from app.common.pipes.pagination import Config

DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
SESSION_TYPES = ("OPD", "Surgery", "Teleconsultation", "Procedure")
LEAVE_TYPES = ("Sick Leave", "Personal Leave", "Vacation", "Conference", "Emergency", "Other")
LEAVE_STATUSES = ("Pending", "Approved", "Rejected")
APPROVERS = ["tenant:schedule:update"]
CLINICIAN_ROLES = ("doctors", "aesthetic consultant", "therapist", "dermatologist",
                   "aesthetic consultant / counsellor")
BRANCH_ADMIN_ROLES = ("clinic coordinator / branch manager", "branch admin")
PEOPLE = ("doctor", "coveringDoctor", "reviewedBy")

SELECT = (
    's.id, s."tenantId", s."doctorId", s."departmentId", s."branchId", s."isArchived",'
    ' s."createdAt", s."updatedAt", u.id AS "userId", u.email, p."firstName", p."lastName",'
    ' p.specialization, d.name AS "departmentName", b.name AS "branchName",'
    ' b."isPrimary" AS "branchPrimary"'
)
SOURCE = (
    'schedules s LEFT JOIN users u ON u.id = s."doctorId" AND u."deletedAt" IS NULL'
    ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
    ' LEFT JOIN departments d ON d.id = s."departmentId" AND d."deletedAt" IS NULL'
    ' LEFT JOIN branches b ON b.id = s."branchId" AND b."deletedAt" IS NULL'
)
COLUMNS = {
    "createdAt": 's."createdAt"', "updatedAt": 's."updatedAt"',
    "department.name": "d.name", "branch.name": "b.name",
    "doctor.profile.firstName": 'p."firstName"', "doctor.profile.lastName": 'p."lastName"',
    "doctor.profile.specialization": "p.specialization",
    "doctorId": 's."doctorId"', "departmentId": 's."departmentId"',
    "branchId": 's."branchId"', "isArchived": 's."isArchived"',
}
PAGINATION = Config(
    columns=COLUMNS,
    sortable=("createdAt", "updatedAt", "department.name", "branch.name",
              "doctor.profile.firstName", "doctor.profile.lastName"),
    searchable=("doctor.profile.firstName", "doctor.profile.lastName",
                "doctor.profile.specialization", "department.name"),
    filterable={"doctorId": ("$eq", "$in"), "departmentId": ("$eq", "$in"),
                "branchId": ("$eq", "$in"), "isArchived": ("$eq",)},
    default_sort=(("createdAt", "DESC"),),
)


def _person_join(alias: str) -> str:
    person, profile = f"{alias}_u", f"{alias}_p"
    return (f' LEFT JOIN users {person} ON {person}.id = l."{alias}Id"'
            f' AND {person}."deletedAt" IS NULL'
            f' LEFT JOIN user_profiles {profile} ON {profile}."userId" = {person}.id'
            f' AND {profile}."deletedAt" IS NULL')


def _person_columns(alias: str) -> str:
    return (f'{alias}_u.id AS "{alias}_id", {alias}_u.email AS "{alias}_email",'
            f' {alias}_p."firstName" AS "{alias}_firstName",'
            f' {alias}_p."lastName" AS "{alias}_lastName",'
            f' {alias}_p.specialization AS "{alias}_specialization"')


LEAVE_SELECT = (
    'SELECT l.id, l."tenantId", l."doctorId", l."startDate", l."endDate", l."leaveType", l.reason,'
    ' l.status, l."appliedOn", l."coveringDoctorId", l."notifyPatients", l.notes,'
    ' l."reviewedById", l."reviewedOn", ' + ", ".join(_person_columns(a) for a in PEOPLE)
    + " FROM schedule_leave_requests l" + "".join(_person_join(a) for a in PEOPLE)
    + ' WHERE l."tenantId" = :tenant AND l."deletedAt" IS NULL'
)
