"""IPD AI scribe constants."""

from app.modules.ipd_ai.entity import ipd_ai_prompts_entity as prompts

DRAFTS_TABLE = "ipd_ai_drafts"
SETTINGS_TABLE = "ai_reporting_settings"
SCOPES = ("overview", "revenue", "patients", "appointments", "lab", "pharmacy",
          "procedures", "communications", "audit")
FEATURES = ("ai_prescription", "lab_extraction", "report_chat", "clinical_summary",
            "patient_journey", "patient_intake", "rx_quantity", "ipd_scribe")

WRITE_PERMISSION = {
    prompts.ROUND_NOTE: "tenant:ipd.rounds:notes",
    prompts.ORDERS: "tenant:ipd.orders:place",
    prompts.NURSING_NOTE: "tenant:ipd.nursing:notes",
    prompts.HANDOVER: "tenant:ipd.nursing:care",
    prompts.DISCHARGE: "tenant:ipd.rounds:notes",
}
MAX_AUDIO_BYTES = 14 * 1024 * 1024
MPEG_TYPES = {"audio/mpeg", "audio/x-mpeg", "audio/mpeg3", "audio/x-mpeg-3", "audio/mp3",
         "audio/x-mp3", "audio/mpga"}
AUDIO_TYPES = MPEG_TYPES | {"audio/webm", "audio/wav", "audio/wave", "audio/x-wav", "audio/mp4",
                  "audio/m4a", "audio/x-m4a", "audio/aac", "audio/ogg", "audio/flac",
                  "audio/x-flac", "video/webm"}
GENERIC_TYPES = {"", "application/octet-stream", "binary/octet-stream"}
