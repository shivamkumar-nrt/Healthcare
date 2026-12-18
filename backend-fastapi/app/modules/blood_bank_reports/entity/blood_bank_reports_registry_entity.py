"""Port of blood-bank-reports.registry.ts.

Report presets are presentation filters over data the clinic already holds; windows
such as "near expiry" and "critical stock" come from its settings at run time.
"""

from app.modules.blood_bank_reports.entity.blood_bank_reports_datasets_entity import DATASETS, NOW_UTC, TODAY_UTC


def sql(statement, **params):
    return {"sql": statement, "params": params}


def in_list(expr, values):
    return sql(f"{expr} IN ({', '.join(repr(v) for v in values)})")


def eq(expr, value):
    return sql(f"{expr} = '{value}'")


def metric(key, label, expr, decimals=0):
    return {"key": key, "label": label, "expr": expr, "decimals": decimals}


def dim(key, label, expr):
    return {"key": key, "label": label, "expr": expr}


COUNT = metric("count", "Count", "COUNT(*)")


def volume(expr):
    return metric("volumeMl", "Volume (ml)", f"COALESCE(SUM({expr}), 0)")


def day(expr):
    return f"to_char({expr}, 'YYYY-MM-DD')"


def week(expr):
    return f"to_char(date_trunc('week', {expr}), 'YYYY-MM-DD')"


def month(expr):
    return f"to_char({expr}, 'YYYY-MM')"


STOCK = ("AVAILABLE", "RESERVED", "QUARANTINE")
START_OF_TODAY = f"date_trunc('day', {NOW_UTC})"
START_OF_WEEK = f"date_trunc('week', {NOW_UTC})"
START_OF_MONTH = f"date_trunc('month', {NOW_UTC})"


def detail(key, label, group, dataset, **options):
    return {"key": key, "label": label, "group": group, "dataset": dataset, **options}


def aggregate(key, label, group, dataset, spec, **options):
    return detail(key, label, group, dataset, aggregate=spec, **options)


def by(dimensions, metrics=(COUNT,), order=None):
    return {"dimensions": dimensions, "metrics": list(metrics),
            "order": order or (metrics[0]["key"], "DESC")}


def chronological(dimension, metrics=(COUNT,)):
    return {"dimensions": [dimension], "metrics": list(metrics),
            "order": (dimension["key"], "ASC")}


def grouped(key, label, group, dataset, dim_key, dim_label, expr):
    return aggregate(key, label, group, dataset, by([dim(dim_key, dim_label, expr)]))


DEFERRED = ("TEMPORARILY_DEFERRED", "PERMANENTLY_DEFERRED")

