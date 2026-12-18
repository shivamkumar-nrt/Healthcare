"""Stock reservation entity: tables, statuses and permissions."""

TABLE = "pharmacy_stock_reservations"
ITEMS_TABLE = "pharmacy_stock_reservation_items"
LINKS_TABLE = "pharmacy_payment_links"
STATUSES = ("Held", "Paid", "Collected", "Released", "Expired")
HOLDING = ("Held", "Paid")

ISSUE_PERMISSION = "tenant:pharmacy.dispensing:issue"
PAYMENT_PERMISSION = "tenant:pharmacy.billing:payment"
LIST_LIMIT = 200
