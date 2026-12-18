"""Role change request entity: statuses and the SELECT that joins user, roles and reviewer."""

STATUSES = ("Pending", "Approved", "Rejected")
REVIEW_PAGE_URL = "/administration/staff"

SELECT = (
    'SELECT q.id, q."userId", q."requestedRoleId", q.reason, q.status, q."createdAt",'
    ' q."reviewedAt", q."reviewNote", u.email, up."firstName", up."lastName",'
    ' rr.name AS "requestedName", cr.name AS "currentName", v.id AS "reviewerId",'
    ' v.email AS "reviewerEmail", vp."firstName" AS "reviewerFirst",'
    ' vp."lastName" AS "reviewerLast" FROM role_change_requests q'
    ' LEFT JOIN users u ON u.id = q."userId" AND u."deletedAt" IS NULL'
    ' LEFT JOIN user_profiles up ON up."userId" = u.id AND up."deletedAt" IS NULL'
    ' LEFT JOIN roles rr ON rr.id = q."requestedRoleId" AND rr."deletedAt" IS NULL'
    ' LEFT JOIN roles cr ON cr.id = q."currentRoleId" AND cr."deletedAt" IS NULL'
    ' LEFT JOIN users v ON v.id = q."reviewedById" AND v."deletedAt" IS NULL'
    ' LEFT JOIN user_profiles vp ON vp."userId" = v.id AND vp."deletedAt" IS NULL'
    ' WHERE q."tenantId" = :tenant AND q."deletedAt" IS NULL'
)