_DONOR = [
    detail("donor-master", "Donor master", "donor", "donors"),
    detail("donor-active", "Active donors", "donor", "donors",
           presets=[eq("d.status", "ACTIVE")]),
    detail("donor-new", "New donors", "donor", "donors", month_default=True),
    detail("donor-repeat", "Repeat donors", "donor", "donors",
           presets=[sql("d.totalDonations >= 2")]),
    detail("donor-donation-history", "Donation history", "donor", "donations"),
    aggregate("donor-donor-wise-count", "Donation count by donor", "donor", "donations",
              by([dim("donorNumber", "Donor number", "dn.donorNumber")],
                 [COUNT, volume("c.volumeMl"),
                  metric("lastDonation", "Last donation", day("MAX(c.collectedAt)"))]),
              presets=[eq("c.status", "COMPLETED")]),
    detail("donor-last-donation", "Last donation date", "donor", "donors",
           presets=[sql("d.lastDonationDate IS NOT NULL")],
           columns=["donorNumber", "fullName", "bloodGroup", "lastDonationDate",
                    "totalDonations"]),
    detail("donor-next-eligible", "Next eligible date", "donor", "donors",
           presets=[sql("d.nextEligibleDate IS NOT NULL")],
           columns=["donorNumber", "fullName", "bloodGroup", "eligibilityStatus",
                    "lastDonationDate", "nextEligibleDate", "remainingDays"]),
    detail("donor-temp-deferred", "Temporarily deferred donors", "donor", "donors",
           presets=[eq("d.eligibilityStatus", "TEMPORARILY_DEFERRED")]),
    detail("donor-perm-deferred", "Permanently deferred donors", "donor", "donors",
           presets=[eq("d.eligibilityStatus", "PERMANENTLY_DEFERRED")]),
    detail("donor-pending-eligibility", "Donors pending eligibility review", "donor", "donors",
           presets=[eq("d.eligibilityStatus", "PENDING_REVIEW")]),
    grouped("donor-blood-group-wise", "Donors by blood group", "donor", "donors",
            "bloodGroup", "Blood group", "d.bloodGroup"),
    aggregate("donor-bank-wise", "Donations by blood bank", "donor", "donations",
              by([dim("bankCode", "Blood bank", "bb.code")], [COUNT, volume("c.volumeMl")]),
              presets=[eq("c.status", "COMPLETED")]),
    detail("donor-screening", "Donor screening", "donor", "screenings"),
    aggregate("donor-deferral-reason", "Deferral reasons", "donor", "donors",
              by([dim("eligibilityStatus", "Eligibility", "d.eligibilityStatus"),
                  dim("deferralReason", "Deferral reason", "COALESCE(d.deferralReason, '')")]),
              presets=[in_list("d.eligibilityStatus", DEFERRED)]),
    detail("donor-collection-history", "Collection history", "donor", "donations",
           presets=[eq("c.status", "COMPLETED")]),
]

_INTERVAL_COLUMNS = ["donorNumber", "fullName", "bloodGroup", "status", "eligibilityStatus",
                     "lastDonationDate", "nextEligibleDate", "remainingDays", "totalDonations",
                     "deferredUntil"]


def _interval(key, label, presets=(), columns=_INTERVAL_COLUMNS, **options):
    return detail(key, label, "donation-interval", "donors", presets=list(presets),
                  columns=columns, **options)


_INTERVAL = [
    _interval("interval-donor", "Donation interval by donor"),
    _interval("interval-last-donation", "Last donation",
              [sql("d.lastDonationDate IS NOT NULL")],
              ["donorNumber", "fullName", "bloodGroup", "lastDonationDate"]),
    aggregate("interval-donation-count", "Donors by donation count", "donation-interval",
              "donors",
              chronological(dim("totalDonations", "Total donations", "d.totalDonations"),
                            [metric("count", "Donors", "COUNT(*)")])),
    detail("interval-configured", "Configured donation intervals", "donation-interval",
           "donationRules"),
    _interval("interval-next-eligible", "Next eligible date",
              [sql("d.nextEligibleDate IS NOT NULL")]),
    grouped("interval-current-eligibility", "Current eligibility", "donation-interval",
            "donors", "eligibilityStatus", "Eligibility", "d.eligibilityStatus"),
    _interval("interval-remaining-days", "Remaining days to eligibility",
              [sql(f"d.nextEligibleDate > {TODAY_UTC}")],
              ["donorNumber", "fullName", "bloodGroup", "nextEligibleDate", "remainingDays"]),
    _interval("interval-deferral", "Deferral", [sql("d.deferredUntil IS NOT NULL")],
              ["donorNumber", "fullName", "eligibilityStatus", "deferredUntil",
               "deferralReason"]),
    _interval("interval-eligible-today", "Eligible today", [
        eq("d.status", "ACTIVE"), sql(f"d.nextEligibleDate <= {TODAY_UTC}"),
        sql("d.eligibilityStatus <> 'PERMANENTLY_DEFERRED'")]),
    _interval("interval-eligible-soon", "Eligible soon", [
        eq("d.status", "ACTIVE"), sql(f"d.nextEligibleDate > {TODAY_UTC}"),
        sql(f"d.nextEligibleDate <= {TODAY_UTC} + (:withinDays * interval '1 day')")],
        uses_within_days=True),
    _interval("interval-currently-ineligible", "Currently ineligible", [
        sql(f"(d.nextEligibleDate > {TODAY_UTC} OR d.eligibilityStatus IN"
            " ('TEMPORARILY_DEFERRED', 'PERMANENTLY_DEFERRED'))")]),
    _interval("interval-deferred", "Deferred donors",
              [in_list("d.eligibilityStatus", DEFERRED)]),
]


