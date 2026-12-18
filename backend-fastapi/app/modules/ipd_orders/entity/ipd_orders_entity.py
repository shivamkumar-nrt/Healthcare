"""IPD order entity: tables, vocabularies and the order status machine."""

ORDER_TABLE = "ipd_orders"
MEDICATION_TABLE = "ipd_order_medications"
INVESTIGATION_TABLE = "ipd_order_investigations"
DOSE_TABLE = "ipd_medication_administrations"
CHARGE_TABLE = "ipd_charges"

DOSE_UNITS = ("mg", "g", "mcg", "ml", "IU", "units", "tablet", "capsule", "drop", "puff",
              "patch", "sachet")
ROUTES = ("Oral", "IV", "IM", "SC", "Sublingual", "Topical", "Inhalation", "Nasal", "Eye", "Ear",
          "Rectal", "Per tube")
PRIORITIES = ("Routine", "Urgent", "STAT")
INSTRUCTION_TYPES = ("Diet", "Nursing", "Activity", "Consult")

FREQUENCY_LABELS = {
    "STAT": "Immediately (STAT)", "ONCE": "Once", "OD": "Once a day", "BD": "Twice a day",
    "TDS": "Three times a day", "QID": "Four times a day", "HS": "At bedtime",
    "Q4H": "Every 4 hours", "Q6H": "Every 6 hours", "Q8H": "Every 8 hours",
    "Q12H": "Every 12 hours", "PRN": "Only when needed (PRN)",
}
FREQUENCIES = tuple(FREQUENCY_LABELS)

TRANSITIONS = {"Active": ("Held", "Stopped", "Completed"), "Held": ("Active", "Stopped"),
               "Completed": (), "Stopped": ()}

CLOSED = "Admission is no longer active"
DRAFT_USES = ("ipd_round_note", "ipd_orders")
