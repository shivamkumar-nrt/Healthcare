"""Pharmacy operations entity: table names, enums and rate-rule field lists."""

REPLACEMENTS = "pharmacy_replacements"
DELIVERIES = "pharmacy_deliveries"
RULES = "pharmacy_rate_schemes"
ACTIVE_SHIPMENTS = ("booked", "in_transit", "out_for_delivery")

DIRECTIONS = ("Issue", "Receive")
REASONS = ("Damaged", "Breakage", "Expired", "Wrong Item", "Patient Complaint", "Recall",
           "Other")
REPLACEMENT_STATUSES = ("Pending", "Completed", "Cancelled")
DELIVERY_STATUSES = ("Pending", "Dispatched", "Delivered", "Failed", "Cancelled")
RULE_TYPES = ("Scheme", "PartyRate")
RULE_BASES = ("Percent", "FixedRate")
RULE_KEYS = ("ruleType", "name", "medicineId", "manufacturer", "category", "supplierId",
             "patientId", "buyQty", "freeQty", "rateBasis", "discountPercent", "fixedRate",
             "validFrom", "validTo", "isActive", "notes")