def _collection(key, label, spec):
    return aggregate(key, label, "collection", "donations", spec,
                     presets=[eq("c.status", "COMPLETED")])


def _collected_by(key, label, dim_key, dim_label, expr):
    return _collection(key, label, by([dim(dim_key, dim_label, expr)],
                                      [COUNT, volume("c.volumeMl")]))


def _over_time(key, label, dim_key, dim_label, expr):
    return _collection(key, label, chronological(dim(dim_key, dim_label, expr),
                                                 [COUNT, volume("c.volumeMl")]))


_COLLECTION = [
    _over_time("collection-daily", "Daily collections", "day", "Day", day("c.collectedAt")),
    _over_time("collection-weekly", "Weekly collections", "week", "Week starting",
               week("c.collectedAt")),
    _over_time("collection-monthly", "Monthly collections", "month", "Month",
               month("c.collectedAt")),
    _collected_by("collection-group-wise", "Collections by blood group", "bloodGroup",
                  "Blood group", "c.bloodGroup"),
    aggregate("collection-component-wise", "Components produced", "collection", "components",
              by([dim("componentCode", "Component", "k.componentCode")],
                 [COUNT, volume("k.volumeMl")])),
    _collected_by("collection-bank-wise", "Collections by blood bank", "bankCode", "Blood bank",
                  "bb.code"),
    _collected_by("collection-collector-wise", "Collections by collector", "collectorUserId",
                  "Collector", "c.collectorUserId"),
    _collected_by("collection-donor-wise", "Collections by donor", "donorNumber",
                  "Donor number", "dn.donorNumber"),
    detail("collection-unit-wise", "Collected units", "collection", "units"),
    _collection("collection-volume", "Collected volume",
                by([dim("bankCode", "Blood bank", "bb.code"),
                    dim("bloodGroup", "Blood group", "c.bloodGroup")],
                   [volume("c.volumeMl"), COUNT], ("volumeMl", "DESC"))),
]


def _testing(key, label, **options):
    return detail(key, label, "screening-testing", "tests", **options)


def _result(status):
    return [eq("t.resultStatus", status)]


_SCREENING = [
    _testing("testing-pending", "Pending tests", presets=_result("PENDING")),
    _testing("testing-completed", "Completed tests",
             presets=[sql("t.resultStatus <> 'PENDING'")]),
    _testing("testing-acceptable", "Acceptable results", presets=_result("ACCEPTABLE")),
    _testing("testing-reactive", "Reactive results", presets=_result("REACTIVE")),
    _testing("testing-rejected", "Rejected results", presets=_result("REJECTED")),
    _testing("testing-cancelled", "Cancelled tests", presets=_result("CANCELLED")),
    aggregate("testing-test-wise", "Results by test", "screening-testing", "tests",
              by([dim("testType", "Test", "t.testType"),
                  dim("resultStatus", "Result", "t.resultStatus")], [COUNT],
                 ("testType", "ASC"))),
    _testing("testing-unit-history", "Unit testing history",
             columns=["unitNumber", "bloodGroup", "testType", "resultStatus", "performedAt",
                      "verifiedAt", "performedByUserId", "verifiedByUserId"]),
    detail("testing-donor-screening", "Donor screening results", "screening-testing",
           "screenings"),
    aggregate("testing-group-summary", "Test results by blood group", "screening-testing",
              "tests",
              by([dim("bloodGroup", "Blood group", "u.bloodGroup"),
                  dim("resultStatus", "Result", "t.resultStatus")], [COUNT],
                 ("bloodGroup", "ASC"))),
    aggregate("testing-turnaround-time", "Test turnaround time", "screening-testing", "tests",
              by([dim("testType", "Test", "t.testType")],
                 [metric("count", "Verified tests", "COUNT(*)"),
                  metric("avgHours", "Average hours performed to verified",
                         "AVG(EXTRACT(EPOCH FROM (t.verifiedAt - t.performedAt)) / 3600)", 2)],
                 ("testType", "ASC")),
              presets=[sql("t.verifiedAt IS NOT NULL"), sql("t.performedAt IS NOT NULL")]),
]

