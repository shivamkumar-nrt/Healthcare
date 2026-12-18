"""Procedure-room master options: table, default values and list-query config."""

from app.common.pipes.pagination import Config

DEFAULTS = {
    "room_type": ("OT", "Minor OT", "Procedure Room", "Consultation", "Ward", "ICU", "Cath Lab",
                  "Endoscopy Suite", "Recovery"),
    "room_feature": (
        "Laminar Airflow", "HEPA Filtration", "UPS Backup", "Central Gas Pipeline",
        "Scrub Station", "AC", "Emergency Call Button", "Suction Unit", "Oxygen Supply",
        "Emergency Kit", "Video Recording", "Lead-Lined Walls", "Radiation Protection",
        "Negative Pressure Room", "Nurse Call System", "Privacy Curtains",
        "Central Monitoring Station"),
    "room_status": ("Available", "Occupied", "Maintenance", "Cleaning", "Reserved"),
    "equipment_status": ("Working", "Needs Repair", "Out of Service"),
    "bed_category": ("General", "Semi-Private", "Private", "ICU", "NICU"),
    "bed_feature": ("Oxygen Point", "Call Bell", "Cardiac Monitor", "Side Rails",
                    "Attached Bathroom", "IV Stand", "Curtain Partition", "Ventilator Ready",
                    "Wheelchair Accessible"),
}
GROUPS = ("roomTypes", "roomFeatures", "roomStatuses", "equipmentStatuses", "bedCategories",
           "bedFeatures")
KEYS = ("id", "category", "name", "description", "isActive", "sortOrder", "createdAt",
         "updatedAt")
SELECT = ", ".join(f'"{k}"' for k in KEYS)
SCOPED = '"tenantId" = :tenant AND "deletedAt" IS NULL'
TYPE = "procedure_room_master_options"
CONFIG = Config(
    columns={k: f'"{k}"' for k in (*KEYS, "tenantId")},
    sortable=("name", "sortOrder", "isActive", "createdAt", "updatedAt"),
    searchable=("name", "description"),
    filterable={"tenantId": ("$eq",), "category": ("$eq",), "isActive": ("$eq",)},
    default_sort=(("sortOrder", "ASC"), ("name", "ASC")),
)
