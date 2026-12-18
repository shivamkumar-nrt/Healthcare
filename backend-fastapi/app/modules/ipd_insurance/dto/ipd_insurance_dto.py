"""Request validation schemas for the IPD insurance tab."""

from app.core.dto import Field, number, string, uuid_value

POLICY_FIELDS = {
    "patientInsuranceLinkId": Field(*uuid_value("patientInsuranceLinkId"), optional=True)}
PRE_AUTH_FIELDS = {
    "procedure": Field(*string("procedure", 500, 1)),
    "estimatedAmount": Field(*number("estimatedAmount", 0, None, None)),
    "diagnosis": Field(*string("diagnosis", 2000), optional=True),
    "hbpPackageId": Field(*uuid_value("hbpPackageId"), optional=True),
}