_STOCK_METRICS = [COUNT, volume("k.volumeMl")]

_COMPONENT = [
    detail("component-production", "Component production", "component", "components"),
    aggregate("component-stock", "Component stock", "component", "components",
              by([dim("componentCode", "Component", "k.componentCode"),
                  dim("status", "Status", "k.status")], _STOCK_METRICS,
                 ("componentCode", "ASC"))),
    detail("component-expiry", "Component expiry", "component", "components",
           columns=["componentNumber", "unitNumber", "componentCode", "bloodGroup", "status",
                    "expiresAt", "hoursToExpiry", "bankCode"],
           presets=[in_list("k.status", ("QUARANTINE", "AVAILABLE", "RESERVED", "EXPIRED"))]),
    detail("component-issue", "Component issues", "component", "issues"),
    detail("component-wastage", "Component wastage", "component", "wastage"),
    detail("component-disposal", "Component disposal", "component", "disposals"),
    detail("component-processing-history", "Processing history", "component", "components",
           columns=["unitNumber", "componentNumber", "componentCode", "bloodGroup", "volumeMl",
                    "collectedAt", "processedAt", "bankCode"]),
]


def _stock_status(key, label, status):
    return detail(key, label, "inventory", "components", presets=[eq("k.status", status)])


def _stock_by(key, label, dimension):
    return aggregate(key, label, "inventory", "components",
                     by([dimension, dim("status", "Status", "k.status")], _STOCK_METRICS,
                        (dimension["key"], "ASC")),
                     presets=[in_list("k.status", STOCK)])


def _near_expiry(key, group):
    return detail(key, "Near-expiry stock", group, "components", needs=["nearExpiryHours"],
                  presets=[in_list("k.status", STOCK), sql(f"k.expiresAt > {NOW_UTC}"),
                           sql(f"k.expiresAt <= {NOW_UTC}"
                               " + (:nearExpiryHours * interval '1 hour')")],
                  columns=["componentNumber", "unitNumber", "componentCode", "bloodGroup",
                           "status", "expiresAt", "hoursToExpiry", "bankCode"])


_INVENTORY = [
    detail("inventory-current", "Current inventory", "inventory", "components",
           presets=[in_list("k.status", STOCK)]),
    _stock_by("inventory-group-stock", "Stock by blood group",
              dim("bloodGroup", "Blood group", "k.bloodGroup")),
    _stock_by("inventory-component-stock", "Stock by component",
              dim("componentCode", "Component", "k.componentCode")),
    _stock_status("inventory-available", "Available stock", "AVAILABLE"),
    _stock_status("inventory-reserved", "Reserved stock", "RESERVED"),
    _stock_status("inventory-quarantine", "Quarantined stock", "QUARANTINE"),
    _stock_status("inventory-issued", "Issued stock", "ISSUED"),
    _stock_status("inventory-returned", "Returned stock", "RETURNED"),
    _stock_status("inventory-transferred", "Transferred stock", "TRANSFERRED"),
    _stock_status("inventory-expired", "Expired stock", "EXPIRED"),
    _stock_status("inventory-rejected", "Rejected stock", "REJECTED"),
    _stock_status("inventory-disposed", "Disposed stock", "DISPOSED"),
    aggregate("inventory-critical-stock", "Critical stock", "inventory", "components",
              {"dimensions": [dim("bloodGroup", "Blood group", "k.bloodGroup")],
               "metrics": [metric("available", "Available", "COUNT(*)")],
               "order": ("bloodGroup", "ASC"), "critical_stock": True},
              presets=[eq("k.status", "AVAILABLE")], needs=["criticalStockThreshold"]),
    _near_expiry("inventory-near-expiry", "inventory"),
]


