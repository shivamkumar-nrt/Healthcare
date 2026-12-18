"""Recovery room entities: the Aldrete score items, statuses and messages."""

from datetime import timedelta

def _item(key: str, label: str, *levels: str) -> dict:
    return {"key": key, "label": label, "levels": list(levels)}


ALDRETE = [
    _item("activity", "Activity", "Unable to move any limb", "Moves two limbs on command",
          "Moves all four limbs on command"),
    _item("respiration", "Respiration", "Apnoeic", "Dyspnoea or limited breathing",
          "Breathes deeply and coughs freely"),
    _item("circulation", "Circulation", "BP differs 50% or more from the pre-anaesthetic level",
          "BP within 20-49% of the pre-anaesthetic level",
          "BP within 20% of the pre-anaesthetic level"),
    _item("consciousness", "Consciousness", "Not responding", "Arousable on calling",
          "Fully awake"),
    _item("oxygenation", "Oxygen saturation", "SpO2 below 90% even with oxygen",
          "Needs oxygen to keep SpO2 above 90%", "SpO2 above 92% on room air"),
]
SCORE_KEYS = tuple(item["key"] for item in ALDRETE)
DESTINATIONS = ("Ward", "HDU", "ICU")
STATUSES = ("InRecovery", "Discharged")
DISCHARGE_MIN = 9
ALREADY = "This patient has already been received into recovery for this surgery"
CLOSED = "This admission is closed. Its record is final."
MINUTE = timedelta(minutes=1)

RANGES = {"systolic": (40, 300), "diastolic": (20, 200), "pulse": (20, 250), "spo2": (0, 100),
          "respiratoryRate": (0, 80), "painScore": (0, 10)}
