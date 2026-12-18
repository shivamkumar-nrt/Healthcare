"""Patient insurance link entity: table, relations, column lists and list-query config."""

from datetime import timedelta

from app.common.pipes.pagination import Config

PMJAY_FIELDS = ("pmjayFamilyId", "pmjayBeneficiaryName", "pmjayGender", "pmjayAge", "pmjayState",
                "pmjayDistrict", "pmjayCategory", "pmjayCardStatus", "pmjayValidTill",
                "patientMatchStatus", "patientMatchRemarks")

TABLE = "patient_insurance_links"
ENTITY = "patient_insurance_link"
MISSING = "Patient insurance link not found"
OTP_TTL = timedelta(minutes=10)
OTP_MAX_ATTEMPTS = 5

RELATIONS = {
    "admission": ("admissionId", "ipd_admissions", None),
    "branch": ("branchId", "branches", None),
    "patient": ("patientId", "patients", None),
    "policy": ("policyId", "policies", None),
    "insurer": ("insurerId", "insurance_providers",
                {"providerType": ("providerTypeId", "insurance_provider_types", None)}),
    "tpa": ("tpaId", "insurance_tpas", None),
    "claimType": ("claimTypeId", "insurance_claim_types", None),
}

FILTERABLE = ("patientId", "appointmentId", "admissionId", "verificationStatus", "isActive")
PAGINATION = Config(
    columns={**{name: f't."{name}"' for name in
                ("memberId", "createdAt", "policyNumberSnapshot", "cardReference", *FILTERABLE)},
             "patient.fullName": 'p."fullName"', "patient.patientNumber": 'p."patientNumber"'},
    sortable=("memberId", "verificationStatus", "isActive", "createdAt"),
    searchable=("memberId", "policyNumberSnapshot", "cardReference", "patient.fullName",
                "patient.patientNumber"),
    default_sort=(("createdAt", "DESC"),),
    filterable={name: ("$eq",) for name in FILTERABLE},
)

FROM_ROW = (
    "branchId", "patientId", "appointmentId", "policyId", "insurerId", "tpaId", "claimTypeId",
    "memberId", "policyNumberSnapshot", "cardReference", "verificationStatus",
    "verificationRemarks", "verifiedAt", *PMJAY_FIELDS, "kycStatus", "kycVerifiedAt",
    "consentGiven", "consentMode", "consentCapturedAt", "isActive", "createdAt", "admissionId",
    "updatedAt")
INSTANTS = ("verifiedAt", "kycVerifiedAt", "consentCapturedAt", "createdAt", "updatedAt")
