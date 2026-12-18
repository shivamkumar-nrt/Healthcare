"""Port of blood-bank-reports.datasets.ts: what each report reads.

A dataset's joins carry the NestJS relation path (`property`) the columns read
through. Expressions are written `alias.property`; `quote` turns them into quoted
column names.
"""

import math
import re
from datetime import UTC, date, datetime

NOW_UTC = "(now() AT TIME ZONE 'UTC')"
TODAY_UTC = f"({NOW_UTC})::date"


def col(key, label, path, phi=None):
    return {"key": key, "label": label, "path": path, "phi": phi, "compute": None,
            "reads": path}


def plain(number: float):
    """JavaScript has one number type: 30.0 serialises as 30."""
    return int(number) if number == int(number) else number


def _remaining_days(value, now: datetime):
    if not isinstance(value, str) or not re.match(r"\d{4}-\d{2}-\d{2}", value):
        return None
    return max(0, (date.fromisoformat(value[:10]) - now.astimezone(UTC).date()).days)


def _hours_to_expiry(expires, now: datetime):
    if not isinstance(expires, datetime):
        return None
    hours = (expires - now).total_seconds() / 3600
    return plain(math.floor(hours * 10 + 0.5) / 10)


remaining_days = {"key": "remainingDays", "label": "Remaining days", "path": None, "phi": None,
                  "compute": _remaining_days, "reads": "nextEligibleDate"}
hours_to_expiry = {"key": "hoursToExpiry", "label": "Hours to expiry", "path": None,
                   "phi": None, "compute": _hours_to_expiry, "reads": "expiresAt"}


def donor_phi(path):
    return col("donorName", "Donor name", f"{path}.fullName", "donor")


patient_phi = col("patientName", "Patient name", "patient.fullName", "patient")


def bank_column(path, key="bankCode"):
    return col(key, "Blood bank", f"{path}.code")


def join(alias, table, prop, on, lazy=False):
    return {"alias": alias, "table": table, "property": prop, "on": on, "lazy": lazy}


def bank(alias, fk, prop="bloodBank", as_="bb"):
    return join(as_, "blood_banks", prop, f"{as_}.id = {alias}.{fk}")


def unit(alias, prop="unit"):
    return join("u", "blood_bank_units", prop, f"u.id = {alias}.unitId")


def component(alias, prop="component"):
    return join("k", "blood_bank_components", prop, f"k.id = {alias}.componentId")


def patient(on, prop="patient"):
    return join("p", "patients", prop, on)


def reason_master(alias, master_type):
    return join("rm", "blood_bank_masters", "reasonMaster",
                f"rm.tenantId = {alias}.tenantId AND rm.type = '{master_type}'"
                f" AND rm.code = {alias}.reasonCode", lazy=True)


def dataset(table, alias, date_column, *, joins=(), filters, columns, sortable, searchable,
            default_sort, soft_delete=True):
    return {"table": table, "alias": alias, "date_column": f"{alias}.{date_column}",
            "joins": list(joins), "filters": filters, "columns": columns, "sortable": sortable,
            "searchable": searchable, "default_sort": default_sort, "soft_delete": soft_delete}


_COMPONENT_UNIT = join("u", "blood_bank_units", "component.unit", "u.id = k.unitId")


