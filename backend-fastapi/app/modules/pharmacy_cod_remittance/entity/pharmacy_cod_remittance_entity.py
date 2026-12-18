"""COD remittance entity: tables, pagination config and constants."""

from app.common.pipes.pagination import Config

REMITTANCES = "pharmacy_cod_remittances"
LINES = "pharmacy_cod_remittance_lines"
CAP = 500
DAY = 86400
MODES = ("NEFT", "RTGS", "IMPS", "UPI", "Cheque")
STATUSES = ("Settled", "Short")
PAGE = Config(
    columns={k: f'r."{k}"' for k in ("remittedOn", "createdAt", "amount", "shortfallTotal",
                                     "updatedAt", "remittanceRef")},
    sortable=("remittedOn", "createdAt", "amount", "shortfallTotal", "updatedAt"),
    searchable=("remittanceRef",), default_sort=(("remittedOn", "DESC"), ("createdAt", "DESC")),
    default_limit=10)
