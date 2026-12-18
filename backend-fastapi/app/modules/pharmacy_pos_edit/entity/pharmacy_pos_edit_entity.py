"""POS edit entity: constants for bill edits, settings groups and the supply-mode switch."""

import re

REFUND_METHODS = ("Cash", "Card", "UPI")

ENTRY_PREFIX = re.compile(r"[A-Za-z0-9/-]{1,20}\Z")
ALERT_KEYS = ("customerDues", "supplierDues", "transitOverdue", "nearExpiry", "stockWatch",
              "coldChain", "ownerDigest")
RISK = ("allowNegativeStockWarningOnly", "allowWalkInDueBilling", "loyaltyEnabled",
        "loyaltyRupeesPerPoint", "loyaltyPointValue", "loyaltyMinRedeemPoints")
STRUCTURE = ("enableMultiplePharmacies", "defaultWarehouseId", "defaultPharmacyId",
             "warehouseManagementEnabled", "warehouseMode", "hubPharmacyId")
NUMBERING = ("grnPrefix", "grnStartNumber", "grnYearlySeries", "grnBranchSeries")
PLAIN = ("defaultTaxPercent", "defaultPaymentMethod", "defaultDiscountPercent",
         "holdBillExpiryMinutes", "requireAdjustmentReason", "salesReturnWindowDays",
         "receiptFormat", "invoiceTemplate", "showHsnSummary", "quantityDisplay",
         "allowRefillHomeDelivery")
LOYALTY = ("loyaltyEnabled", "loyaltyRupeesPerPoint", "loyaltyPointValue",
           "loyaltyMinRedeemPoints")

OPEN_REQUISITION = ("Draft", "Submitted", "Approved", "Partially Dispatched")
MOVE_REASON = "Moved to the hub when switching from Godown to Hub"
NEEDS_HUB = "Choose the master pharmacy (hub) that receives all stock."

BOOLEANS = ("requireAdjustmentReason enableMultiplePharmacies loyaltyEnabled"
            " allowNegativeStockWarningOnly allowWalkInDueBilling")
NUMBERS = ("grnStartNumber defaultTaxPercent defaultDiscountPercent holdBillExpiryMinutes"
           " salesReturnWindowDays loyaltyRupeesPerPoint loyaltyPointValue loyaltyMinRedeemPoints")
ALERT_NUMBERS = {"customerDues": "minOutstanding minAgeDays", "supplierDues": "dueWithinDays",
                 "transitOverdue": "olderThanDays"}
