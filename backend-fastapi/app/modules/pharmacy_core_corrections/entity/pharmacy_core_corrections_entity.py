"""Batch-correction entities: tables and constants."""

BATCHES = "pharmacy_medicine_batches"
CORRECTIONS = "pharmacy_batch_corrections"
KIND = "pharmacy_batch_correction"

STATUSES = ("Pending", "Approved", "Rejected")
REASONS = ("Typing error at purchase", "Supplier corrected the bill", "Label on the pack differs",
           "Other")
