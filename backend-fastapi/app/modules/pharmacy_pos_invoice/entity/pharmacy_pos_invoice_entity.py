"""POS invoice entity: tables read and the dispatch channels."""

SALES_TABLE = "pharmacy_pos_sales"
BRANCHES_TABLE = "branches"
COMMUNICATIONS_TABLE = "patient_communications"

CHANNELS = ("whatsapp", "email")
MAX_BYTES = 8 * 1024 * 1024
