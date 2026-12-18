"""AI usage: tables, columns and constants."""

EVENTS_TABLE = "ai_usage_events"
PRICING_TABLE = "ai_model_pricing"

PERIOD_DAYS = {"daily": 1, "weekly": 7, "monthly": 31}
KEYS = {
    "date": """to_char(e."createdAt", 'YYYY-MM-DD')""",
    "provider": "e.provider",
    "model": "e.model",
    "purpose": "e.purpose",
    "feature": "e.feature || ':' || e.purpose",
}
PRICING = ('id, provider, model, purpose, currency, "inputTokenRatePerMillion",'
           ' "outputTokenRatePerMillion", "fixedRequestCharge", "isActive"')
RATES = ("inputTokenRatePerMillion", "outputTokenRatePerMillion", "fixedRequestCharge")
SUM_COLUMNS = ("inputTokens", "outputTokens", "totalTokens", "totalCharge", "creditUnits",
               "requestCount")

EVENT = ("tenantId", "userId", "requestId", "feature", "purpose", "provider", "model",
         "operation", "inputTokens", "outputTokens", "totalTokens", "totalCharge",
         "creditUnits", "currency", "durationMs", "status", "errorCode", "errorCategory",
         "appointmentId", "patientId", "fileMimeType", "fileSizeBytes")
UUIDS = ("tenantId", "userId", "appointmentId", "patientId")

# Event columns copied unchanged by record_usage.
COPIED = ("tenantId", "userId", "userType", "requestId", "feature", "purpose", "sourceModule",
          "sourceEntityType", "sourceEntityId", "appointmentId", "patientId", "provider",
          "model", "apiVersion", "operation", "status", "fallbackParentEventId")
