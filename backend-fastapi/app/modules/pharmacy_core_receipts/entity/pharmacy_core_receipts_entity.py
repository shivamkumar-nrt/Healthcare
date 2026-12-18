"""Goods-receipt entity: table and constants."""

RECEIPTS = "pharmacy_goods_receipts"
COVERAGE_NOTE = (
    "Deliveries recorded as documents from the date this register begins. Earlier receipts moved"
    " stock and updated their order lines, but were never written down as separate deliveries, so"
    " they are not listed here rather than being reconstructed from a running total.")
