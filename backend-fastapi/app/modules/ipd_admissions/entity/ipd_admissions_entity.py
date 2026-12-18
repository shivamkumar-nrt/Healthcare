"""Admissions constants."""

TYPES = ("Emergency", "Planned", "Referral")
PAYMENT = ("Cash", "Insurance", "Corporate")
NUMERIC = ("advanceDeposit", "totalCharges")

ID_PATTERNS = {"Aadhaar": r"[2-9][0-9]{11}", "PAN": r"[A-Z]{5}[0-9]{4}[A-Z]",
               "Voter ID": r"[A-Z]{3}[0-9]{7}", "Driving Licence": r"[A-Z0-9]{10,20}",
               "Passport": r"[A-Z][0-9]{7}"}
OPEN_STAY_INDEXES = ("UQ_ipd_bed_stays_open_bed", "UQ_ipd_bed_stays_open_admission",
                     "UQ_hospital_bed_current_admission")
EDIT_FIELDS = ("doctorId", "departmentId", "admissionType", "expectedDischarge",
               "provisionalDiagnosis", "icdCode", "chiefComplaints", "referralSource",
               "paymentMode", "insuranceProvider", "policyNumber", "advanceDeposit",
               "totalCharges", "emergencyContact", "emergencyPhone", "relationship", "notes",
               "isMlc", "mlcNumber", "mlcPoliceStation", "mlcInformedOn", "mlcOfficerName")
REDACTED = ("emergencyContact", "emergencyPhone", "relationship", "notes", "mlcOfficerName",
            "provisionalDiagnosis")
