"""Donation rule entity: table mapping, column lists and list-query config."""

from app.core.blood_bank import http

TABLE, ENTITY = "blood_bank_donation_rules", "blood_bank_donation_rule"
CONFIG = http.page_config(
    sortable=("name", "effectiveFrom", "createdAt"), searchable=("name", "donationType"),
    filterable={"bloodBankId": ("$eq", "$null"), "donationType": ("$eq",), "isActive": ("$eq",)},
    default_sort=(("effectiveFrom", "DESC"),), default_limit=25)
UPDATABLE = ("name", "bloodBankId", "donationType", "intervalValue", "intervalUnit",
             "effectiveFrom", "effectiveTo")
SNAPSHOT = ("bloodBankId", "donationType", "intervalValue", "intervalUnit", "isActive",
            "effectiveFrom", "effectiveTo")