def _request_status(key, label, statuses):
    return detail(key, label, "request", "requests", presets=[in_list("r.status", statuses)])


def _request_wise(key, label, expr, dim_key):
    return aggregate(key, label, "request", "requests", by(
        [dim(dim_key, label, f"COALESCE(CAST({expr} AS text), '')")],
        [COUNT, metric("quantity", "Units requested", "COALESCE(SUM(r.quantity), 0)"),
         metric("fulfilledQuantity", "Units fulfilled",
                "COALESCE(SUM(r.fulfilledQuantity), 0)")]))


_REQUEST = [
    detail("request-all", "All requests", "request", "requests"),
    _request_status("request-pending", "Pending requests", ("SUBMITTED", "PENDING")),
    _request_status("request-approved", "Approved requests", ("APPROVED",)),
    _request_status("request-rejected", "Rejected requests", ("REJECTED",)),
    _request_status("request-partially-fulfilled", "Partially fulfilled requests",
                    ("PARTIALLY_FULFILLED",)),
    _request_status("request-fulfilled", "Fulfilled requests", ("FULFILLED",)),
    _request_status("request-cancelled", "Cancelled requests", ("CANCELLED",)),
    _request_status("request-completed", "Completed requests", ("COMPLETED",)),
    _request_wise("request-department-wise", "Department", "dp.name", "department"),
    _request_wise("request-ward-wise", "Ward", "r.wardName", "wardName"),
    _request_wise("request-doctor-wise", "Doctor", "r.doctorUserId", "doctorUserId"),
    _request_wise("request-priority-wise", "Priority", "r.priority", "priority"),
    _request_wise("request-patient-wise", "Patient number", "p.patientNumber", "patientNumber"),
]


def _cross_match(key, label, status=None):
    return detail(key, label, "cross-match", "crossMatches",
                  presets=[eq("x.status", status)] if status else [])


def _cross_match_wise(key, label, expr, dim_key):
    return aggregate(key, label, "cross-match", "crossMatches", by(
        [dim(dim_key, label, expr)],
        [COUNT,
         metric("compatible", "Compatible", "COUNT(*) FILTER (WHERE x.status = 'COMPATIBLE')"),
         metric("incompatible", "Incompatible",
                "COUNT(*) FILTER (WHERE x.status = 'INCOMPATIBLE')")]))


_CROSS_MATCH = [
    _cross_match("crossmatch-history", "Cross-match history"),
    _cross_match("crossmatch-pending", "Pending cross-matches", "PENDING"),
    _cross_match("crossmatch-compatible", "Compatible cross-matches", "COMPATIBLE"),
    _cross_match("crossmatch-incompatible", "Incompatible cross-matches", "INCOMPATIBLE"),
    _cross_match("crossmatch-cancelled", "Cancelled cross-matches", "CANCELLED"),
    _cross_match_wise("crossmatch-patient-wise", "Patient number", "p.patientNumber",
                      "patientNumber"),
    _cross_match_wise("crossmatch-request-wise", "Request number", "r.requestNumber",
                      "requestNumber"),
    _cross_match_wise("crossmatch-unit-wise", "Unit number", "u.unitNumber", "unitNumber"),
]


def _issue_wise(key, label, expr, dim_key):
    return aggregate(key, label, "issue", "issues", by(
        [dim(dim_key, label, f"COALESCE(CAST({expr} AS text), '')")]))


