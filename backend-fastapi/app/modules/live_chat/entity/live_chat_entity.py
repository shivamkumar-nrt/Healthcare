"""Live chat entity: tables, SELECT lists, where fragments and constants."""

TYPING_TTL_SECONDS = 5
PATIENT_TYPES = ("patient_clinic", "patient_staff")
ENTITY = "live_chat_conversation"
NOT_FOUND = "Live chat conversation not found"

CONVERSATIONS = (
    'SELECT c.id::text AS id, c.type::text AS type, c.status::text AS status,'
    ' c."tenantId"::text AS "tenantId", c."patientId"::text AS "patientId",'
    ' c."assignedUserId"::text AS "assignedUserId", c.subject, c."lastMessagePreview",'
    ' c."lastMessageAt", c."createdByUserId"::text AS "createdByUserId",'
    ' c."memberUserIds"::text[] AS "memberUserIds", t.name AS "tenantName",'
    ' p."fullName" AS "patientName", p.avatar AS "patientAvatar"'
    ' FROM live_chat_conversations c'
    ' LEFT JOIN tenants t ON t.id = c."tenantId" AND t."deletedAt" IS NULL'
    ' LEFT JOIN patients p ON p.id = c."patientId" AND p."deletedAt" IS NULL'
    ' WHERE c."deletedAt" IS NULL AND '
)
NEWEST_FIRST = ' ORDER BY c."lastMessageAt" DESC NULLS LAST, c."createdAt" DESC'

MESSAGES = (
    'SELECT m.id::text AS id, m."conversationId"::text AS "conversationId",'
    ' m."tenantId"::text AS "tenantId", m."senderType"::text AS "senderType",'
    ' m."senderUserId"::text AS "senderUserId", m."senderPatientId"::text AS "senderPatientId",'
    ' m.body, m.attachment, m."createdAt", u.id AS "userFound", u.email, pr."firstName",'
    ' pr."lastName", pr.avatar AS "userAvatar", p."fullName" AS "patientName",'
    ' p.avatar AS "patientAvatar" FROM live_chat_messages m'
    ' LEFT JOIN users u ON u.id = m."senderUserId" AND u."deletedAt" IS NULL'
    ' LEFT JOIN user_profiles pr ON pr."userId" = u.id AND pr."deletedAt" IS NULL'
    ' LEFT JOIN patients p ON p.id = m."senderPatientId" AND p."deletedAt" IS NULL'
    ' WHERE m."deletedAt" IS NULL AND '
)

STAFF = (
    'SELECT u.id::text AS id, u.email, u."tenantId"::text AS "tenantId", pr."firstName",'
    ' pr."lastName", pr.avatar, pr."jobRole", pr.department, pr.designation, r.name AS "roleName"'
    ' FROM users u LEFT JOIN user_profiles pr ON pr."userId" = u.id AND pr."deletedAt" IS NULL'
    ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
    ' WHERE u."deletedAt" IS NULL AND '
)
ACTIVE_STAFF = 'u."userType" = \'TENANT\' AND u."isActive"'

# Where fragments for the conversation SELECT (alias c).
BY_ID = "c.id = :id"
FOR_TENANT = 'c.id = :id AND c."tenantId" = :t'
FOR_ADMIN = "c.id = :id AND c.type = 'platform_support'"
FOR_PATIENT = ('c.id = :id AND c."patientId" = :p'
               " AND c.type IN ('patient_clinic', 'patient_staff')")
SINGLETON = 'c."tenantId" = :t AND c.type = :kind'
PATIENT_CLINIC = 'c."patientId" = :p AND c."tenantId" = :t AND c.type = \'patient_clinic\''
TENANT_LIST = (
    'c."tenantId" = :t AND ('
    "c.type IN ('platform_support', 'tenant_internal', 'patient_clinic')"
    " OR (c.type = 'tenant_staff' AND (c.\"createdByUserId\" = :u OR c.\"assignedUserId\" = :u))"
    " OR (c.type = 'tenant_group' AND c.\"memberUserIds\" @> ARRAY[CAST(:u AS uuid)])"
    " OR (c.type = 'patient_staff' AND c.\"assignedUserId\" = :u))")
ADMIN_LIST = "c.type = 'platform_support'"
PATIENT_LIST = 'c."patientId" = :p AND c.type IN (\'patient_clinic\', \'patient_staff\')'
STAFF_PAIR = (
    'c."tenantId" = :t AND c.type = \'tenant_staff\' AND (('
    'c."createdByUserId" = :u AND c."assignedUserId" = :o) OR ('
    'c."createdByUserId" = :o AND c."assignedUserId" = :u))')
PATIENT_STAFF_CHAT = ('c."tenantId" = :t AND c."patientId" = :p AND c."assignedUserId" = :a'
                      " AND c.type = 'patient_staff'")
