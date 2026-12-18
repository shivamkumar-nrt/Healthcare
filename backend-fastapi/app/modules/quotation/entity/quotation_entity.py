"""Quotation entity: tables and constants."""

TABLE = "quotations"
CHANNELS = ("whatsapp", "email", "pdf", "print")
# Converted packages run for a year.
PACKAGE_VALIDITY_DAYS = 365
MONEY = ("subtotal", "totalDiscount", "taxable", "gstAmount", "finalPayable", "amountPaid",
         "balance")
ITEM_NUMBERS = ("sittings", "gapDays", "costPerSitting", "discountValue", "gstPercent", "gross",
                "discount", "taxable", "gst", "final")
ID_COLUMNS = ("id", "patientId", "branchId", "suggestedByDoctorId", "preparedByStaffId",
              "approvedByDoctorId")