_ISSUE = [
    detail("issue-all", "All issues", "issue", "issues"),
    _issue_wise("issue-patient-wise", "Patient number", "p.patientNumber", "patientNumber"),
    _issue_wise("issue-department-wise", "Department", "dp.name", "department"),
    _issue_wise("issue-component-wise", "Component", "k.componentCode", "componentCode"),
    _issue_wise("issue-group-wise", "Blood group", "k.bloodGroup", "bloodGroup"),
    _issue_wise("issue-doctor-wise", "Doctor", "r.doctorUserId", "doctorUserId"),
    aggregate("issue-daily", "Daily issues", "issue", "issues",
              chronological(dim("day", "Day", day("i.issuedAt")))),
    aggregate("issue-monthly", "Monthly issues", "issue", "issues",
              chronological(dim("month", "Month", month("i.issuedAt")))),
    _issue_wise("issue-unit-wise", "Unit number", "u.unitNumber", "unitNumber"),
]


def _outcome(key, label, outcome):
    return detail(key, label, "return", "returns", presets=[eq("rt.finalOutcome", outcome)])


_RETURN = [
    detail("return-all", "All returns", "return", "returns"),
    grouped("return-reason", "Returns by reason", "return", "returns", "reason", "Reason",
            "rt.reason"),
    detail("return-evaluation", "Return evaluation", "return", "returns",
           columns=["returnNumber", "returnedAt", "unitNumber", "componentCode", "bloodGroup",
                    "reason", "status", "evaluation", "finalOutcome", "evaluatedAt"]),
    _outcome("return-to-available", "Returned to available stock", "AVAILABLE"),
    _outcome("return-to-quarantine", "Returned to quarantine", "QUARANTINE"),
    _outcome("return-to-disposal", "Returned to disposal", "DISPOSAL_PENDING"),
    grouped("return-patient-wise", "Returns by patient", "return", "returns", "patientNumber",
            "Patient number", "p.patientNumber"),
    grouped("return-unit-wise", "Returns by unit", "return", "returns", "unitNumber",
            "Unit number", "u.unitNumber"),
]


def _transfused(key, label, status):
    return detail(key, label, "transfusion", "transfusions",
                  presets=[eq("tf.status", status)])


_TRANSFUSION = [
    detail("transfusion-all", "All transfusions", "transfusion", "transfusions"),
    grouped("transfusion-patient-wise", "Transfusions by patient", "transfusion",
            "transfusions", "patientNumber", "Patient number", "p.patientNumber"),
    grouped("transfusion-component-wise", "Transfusions by component", "transfusion",
            "transfusions", "componentCode", "Component", "k.componentCode"),
    grouped("transfusion-group-wise", "Transfusions by blood group", "transfusion",
            "transfusions", "bloodGroup", "Blood group", "k.bloodGroup"),
    aggregate("transfusion-daily", "Daily transfusions", "transfusion", "transfusions",
              chronological(dim("day", "Day", day("tf.startedAt")))),
    aggregate("transfusion-monthly", "Monthly transfusions", "transfusion", "transfusions",
              chronological(dim("month", "Month", month("tf.startedAt")))),
    _transfused("transfusion-completed", "Completed transfusions", "COMPLETED"),
    _transfused("transfusion-stopped", "Stopped transfusions", "STOPPED"),
    detail("transfusion-reaction", "Transfusion reactions", "transfusion", "reactions"),
    grouped("transfusion-reaction-investigation", "Reaction investigation status",
            "transfusion", "reactions", "investigationStatus", "Investigation status",
            "rx.investigationStatus"),
]


def _transfer_status(key, label, statuses):
    return detail(key, label, "transfer", "transfers", presets=[in_list("tr.status", statuses)])


_TRANSFER = [
    detail("transfer-all", "All transfers", "transfer", "transfers"),
    grouped("transfer-source-bank", "Transfers by source bank", "transfer", "transfers",
            "sourceBank", "Source bank", "sb.code"),
    grouped("transfer-destination-bank", "Transfers by destination bank", "transfer",
            "transfers", "destinationBank", "Destination bank", "db.code"),
    _transfer_status("transfer-in-transit", "Transfers in transit",
                     ("DISPATCHED", "IN_TRANSIT")),
    _transfer_status("transfer-received", "Received transfers", ("RECEIVED",)),
    _transfer_status("transfer-rejected", "Rejected transfers", ("REJECTED",)),
    _transfer_status("transfer-cancelled", "Cancelled transfers", ("CANCELLED",)),
    detail("transfer-history", "Transfer history", "transfer", "transfers",
           columns=["transferNumber", "createdAt", "status", "sourceBank", "destinationBank",
                    "approvedAt", "dispatchedAt", "receivedAt"]),
    detail("transfer-unit-history", "Unit transfer history", "transfer", "transferItems"),
]


