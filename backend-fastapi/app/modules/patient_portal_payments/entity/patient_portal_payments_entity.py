"""Patient portal payments constants: invoice markers, gateway API and sweep limits."""

import re
from datetime import timedelta

INVOICES_TABLE = "patient_invoices"
PAYMENTS_TABLE = "patient_payments"

PROCEDURE_MARKER = re.compile(r"\[source:procedure:[^\]]+\]")

RAZORPAY_API = "https://api.razorpay.com/v1"
RAZORPAY_TIMEOUT = 15

SWEEP_WINDOW = timedelta(days=3)
SWEEP_BATCH = 100
EXPIRY_BATCH = 50
RELEASED_REASON = "Online payment not completed"
IN_FLIGHT_GRACE_MINUTES = 120