DATASETS = {
    "donors": dataset(
        "blood_bank_donors", "d", "createdAt",
        filters={"bloodGroup": ["d.bloodGroup"], "status": ["d.status"], "donorId": ["d.id"],
                 "patientId": ["d.patientId"]},
        columns=[
            col("donorNumber", "Donor number", "donorNumber"),
            col("fullName", "Donor name", "fullName", "donor"),
            col("contactNumber", "Contact", "contactNumber", "donor"),
            col("gender", "Gender", "gender"),
            col("bloodGroup", "Blood group", "bloodGroup"),
            col("status", "Status", "status"),
            col("eligibilityStatus", "Eligibility", "eligibilityStatus"),
            col("deferredUntil", "Deferred until", "deferredUntil"),
            col("deferralReason", "Deferral reason", "deferralReason"),
            col("lastDonationDate", "Last donation", "lastDonationDate"),
            col("nextEligibleDate", "Next eligible", "nextEligibleDate"),
            remaining_days,
            col("totalDonations", "Total donations", "totalDonations"),
            col("registeredAt", "Registered", "createdAt"),
        ],
        sortable=("donorNumber", "bloodGroup", "status", "eligibilityStatus", "lastDonationDate",
                  "nextEligibleDate", "totalDonations", "createdAt"),
        searchable=("donorNumber", "bloodGroup"), default_sort=("createdAt", "DESC")),
    "donations": dataset(
        "blood_bank_collections", "c", "collectedAt",
        joins=[join("dn", "blood_bank_donors", "donor", "dn.id = c.donorId"),
               bank("c", "bloodBankId")],
        filters={"bloodBankId": ["c.bloodBankId"], "bloodGroup": ["c.bloodGroup"],
                 "status": ["c.status"], "donorId": ["c.donorId"],
                 "collectionNumber": ["c.collectionNumber"], "userId": ["c.collectorUserId"]},
        columns=[
            col("collectionNumber", "Collection number", "collectionNumber"),
            col("collectedAt", "Collected at", "collectedAt"),
            col("donorNumber", "Donor number", "donor.donorNumber"),
            donor_phi("donor"),
            col("bloodGroup", "Blood group", "bloodGroup"),
            col("volumeMl", "Volume (ml)", "volumeMl"),
            col("collectionType", "Collection type", "collectionType"),
            col("donationType", "Donation type", "donationType"),
            col("status", "Status", "status"),
            bank_column("bloodBank"),
            col("collectorUserId", "Collector", "collectorUserId"),
        ],
        sortable=("collectionNumber", "collectedAt", "bloodGroup", "volumeMl", "status"),
        searchable=("collectionNumber", "bloodGroup"), default_sort=("collectedAt", "DESC")),
    "screenings": dataset(
        "blood_bank_donor_screenings", "s", "screenedAt",
        joins=[join("dn", "blood_bank_donors", "donor", "dn.id = s.donorId"),
               bank("s", "bloodBankId")],
        filters={"bloodBankId": ["s.bloodBankId"], "status": ["s.resultStatus"],
                 "donorId": ["s.donorId"], "userId": ["s.performedByUserId"],
                 "bloodGroup": ["dn.bloodGroup"]},
        columns=[
            col("screeningNumber", "Screening number", "screeningNumber"),
            col("screenedAt", "Screened at", "screenedAt"),
            col("donorNumber", "Donor number", "donorNumberRef"),
            donor_phi("donor"),
            col("bloodGroup", "Blood group", "donor.bloodGroup"),
            col("testType", "Test type", "testType"),
            col("resultStatus", "Result status", "resultStatus"),
            col("result", "Result", "result"),
            col("sampleId", "Sample", "sampleId"),
            bank_column("bloodBank"),
            col("verifiedAt", "Verified at", "verifiedAt"),
            col("performedByUserId", "Performed by", "performedByUserId"),
        ],
        sortable=("screeningNumber", "screenedAt", "testType", "resultStatus"),
        searchable=("screeningNumber", "donorNumberRef", "testType"),
        default_sort=("screenedAt", "DESC")),
    "tests": dataset(
        "blood_bank_tests", "t", "createdAt",
        joins=[unit("t")],
        filters={"bloodBankId": ["u.bloodBankId"], "bloodGroup": ["u.bloodGroup"],
                 "status": ["t.resultStatus"], "unitNumber": ["u.unitNumber"],
                 "donorId": ["u.donorId"], "userId": ["t.performedByUserId"]},
        columns=[
            col("unitNumber", "Unit number", "unit.unitNumber"),
            col("bloodGroup", "Blood group", "unit.bloodGroup"),
            col("testType", "Test type", "testType"),
            col("resultStatus", "Result status", "resultStatus"),
            col("result", "Result", "result"),
            col("performedAt", "Performed at", "performedAt"),
            col("verifiedAt", "Verified at", "verifiedAt"),
            col("performedByUserId", "Performed by", "performedByUserId"),
            col("verifiedByUserId", "Verified by", "verifiedByUserId"),
            col("labReference", "Lab reference", "labReference"),
            col("createdAt", "Recorded at", "createdAt"),
        ],
        sortable=("testType", "resultStatus", "performedAt", "createdAt"),
        searchable=("testType", "labReference"), default_sort=("createdAt", "DESC")),
    "units": dataset(
        "blood_bank_units", "u", "collectedAt",
        joins=[bank("u", "bloodBankId"),
               join("dn", "blood_bank_donors", "donor", "dn.id = u.donorId")],
        filters={"bloodBankId": ["u.bloodBankId"], "bloodGroup": ["u.bloodGroup"],
                 "status": ["u.status"], "unitNumber": ["u.unitNumber"], "donorId": ["u.donorId"]},
        columns=[
            col("unitNumber", "Unit number", "unitNumber"),
            col("collectedAt", "Collected at", "collectedAt"),
            col("donorNumber", "Donor number", "donor.donorNumber"),
            donor_phi("donor"),
            col("bloodGroup", "Blood group", "bloodGroup"),
            col("volumeMl", "Volume (ml)", "volumeMl"),
            col("status", "Status", "status"),
            col("releasedAt", "Released at", "releasedAt"),
            col("rejectionReason", "Rejection reason", "rejectionReason"),
            bank_column("bloodBank"),
        ],
        sortable=("unitNumber", "collectedAt", "bloodGroup", "status"),
        searchable=("unitNumber", "bloodGroup"), default_sort=("collectedAt", "DESC")),
    "components": dataset(
        "blood_bank_components", "k", "processedAt",
        joins=[unit("k"), bank("k", "bloodBankId")],
        filters={"bloodBankId": ["k.bloodBankId"], "bloodGroup": ["k.bloodGroup"],
                 "componentCode": ["k.componentCode"], "status": ["k.status"],
                 "unitNumber": ["u.unitNumber"], "donorId": ["u.donorId"]},
        columns=[
            col("componentNumber", "Component number", "componentNumber"),
            col("unitNumber", "Unit number", "unit.unitNumber"),
            col("componentCode", "Component", "componentCode"),
            col("bloodGroup", "Blood group", "bloodGroup"),
            col("volumeMl", "Volume (ml)", "volumeMl"),
            col("status", "Status", "status"),
            col("collectedAt", "Collected at", "collectedAt"),
            col("processedAt", "Processed at", "processedAt"),
            col("expiresAt", "Expires at", "expiresAt"),
            hours_to_expiry,
            bank_column("bloodBank"),
        ],
        sortable=("componentNumber", "componentCode", "bloodGroup", "status", "processedAt",
                  "expiresAt"),
        searchable=("componentNumber", "componentCode", "bloodGroup"),
        default_sort=("processedAt", "DESC")),
    "requests": dataset(
        "blood_bank_requests", "r", "createdAt",
        joins=[patient("p.id = r.patientId"),
               join("dp", "departments", "department", "dp.id = r.departmentId"),
               bank("r", "bloodBankId")],
        filters={"bloodBankId": ["r.bloodBankId"], "bloodGroup": ["r.bloodGroup"],
                 "componentCode": ["r.componentCode"], "status": ["r.status"],
                 "departmentId": ["r.departmentId"], "doctorUserId": ["r.doctorUserId"],
                 "patientId": ["r.patientId"], "requestNumber": ["r.requestNumber"],
                 "userId": ["r.requestedByUserId"]},
        columns=[
            col("requestNumber", "Request number", "requestNumber"),
            col("requestedAt", "Requested at", "createdAt"),
            col("requiredAt", "Required at", "requiredAt"),
            col("patientNumber", "Patient number", "patient.patientNumber"),
            col("patientName", "Patient name", "patient.fullName", "patient"),
            col("componentCode", "Component", "componentCode"),
            col("bloodGroup", "Blood group", "bloodGroup"),
            col("quantity", "Quantity", "quantity"),
            col("fulfilledQuantity", "Fulfilled", "fulfilledQuantity"),
            col("priority", "Priority", "priority"),
            col("status", "Status", "status"),
            col("department", "Department", "department.name"),
            col("wardName", "Ward", "wardName"),
            col("doctorUserId", "Doctor", "doctorUserId"),
            bank_column("bloodBank"),
        ],
        sortable=("requestNumber", "createdAt", "requiredAt", "status", "priority", "bloodGroup"),
        searchable=("requestNumber", "wardName", "bloodGroup"),
        default_sort=("createdAt", "DESC")),
    "crossMatches": dataset(
        "blood_bank_cross_matches", "x", "createdAt",
        joins=[join("r", "blood_bank_requests", "request", "r.id = x.requestId"),
               patient("p.id = r.patientId", "request.patient"),
               component("x"), _COMPONENT_UNIT],
        filters={"bloodBankId": ["k.bloodBankId"], "bloodGroup": ["k.bloodGroup"],
                 "componentCode": ["k.componentCode"], "status": ["x.status"],
                 "departmentId": ["r.departmentId"], "doctorUserId": ["r.doctorUserId"],
                 "patientId": ["x.patientId"], "unitNumber": ["u.unitNumber"],
                 "requestNumber": ["r.requestNumber"], "userId": ["x.performedByUserId"]},
        columns=[
            col("crossMatchNumber", "Cross-match number", "crossMatchNumber"),
            col("createdAt", "Created at", "createdAt"),
            col("requestNumber", "Request number", "request.requestNumber"),
            col("patientNumber", "Patient number", "request.patient.patientNumber"),
            col("patientName", "Patient name", "request.patient.fullName", "patient"),
            col("unitNumber", "Unit number", "component.unit.unitNumber"),
            col("componentNumber", "Component number", "component.componentNumber"),
            col("componentCode", "Component", "component.componentCode"),
            col("bloodGroup", "Blood group", "component.bloodGroup"),
            col("sampleReference", "Sample", "sampleReference"),
            col("status", "Status", "status"),
            col("performedAt", "Performed at", "performedAt"),
            col("verifiedAt", "Verified at", "verifiedAt"),
            col("performedByUserId", "Performed by", "performedByUserId"),
        ],
        sortable=("crossMatchNumber", "createdAt", "status", "performedAt"),
        searchable=("crossMatchNumber", "sampleReference"), default_sort=("createdAt", "DESC")),
    "issues": dataset(
        "blood_bank_issues", "i", "issuedAt",
        joins=[join("r", "blood_bank_requests", "request", "r.id = i.requestId"),
               patient("p.id = i.patientId"), component("i"), _COMPONENT_UNIT,
               join("dp", "departments", "receivingDepartment",
                    "dp.id = i.receivingDepartmentId")],
        filters={"bloodBankId": ["k.bloodBankId"], "bloodGroup": ["k.bloodGroup"],
                 "componentCode": ["k.componentCode"], "status": ["i.status"],
                 "departmentId": ["i.receivingDepartmentId"], "doctorUserId": ["r.doctorUserId"],
                 "patientId": ["i.patientId"], "unitNumber": ["u.unitNumber"],
                 "requestNumber": ["r.requestNumber"], "userId": ["i.issuedByUserId"]},
        columns=[
            col("issueNumber", "Issue number", "issueNumber"),
            col("issuedAt", "Issued at", "issuedAt"),
            col("requestNumber", "Request number", "request.requestNumber"),
            col("patientNumber", "Patient number", "patient.patientNumber"),
            patient_phi,
            col("unitNumber", "Unit number", "component.unit.unitNumber"),
            col("componentNumber", "Component number", "component.componentNumber"),
            col("componentCode", "Component", "component.componentCode"),
            col("bloodGroup", "Blood group", "component.bloodGroup"),
            col("department", "Department", "receivingDepartment.name"),
            col("status", "Status", "status"),
            col("doctorUserId", "Doctor", "request.doctorUserId"),
            col("issuedByUserId", "Issued by", "issuedByUserId"),
        ],
        sortable=("issueNumber", "issuedAt", "status"), searchable=("issueNumber",),
        default_sort=("issuedAt", "DESC")),
    "returns": dataset(
        "blood_bank_returns", "rt", "returnedAt",
        joins=[join("i", "blood_bank_issues", "issue", "i.id = rt.issueId"),
               join("r", "blood_bank_requests", "issue.request", "r.id = i.requestId"),
               patient("p.id = rt.patientId"),
               component("i", "issue.component"),
               join("u", "blood_bank_units", "issue.component.unit", "u.id = k.unitId")],
        filters={"bloodBankId": ["k.bloodBankId"], "bloodGroup": ["k.bloodGroup"],
                 "componentCode": ["k.componentCode"], "status": ["rt.status"],
                 "patientId": ["rt.patientId"], "unitNumber": ["u.unitNumber"],
                 "requestNumber": ["r.requestNumber"], "reasonCode": ["rt.reason"],
                 "userId": ["rt.returnedByUserId"], "departmentId": ["r.departmentId"],
                 "doctorUserId": ["r.doctorUserId"]},
        columns=[
            col("returnNumber", "Return number", "returnNumber"),
            col("returnedAt", "Returned at", "returnedAt"),
            col("issueNumber", "Issue number", "issue.issueNumber"),
            col("requestNumber", "Request number", "issue.request.requestNumber"),
            col("patientNumber", "Patient number", "patient.patientNumber"),
            patient_phi,
            col("unitNumber", "Unit number", "issue.component.unit.unitNumber"),
            col("componentCode", "Component", "issue.component.componentCode"),
            col("bloodGroup", "Blood group", "issue.component.bloodGroup"),
            col("reason", "Reason", "reason"),
            col("status", "Status", "status"),
            col("finalOutcome", "Outcome", "finalOutcome"),
            col("evaluation", "Evaluation", "evaluation"),
            col("evaluatedAt", "Evaluated at", "evaluatedAt"),
            col("returnedByUserId", "Returned by", "returnedByUserId"),
        ],
        sortable=("returnNumber", "returnedAt", "status", "finalOutcome"),
        searchable=("returnNumber", "reason"), default_sort=("returnedAt", "DESC")),
    "transfusions": dataset(
        "blood_bank_transfusions", "tf", "startedAt",
        joins=[join("i", "blood_bank_issues", "issue", "i.id = tf.issueId"),
               join("r", "blood_bank_requests", "issue.request", "r.id = i.requestId"),
               patient("p.id = tf.patientId"), component("tf"), _COMPONENT_UNIT],
        filters={"bloodBankId": ["k.bloodBankId"], "bloodGroup": ["k.bloodGroup"],
                 "componentCode": ["k.componentCode"], "status": ["tf.status"],
                 "patientId": ["tf.patientId"], "unitNumber": ["u.unitNumber"],
                 "requestNumber": ["r.requestNumber"], "departmentId": ["r.departmentId"],
                 "doctorUserId": ["r.doctorUserId"], "userId": ["tf.recordedByUserId"]},
        columns=[
            col("transfusionNumber", "Transfusion number", "transfusionNumber"),
            col("startedAt", "Started at", "startedAt"),
            col("endedAt", "Ended at", "endedAt"),
            col("status", "Status", "status"),
            col("requestNumber", "Request number", "issue.request.requestNumber"),
            col("patientNumber", "Patient number", "patient.patientNumber"),
            patient_phi,
            col("unitNumber", "Unit number", "component.unit.unitNumber"),
            col("componentCode", "Component", "component.componentCode"),
            col("bloodGroup", "Blood group", "component.bloodGroup"),
            col("recordedByUserId", "Recorded by", "recordedByUserId"),
        ],
        sortable=("transfusionNumber", "startedAt", "endedAt", "status"),
        searchable=("transfusionNumber",), default_sort=("startedAt", "DESC")),
    "reactions": dataset(
        "blood_bank_transfusion_reactions", "rx", "occurredAt",
        joins=[join("tf", "blood_bank_transfusions", "transfusion", "tf.id = rx.transfusionId"),
               unit("rx"), patient("p.id = rx.patientId")],
        filters={"bloodBankId": ["u.bloodBankId"], "bloodGroup": ["u.bloodGroup"],
                 "status": ["rx.investigationStatus"], "patientId": ["rx.patientId"],
                 "unitNumber": ["u.unitNumber"], "reasonCode": ["rx.category"],
                 "userId": ["rx.reportedByUserId"]},
        columns=[
            col("reactionNumber", "Reaction number", "reactionNumber"),
            col("occurredAt", "Occurred at", "occurredAt"),
            col("transfusionNumber", "Transfusion number", "transfusion.transfusionNumber"),
            col("patientNumber", "Patient number", "patient.patientNumber"),
            patient_phi,
            col("unitNumber", "Unit number", "unit.unitNumber"),
            col("bloodGroup", "Blood group", "unit.bloodGroup"),
            col("category", "Category", "category"),
            col("investigationStatus", "Investigation status", "investigationStatus"),
            col("reportedByUserId", "Reported by", "reportedByUserId"),
        ],
        sortable=("reactionNumber", "occurredAt", "investigationStatus"),
        searchable=("reactionNumber", "category"), default_sort=("occurredAt", "DESC")),
    "transfers": dataset(
        "blood_bank_transfers", "tr", "createdAt",
        joins=[bank("tr", "sourceBloodBankId", "sourceBloodBank", "sb"),
               bank("tr", "destinationBloodBankId", "destinationBloodBank", "db")],
        filters={"bloodBankId": ["tr.sourceBloodBankId", "tr.destinationBloodBankId"],
                 "status": ["tr.status"], "reasonCode": ["tr.reason"],
                 "userId": ["tr.requestedByUserId"]},
        columns=[
            col("transferNumber", "Transfer number", "transferNumber"),
            col("createdAt", "Created at", "createdAt"),
            col("status", "Status", "status"),
            col("sourceBank", "Source bank", "sourceBloodBank.code"),
            col("destinationBank", "Destination bank", "destinationBloodBank.code"),
            col("reason", "Reason", "reason"),
            col("approvedAt", "Approved at", "approvedAt"),
            col("dispatchedAt", "Dispatched at", "dispatchedAt"),
            col("receivedAt", "Received at", "receivedAt"),
            col("requestedByUserId", "Requested by", "requestedByUserId"),
        ],
        sortable=("transferNumber", "createdAt", "status", "dispatchedAt"),
        searchable=("transferNumber",), default_sort=("createdAt", "DESC")),
    "transferItems": dataset(
        "blood_bank_transfer_items", "ti", "createdAt",
        joins=[join("tr", "blood_bank_transfers", "transfer", "tr.id = ti.transferId"),
               bank("tr", "sourceBloodBankId", "transfer.sourceBloodBank", "sb"),
               bank("tr", "destinationBloodBankId", "transfer.destinationBloodBank", "db"),
               component("ti"), _COMPONENT_UNIT],
        filters={"bloodBankId": ["tr.sourceBloodBankId", "tr.destinationBloodBankId"],
                 "bloodGroup": ["k.bloodGroup"], "componentCode": ["k.componentCode"],
                 "status": ["tr.status"], "unitNumber": ["u.unitNumber"],
                 "reasonCode": ["tr.reason"], "userId": ["tr.requestedByUserId"]},
        columns=[
            col("transferNumber", "Transfer number", "transfer.transferNumber"),
            col("createdAt", "Created at", "createdAt"),
            col("status", "Transfer status", "transfer.status"),
            col("unitNumber", "Unit number", "component.unit.unitNumber"),
            col("componentNumber", "Component number", "component.componentNumber"),
            col("componentCode", "Component", "component.componentCode"),
            col("bloodGroup", "Blood group", "component.bloodGroup"),
            col("sourceBank", "Source bank", "transfer.sourceBloodBank.code"),
            col("destinationBank", "Destination bank", "transfer.destinationBloodBank.code"),
            col("dispatchedAt", "Dispatched at", "transfer.dispatchedAt"),
            col("receivedAt", "Received at", "receivedAt"),
        ],
        sortable=("createdAt", "receivedAt"), searchable=(), default_sort=("createdAt", "DESC")),
    "disposals": dataset(
        "blood_bank_disposals", "dp", "requestedAt",
        joins=[unit("dp"), component("dp"), bank("dp", "bloodBankId"),
               reason_master("dp", "DISPOSAL_REASON")],
        filters={"bloodBankId": ["dp.bloodBankId"], "bloodGroup": ["dp.bloodGroup"],
                 "componentCode": ["k.componentCode"], "status": ["dp.status"],
                 "unitNumber": ["u.unitNumber"], "reasonCode": ["dp.reasonCode"],
                 "userId": ["dp.requestedByUserId"]},
        columns=[
            col("disposalNumber", "Disposal number", "disposalNumber"),
            col("requestedAt", "Requested at", "requestedAt"),
            col("unitNumber", "Unit number", "unit.unitNumber"),
            col("componentNumber", "Component number", "component.componentNumber"),
            col("componentCode", "Component", "component.componentCode"),
            col("bloodGroup", "Blood group", "bloodGroup"),
            bank_column("bloodBank"),
            col("reasonCode", "Reason", "reasonCode"),
            col("category", "Category", "category"),
            col("previousStatus", "Previous status", "previousStatus"),
            col("status", "Status", "status"),
            col("approvedAt", "Approved at", "approvedAt"),
            col("disposedAt", "Disposed at", "disposedAt"),
            col("requestedByUserId", "Requested by", "requestedByUserId"),
        ],
        sortable=("disposalNumber", "requestedAt", "status", "disposedAt", "bloodGroup",
                  "reasonCode"),
        searchable=("disposalNumber", "reasonCode"), default_sort=("requestedAt", "DESC")),
    "wastage": dataset(
        "blood_bank_wastage", "w", "wastedAt",
        joins=[bank("w", "bloodBankId"), unit("w"), reason_master("w", "WASTAGE_REASON")],
        filters={"bloodBankId": ["w.bloodBankId"], "bloodGroup": ["w.bloodGroup"],
                 "componentCode": ["w.componentCode"], "status": ["w.status"],
                 "unitNumber": ["u.unitNumber"], "reasonCode": ["w.reasonCode"],
                 "userId": ["w.reportedByUserId"]},
        columns=[
            col("wastageNumber", "Wastage number", "wastageNumber"),
            col("wastedAt", "Wasted at", "wastedAt"),
            col("unitNumber", "Unit number", "unit.unitNumber"),
            col("componentCode", "Component", "componentCode"),
            col("bloodGroup", "Blood group", "bloodGroup"),
            col("volumeMl", "Volume (ml)", "volumeMl"),
            bank_column("bloodBank"),
            col("reasonCode", "Reason", "reasonCode"),
            col("status", "Status", "status"),
            col("reportedByUserId", "Reported by", "reportedByUserId"),
            col("approvedAt", "Approved at", "approvedAt"),
        ],
        sortable=("wastageNumber", "wastedAt", "volumeMl", "status", "bloodGroup", "reasonCode"),
        searchable=("wastageNumber", "reasonCode", "componentCode"),
        default_sort=("wastedAt", "DESC")),
    "donationRules": dataset(
        "blood_bank_donation_rules", "dr", "effectiveFrom",
        joins=[bank("dr", "bloodBankId")],
        filters={"bloodBankId": ["dr.bloodBankId"]},
        columns=[
            col("name", "Rule", "name"),
            col("donationType", "Donation type", "donationType"),
            col("intervalValue", "Interval", "intervalValue"),
            col("intervalUnit", "Unit", "intervalUnit"),
            col("isActive", "Active", "isActive"),
            col("effectiveFrom", "Effective from", "effectiveFrom"),
            col("effectiveTo", "Effective to", "effectiveTo"),
            bank_column("bloodBank"),
        ],
        sortable=("name", "effectiveFrom", "intervalValue", "isActive"),
        searchable=("name", "donationType"), default_sort=("effectiveFrom", "DESC")),
    "audit": dataset(
        "activity_logs", "a", "createdAt", soft_delete=False,
        filters={"userId": ["a.actorUserId"], "status": ["a.action"]},
        columns=[
            col("createdAt", "When", "createdAt"),
            col("action", "Action", "action"),
            col("entityType", "Entity", "entityType"),
            col("entityId", "Entity id", "entityId"),
            col("actorUserId", "Actor", "actorUserId"),
            col("requestId", "Request id", "requestId"),
        ],
        sortable=("createdAt", "action", "entityType"), searchable=("entityType", "entityId"),
        default_sort=("createdAt", "DESC")),
}

_ALIASES = {d["alias"] for d in DATASETS.values()} | {
    j["alias"] for d in DATASETS.values() for j in d["joins"]}
_PATH = re.compile(rf"\b({'|'.join(sorted(_ALIASES))})\.([A-Za-z_]\w*)")


def quote(sql: str) -> str:
    """`alias.property` -> `alias."property"`, as TypeORM rewrites property paths."""
    return _PATH.sub(r'\1."\2"', sql)