def _expired(key, label, extra):
    return detail(key, label, "expiry", "components", presets=[eq("k.status", "EXPIRED"), *extra],
                  columns=["componentNumber", "unitNumber", "componentCode", "bloodGroup",
                           "status", "expiresAt", "bankCode"])


def _expired_by(key, label, expr, dim_key):
    return aggregate(key, label, "expiry", "components", by([dim(dim_key, label, expr)]),
                     presets=[eq("k.status", "EXPIRED")])


_EXPIRY = [
    _near_expiry("expiry-near-expiry", "expiry"),
    _expired("expiry-expired-today", "Expired today", [sql(f"k.expiresAt >= {START_OF_TODAY}")]),
    _expired("expiry-expired-week", "Expired this week",
             [sql(f"k.expiresAt >= {START_OF_WEEK}")]),
    _expired("expiry-expired-month", "Expired this month",
             [sql(f"k.expiresAt >= {START_OF_MONTH}")]),
    _expired("expiry-expired-units", "Expired units", []),
    _expired_by("expiry-group-wise", "Blood group", "k.bloodGroup", "bloodGroup"),
    _expired_by("expiry-component-wise", "Component", "k.componentCode", "componentCode"),
    _expired_by("expiry-bank-wise", "Blood bank", "bb.code", "bankCode"),
]


def _reason_class(reason_code, reason_class):
    """A configured reason matches by its master's config.reasonClass, or by its code."""
    return sql(f"(rm.config ->> 'reasonClass' = :p_reasonClass"
               f" OR upper({reason_code}) = :p_reasonClass)", p_reasonClass=reason_class)


def _disposal_status(key, label, statuses):
    return detail(key, label, "disposal", "disposals", presets=[in_list("dp.status", statuses)])


def _disposal_class(key, label, reason_class):
    return detail(key, label, "disposal", "disposals",
                  presets=[_reason_class("dp.reasonCode", reason_class)])


_DISPOSAL = [
    _disposal_status("disposal-pending", "Pending disposals", ("PENDING",)),
    _disposal_status("disposal-under-review", "Disposals under review", ("UNDER_REVIEW",)),
    _disposal_status("disposal-approved", "Approved disposals", ("APPROVED",)),
    _disposal_status("disposal-disposed", "Disposed", ("DISPOSED",)),
    detail("disposal-history", "Disposal history", "disposal", "disposals"),
    grouped("disposal-by-reason", "Disposals by reason", "disposal", "disposals",
            "reasonCode", "Reason", "dp.reasonCode"),
    _disposal_class("disposal-expired", "Disposals: expired", "EXPIRED"),
    _disposal_class("disposal-reactive", "Disposals: reactive", "REACTIVE"),
    _disposal_class("disposal-damaged", "Disposals: damaged", "DAMAGED"),
    _disposal_class("disposal-storage-failure", "Disposals: storage failure", "STORAGE_FAILURE"),
    _disposal_class("disposal-returned-unusable", "Disposals: returned unusable",
                    "RETURNED_UNUSABLE"),
    grouped("disposal-group-wise", "Disposals by blood group", "disposal", "disposals",
            "bloodGroup", "Blood group", "dp.bloodGroup"),
    grouped("disposal-component-wise", "Disposals by component", "disposal", "disposals",
            "componentCode", "Component", "COALESCE(k.componentCode, '')"),
]


def _wastage_by(key, label, expr, dim_key):
    return aggregate(key, label, "wastage", "wastage",
                     by([dim(dim_key, label, expr)], [COUNT, volume("w.volumeMl")]))


def _wastage_class(key, label, reason_class):
    return detail(key, label, "wastage", "wastage",
                  presets=[_reason_class("w.reasonCode", reason_class)])


