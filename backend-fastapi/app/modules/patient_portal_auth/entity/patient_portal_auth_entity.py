"""Patient portal auth entity: tables, column lists and constants."""

PATIENTS = "patients"
OTPS = "patient_otps"
LINKS = "patient_tenant_links"

TOKEN_TYPE = "patient_phone_verification"
TTL_MINUTES = {"login": 10, "register": 10, "password_setup": 10, "password_reset": 15}
CODE_LIMIT = 5

PATIENT_COLUMNS = ('id::text AS id, "patientNumber", "fullName", email, phone, gender,'
                   ' "dateOfBirth", avatar, password, status::text AS status, "familyRelation",'
                   ' "createdAt"')
