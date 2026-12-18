"""Blood bank report limits, permission keys and filter names."""

MAX_LIMIT = 100
EXPORT_ROW_CAP = 10000
DONOR_PHI = "tenant:blood_bank.donor:read"
PATIENT_PHI = "tenant:blood_bank.request:read"
QUERY_FILTERS = ("bloodBankId", "bloodGroup", "componentCode", "status", "departmentId",
                 "doctorUserId", "donorId", "patientId", "unitNumber", "requestNumber",
                 "collectionNumber", "reasonCode", "userId")
SETTING_LABELS = {"nearExpiryHours": "The near-expiry window",
                  "criticalStockThreshold": "The critical stock threshold"}