_WASTAGE = [
    detail("wastage-total", "Total wastage", "wastage", "wastage"),
    _wastage_by("wastage-group-wise", "Blood group", "w.bloodGroup", "bloodGroup"),
    _wastage_by("wastage-component-wise", "Component", "w.componentCode", "componentCode"),
    _wastage_by("wastage-reason-wise", "Reason", "w.reasonCode", "reasonCode"),
    _wastage_by("wastage-bank-wise", "Blood bank", "bb.code", "bankCode"),
    aggregate("wastage-monthly", "Monthly wastage", "wastage", "wastage",
              chronological(dim("month", "Month", month("w.wastedAt")),
                            [COUNT, volume("w.volumeMl")])),
    _wastage_class("wastage-expired", "Wastage: expired", "EXPIRED"),
    _wastage_class("wastage-damaged", "Wastage: damaged", "DAMAGED"),
    _wastage_class("wastage-processing", "Wastage: processing", "PROCESSING"),
    _wastage_class("wastage-storage", "Wastage: storage", "STORAGE"),
    _wastage_class("wastage-returned-unusable", "Wastage: returned unusable",
                   "RETURNED_UNUSABLE"),
]

AUDIT_PREFIX = r"blood\_bank\_%"  # `_` is a LIKE wildcard; escaping keeps the prefix literal


def _audit(key, label, types, status_changes=False):
    presets = [sql(f"a.entityType LIKE '{AUDIT_PREFIX}'"),
               in_list("a.entityType", [f"blood_bank_{t}" for t in types])]
    if status_changes:
        presets.append(sql("a.action = 'STATUS_CHANGE'"))
    return detail(f"audit-{key}", label, "audit", "audit", presets=presets)


_AUDIT = [
    _audit("donor", "Donor audit", ["donor"]),
    _audit("eligibility", "Eligibility audit", ["donor_assessment"]),
    _audit("screening", "Screening audit", ["donor_screening"]),
    _audit("collection", "Collection audit", ["collection"]),
    _audit("unit-qr", "Unit and QR audit", ["unit"]),
    _audit("testing", "Testing audit", ["test"]),
    _audit("release-rejection", "Release and rejection audit", ["unit", "component"], True),
    _audit("inventory", "Inventory audit", ["component"]),
    _audit("reservation", "Reservation audit", ["reservation"]),
    _audit("issue", "Issue audit", ["issue"]),
    _audit("return", "Return audit", ["return"]),
    _audit("transfusion", "Transfusion audit", ["transfusion"]),
    _audit("reaction", "Reaction audit", ["transfusion_reaction"]),
    _audit("transfer", "Transfer audit", ["transfer"]),
    _audit("expiry", "Expiry audit", ["expiry_event", "component"], True),
    _audit("disposal", "Disposal audit", ["disposal"]),
    _audit("wastage", "Wastage audit", ["wastage"]),
    _audit("configuration", "Configuration audit",
           ["master", "setting", "donation_rule", "storage_location", "facility"]),
    _audit("approvals", "Approvals audit",
           ["request", "issue", "transfer", "disposal", "wastage"], True),
]

REPORTS = {
    definition["key"]: definition
    for group in (_DONOR, _INTERVAL, _COLLECTION, _SCREENING, _COMPONENT, _INVENTORY, _REQUEST,
                  _CROSS_MATCH, _ISSUE, _RETURN, _TRANSFUSION, _TRANSFER, _EXPIRY, _DISPOSAL,
                  _WASTAGE, _AUDIT)
    for definition in group
}


def catalog() -> list[dict]:
    return [{
        "key": d["key"], "label": d["label"], "group": d["group"],
        "type": "aggregate" if d.get("aggregate") else "detail", "description": None,
        "supportedFilters": ["from", "to", *DATASETS[d["dataset"]]["filters"],
                             *(["withinDays"] if d.get("uses_within_days") else [])],
        "exportable": True,
    } for d in REPORTS.values()]
