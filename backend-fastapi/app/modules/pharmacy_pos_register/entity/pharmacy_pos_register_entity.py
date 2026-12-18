"""POS register entity: tables and report constants."""

SALES = "pharmacy_pos_sales"
LINE_AMOUNTS = ("discountAmount", "cgstAmount", "sgstAmount", "igstAmount", "cessAmount",
                "totalAmount", "gstPercent")
LICENCES = (("20", "drugLicense20"), ("20B", "drugLicense20B"), ("21", "drugLicense21"),
            ("21B", "drugLicense21B"))
TREND = ("grossSales", "totalDiscountGiven", "totalTaxPaid", "costOfGoodsSold", "profitAmount",
         "lossAmount", "adjustmentTotal", "returnTotal", "netSales", "billCount")
