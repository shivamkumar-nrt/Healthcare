"""Auth entity: constants, messages and the account SELECT."""

MAX_PASSWORD = 128
QUARTER_HOUR = 900
CHALLENGE_TTL_SECONDS = 600

RESET = "password_reset"
SETUP = "account_setup"
# Every outstanding proof that lets somebody set this account's password.
PASSWORD_GRANTING = (RESET, SETUP)
LOGIN_PURPOSES = ("login", "login_remember", "login_sms", "login_sms_remember")
INVALID_RESET = "Invalid or expired OTP"
INVALID_LINK = (
    'This link is invalid or has expired. Use "Forgot password" on your clinic sign-in page'
    " to get a new code."
)
FORGOT_MESSAGE = (
    "If that email address is in our database, we will send you an email to reset your password."
)
EXPIRED_PASSWORD = "Your password has expired. Please reset your password."
CLOSED_CLINIC = (
    "Your clinic account is suspended or no longer active. Please contact Klinivate support."
)
PRIVILEGED_ROLES = (
    "director", "clinic coordinator / branch manager", "accounts", "owner super admin",
    "accounts user",
)

PROFILE_FIELDS = (
    "firstName", "lastName", "phoneNumber", "department", "jobRole", "bio", "location",
    "timezone", "language", "dateFormat", "timeFormat", "avatar",
)

USER_SELECT = (
    "SELECT u.*, t.id AS t_id, t.slug AS t_slug, t.name AS t_name, t.status::text AS t_status,"
    ' t.type::text AS t_type, t."hostTenantId" AS t_host, t."suspendedAt" AS t_suspended,'
    " h.slug AS h_slug, h.name AS h_name, r.id AS r_id, r.name AS r_name,"
    " r.scope::text AS r_scope FROM users u"
    ' LEFT JOIN tenants t ON t.id = u."tenantId" AND t."deletedAt" IS NULL'
    ' LEFT JOIN tenants h ON h.id = t."hostTenantId" AND h."deletedAt" IS NULL'
    ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
    ' WHERE u."deletedAt" IS NULL'
)
