"""Prescription dispensing entities: carry-over window, sort columns and shared SELECT fragments."""

CARRY_OVER_DAYS = 7
SORTS = {"appointmentDate": 'a."appointmentDate"', "startTime": 'a."startTime"',
         "patientName": 'pt."fullName"', "doctorName": 'up."firstName"',
         "createdAt": 'p."createdAt"'}
ROW = ('SELECT p.id, p."appointmentId", a."patientId", a."branchId", a."appointmentDate",'
       ' a."startTime", pt."patientNumber", pt."fullName", pt.phone, b.name AS "branchName",'
       ' d.name AS department, u.email AS "doctorEmail", up."firstName", up."lastName"'
       ' FROM appointment_prescriptions p JOIN appointments a ON a.id = p."appointmentId"'
       ' AND a."deletedAt" IS NULL LEFT JOIN patients pt ON pt.id = a."patientId" AND'
       ' pt."deletedAt" IS NULL LEFT JOIN branches b ON b.id = a."branchId" AND'
       ' b."deletedAt" IS NULL LEFT JOIN departments d ON d.id = a."departmentId" AND'
       ' d."deletedAt" IS NULL LEFT JOIN users u ON u.id = a."doctorId" AND u."deletedAt" IS NULL'
       ' LEFT JOIN user_profiles up ON up."userId" = u.id AND up."deletedAt" IS NULL')
LOOKBACK_DAYS = 30
CONTEXT_SQL = ('SELECT p.*, a."patientId" AS "visitPatientId", a."branchId" AS "visitBranchId",'
               ' a."prescriptionStatus" AS "signed" FROM appointment_prescriptions p JOIN'
               ' appointments a ON a.id = p."appointmentId" AND a."deletedAt" IS NULL WHERE'
               ' p."tenantId" = :t AND p."deletedAt" IS NULL')
