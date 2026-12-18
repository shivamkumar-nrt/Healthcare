"""Pharmacy core profiles entity: sort columns and payment-terms constants."""

SORTS = {"lastVisit": 'MAX(s."invoiceDate")', "bought": 'SUM(s."totalAmount")',
         "outstanding": 'SUM(s."dueAmount")', "bills": "COUNT(s.id)", "name": 'p."fullName"'}
IMMEDIATE = ("cod", "cash", "cash on delivery", "on delivery", "immediate", "advance", "prepaid",
             "against delivery", "due on receipt")
TERMS = (r"\d+(?:\.\d+)?\s*/\s*\d+\s*,?\s*net\s*(\d+)", r"net\s*(\d+)(?:\s*days?)?",
         r"(\d+)\s*(?:days?)?(?:\s*credit)?")
SUPPLIERS = "pharmacy_suppliers"
