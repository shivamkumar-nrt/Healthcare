"""Request validation schemas for revenue-share agreements."""

from app.core import dto
from app.core.dto import Field
from app.core.pharmacy_http import (choice, date_field, flag, list_of, money, text_field,
                                    uuid_field, whole)

SLAB = {
    # No @Min on uptoAmount, so only the @IsNumber rule.
    "uptoAmount": Field(dto.number("uptoAmount", 0)[-1], optional=True),
    "percent": Field(*dto.number("percent", 0, 100)),
}
AGREEMENT = {
    "id": uuid_field("id", True),
    "branchId": uuid_field("branchId", True),
    "partnerName": text_field("partnerName", 200, False),
    "includeTax": flag("includeTax", False),
    "netOfDiscounts": flag("netOfDiscounts", False),
    "netOfReturns": flag("netOfReturns", False),
    "deductCogs": flag("deductCogs", False),
    "slabs": list_of("slabs", SLAB, 1, 20),
    "slabsAreMarginal": flag("slabsAreMarginal", False),
    "minimumGuarantee": money("minimumGuarantee"),
    "settlementPeriod": choice("settlementPeriod", ("Monthly", "Quarterly")),
    "paymentDueDays": whole("paymentDueDays", 0, 365, False),
    "effectiveFrom": date_field("effectiveFrom"),
    "effectiveTo": date_field("effectiveTo", True),
    "notes": text_field("notes", 2000),
    "isActive": flag("isActive"),
}
STATEMENT = {"agreementId": uuid_field("agreementId"), "dateFrom": date_field("dateFrom"),
             "dateTo": date_field("dateTo")}
