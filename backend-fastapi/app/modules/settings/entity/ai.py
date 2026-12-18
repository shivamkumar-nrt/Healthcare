"""AI provider / AI reporting setting constants."""

PROVIDERS = "ai_provider_settings"
REPORTING = "ai_reporting_settings"
SECRETS = ("anthropicApiKey", "geminiApiKey")
TEXTS = {"anthropicModel": 120, "geminiApiVersion": 20, "geminiTranscribeModel": 120,
         "geminiReportModel": 120, "geminiStructuredModel": 120, "geminiLabModel": 120,
         "geminiTranscribeFallbackModels": 500}
SCOPES = ("overview", "revenue", "patients", "appointments", "lab", "pharmacy", "procedures",
          "communications", "audit")
FEATURES = ("ai_prescription", "lab_extraction", "report_chat", "clinical_summary",
            "patient_journey", "patient_intake", "rx_quantity", "ipd_scribe")
