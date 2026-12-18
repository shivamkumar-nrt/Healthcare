"""Pharmacy tax entity: table names and valuation bases."""

RATES = "pharmacy_tax_rates"
PROFILES = "pharmacy_gst_profiles"
BASES = ("BatchActual", "WeightedAverage", "Fifo", "Replacement")
TRIMMED = ("tradeName", "addressLine", "city", "state", "pincode", "drugLicense20B",
           "drugLicense21B", "drugLicense20", "drugLicense21", "invoiceTerms", "upiId")
