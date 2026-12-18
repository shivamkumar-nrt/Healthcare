"""Blood bank dashboard constants and SQL fragments."""

from app.modules.blood_bank_reports.entity.blood_bank_reports_datasets_entity import NOW_UTC, TODAY_UTC

LIVE_STOCK = ["AVAILABLE", "RESERVED", "QUARANTINE"]
PENDING_REQUESTS = ["SUBMITTED", "PENDING"]
AWAITING_APPROVAL = ["PENDING", "UNDER_REVIEW"]
NEAR_EXPIRY_LIST_SIZE = 10
RECENT_ACTIVITY_SIZE = 10
TREND_MONTHS = 12
DISTRIBUTION_LIMIT = 50

START_OF_DAY = f"date_trunc('day', {NOW_UTC})"
START_OF_WEEK = f"date_trunc('week', {NOW_UTC})"
START_OF_MONTH = f"date_trunc('month', {NOW_UTC})"
TREND_START = f"{START_OF_MONTH} - interval '{TREND_MONTHS - 1} months'"
NEAR_EXPIRY = (f'k.status IN :liveStock AND k."expiresAt" > {NOW_UTC}'
               f" AND k.\"expiresAt\" <= {NOW_UTC} + (:nearExpiryHours * interval '1 hour')")

COMPONENT_STATUSES = {"available": "AVAILABLE", "reserved": "RESERVED", "issued": "ISSUED",
                      "quarantine": "QUARANTINE", "expired": "EXPIRED",
                      "disposalPending": "DISPOSAL_PENDING", "disposed": "DISPOSED"}

DONOR_FILTERS = {
    "active": "d.status = 'ACTIVE'",
    "newThisMonth": f'd."createdAt" >= {START_OF_MONTH}',
    "repeat": 'd."totalDonations" >= 2',
    "donated": 'd."totalDonations" >= 1',
    "eligible": "d.\"eligibilityStatus\" = 'ELIGIBLE'",
    "temporarilyDeferred": "d.\"eligibilityStatus\" = 'TEMPORARILY_DEFERRED'",
    "permanentlyDeferred": "d.\"eligibilityStatus\" = 'PERMANENTLY_DEFERRED'",
    "pendingEligibility": "d.\"eligibilityStatus\" = 'PENDING_REVIEW'",
    "eligibleAgainToday": f'd."nextEligibleDate" IS NOT NULL'
                          f' AND d."nextEligibleDate" <= {TODAY_UTC}',
    "notYetEligible": f'd."nextEligibleDate" > {TODAY_UTC}',
}
